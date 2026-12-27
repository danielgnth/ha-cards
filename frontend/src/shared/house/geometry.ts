import type {
  AreaGroup,
  Plan,
  PlanHouse,
  PlanPoint,
  PlanRoom,
  RoomKind,
  Wall,
  WallKind,
  WallSide,
} from "#shared/domain";
import { onLot } from "./lot";

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type Point = readonly [x: number, y: number];
export type WallSegment = readonly [from: Point, to: Point];

export type PlanViewTarget =
  | { readonly kind: "floor"; readonly planId: string }
  | { readonly kind: "outdoors"; readonly planId: string }
  | { readonly kind: "area"; readonly planId: string; readonly areaId: string }
  | { readonly kind: "group"; readonly planId: string; readonly group: AreaGroup }
  | { readonly kind: "building"; readonly planId: string; readonly box: Box };

export const EPSILON = 1e-4;
export const WELD_TOL = 0.02;
export const GRID_STEP = 0.1;

const VIEW_MARGIN_FLOOR = 1.6;
const VIEW_MARGIN_OUTDOORS = 1.2;
const VIEW_MARGIN_AREA = 1.4;
const DEFAULT_BOUNDS: Box = { x: -1, y: -1, width: 14, height: 10 };

function groundRank(kind: RoomKind): number {
  switch (kind) {
    case "lawn":
      return 0;
    case "gravel":
      return 1;
    case "flowerbed":
      return 2;
    case "path":
      return 3;
    case "driveway":
      return 4;
    case "terrace":
      return 5;
    case "pool":
      return 6;
    case "balcony":
      return 7;
    default:
      return -1;
  }
}

export function wallThicknessOf(kind: WallKind): number {
  if (kind === "outer") return 0.3;
  if (kind === "hedge") return 0.5;
  if (kind === "inner" || kind === "half") return 0.12;
  if (kind === "railing" || kind === "fence") return 0.05;
  return 0;
}

export const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));

export const roundMm = (value: number): number => Math.round(value * 1000) / 1000;

export const snapGrid = (value: number, step = GRID_STEP): number =>
  roundMm(Math.round(value / step) * step);

export const toPlanPoint = ([x, y]: Point): PlanPoint => ({ x: roundMm(x), y: roundMm(y) });

export const dist = (a: Point, b: Point): number => Math.hypot(b[0] - a[0], b[1] - a[1]);

export const distPlan = (a: PlanPoint, b: PlanPoint): number => Math.hypot(b.x - a.x, b.y - a.y);

export const isIndoorRoom = (room: PlanRoom): boolean => room.kind === "room";

export const isOutdoorsPlan = (plan: Plan): boolean => plan.building === null;

export const wallLength = (wall: Wall): number => distPlan(wall.begin, wall.end);

/** Angle of wall `begin -> end` in radians (clockwise from +x right). */
export const wallAngleRad = (wall: Wall): number =>
  Math.atan2(wall.end.y - wall.begin.y, wall.end.x - wall.begin.x);

/** Unit tangent vector along `begin -> end`. */
export function wallDirection(wall: Wall): Point {
  const len = wallLength(wall);
  if (len < 1e-9) return [1, 0];
  return [(wall.end.x - wall.begin.x) / len, (wall.end.y - wall.begin.y) / len];
}

/** Unit normal on `side` of `wall` (seen from `begin` towards `end` in +x right, +y down). */
export function wallSideNormal(wall: Wall, side: WallSide): Point {
  const [tx, ty] = wallDirection(wall);
  return side === "left" ? [ty, -tx] : [-ty, tx];
}

/** Which side of `wall` a `point` lies on. */
export function sideOfWall(wall: Wall, point: Point): WallSide {
  const [lx, ly] = wallSideNormal(wall, "left");
  const dot = (point[0] - wall.begin.x) * lx + (point[1] - wall.begin.y) * ly;
  return dot >= 0 ? "left" : "right";
}

export const flipSide = (side: WallSide): WallSide => (side === "left" ? "right" : "left");

