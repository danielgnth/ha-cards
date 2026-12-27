import type {
  AreaGroup,
  Opening,
  OpeningPlace,
  Plan,
  PlanItem,
  PlanRoom,
  Side,
} from "./house.generated";
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type Point = readonly [x: number, y: number];
export type WallSegment = readonly [from: Point, to: Point];
export type CornerGrip = "nw" | "ne" | "se" | "sw";

export type PlanViewTarget =
  | { readonly kind: "floor"; readonly planId: string }
  | { readonly kind: "outdoors"; readonly planId: string }
  | { readonly kind: "area"; readonly planId: string; readonly areaId: string }
  | { readonly kind: "group"; readonly planId: string; readonly group: AreaGroup };

/** Geometry of a single swinging sash (the hinged leaf and its 90-degree arc). */
export interface SashGeometry {
  readonly hinge: Point;
  readonly openTip: Point;
  readonly closedTip: Point;
  readonly length: number;
  /** SVG arc sweep-flag (0 = counter-clockwise, 1 = clockwise) from openTip to closedTip. */
  readonly sweep: 0 | 1;
}

/** Resolved geometry of an opening on its room's wall. */
export interface OpeningGeometry {
  readonly opening: Opening;
  readonly room: PlanRoom;
  readonly side: Side;
  readonly isHorizontal: boolean;
  readonly center: Point;
  readonly start: Point;
  readonly end: Point;
  /** Resolved width along the wall (clamped to the wall length). */
  readonly width: number;
  /** Unit normal pointing out of the room. */
  readonly outward: Point;
  /** True when another indoor room lies directly across this opening. */
  readonly isInterior: boolean;
  readonly sash: SashGeometry | null;
}

export interface IconClusterPlacement {
  readonly openingId: string;
  readonly center: Point;
  readonly isHorizontal: boolean;
  readonly count: number;
}

export interface RoomLabelPlacement {
  readonly roomId: string;
  readonly areaId: string;
  readonly center: Point;
  readonly presence: Point;
  readonly width: number;
  readonly height: number;
  readonly isOutdoors: boolean;
}

export interface PlanIconOptions {
  readonly alarmEnabled: boolean;
}

/** Half the thickness of an indoor wall, in cells (1 cell = 0.5 m). */
export const WALL_HALF = 0.16;
export const MIN_ROOM_SIZE = 2;
export const DEFAULT_LIGHT_REACH = 7;
export const DEFAULT_LIGHT_ANGLE = 80;
export const DEFAULT_LIGHT_DIRECTION = 0;

const EPSILON = 1e-4;
const SNAP_THRESHOLD = 0.4;
const OFF_WALL = 0.25;
const DEGREE = Math.PI / 180;
const FULL_TURN = 2 * Math.PI;
const CURVE_STEPS = 48;
const NUDGE = 1e-4;
const VIEW_MARGIN_FLOOR = 2.2;
const VIEW_MARGIN_OUTDOORS = 0.8;
const VIEW_MARGIN_AREA = 2.4;
const DEFAULT_BOUNDS: Box = { x: 0, y: 0, width: 24, height: 16 };
const ICON_OUTSET = 1.15;
const ICON_MIN_GAP_SINGLE = 1.8;
const ICON_MIN_GAP_PAIR = 2.8;

export const snapHalf = (value: number): number => Math.round(value * 2) / 2;

export const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));

export function outwardNormal(side: Side): Point {
  switch (side) {
    case "top":
      return [0, -1];
    case "right":
      return [1, 0];
    case "bottom":
      return [0, 1];
    case "left":
      return [-1, 0];
  }
}

export const isHorizontalSide = (side: Side): boolean => side === "top" || side === "bottom";

export const sideLength = (room: PlanRoom, side: Side): number =>
  isHorizontalSide(side) ? room.width : room.height;

/** Whether a point lies inside a room rectangle (inclusive). */
export function roomContains(room: PlanRoom, [x, y]: Point, margin = 0): boolean {
  return (
    x >= room.x - margin &&
    x <= room.x + room.width + margin &&
    y >= room.y - margin &&
    y <= room.y + room.height + margin
  );
}

