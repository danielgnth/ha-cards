import type { Opening, Plan, Wall, WallSide } from "./house.generated";
import {
  clamp,
  EPSILON,
  isIndoorRoom,
  type Point,
  pointInPolygon,
  wallAngleRad,
  wallDirection,
  wallLength,
  wallSideNormal,
  wallThicknessOf,
} from "./plan-geometry";

/** Geometry of a single swinging sash (the hinged leaf and its 90-degree arc). */
export interface SashGeometry {
  readonly hinge: Point;
  readonly openTip: Point;
  readonly closedTip: Point;
  readonly length: number;
  /** SVG arc sweep-flag (0 = counter-clockwise, 1 = clockwise) from openTip to closedTip. */
  readonly sweep: 0 | 1;
}

/** Resolved geometry of an opening on its host wall. */
export interface OpeningGeometry {
  readonly opening: Opening;
  readonly wall: Wall;
  readonly side: WallSide;
  readonly angleRad: number;
  readonly angleDeg: number;
  readonly isHorizontal: boolean;
  readonly wallThickness: number;
  readonly center: Point;
  readonly start: Point;
  readonly end: Point;
  /** Resolved width along the wall in metres (clamped to the wall length). */
  readonly width: number;
  /** Unit normal pointing into the area on `side`. */
  readonly inward: Point;
  /** Unit normal pointing away from the area on `side`. */
  readonly outward: Point;
  /** True when an indoor room lies on BOTH sides of this opening. */
  readonly isInterior: boolean;
  readonly sash: SashGeometry | null;
}

export interface IconClusterPlacement {
  readonly openingId: string;
  readonly center: Point;
  readonly isHorizontal: boolean;
  readonly count: number;
}

export interface PlanIconOptions {
  readonly alarmEnabled: boolean;
}

const PROBE_DIST = 0.35;
const ICON_OUTSET = 0.65;
const ICON_MIN_GAP_SINGLE = 0.85;
const ICON_MIN_GAP_PAIR = 1.35;

/**
 * Computes sash hinge and swing arc from inside the room looking out along `outward`.
 * In screen coordinates (+x right, +y down), right is `(-oy, ox)` and left is `(oy, -ox)`.
 * For two sashes, only the one with the hinge is drawn open, at half the opening width.
 */
export function sashGeometry(
  opening: Opening,
  center: Point,
  outward: Point,
  width: number,
): SashGeometry | null {
  if (opening.kind === "garage" || opening.kind === "passage") return null;
  const [ox, oy] = outward;
  const rightX = -oy;
  const rightY = ox;
  const isLeftHinge = (opening.hinge ?? "left") === "left";
  const half = width / 2;
  const length = opening.is_double ? half : width;

  const hingeDirX = isLeftHinge ? -rightX : rightX;
  const hingeDirY = isLeftHinge ? -rightY : rightY;
  const hinge: Point = [center[0] + hingeDirX * half, center[1] + hingeDirY * half];

  const alongX = -hingeDirX;
  const alongY = -hingeDirY;
  const closedTip: Point = [hinge[0] + alongX * length, hinge[1] + alongY * length];

  const swingSign = opening.opens_outwards ? 1 : -1;
  const swingX = ox * swingSign;
  const swingY = oy * swingSign;
  const openTip: Point = [hinge[0] + swingX * length, hinge[1] + swingY * length];

  const cross = swingX * alongY - swingY * alongX;
  const sweep: 0 | 1 = cross >= 0 ? 1 : 0;

  return { hinge, openTip, closedTip, length, sweep };
}

/** Resolves an opening's wall position, interior/exterior status, and sash swing geometry. */
export function openingGeometry(opening: Opening, plan: Plan): OpeningGeometry | null {
  const { place } = opening;
  if (!place || place.plan !== plan.id) return null;
  const wall = (plan.walls ?? []).find(({ id }) => id === place.wall);
  if (!wall) return null;

  const len = wallLength(wall);
  if (len < 0.1) return null;

  const [tx, ty] = wallDirection(wall);
  const width = clamp(place.width, 0.3, Math.max(0.3, len));
  const half = width / 2;
  const at = clamp(place.at, half, Math.max(half, len - half));

  const cx = wall.begin.x + tx * at;
  const cy = wall.begin.y + ty * at;
  const center: Point = [cx, cy];
  const start: Point = [cx - tx * half, cy - ty * half];
  const end: Point = [cx + tx * half, cy + ty * half];

  const inward = wallSideNormal(wall, place.side);
  const outward: Point = [-inward[0], -inward[1]];
  const angleRad = wallAngleRad(wall);
  const angleDeg = (angleRad * 180) / Math.PI;
  const isHorizontal = Math.abs(tx) >= Math.abs(ty);
  const wallThickness = Math.max(0.08, wallThicknessOf(wall.kind));

  const indoorRooms = (plan.rooms ?? []).filter(isIndoorRoom);
  const probeIn: Point = [cx + inward[0] * PROBE_DIST, cy + inward[1] * PROBE_DIST];
  const probeOut: Point = [cx + outward[0] * PROBE_DIST, cy + outward[1] * PROBE_DIST];
  const isInterior =
    indoorRooms.some((r) => pointInPolygon(probeIn, r.outline, false)) &&
    indoorRooms.some((r) => pointInPolygon(probeOut, r.outline, false));

  const sash = sashGeometry(opening, center, outward, width);
  return {
    opening,
    wall,
    side: place.side,
    angleRad,
    angleDeg,
    isHorizontal,
    wallThickness,
    center,
    start,
    end,
    width,
    inward,
    outward,
    isInterior,
    sash,
  };
}

