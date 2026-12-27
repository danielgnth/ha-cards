import type { EntityStates } from "./entity";
import { numericState } from "./entity";
import type { ItemKind, Opening, Plan, PlanItem, PlanPoint, Wall } from "./house.generated";
import {
  type Box,
  clamp,
  EPSILON,
  isOutdoorsPlan,
  type Point,
  projectPointToSegment,
  type WallSegment,
  wallDirection,
  wallLength,
} from "./plan-geometry";
import { onLot } from "./plan-lot";
import type { PlanHouse } from "./protocol.generated";

function defaultDetectorCone(kind: ItemKind): { readonly reach: number; readonly angle: number } {
  if (kind === "motion") return { reach: 6, angle: 110 };
  if (kind === "presence") return { reach: 6, angle: 120 };
  if (kind === "camera") return { reach: 8, angle: 90 };
  return { reach: 5, angle: 90 };
}

export const DEFAULT_LIGHT_REACH = 3.5;
export const DEFAULT_LIGHT_ANGLE = 80;
export const DEFAULT_LIGHT_DIRECTION = 0;

const DEGREE = Math.PI / 180;
const FULL_TURN = 2 * Math.PI;
const CURVE_STEPS = 48;
const NUDGE = 1e-4;
const OFF_WALL = 0.12;

export interface RadarTargetDot {
  readonly x: number;
  readonly y: number;
  readonly index: number;
}

function isOpaqueWall(wall: Wall): boolean {
  return wall.kind === "outer" || wall.kind === "inner";
}

function subtractCutsFromWall(
  wall: Wall,
  cuts: readonly (readonly [number, number])[],
): WallSegment[] {
  const len = wallLength(wall);
  if (len < EPSILON) return [];
  const [tx, ty] = wallDirection(wall);
  const ptAt = (d: number): Point => [wall.begin.x + tx * d, wall.begin.y + ty * d];

  if (cuts.length === 0) return [[ptAt(0), ptAt(len)]];
  const sorted = [...cuts].sort((a, b) => a[0] - b[0]);
  const segments: WallSegment[] = [];
  let cursor = 0;
  for (const [cStart, cEnd] of sorted) {
    const lo = clamp(cStart, 0, len);
    const hi = clamp(cEnd, 0, len);
    if (lo > cursor + EPSILON) segments.push([ptAt(cursor), ptAt(lo)]);
    if (hi > cursor) cursor = hi;
  }
  if (len > cursor + EPSILON) segments.push([ptAt(cursor), ptAt(len)]);
  return segments;
}

function passageCutsByWall(
  planId: string,
  openings: readonly Opening[],
): Map<string, [number, number][]> {
  const cutsByWall = new Map<string, [number, number][]>();
  for (const opening of openings) {
    if (opening.kind !== "passage" || !opening.place || opening.place.plan !== planId) continue;
    const half = opening.place.width / 2;
    const list = cutsByWall.get(opening.place.wall) ?? [];
    list.push([opening.place.at - half, opening.place.at + half]);
    cutsByWall.set(opening.place.wall, list);
  }
  return cutsByWall;
}

function groundOuterWallSegments(house: PlanHouse): WallSegment[] {
  const segments: WallSegment[] = [];
  for (const building of house.buildings ?? []) {
    const plans = house.plans.filter((p) => p.building === building.id);
    const ground =
      plans.find((p) => p.level === 0) ??
      [...plans].sort((a, b) => Math.abs(a.level) - Math.abs(b.level))[0];
    if (!ground) continue;
    for (const wall of ground.walls ?? []) {
      if (wall.kind === "outer") {
        segments.push([
          [wall.begin.x, wall.begin.y],
          [wall.end.x, wall.end.y],
        ]);
      }
    }
  }
  return segments;
}

/**
 * Extracts light-blocking wall segments from `plan` (and ground-floor outer walls of buildings
 * when viewing outdoors). Passages punch gaps through walls so light shines through them.
 */