/**
 * Which room on a plan contains a point. Indoor rooms take precedence over outdoor rooms;
 * among overlapping rooms of the same kind, the topmost (last in list, or smaller outdoor zone) wins.
 */
export function roomAt(plan: Plan, point: Point): PlanRoom | undefined {
  const indoors = plan.rooms.filter((room) => !room.is_outdoors && roomContains(room, point));
  if (indoors.length > 0) return indoors[indoors.length - 1];
  const outdoors = plan.rooms.filter((room) => room.is_outdoors && roomContains(room, point));
  if (outdoors.length === 0) return undefined;
  return outdoors.reduce((best, room) =>
    room.width * room.height <= best.width * best.height ? room : best,
  );
}

/** Resolves an opening's wall position, interior/exterior status, and sash swing geometry. */
export function openingGeometry(opening: Opening, plan: Plan): OpeningGeometry | null {
  const { place } = opening;
  if (!place) return null;
  const room = plan.rooms.find(({ id }) => id === place.room);
  if (!room) return null;

  const horizontal = isHorizontalSide(place.side);
  const outward = outwardNormal(place.side);
  const maxLen = sideLength(room, place.side);
  const width = clamp(place.width, 0.5, Math.max(0.5, maxLen));
  const half = width / 2;
  const at = clamp(place.at, half, Math.max(half, maxLen - half));

  const cx = horizontal ? room.x + at : place.side === "left" ? room.x : room.x + room.width;
  const cy = horizontal ? (place.side === "top" ? room.y : room.y + room.height) : room.y + at;
  const center: Point = [cx, cy];
  const start: Point = horizontal ? [cx - half, cy] : [cx, cy - half];
  const end: Point = horizontal ? [cx + half, cy] : [cx, cy + half];

  const probe: Point = [cx + outward[0] * 0.5, cy + outward[1] * 0.5];
  const isInterior =
    !room.is_outdoors &&
    plan.rooms.some(
      (other) => other.id !== room.id && !other.is_outdoors && roomContains(other, probe),
    );

  const sash = sashGeometry(opening, center, outward, width);
  return {
    opening,
    room,
    side: place.side,
    isHorizontal: horizontal,
    center,
    start,
    end,
    width,
    outward,
    isInterior,
    sash,
  };
}

/**
 * Computes sash hinge and swing arc from inside the room looking out along `outward`.
 * In screen coordinates (+x right, +y down), right is `(-oy, ox)` and left is `(oy, -ox)`.
 * For two sashes, only the one with the hinge opens, at half the opening width.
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
  const hingeSide = opening.hinge ?? "left";
  const isLeftHinge = hingeSide === "left";
  const half = width / 2;
  const length = opening.is_double ? half : width;

  // Hinge sits at the left or right end of the opening when viewed from inside.
  const hingeDirX = isLeftHinge ? -rightX : rightX;
  const hingeDirY = isLeftHinge ? -rightY : rightY;
  const hinge: Point = [center[0] + hingeDirX * half, center[1] + hingeDirY * half];

  // Closed leaf extends from the hinge back across the opening.
  const alongX = -hingeDirX;
  const alongY = -hingeDirY;
  const closedTip: Point = [hinge[0] + alongX * length, hinge[1] + alongY * length];

  const swingSign = opening.opens_outwards ? 1 : -1;
  const swingX = ox * swingSign;
  const swingY = oy * swingSign;
  const openTip: Point = [hinge[0] + swingX * length, hinge[1] + swingY * length];

  // Cross product (openTip - hinge) x (closedTip - hinge) decides SVG arc sweep in +y-down space.
  const cross = swingX * alongY - swingY * alongX;
  const sweep: 0 | 1 = cross >= 0 ? 1 : 0;

  return { hinge, openTip, closedTip, length, sweep };
}

/** Openings belonging to rooms on `plan`, with their resolved geometry. */
export function planOpenings(plan: Plan, openings: readonly Opening[]): OpeningGeometry[] {
  const roomIds = new Set(plan.rooms.map(({ id }) => id));
  const result: OpeningGeometry[] = [];
  for (const opening of openings) {
    if (!opening.place || !roomIds.has(opening.place.room)) continue;
    const geom = openingGeometry(opening, plan);
    if (geom) result.push(geom);
  }
  return result;
}