/** Openings placed on `plan`, with their resolved geometry. */
export function planOpenings(plan: Plan, openings: readonly Opening[]): OpeningGeometry[] {
  const result: OpeningGeometry[] = [];
  for (const opening of openings) {
    if (!opening.place || opening.place.plan !== plan.id) continue;
    const geom = openingGeometry(opening, plan);
    if (geom) result.push(geom);
  }
  return result;
}

/** Counts how many outside icons an opening displays under current plugin settings. */
export function openingIconCount(opening: Opening, options: PlanIconOptions): number {
  if (opening.kind === "passage") return 0;
  let count = 0;
  if (opening.shutter) count += 1;
  if (options.alarmEnabled && opening.is_alarmed) count += 1;
  else if (opening.contact) count += 1;
  return count;
}

interface MutableCluster {
  readonly openingId: string;
  readonly isHorizontal: boolean;
  readonly outward: Point;
  readonly count: number;
  x: number;
  y: number;
}

function nudgeAwayFromItems(
  pt: Point,
  isHorizontal: boolean,
  items: readonly { x: number; y: number }[],
): Point {
  let [x, y] = pt;
  for (const item of items) {
    const d = Math.hypot(item.x - x, item.y - y);
    if (d >= 0.7) continue;
    const shift = 0.75 - d;
    if (isHorizontal) x += x >= item.x ? shift : -shift;
    else y += y >= item.y ? shift : -shift;
  }
  return [x, y];
}

function initialClusterPosition(geom: OpeningGeometry, plan: Plan): Point {
  let x = geom.center[0] + geom.outward[0] * ICON_OUTSET;
  let y = geom.center[1] + geom.outward[1] * ICON_OUTSET;
  const indoors = (plan.rooms ?? []).filter(isIndoorRoom);
  for (const room of indoors) {
    if (pointInPolygon([x, y], room.outline, true)) {
      x += geom.outward[0] * 0.45;
      y += geom.outward[1] * 0.45;
    }
  }
  return nudgeAwayFromItems([x, y], geom.isHorizontal, plan.items ?? []);
}

function separatePair(a: MutableCluster, b: MutableCluster): void {
  const need = a.count > 1 || b.count > 1 ? ICON_MIN_GAP_PAIR : ICON_MIN_GAP_SINGLE;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  if (d >= need) return;

  const push = (need - d) / 2 + 0.03;
  if (a.isHorizontal && b.isHorizontal) {
    const sign = dx >= 0 ? 1 : -1;
    a.x -= sign * push;
    b.x += sign * push;
    return;
  }
  if (!a.isHorizontal && !b.isHorizontal) {
    const sign = dy >= 0 ? 1 : -1;
    a.y -= sign * push;
    b.y += sign * push;
    return;
  }
  const ux = d > EPSILON ? dx / d : a.outward[0];
  const uy = d > EPSILON ? dy / d : a.outward[1];
  a.x -= ux * push;
  a.y -= uy * push;
  b.x += ux * push;
  b.y += uy * push;
}

function relaxClusters(placed: readonly MutableCluster[]): void {
  for (let i = 0; i < placed.length; i++) {
    const a = placed[i];
    if (!a) continue;
    for (let j = i + 1; j < placed.length; j++) {
      const b = placed[j];
      if (b) separatePair(a, b);
    }
  }
}

/** Places each exterior opening's icon cluster outside its wall and separates adjacent clusters. */
export function openingIconPlacements(
  plan: Plan,
  openings: readonly Opening[],
  options: PlanIconOptions,
): IconClusterPlacement[] {
  const placed: MutableCluster[] = [];
  for (const geom of planOpenings(plan, openings)) {
    if (geom.isInterior) continue;
    const count = openingIconCount(geom.opening, options);
    if (count === 0) continue;
    const [x, y] = initialClusterPosition(geom, plan);
    placed.push({
      openingId: geom.opening.id,
      isHorizontal: geom.isHorizontal,
      outward: geom.outward,
      count,
      x,
      y,
    });
  }

  for (let pass = 0; pass < 3; pass++) relaxClusters(placed);
  return placed.map(({ openingId, x, y, isHorizontal, count }) => ({
    openingId,
    center: [x, y],
    isHorizontal,
    count,
  }));
}