/** Signed area of a polygon in screen coordinates (+x right, +y down). Positive = clockwise. */
export function signedPolygonArea(outline: readonly PlanPoint[]): number {
  const n = outline.length;
  if (n < 3) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % n];
    if (!a || !b) continue;
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

/** Unsigned area of a polygon in square metres. */
export function polygonArea(outline: readonly PlanPoint[]): number {
  return Math.abs(signedPolygonArea(outline));
}

/** Axis-aligned bounding box of a polygon. */
export function polygonBounds(outline: readonly PlanPoint[]): Box | null {
  if (outline.length === 0) return null;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const pt of outline) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** Distance from point `p` to line segment `a`–`b`, plus clamped parameter `t` in `[0, 1]`. */
export function projectPointToSegment(
  p: Point,
  a: Point,
  b: Point,
): { readonly t: number; readonly point: Point; readonly distance: number } {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) {
    return { t: 0, point: a, distance: dist(p, a) };
  }
  const t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq, 0, 1);
  const point: Point = [a[0] + dx * t, a[1] + dy * t];
  return { t, point, distance: dist(p, point) };
}

/** Whether `point` lies on or within `tol` of the boundary of `outline`. */
export function pointOnPolygonEdge(
  point: Point,
  outline: readonly PlanPoint[],
  tol = EPSILON,
): boolean {
  const n = outline.length;
  for (let i = 0; i < n; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % n];
    if (!a || !b) continue;
    if (projectPointToSegment(point, [a.x, a.y], [b.x, b.y]).distance <= tol) return true;
  }
  return false;
}

/** Whether `point` lies inside (or on edge when `inclusive`) of a simple polygon. */
export function pointInPolygon(
  point: Point,
  outline: readonly PlanPoint[],
  inclusive = true,
): boolean {
  const n = outline.length;
  if (n < 3) return false;
  if (inclusive && pointOnPolygonEdge(point, outline, EPSILON)) return true;
  const [px, py] = point;
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const a = outline[i];
    const b = outline[j];
    if (!a || !b) continue;
    if (a.y > py !== b.y > py && px < ((b.x - a.x) * (py - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

/** Centroid of a simple polygon (falls back to average of vertices if degenerate). */
export function polygonCentroid(outline: readonly PlanPoint[]): Point {
  const n = outline.length;
  if (n === 0) return [0, 0];
  const area2 = signedPolygonArea(outline) * 2;
  if (Math.abs(area2) < 1e-8) {
    let sx = 0;
    let sy = 0;
    for (const pt of outline) {
      sx += pt.x;
      sy += pt.y;
    }
    return [sx / n, sy / n];
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % n];
    if (!a || !b) continue;
    const cross = a.x * b.y - b.x * a.y;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }
  return [cx / (3 * area2), cy / (3 * area2)];
}

/** Distance from point `p` to nearest edge of `outline` (positive inside, negative outside). */
function signedDistToPolygon(
  p: Point,
  outline: readonly PlanPoint[],
  holes: readonly (readonly PlanPoint[])[],
): number {
  const insideOuter = pointInPolygon(p, outline, false);
  const insideHole = holes.some((h) => pointInPolygon(p, h, true));
  const inside = insideOuter && !insideHole;
  let minD = Number.POSITIVE_INFINITY;
  for (const ring of [outline, ...holes]) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      if (!a || !b) continue;
      const d = projectPointToSegment(p, [a.x, a.y], [b.x, b.y]).distance;
      if (d < minD) minD = d;
    }
  }
  return inside ? minD : -minD;
}

/**
 * Finds an interior label point well inside a polygon (works for L-shapes, U-shapes, and polygons
 * with island holes, where a plain centroid can fall outside).
 */
export function polygonLabelPoint(
  outline: readonly PlanPoint[],
  holes: readonly (readonly PlanPoint[])[] = [],
): Point {
  const centroid = polygonCentroid(outline);
  const box = polygonBounds(outline);
  if (!box || box.width < EPSILON || box.height < EPSILON) return centroid;

  let bestPoint = centroid;
  let bestDist = signedDistToPolygon(centroid, outline, holes);

  // Sample a 7x7 grid across the bounding box, then refine around the winner.
  const stepX = box.width / 8;
  const stepY = box.height / 8;
  for (let gx = 1; gx <= 7; gx++) {
    for (let gy = 1; gy <= 7; gy++) {
      const candidate: Point = [box.x + gx * stepX, box.y + gy * stepY];
      const d = signedDistToPolygon(candidate, outline, holes);
      if (d > bestDist) {
        bestDist = d;
        bestPoint = candidate;
      }
    }
  }

  // Local refinement around the best point.
  let radius = Math.max(stepX, stepY) * 0.5;
  for (let iter = 0; iter < 3; iter++) {
    const [bx, by] = bestPoint;
    for (const [ox, oy] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ] as const) {
      const candidate: Point = [bx + ox * radius, by + oy * radius];
      const d = signedDistToPolygon(candidate, outline, holes);
      if (d > bestDist) {
        bestDist = d;
        bestPoint = candidate;
      }
    }
    radius *= 0.5;
  }

  return bestPoint;
}