/**
 * Extracts wall segments from indoor rooms on `plan`:
 * - Shared boundaries between two rectangles of the SAME area are omitted (open L-shaped rooms).
 * - Shared boundaries between different areas appear once.
 * - Passages punch gaps through walls so light shines through them.
 */
export function planWalls(plan: Plan, openings: readonly Opening[]): WallSegment[] {
  const indoors = plan.rooms.filter(({ is_outdoors }) => !is_outdoors);
  const horizontal = new Map<number, Interval[]>();
  const vertical = new Map<number, Interval[]>();

  const addH = (y: number, a: number, b: number, area: string): void => {
    const key = roundKey(y);
    const list = horizontal.get(key) ?? [];
    list.push({ a: Math.min(a, b), b: Math.max(a, b), area });
    horizontal.set(key, list);
  };
  const addV = (x: number, a: number, b: number, area: string): void => {
    const key = roundKey(x);
    const list = vertical.get(key) ?? [];
    list.push({ a: Math.min(a, b), b: Math.max(a, b), area });
    vertical.set(key, list);
  };

  for (const room of indoors) {
    addH(room.y, room.x, room.x + room.width, room.area);
    addH(room.y + room.height, room.x, room.x + room.width, room.area);
    addV(room.x, room.y, room.y + room.height, room.area);
    addV(room.x + room.width, room.y, room.y + room.height, room.area);
  }

  const passages = planOpenings(plan, openings).filter(({ opening }) => opening.kind === "passage");
  const hCuts = new Map<number, readonly [number, number][]>();
  const vCuts = new Map<number, readonly [number, number][]>();
  for (const passage of passages) {
    if (passage.isHorizontal) {
      const key = roundKey(passage.center[1]);
      const list = [...(hCuts.get(key) ?? [])];
      list.push([
        Math.min(passage.start[0], passage.end[0]),
        Math.max(passage.start[0], passage.end[0]),
      ]);
      hCuts.set(key, list);
    } else {
      const key = roundKey(passage.center[0]);
      const list = [...(vCuts.get(key) ?? [])];
      list.push([
        Math.min(passage.start[1], passage.end[1]),
        Math.max(passage.start[1], passage.end[1]),
      ]);
      vCuts.set(key, list);
    }
  }

  const segments: WallSegment[] = [];
  for (const [y, intervals] of horizontal) {
    for (const [a, b] of resolveLineIntervals(intervals, hCuts.get(y) ?? [])) {
      segments.push([
        [a, y],
        [b, y],
      ]);
    }
  }
  for (const [x, intervals] of vertical) {
    for (const [a, b] of resolveLineIntervals(intervals, vCuts.get(x) ?? [])) {
      segments.push([
        [x, a],
        [x, b],
      ]);
    }
  }
  return segments;
}

interface Interval {
  readonly a: number;
  readonly b: number;
  readonly area: string;
}

const roundKey = (value: number): number => Math.round(value * 1000) / 1000;

/**
 * Splits collinear room edges into elementary intervals, drops overlaps belonging to the same area
 * (count >= 2 of identical area), deduplicates shared walls between different areas, and subtracts
 * passage gaps.
 */
function resolveLineIntervals(
  intervals: readonly Interval[],
  cuts: readonly (readonly [number, number])[],
): [number, number][] {
  const sorted = collectSortedEndpoints(intervals, cuts);
  const kept: [number, number][] = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const start = sorted[i];
    const end = sorted[i + 1];
    if (start === undefined || end === undefined || end - start < EPSILON) continue;
    if (!isWallSubInterval((start + end) / 2, intervals, cuts)) continue;
    appendOrMerge(kept, start, end);
  }
  return kept;
}