export function planWalls(
  plan: Plan,
  openings: readonly Opening[],
  house?: PlanHouse,
): WallSegment[] {
  const cutsByWall = passageCutsByWall(plan.id, openings);
  const segments: WallSegment[] = [];
  for (const wall of plan.walls ?? []) {
    if (!isOpaqueWall(wall)) continue;
    segments.push(...subtractCutsFromWall(wall, cutsByWall.get(wall.id) ?? []));
  }
  if (isOutdoorsPlan(plan) && house) {
    segments.push(...groundOuterWallSegments(onLot(house)));
  }
  return segments;
}

function boxSegments({ x, y, width, height }: Box): WallSegment[] {
  const tl: Point = [x, y];
  const tr: Point = [x + width, y];
  const br: Point = [x + width, y + height];
  const bl: Point = [x, y + height];
  return [
    [tl, tr],
    [tr, br],
    [br, bl],
    [bl, tl],
  ];
}

function addVertexTurns(
  turns: number[],
  origin: Point,
  [vx, vy]: Point,
  start: number,
  spread: number,
): void {
  const turn = Math.atan2(vy - origin[1], vx - origin[0]) - start;
  for (const nudged of [turn - NUDGE, turn, turn + NUDGE]) {
    const positive = ((nudged % FULL_TURN) + FULL_TURN) % FULL_TURN;
    if (positive > 0 && positive < spread) turns.push(positive);
  }
}

function rayEnd([x, y]: Point, angle: number, reach: number, walls: readonly WallSegment[]): Point {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  let distance = reach;
  for (const [[fromX, fromY], [toX, toY]] of walls) {
    const wallX = toX - fromX;
    const wallY = toY - fromY;
    const denom = cos * wallY - sin * wallX;
    if (Math.abs(denom) < 1e-9) continue;
    const hit = ((fromX - x) * wallY - (fromY - y) * wallX) / denom;
    const along = ((fromX - x) * sin - (fromY - y) * cos) / denom;
    if (hit > EPSILON && hit < distance && along >= -EPSILON && along <= 1 + EPSILON) {
      distance = hit;
    }
  }
  return [x + cos * distance, y + sin * distance];
}

/** Nudges an item slightly off a blocking wall if placed directly on top of one. */
function nudgeOffWalls(origin: Point, walls: readonly WallSegment[], within: Box): Point {
  let [x, y] = origin;
  for (const [a, b] of walls) {
    const proj = projectPointToSegment([x, y], a, b);
    if (proj.distance < 0.04) {
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy);
      if (len > EPSILON) {
        x += (-dy / len) * OFF_WALL;
        y += (dx / len) * OFF_WALL;
      }
      break;
    }
  }
  return [
    clamp(x, within.x + EPSILON, within.x + within.width - EPSILON),
    clamp(y, within.y + EPSILON, within.y + within.height - EPSILON),
  ];
}

function castVisibilityPolygon(
  origin: Point,
  reach: number,
  isCone: boolean,
  angleDeg: number,
  directionDeg: number,
  walls: readonly WallSegment[],
  within: Box,
): Point[] {
  const allWalls: WallSegment[] = [...walls, ...boxSegments(within)];
  const safeOrigin = nudgeOffWalls(origin, walls, within);
  const spread = isCone ? clamp(angleDeg, 1, 360) * DEGREE : FULL_TURN;
  const start = isCone ? directionDeg * DEGREE - spread / 2 : 0;

  const turns = Array.from({ length: CURVE_STEPS + 1 }, (_, step) => (spread * step) / CURVE_STEPS);
  for (const [from, to] of allWalls) {
    addVertexTurns(turns, safeOrigin, from, start, spread);
    addVertexTurns(turns, safeOrigin, to, start, spread);
  }
  turns.sort((a, b) => a - b);

  const outline = turns.map((turn) => rayEnd(safeOrigin, start + turn, reach, allWalls));
  return isCone ? [safeOrigin, ...outline] : outline;
}