/** Normalizes polygon winding to clockwise (+signed area in screen coords). */
export function ensureClockwise(outline: readonly PlanPoint[]): PlanPoint[] {
  const area = signedPolygonArea(outline);
  return area < 0 ? [...outline].reverse() : [...outline];
}

function cross2(a: PlanPoint, b: PlanPoint, c: PlanPoint): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function pointInTriangle(p: PlanPoint, a: PlanPoint, b: PlanPoint, c: PlanPoint): boolean {
  const c1 = cross2(a, b, p);
  const c2 = cross2(b, c, p);
  const c3 = cross2(c, a, p);
  return c1 >= -1e-9 && c2 >= -1e-9 && c3 >= -1e-9;
}

function findNextEar(remaining: readonly PlanPoint[]): number {
  const n = remaining.length;
  for (let i = 0; i < n; i++) {
    const prev = remaining[(i - 1 + n) % n];
    const curr = remaining[i];
    const next = remaining[(i + 1) % n];
    if (!prev || !curr || !next) continue;
    if (cross2(prev, curr, next) <= 1e-9) continue;
    if (!hasPointInsideEar(remaining, i, prev, curr, next)) return i;
  }
  return -1;
}

/** Triangulates a simple polygon (convex or concave) via ear clipping into clockwise triangles. */
function triangulate(
  outline: readonly PlanPoint[],
): readonly (readonly [PlanPoint, PlanPoint, PlanPoint])[] {
  const pts = ensureClockwise(outline);
  if (pts.length < 3) return [];
  const triangles: [PlanPoint, PlanPoint, PlanPoint][] = [];
  const remaining = [...pts];
  let guard = remaining.length * remaining.length + 10;

  while (remaining.length > 3 && guard-- > 0) {
    const idx = findNextEar(remaining);
    if (idx < 0) break;
    const n = remaining.length;
    const prev = remaining[(idx - 1 + n) % n];
    const curr = remaining[idx];
    const next = remaining[(idx + 1) % n];
    if (prev && curr && next) triangles.push([prev, curr, next]);
    remaining.splice(idx, 1);
  }

  if (remaining.length === 3 && remaining[0] && remaining[1] && remaining[2]) {
    triangles.push([remaining[0], remaining[1], remaining[2]]);
  }
  return triangles;
}

function hasPointInsideEar(
  poly: readonly PlanPoint[],
  earIndex: number,
  a: PlanPoint,
  b: PlanPoint,
  c: PlanPoint,
): boolean {
  const n = poly.length;
  const prevIdx = (earIndex - 1 + n) % n;
  const nextIdx = (earIndex + 1) % n;
  for (let j = 0; j < n; j++) {
    if (j === earIndex || j === prevIdx || j === nextIdx) continue;
    const pt = poly[j];
    if (pt && pointInTriangle(pt, a, b, c)) return true;
  }
  return false;
}