function collectSortedEndpoints(
  intervals: readonly Interval[],
  cuts: readonly (readonly [number, number])[],
): number[] {
  const coords = new Set<number>();
  for (const { a, b } of intervals) {
    coords.add(roundKey(a));
    coords.add(roundKey(b));
  }
  for (const [a, b] of cuts) {
    coords.add(roundKey(a));
    coords.add(roundKey(b));
  }
  return [...coords].sort((u, v) => u - v);
}

function isWallSubInterval(
  mid: number,
  intervals: readonly Interval[],
  cuts: readonly (readonly [number, number])[],
): boolean {
  if (cuts.some(([ca, cb]) => mid > ca + EPSILON && mid < cb - EPSILON)) return false;
  const owners = intervals.filter(({ a, b }) => mid > a + EPSILON && mid < b - EPSILON);
  if (owners.length === 0) return false;
  const firstArea = owners[0]?.area;
  return !(owners.length >= 2 && owners.every((owner) => owner.area === firstArea));
}

function appendOrMerge(kept: [number, number][], start: number, end: number): void {
  const prev = kept[kept.length - 1];
  if (prev && Math.abs(prev[1] - start) < EPSILON) {
    prev[1] = end;
  } else {
    kept.push([start, end]);
  }
}

/**
 * Computes the visibility polygon for a light on `plan`: rays end at indoor walls and view bounds,
 * passing through passages and ignoring outdoor area boundaries.
 */
export function houseLightOutline(
  item: PlanItem,
  plan: Plan,
  openings: readonly Opening[],
  within: Box,
): Point[] {
  const walls = planWalls(plan, openings);
  const boundsWalls = boxSegments(within);
  const allWalls: WallSegment[] = [...walls, ...boundsWalls];

  const origin = nudgeLightOrigin(item, plan, within);
  const reach = item.reach ?? DEFAULT_LIGHT_REACH;
  const isBeam = item.shape === "beam";
  const angle = item.angle ?? DEFAULT_LIGHT_ANGLE;
  const direction = item.direction ?? DEFAULT_LIGHT_DIRECTION;

  const spread = isBeam ? clamp(angle, 1, 360) * DEGREE : FULL_TURN;
  const start = isBeam ? direction * DEGREE - spread / 2 : 0;
  const turns = collectRayTurns(origin, start, spread, allWalls);

  const outline = turns.map((turn) => rayEnd(origin, start + turn, reach, allWalls));
  return isBeam ? [origin, ...outline] : outline;
}