/** Visibility polygon for a light given explicit wall segments (used by both 2D and 3D). */
export function lightReachOutline(
  item: PlanItem,
  reach: number,
  walls: readonly (readonly [PlanPoint, PlanPoint])[],
): PlanPoint[] {
  const segs: WallSegment[] = walls.map(([a, b]) => [
    [a.x, a.y],
    [b.x, b.y],
  ]);
  const isBeam = item.shape === "beam";
  const spread = isBeam ? clamp(item.angle ?? DEFAULT_LIGHT_ANGLE, 1, 360) * DEGREE : FULL_TURN;
  const start = isBeam ? (item.direction ?? DEFAULT_LIGHT_DIRECTION) * DEGREE - spread / 2 : 0;
  const origin: Point = [item.x, item.y];

  const turns = Array.from({ length: CURVE_STEPS + 1 }, (_, step) => (spread * step) / CURVE_STEPS);
  for (const [from, to] of segs) {
    addVertexTurns(turns, origin, from, start, spread);
    addVertexTurns(turns, origin, to, start, spread);
  }
  turns.sort((a, b) => a - b);

  const outline = turns.map((turn): PlanPoint => {
    const [px, py] = rayEnd(origin, start + turn, reach, segs);
    return { x: px, y: py };
  });
  return isBeam ? [{ x: item.x, y: item.y }, ...outline] : outline;
}

/** Visibility polygon for a light on `plan`, casting shadows behind walls and shining through passages. */
export function houseLightOutline(
  item: PlanItem,
  plan: Plan,
  openings: readonly Opening[],
  within: Box,
  house?: PlanHouse,
): Point[] {
  const walls = planWalls(plan, openings, house);
  const reach = item.reach ?? DEFAULT_LIGHT_REACH;
  const isBeam = item.shape === "beam";
  const angle = item.angle ?? DEFAULT_LIGHT_ANGLE;
  const direction = item.direction ?? DEFAULT_LIGHT_DIRECTION;
  return castVisibilityPolygon([item.x, item.y], reach, isBeam, angle, direction, walls, within);
}

/** Visibility cone polygon for motion, radar (`presence`), or camera sensors clipped by walls. */
export function detectorConeOutline(
  item: PlanItem,
  plan: Plan,
  openings: readonly Opening[],
  within: Box,
  house?: PlanHouse,
): Point[] {
  const defaults = defaultDetectorCone(item.kind);
  const reach = item.reach ?? defaults.reach;
  const angle = item.angle ?? defaults.angle;
  const direction = item.direction ?? 0;
  const walls = planWalls(plan, openings, house);
  return castVisibilityPolygon([item.x, item.y], reach, true, angle, direction, walls, within);
}

/**
 * Resolves live radar target dots from `item.targets` (x/y sensor pairs in millimetres relative
 * to the sensor, with y away from the sensor along `item.direction`).
 */
export function resolveRadarTargets(
  item: PlanItem,
  states: Pick<EntityStates, "get">,
): RadarTargetDot[] {
  const targets = item.targets;
  if (!targets || targets.length === 0) return [];
  const dirRad = ((item.direction ?? 0) * Math.PI) / 180;
  const fwdX = Math.cos(dirRad);
  const fwdY = Math.sin(dirRad);
  const rightX = -fwdY;
  const rightY = fwdX;

  const dots: RadarTargetDot[] = [];
  targets.forEach((pair, index) => {
    const xMm = numericState(states.get(pair.x));
    const yMm = numericState(states.get(pair.y));
    if (xMm === undefined || yMm === undefined) return;
    if (Math.abs(xMm) < 1 && Math.abs(yMm) < 1) return;
    const xM = xMm / 1000;
    const yM = yMm / 1000;
    dots.push({
      index,
      x: item.x + fwdX * yM + rightX * xM,
      y: item.y + fwdY * yM + rightY * xM,
    });
  });
  return dots;
}