/** Clips a convex polygon `subject` against a half-plane to the right of directed edge `a -> b`. */
function clipHalfPlane(subject: readonly PlanPoint[], a: PlanPoint, b: PlanPoint): PlanPoint[] {
  if (subject.length === 0) return [];
  const out: PlanPoint[] = [];
  const n = subject.length;
  for (let i = 0; i < n; i++) {
    const curr = subject[i];
    const prev = subject[(i - 1 + n) % n];
    if (!curr || !prev) continue;
    const currIn = cross2(a, b, curr) >= -1e-9;
    const prevIn = cross2(a, b, prev) >= -1e-9;
    if (currIn) {
      if (!prevIn) out.push(intersectEdgeLine(prev, curr, a, b));
      out.push(curr);
    } else if (prevIn) {
      out.push(intersectEdgeLine(prev, curr, a, b));
    }
  }
  return out;
}

function intersectEdgeLine(p1: PlanPoint, p2: PlanPoint, a: PlanPoint, b: PlanPoint): PlanPoint {
  const d1 = cross2(a, b, p1);
  const d2 = cross2(a, b, p2);
  const denom = d1 - d2;
  if (Math.abs(denom) < 1e-12) return p1;
  const t = d1 / denom;
  return { x: p1.x + (p2.x - p1.x) * t, y: p1.y + (p2.y - p1.y) * t };
}

function triangleOverlapArea(
  t1: readonly [PlanPoint, PlanPoint, PlanPoint],
  t2: readonly [PlanPoint, PlanPoint, PlanPoint],
): number {
  let poly: PlanPoint[] = [t1[0], t1[1], t1[2]];
  poly = clipHalfPlane(poly, t2[0], t2[1]);
  poly = clipHalfPlane(poly, t2[1], t2[2]);
  poly = clipHalfPlane(poly, t2[2], t2[0]);
  return polygonArea(poly);
}

/** Exact overlap area in m² between two simple polygons (convex or concave). */
export function polygonOverlapArea(
  polyA: readonly PlanPoint[],
  polyB: readonly PlanPoint[],
): number {
  const boxA = polygonBounds(polyA);
  const boxB = polygonBounds(polyB);
  if (!boxA || !boxB) return 0;
  if (
    boxA.x + boxA.width < boxB.x - EPSILON ||
    boxB.x + boxB.width < boxA.x - EPSILON ||
    boxA.y + boxA.height < boxB.y - EPSILON ||
    boxB.y + boxB.height < boxA.y - EPSILON
  ) {
    return 0;
  }
  const trisA = triangulate(polyA);
  const trisB = triangulate(polyB);
  let total = 0;
  for (const a of trisA) {
    for (const b of trisB) {
      total += triangleOverlapArea(a, b);
    }
  }
  return total;
}

/**
 * Which room or ground on `plan` contains `point`.
 * - Indoor rooms (`kind === "room"`) beat balconies/grounds; among nested indoor rooms (islands),
 *   the smallest area wins.
 * - Among overlapping outdoor grounds, higher z-order in `GROUNDS` wins (or smaller area on tie).
 */
export function roomAt(plan: Plan, point: Point): PlanRoom | undefined {
  const rooms = plan.rooms ?? [];
  const indoorHits = rooms.filter(
    (room) =>
      isIndoorRoom(room) && (room.outline?.length ?? 0) >= 3 && pointInPolygon(point, room.outline),
  );
  if (indoorHits.length > 0) {
    return indoorHits.reduce((best, room) =>
      polygonArea(room.outline) < polygonArea(best.outline) ? room : best,
    );
  }
  const outdoorHits = rooms.filter(
    (room) =>
      !isIndoorRoom(room) &&
      room.kind !== "hole" &&
      (room.outline?.length ?? 0) >= 3 &&
      pointInPolygon(point, room.outline),
  );
  if (outdoorHits.length === 0) return undefined;
  return outdoorHits.reduce((best, room) => {
    const rankA = groundRank(room.kind);
    const rankB = groundRank(best.kind);
    if (rankA !== rankB) return rankA > rankB ? room : best;
    return polygonArea(room.outline) < polygonArea(best.outline) ? room : best;
  });
}

function expandPoint(acc: MutableBounds, x: number, y: number, pad = 0): void {
  if (x - pad < acc.minX) acc.minX = x - pad;
  if (y - pad < acc.minY) acc.minY = y - pad;
  if (x + pad > acc.maxX) acc.maxX = x + pad;
  if (y + pad > acc.maxY) acc.maxY = y + pad;
  acc.hasAny = true;
}