function collectRayTurns(
  origin: Point,
  start: number,
  spread: number,
  walls: readonly WallSegment[],
): number[] {
  const turns = Array.from({ length: CURVE_STEPS + 1 }, (_, step) => (spread * step) / CURVE_STEPS);
  for (const [from, to] of walls) {
    addVertexTurns(turns, origin, from, start, spread);
    addVertexTurns(turns, origin, to, start, spread);
  }
  return turns.sort((a, b) => a - b);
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

/** Nudges a light placed directly on an indoor wall slightly inside its room, or outside if outdoor. */
function nudgeLightOrigin(item: PlanItem, plan: Plan, within: Box): Point {
  const point: Point = [item.x, item.y];
  const insideIndoor = plan.rooms.find(
    (room) => !room.is_outdoors && roomContains(room, point, -EPSILON),
  );
  if (insideIndoor) {
    return [
      clamp(item.x, insideIndoor.x + OFF_WALL, insideIndoor.x + insideIndoor.width - OFF_WALL),
      clamp(item.y, insideIndoor.y + OFF_WALL, insideIndoor.y + insideIndoor.height - OFF_WALL),
    ];
  }
  // If right on an indoor wall edge, nudge slightly inside the matching indoor room only if not outdoors.
  const onIndoorEdge = plan.rooms.find((room) => !room.is_outdoors && roomContains(room, point));
  const inOutdoor = plan.rooms.some((room) => room.is_outdoors && roomContains(room, point));
  if (onIndoorEdge && !inOutdoor) {
    return [
      clamp(item.x, onIndoorEdge.x + OFF_WALL, onIndoorEdge.x + onIndoorEdge.width - OFF_WALL),
      clamp(item.y, onIndoorEdge.y + OFF_WALL, onIndoorEdge.y + onIndoorEdge.height - OFF_WALL),
    ];
  }
  return [
    clamp(item.x, within.x + EPSILON, within.x + within.width - EPSILON),
    clamp(item.y, within.y + EPSILON, within.y + within.height - EPSILON),
  ];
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

/** Computes the viewBox bounds for a floor, outdoors, area, or group view. */
export function viewBounds(plan: Plan, target: PlanViewTarget): Box {
  let rooms: readonly PlanRoom[];
  let margin: number;
  if (target.kind === "outdoors") {
    rooms = plan.rooms;
    margin = VIEW_MARGIN_OUTDOORS;
  } else if (target.kind === "area") {
    rooms = plan.rooms.filter(({ area }) => area === target.areaId);
    margin = VIEW_MARGIN_AREA;
  } else if (target.kind === "group") {
    const set = new Set(target.group.areas);
    rooms = plan.rooms.filter(({ area }) => set.has(area));
    margin = VIEW_MARGIN_AREA;
  } else {
    const indoors = plan.rooms.filter(({ is_outdoors }) => !is_outdoors);
    rooms = indoors.length > 0 ? indoors : plan.rooms;
    margin = VIEW_MARGIN_FLOOR;
  }

  if (rooms.length === 0) return DEFAULT_BOUNDS;
  const minX = Math.min(...rooms.map(({ x }) => x)) - margin;
  const minY = Math.min(...rooms.map(({ y }) => y)) - margin;
  const maxX = Math.max(...rooms.map(({ x, width }) => x + width)) + margin;
  const maxY = Math.max(...rooms.map(({ y, height }) => y + height)) + margin;
  return { x: minX, y: minY, width: Math.max(4, maxX - minX), height: Math.max(4, maxY - minY) };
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

/**
 * Places each opening's icon cluster outside its wall and nudges overlapping clusters apart so
 * icons never collide with each other, indoor rooms, or light markers at 480 px and up.
 */
interface MutableCluster {
  readonly openingId: string;
  readonly isHorizontal: boolean;
  readonly outward: Point;
  readonly count: number;
  x: number;
  y: number;
}

function initialClusterPosition(
  geom: OpeningGeometry,
  indoors: readonly PlanRoom[],
  items: readonly PlanItem[],
): Point {
  let x = geom.center[0] + geom.outward[0] * ICON_OUTSET;
  let y = geom.center[1] + geom.outward[1] * ICON_OUTSET;

  for (const room of indoors) {
    if (roomContains(room, [x, y], 0.45)) {
      x += geom.outward[0] * 0.7;
      y += geom.outward[1] * 0.7;
    }
  }

  for (const item of items) {
    const dist = Math.hypot(item.x - x, item.y - y);
    if (dist >= 1.35) continue;
    const shift = 1.4 - dist;
    if (geom.isHorizontal) x += x >= item.x ? shift : -shift;
    else y += y >= item.y ? shift : -shift;
  }
  return [x, y];
}

function separatePair(a: MutableCluster, b: MutableCluster): void {
  const need = a.count > 1 || b.count > 1 ? ICON_MIN_GAP_PAIR : ICON_MIN_GAP_SINGLE;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  if (dist >= need) return;

  const push = (need - dist) / 2 + 0.05;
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
  const ux = dist > EPSILON ? dx / dist : a.outward[0];
  const uy = dist > EPSILON ? dy / dist : a.outward[1];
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

export function openingIconPlacements(
  plan: Plan,
  openings: readonly Opening[],
  options: PlanIconOptions,
): IconClusterPlacement[] {
  const indoors = plan.rooms.filter(({ is_outdoors }) => !is_outdoors);
  const placed: MutableCluster[] = [];

  for (const geom of planOpenings(plan, openings)) {
    if (geom.isInterior) continue;
    const count = openingIconCount(geom.opening, options);
    if (count === 0) continue;
    const [x, y] = initialClusterPosition(geom, indoors, plan.items);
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

function outdoorLabelY(
  room: PlanRoom,
  cx: number,
  cy: number,
  indoors: readonly PlanRoom[],
  clusters: readonly IconClusterPlacement[],
): number {
  if (indoors.length === 0) return cy;
  const overlapsIndoor = indoors.some((inner) => roomContains(inner, [cx, cy], 0.5));
  if (overlapsIndoor) {
    const houseBottom = Math.max(...indoors.map((r) => r.y + r.height));
    const houseTop = Math.min(...indoors.map((r) => r.y));
    if (room.y + room.height - houseBottom >= 2.2) {
      return houseBottom + (room.y + room.height - houseBottom) * 0.55;
    }
    if (houseTop - room.y >= 2.2) {
      return room.y + (houseTop - room.y) * 0.5;
    }
    return cy;
  }
  const topY = room.y + Math.min(0.75, room.height * 0.2);
  const bottomY = room.y + room.height - Math.min(1.2, room.height * 0.28);
  const nearBottomIcon = clusters.some(
    (c) => Math.hypot(c.center[0] - cx, c.center[1] - bottomY) < 2.2,
  );
  if (nearBottomIcon) return topY;
  return room.height <= 5 ? topY : bottomY;
}

function avoidLightMarkers(
  room: PlanRoom,
  cx: number,
  cy: number,
  items: readonly PlanItem[],
  clusters: readonly IconClusterPlacement[],
): number {
  if (room.height < 4.5) return cy;
  let adjusted = cy;
  for (const light of items) {
    if (!roomContains(room, [light.x, light.y])) continue;
    if (Math.hypot(light.x - cx, light.y - adjusted) >= 1.1) continue;
    const candidate =
      light.y > room.y + room.height / 2
        ? room.y + Math.min(1.2, room.height * 0.24)
        : room.y + room.height - Math.min(1.4, room.height * 0.22);
    const hitsIcon = clusters.some(
      (c) => Math.hypot(c.center[0] - cx, c.center[1] - candidate) < 2.0,
    );
    if (!hitsIcon) adjusted = candidate;
  }
  return adjusted;
}

export function roomLabelPlacements(
  plan: Plan,
  showOutdoors: boolean,
  iconClusters: readonly IconClusterPlacement[] = [],
): RoomLabelPlacement[] {
  const bestByArea = new Map<string, PlanRoom>();
  for (const room of plan.rooms) {
    if (room.is_outdoors && !showOutdoors) continue;
    const prev = bestByArea.get(room.area);
    if (!prev || room.width * room.height > prev.width * prev.height) {
      bestByArea.set(room.area, room);
    }
  }

  const indoors = plan.rooms.filter(({ is_outdoors }) => !is_outdoors);
  const placements: RoomLabelPlacement[] = [];
  for (const room of bestByArea.values()) {
    const cx = room.x + room.width / 2;
    let cy = room.y + room.height - Math.min(1.8, room.height * 0.28);
    if (room.is_outdoors) cy = outdoorLabelY(room, cx, cy, indoors, iconClusters);
    cy = avoidLightMarkers(room, cx, cy, plan.items, iconClusters);
    placements.push({
      roomId: room.id,
      areaId: room.area,
      center: [cx, cy],
      presence: [room.x + 0.85, room.y + 0.85],
      width: room.width,
      height: room.height,
      isOutdoors: room.is_outdoors,
    });
  }
  return placements;
}

/** Snaps `value` to the nearest neighboring edge within threshold, otherwise to half cells. */
export function snapCoordinate(
  value: number,
  neighborEdges: readonly number[],
  threshold = SNAP_THRESHOLD,
): number {
  let closest = Number.POSITIVE_INFINITY;
  let best: number | undefined;
  for (const edge of neighborEdges) {
    const distance = Math.abs(value - edge);
    if (distance <= threshold && distance < closest) {
      closest = distance;
      best = edge;
    }
  }
  return best ?? snapHalf(value);
}

function neighborEdgesOf(
  plan: Plan,
  excludeRoomId: string,
): { readonly xs: number[]; readonly ys: number[] } {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const room of plan.rooms) {
    if (room.id === excludeRoomId) continue;
    xs.push(room.x, room.x + room.width);
    ys.push(room.y, room.y + room.height);
  }
  return { xs, ys };
}

/** Moves a room by `(dx, dy)` with snapping to half-cells and neighboring room edges, carrying its lights. */
export function moveRoom(plan: Plan, roomId: string, dx: number, dy: number): Plan {
  const target = plan.rooms.find(({ id }) => id === roomId);
  if (!target) return plan;
  const { xs, ys } = neighborEdgesOf(plan, roomId);

  const rawX = target.x + dx;
  const rawY = target.y + dy;
  const newX = snapSpanStart(rawX, target.width, xs);
  const newY = snapSpanStart(rawY, target.height, ys);
  const actualDx = newX - target.x;
  const actualDy = newY - target.y;

  if (Math.abs(actualDx) < EPSILON && Math.abs(actualDy) < EPSILON) return plan;

  const carriedEntities = new Set(
    plan.items.filter((item) => roomAt(plan, [item.x, item.y])?.id === roomId).map((i) => i.entity),
  );

  return {
    ...plan,
    rooms: plan.rooms.map((room) => (room.id === roomId ? { ...room, x: newX, y: newY } : room)),
    items: plan.items.map((item) =>
      carriedEntities.has(item.entity)
        ? { ...item, x: item.x + actualDx, y: item.y + actualDy }
        : item,
    ),
  };
}

function snapSpanStart(rawStart: number, size: number, edges: readonly number[]): number {
  const startSnap = snapCoordinate(rawStart, edges);
  const endSnap = snapCoordinate(rawStart + size, edges) - size;
  const startHit = edges.some((e) => Math.abs(e - startSnap) < EPSILON);
  const endHit = edges.some((e) => Math.abs(e - (endSnap + size)) < EPSILON);
  if (startHit && !endHit) return startSnap;
  if (endHit && !startHit) return endSnap;
  if (startHit && endHit) {
    return Math.abs(startSnap - rawStart) <= Math.abs(endSnap - rawStart) ? startSnap : endSnap;
  }
  return snapHalf(rawStart);
}

/** Resizes a room from one of its corners with snapping, clamping openings on its walls. */
export function resizeRoom(
  plan: Plan,
  openings: readonly Opening[],
  roomId: string,
  corner: CornerGrip,
  to: Point,
): { readonly plan: Plan; readonly openings: readonly Opening[] } {
  const room = plan.rooms.find(({ id }) => id === roomId);
  if (!room) return { plan, openings };
  const { xs, ys } = neighborEdgesOf(plan, roomId);

  let x0 = room.x;
  let y0 = room.y;
  let x1 = room.x + room.width;
  let y1 = room.y + room.height;

  const snappedX = snapCoordinate(to[0], xs);
  const snappedY = snapCoordinate(to[1], ys);

  if (corner.endsWith("w")) x0 = Math.min(snappedX, x1 - MIN_ROOM_SIZE);
  if (corner.endsWith("e")) x1 = Math.max(snappedX, x0 + MIN_ROOM_SIZE);
  if (corner.startsWith("n")) y0 = Math.min(snappedY, y1 - MIN_ROOM_SIZE);
  if (corner.startsWith("s")) y1 = Math.max(snappedY, y0 + MIN_ROOM_SIZE);

  const deltaX = x0 - room.x;
  const deltaY = y0 - room.y;
  const newWidth = x1 - x0;
  const newHeight = y1 - y0;

  if (
    Math.abs(deltaX) < EPSILON &&
    Math.abs(deltaY) < EPSILON &&
    Math.abs(newWidth - room.width) < EPSILON &&
    Math.abs(newHeight - room.height) < EPSILON
  ) {
    return { plan, openings };
  }

  const nextPlan: Plan = {
    ...plan,
    rooms: plan.rooms.map((r) =>
      r.id === roomId ? { ...r, x: x0, y: y0, width: newWidth, height: newHeight } : r,
    ),
  };

  const nextOpenings = openings.map((opening) => {
    const place = opening.place;
    if (!place || place.room !== roomId) return opening;
    const horizontal = isHorizontalSide(place.side);
    const maxLen = horizontal ? newWidth : newHeight;
    const width = Math.min(place.width, Math.max(0.5, maxLen - 0.4));
    const shiftedAt = place.at - (horizontal ? deltaX : deltaY);
    const minAt = width / 2 + 0.2;
    const maxAt = Math.max(minAt, maxLen - width / 2 - 0.2);
    const at = clamp(shiftedAt, minAt, maxAt);
    return { ...opening, place: { ...place, at, width } };
  });

  return { plan: nextPlan, openings: nextOpenings };
}

/**
 * Projects a dragged point onto the nearest wall side of an indoor room on `plan`,
 * snapping `at` to half cells and clamping within the wall's bounds.
 */
interface WallCandidate {
  readonly room: PlanRoom;
  readonly side: Side;
  readonly at: number;
  readonly clampedWidth: number;
  readonly score: number;
}

function scoreWallSide(
  room: PlanRoom,
  side: Side,
  width: number,
  point: Point,
  currentRoomId: string | undefined,
): WallCandidate {
  const horizontal = isHorizontalSide(side);
  const len = sideLength(room, side);
  const clampedWidth = Math.min(width, Math.max(0.5, len - 0.4));
  const pad = clampedWidth / 2 + 0.2;
  const minAt = Math.min(pad, len / 2);
  const maxAt = Math.max(minAt, len - pad);

  const rawAlong = horizontal ? point[0] - room.x : point[1] - room.y;
  const snappedAt = clamp(snapHalf(rawAlong), minAt, maxAt);
  const wallX = horizontal ? room.x + snappedAt : side === "left" ? room.x : room.x + room.width;
  const wallY = horizontal ? (side === "top" ? room.y : room.y + room.height) : room.y + snappedAt;

  const dist = Math.hypot(point[0] - wallX, point[1] - wallY);
  const bias = room.id === currentRoomId ? -0.08 : 0;
  return { room, side, at: snappedAt, clampedWidth, score: dist + bias };
}

export function moveOpeningAlongWalls(
  plan: Plan,
  opening: Opening,
  point: Point,
): { readonly place: OpeningPlace; readonly room: PlanRoom } | null {
  const candidates = plan.rooms.filter(({ is_outdoors }) => !is_outdoors);
  const rooms = candidates.length > 0 ? candidates : plan.rooms;
  if (rooms.length === 0) return null;

  const width = opening.place?.width ?? 2;
  const currentRoomId = opening.place?.room;
  const sides: readonly Side[] = ["top", "right", "bottom", "left"];
  let best: WallCandidate | null = null;

  for (const room of rooms) {
    for (const side of sides) {
      const candidate = scoreWallSide(room, side, width, point, currentRoomId);
      if (!best || candidate.score < best.score) best = candidate;
    }
  }

  if (!best) return null;
  return {
    room: best.room,
    place: {
      room: best.room.id,
      side: best.side,
      at: best.at,
      width: best.clampedWidth,
    },
  };
}

/** Moves an item (light) to `point`, snapped to half cells, and reports which room it landed in. */
export function movePlanItem(
  plan: Plan,
  entity: string,
  point: Point,
): { readonly plan: Plan; readonly room: PlanRoom | undefined } {
  const x = snapHalf(point[0]);
  const y = snapHalf(point[1]);
  const nextPlan: Plan = {
    ...plan,
    items: plan.items.map((item) => (item.entity === entity ? { ...item, x, y } : item)),
  };
  return { plan: nextPlan, room: roomAt(nextPlan, [x, y]) };
}

/** Nudges an opening along its current wall by `delta` cells. */
export function nudgeOpening(plan: Plan, opening: Opening, delta: number): OpeningPlace | null {
  const place = opening.place;
  if (!place) return null;
  const room = plan.rooms.find(({ id }) => id === place.room);
  if (!room) return null;
  const len = sideLength(room, place.side);
  const pad = place.width / 2 + 0.2;
  const minAt = Math.min(pad, len / 2);
  const maxAt = Math.max(minAt, len - pad);
  return {
    ...place,
    at: clamp(snapHalf(place.at + delta), minAt, maxAt),
  };
}