interface MutableBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  hasAny: boolean;
}

function emptyAcc(): MutableBounds {
  return {
    minX: Number.POSITIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
    hasAny: false,
  };
}

function expandBoxes(
  acc: MutableBounds,
  items: readonly {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly depth: number;
  }[],
): void {
  for (const item of items) {
    const r = Math.hypot(item.width, item.depth) / 2;
    expandPoint(acc, item.x, item.y, r);
  }
}

function expandPlanContent(acc: MutableBounds, plan: Plan, includeRoofs: boolean): void {
  for (const wall of plan.walls ?? []) {
    const half = wallThicknessOf(wall.kind) / 2;
    expandPoint(acc, wall.begin.x, wall.begin.y, half);
    expandPoint(acc, wall.end.x, wall.end.y, half);
  }
  expandRoomsOnly(acc, plan.rooms ?? []);
  for (const item of plan.items ?? []) {
    expandPoint(acc, item.x, item.y, 0.4);
  }
  expandBoxes(acc, plan.objects ?? []);
  if (includeRoofs) expandBoxes(acc, plan.roofs ?? []);
}

function expandRoomsOnly(acc: MutableBounds, rooms: readonly PlanRoom[]): void {
  for (const room of rooms) {
    for (const pt of room.outline ?? []) expandPoint(acc, pt.x, pt.y);
  }
}

function expandOutdoorsBuildings(acc: MutableBounds, house: PlanHouse): void {
  for (const building of house.buildings ?? []) {
    const plans = house.plans.filter((p) => p.building === building.id);
    const ground =
      plans.find((p) => p.level === 0) ??
      plans.sort((a, b) => Math.abs(a.level) - Math.abs(b.level))[0];
    if (!ground) continue;
    for (const wall of ground.walls ?? []) {
      if (wall.kind === "outer" || wall.kind === "inner") {
        expandPoint(acc, wall.begin.x, wall.begin.y, 0.2);
        expandPoint(acc, wall.end.x, wall.end.y, 0.2);
      }
    }
    expandRoomsOnly(
      acc,
      (ground.rooms ?? []).filter((r) => isIndoorRoom(r)),
    );
  }
}

/** Computes the viewBox bounds (in metres) for a floor, outdoors, area, or group view. */
export function viewBounds(
  plan: Plan,
  target: PlanViewTarget,
  house?: PlanHouse,
  includeRoofs = false,
): Box {
  if (target.kind === "building") return target.box;
  const acc = emptyAcc();
  let margin = VIEW_MARGIN_FLOOR;

  if (target.kind === "area") {
    margin = VIEW_MARGIN_AREA;
    expandRoomsOnly(
      acc,
      (plan.rooms ?? []).filter(({ area }) => area === target.areaId),
    );
  } else if (target.kind === "group") {
    margin = VIEW_MARGIN_AREA;
    const set = new Set(target.group.areas);
    expandRoomsOnly(
      acc,
      (plan.rooms ?? []).filter(({ area }) => area !== null && set.has(area)),
    );
  } else if (target.kind === "outdoors" || isOutdoorsPlan(plan)) {
    margin = VIEW_MARGIN_OUTDOORS;
    expandPlanContent(acc, plan, includeRoofs);
    if (house) expandOutdoorsBuildings(acc, onLot(house));
  } else {
    expandPlanContent(acc, plan, includeRoofs);
  }

  if (!acc.hasAny) return DEFAULT_BOUNDS;
  const x = acc.minX - margin;
  const y = acc.minY - margin;
  const width = Math.max(4, acc.maxX - acc.minX + margin * 2);
  const height = Math.max(3, acc.maxY - acc.minY + margin * 2);
  return { x, y, width, height };
}

/** Converts a polygon outline into an SVG `points` string. */
export function outlinePointsAttr(outline: readonly PlanPoint[]): string {
  return outline.map((pt) => `${pt.x},${pt.y}`).join(" ");
}
