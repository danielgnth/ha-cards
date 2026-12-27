import type { House, Opening, Plan, PlanPoint, Wall, WallKind, WallSide } from "#shared/domain";
import { syncRooms } from "./faces";
import {
  clamp,
  dist,
  distPlan,
  EPSILON,
  flipSide,
  type Point,
  polygonBounds,
  projectPointToSegment,
  roundMm,
  snapGrid,
  toPlanPoint,
  WELD_TOL,
  wallDirection,
  wallLength,
} from "./geometry";
import { turner } from "./lot";

export interface SnapGuide {
  readonly kind: "h" | "v";
  readonly value: number;
  readonly from: Point;
  readonly to: Point;
}

export interface WallSnapResult {
  readonly point: PlanPoint;
  readonly snappedTo: "endpoint" | "wall" | "angle" | "guide" | "grid" | "free";
  readonly guides: readonly SnapGuide[];
}

export interface WallSnapOptions {
  readonly anchor?: PlanPoint;
  readonly free?: boolean;
  readonly referenceWalls?: readonly Wall[];
  readonly excludeWallIds?: ReadonlySet<string>;
  readonly snapRadius?: number;
}

function collectEndpoints(
  plan: Plan,
  referenceWalls: readonly Wall[],
  excludeWallIds?: ReadonlySet<string>,
): PlanPoint[] {
  const pts: PlanPoint[] = [];
  for (const wall of plan.walls ?? []) {
    if (excludeWallIds?.has(wall.id)) continue;
    pts.push(wall.begin, wall.end);
  }
  for (const wall of referenceWalls) {
    pts.push(wall.begin, wall.end);
  }
  return pts;
}

/** What a coordinate snaps to: a corner that is near, or the grid. */
function snapCoordinate(
  raw: number,
  corners: readonly number[],
  radius: number,
): { readonly value: number; readonly isGuide: boolean } {
  const [nearest] = [...corners].sort((a, b) => Math.abs(a - raw) - Math.abs(b - raw));
  if (nearest !== undefined && Math.abs(nearest - raw) < radius)
    return { value: nearest, isGuide: true };
  return { value: snapGrid(raw), isGuide: false };
}

function snapAlignmentGuides(
  raw: Point,
  endpoints: readonly PlanPoint[],
  radius: number,
): { readonly x: number; readonly y: number; readonly guides: SnapGuide[] } {
  let x = raw[0];
  let y = raw[1];
  let bestDx = radius;
  let bestDy = radius;
  let matchX: PlanPoint | undefined;
  let matchY: PlanPoint | undefined;

  for (const pt of endpoints) {
    const dx = Math.abs(raw[0] - pt.x);
    if (dx < bestDx) {
      bestDx = dx;
      matchX = pt;
    }
    const dy = Math.abs(raw[1] - pt.y);
    if (dy < bestDy) {
      bestDy = dy;
      matchY = pt;
    }
  }

  const guides: SnapGuide[] = [];
  if (matchX) {
    x = matchX.x;
    guides.push({ kind: "v", value: matchX.x, from: [matchX.x, matchX.y], to: [x, y] });
  }
  if (matchY) {
    y = matchY.y;
    guides.push({ kind: "h", value: matchY.y, from: [matchY.x, matchY.y], to: [x, y] });
  }
  return { x, y, guides };
}

function findNearestEndpoint(
  raw: Point,
  endpoints: readonly PlanPoint[],
  radius: number,
): PlanPoint | undefined {
  let bestEnd: PlanPoint | undefined;
  let bestDist = radius;
  for (const pt of endpoints) {
    const d = dist(raw, [pt.x, pt.y]);
    if (d < bestDist) {
      bestDist = d;
      bestEnd = pt;
    }
  }
  return bestEnd;
}

function findNearestWallPoint(
  raw: Point,
  walls: readonly Wall[],
  radius: number,
): { readonly wall: Wall; readonly point: Point } | undefined {
  let bestProj: { readonly wall: Wall; readonly point: Point } | undefined;
  let bestDist = radius;
  for (const wall of walls) {
    const proj = projectPointToSegment(raw, [wall.begin.x, wall.begin.y], [wall.end.x, wall.end.y]);
    if (proj.distance < bestDist) {
      bestDist = proj.distance;
      bestProj = { wall, point: proj.point };
    }
  }
  return bestProj;
}

/** Straight on from another point: along the grid, or halfway between its directions. */
function snapFromAnchor(
  anchor: PlanPoint,
  raw: Point,
  endpoints: readonly PlanPoint[],
  radius: number,
): WallSnapResult {
  const dx = raw[0] - anchor.x;
  const dy = raw[1] - anchor.y;
  const [wide, high] = [Math.abs(dx), Math.abs(dy)];
  // More than half way to the diagonal.
  if (Math.min(wide, high) > Math.max(wide, high) * Math.tan(Math.PI / 8)) {
    const reach = snapGrid((wide + high) / 2);
    const point = { x: anchor.x + Math.sign(dx) * reach, y: anchor.y + Math.sign(dy) * reach };
    return { point: toPlanPoint([point.x, point.y]), snappedTo: "angle", guides: [] };
  }
  const isWide = wide >= high;
  const { value, isGuide } = isWide
    ? snapCoordinate(
        raw[0],
        endpoints.map(({ x }) => x),
        radius * 0.75,
      )
    : snapCoordinate(
        raw[1],
        endpoints.map(({ y }) => y),
        radius * 0.75,
      );
  const point = isWide ? { x: roundMm(value), y: anchor.y } : { x: anchor.x, y: roundMm(value) };
  const corner = isGuide && endpoints.find((p) => (isWide ? p.x : p.y) === value);
  return {
    point,
    snappedTo: "angle",
    guides: corner
      ? [
          {
            kind: isWide ? "v" : "h",
            value,
            from: [corner.x, corner.y],
            to: [point.x, point.y],
          },
        ]
      : [],
  };
}

/**
 * Snaps a pointer position when drawing or moving walls:
 * existing corners first, then walls, then straight on from the anchor, then corners in line and the
 * grid. The result is never anywhere in between, unless `free` is set.
 */
export function snapWallPoint(
  plan: Plan,
  raw: Point,
  options: WallSnapOptions = {},
): WallSnapResult {
  if (options.free) {
    return { point: toPlanPoint(raw), snappedTo: "free", guides: [] };
  }
  const radius = options.snapRadius ?? 0.25;
  const refWalls = options.referenceWalls ?? [];
  const endpoints = collectEndpoints(plan, refWalls, options.excludeWallIds);

  const endHit = findNearestEndpoint(raw, endpoints, radius);
  if (endHit) {
    return {
      point: { x: roundMm(endHit.x), y: roundMm(endHit.y) },
      snappedTo: "endpoint",
      guides: [],
    };
  }

  const candidateWalls = [
    ...(plan.walls ?? []).filter((w) => !options.excludeWallIds?.has(w.id)),
    ...refWalls,
  ];
  const wallHit = findNearestWallPoint(raw, candidateWalls, radius * 0.85);
  if (wallHit) {
    const point = snapAlongWall(wallHit.wall, wallHit.point, options.anchor, endpoints, radius);
    return { point: toPlanPoint(point), snappedTo: "wall", guides: [] };
  }

  if (options.anchor) return snapFromAnchor(options.anchor, raw, endpoints, radius);

  const aligned = snapAlignmentGuides(raw, endpoints, radius * 0.8);
  const gx = aligned.guides.some((g) => g.kind === "v") ? aligned.x : snapGrid(raw[0]);
  const gy = aligned.guides.some((g) => g.kind === "h") ? aligned.y : snapGrid(raw[1]);
  return {
    point: { x: roundMm(gx), y: roundMm(gy) },
    snappedTo: aligned.guides.length > 0 ? "guide" : "grid",
    guides: aligned.guides,
  };
}

/** On a wall, but so that what comes from the anchor is straight, or at least on the grid. */
function snapAlongWall(
  { begin, end }: Wall,
  hit: Point,
  anchor: PlanPoint | undefined,
  endpoints: readonly PlanPoint[],
  radius: number,
): Point {
  const isWide = Math.abs(end.x - begin.x) >= Math.abs(end.y - begin.y);
  const others = anchor ? [anchor, ...endpoints] : endpoints;
  const along = isWide
    ? snapCoordinate(
        hit[0],
        others.map(({ x }) => x),
        radius * 0.75,
      ).value
    : snapCoordinate(
        hit[1],
        others.map(({ y }) => y),
        radius * 0.75,
      ).value;
  const [from, to] = isWide ? [begin.x, end.x] : [begin.y, end.y];
  const share = clamp((along - from) / (to - from || 1), 0, 1);
  return [begin.x + (end.x - begin.x) * share, begin.y + (end.y - begin.y) * share];
}

function segmentCrossParam(
  a1: PlanPoint,
  a2: PlanPoint,
  b1: PlanPoint,
  b2: PlanPoint,
): { t: number; u: number; point: PlanPoint } | null {
  const dx1 = a2.x - a1.x;
  const dy1 = a2.y - a1.y;
  const dx2 = b2.x - b1.x;
  const dy2 = b2.y - b1.y;
  const denom = dx1 * dy2 - dy1 * dx2;
  if (Math.abs(denom) < 1e-9) return null;
  const px = b1.x - a1.x;
  const py = b1.y - a1.y;
  const t = (px * dy2 - py * dx2) / denom;
  const u = (px * dy1 - py * dx1) / denom;
  if (t < 1e-3 || t > 1 - 1e-3 || u < 1e-3 || u > 1 - 1e-3) return null;
  return {
    t,
    u,
    point: { x: roundMm(a1.x + dx1 * t), y: roundMm(a1.y + dy1 * t) },
  };
}

function splitWallAtPoint(
  wall: Wall,
  pt: PlanPoint,
  nextId: () => string,
  openings: readonly Opening[],
): { readonly walls: readonly Wall[]; readonly openings: readonly Opening[] } {
  const len = wallLength(wall);
  const proj = projectPointToSegment(
    [pt.x, pt.y],
    [wall.begin.x, wall.begin.y],
    [wall.end.x, wall.end.y],
  );
  const splitAt = proj.t * len;
  if (splitAt <= WELD_TOL || len - splitAt <= WELD_TOL) {
    return { walls: [wall], openings };
  }
  const mid: PlanPoint = { x: roundMm(proj.point[0]), y: roundMm(proj.point[1]) };
  const w1: Wall = { ...wall, end: mid };
  const w2: Wall = { ...wall, id: nextId(), begin: mid };

  const nextOpenings = openings.map((opening) => {
    const place = opening.place;
    if (!place || place.wall !== wall.id) return opening;
    if (place.at <= splitAt) {
      const width = Math.min(place.width, Math.max(0.3, splitAt));
      const at = clamp(place.at, width / 2, Math.max(width / 2, splitAt - width / 2));
      return {
        ...opening,
        place: { ...place, wall: w1.id, at: roundMm(at), width: roundMm(width) },
      };
    }
    const len2 = len - splitAt;
    const width = Math.min(place.width, Math.max(0.3, len2));
    const at = clamp(place.at - splitAt, width / 2, Math.max(width / 2, len2 - width / 2));
    return { ...opening, place: { ...place, wall: w2.id, at: roundMm(at), width: roundMm(width) } };
  });

  return { walls: [w1, w2], openings: nextOpenings };
}

function splitPiecesAtPoint(
  pieces: readonly Wall[],
  pt: PlanPoint,
  nextId: () => string,
  openings: readonly Opening[],
): { readonly walls: readonly Wall[]; readonly openings: readonly Opening[] } {
  let currentOpenings = openings;
  const nextPieces: Wall[] = [];
  for (const piece of pieces) {
    const proj = projectPointToSegment(
      [pt.x, pt.y],
      [piece.begin.x, piece.begin.y],
      [piece.end.x, piece.end.y],
    );
    if (proj.distance <= WELD_TOL && proj.t > 1e-3 && proj.t < 1 - 1e-3) {
      const res = splitWallAtPoint(piece, pt, nextId, currentOpenings);
      currentOpenings = res.openings;
      nextPieces.push(...res.walls);
    } else {
      nextPieces.push(piece);
    }
  }
  return { walls: nextPieces, openings: currentOpenings };
}

function splitExistingAgainstNew(
  existing: Wall,
  newWall: Wall,
  nextId: () => string,
  openings: readonly Opening[],
  newWallSplits: PlanPoint[],
): { readonly walls: readonly Wall[]; readonly openings: readonly Opening[] } {
  let res = splitPiecesAtPoint([existing], newWall.begin, nextId, openings);
  res = splitPiecesAtPoint(res.walls, newWall.end, nextId, res.openings);

  let currentOpenings = res.openings;
  const afterCross: Wall[] = [];
  for (const piece of res.walls) {
    const cross = segmentCrossParam(newWall.begin, newWall.end, piece.begin, piece.end);
    if (cross) {
      newWallSplits.push(cross.point);
      const splitRes = splitWallAtPoint(piece, cross.point, nextId, currentOpenings);
      currentOpenings = splitRes.openings;
      afterCross.push(...splitRes.walls);
    } else {
      afterCross.push(piece);
    }
  }

  for (const pt of [existing.begin, existing.end]) {
    const proj = projectPointToSegment(
      [pt.x, pt.y],
      [newWall.begin.x, newWall.begin.y],
      [newWall.end.x, newWall.end.y],
    );
    if (proj.distance <= WELD_TOL && proj.t > 1e-3 && proj.t < 1 - 1e-3) {
      newWallSplits.push({ x: roundMm(proj.point[0]), y: roundMm(proj.point[1]) });
    }
  }
  return { walls: afterCross, openings: currentOpenings };
}

function sameWallEndpoints(a: Wall, b: Wall): boolean {
  return (
    (distPlan(a.begin, b.begin) <= WELD_TOL && distPlan(a.end, b.end) <= WELD_TOL) ||
    (distPlan(a.begin, b.end) <= WELD_TOL && distPlan(a.end, b.begin) <= WELD_TOL)
  );
}

/**
 * Inserts a new wall into `plan`, automatically splitting existing walls at T-junctions and
 * crossings (and splitting the new wall where existing wall endpoints touch it), then runs `syncRooms`.
 */
export function insertWallWithSplits(
  plan: Plan,
  openings: readonly Opening[],
  newWall: Wall,
  nextId: () => string,
): {
  readonly plan: Plan;
  readonly openings: readonly Opening[];
  readonly addedIds: readonly string[];
} {
  if (wallLength(newWall) < 0.08) return { plan, openings, addedIds: [] };

  let currentOpenings = openings;
  const newWallSplits: PlanPoint[] = [];
  const updatedExisting: Wall[] = [];

  for (const existing of plan.walls ?? []) {
    const res = splitExistingAgainstNew(existing, newWall, nextId, currentOpenings, newWallSplits);
    currentOpenings = res.openings;
    updatedExisting.push(...res.walls);
  }

  let newPieces: readonly Wall[] = [newWall];
  for (const pt of newWallSplits) {
    const res = splitPiecesAtPoint(newPieces, pt, nextId, currentOpenings);
    currentOpenings = res.openings;
    newPieces = res.walls;
  }

  const filteredNew = newPieces.filter(
    (nw) => wallLength(nw) >= 0.05 && !updatedExisting.some((ex) => sameWallEndpoints(ex, nw)),
  );

  const nextPlan = syncRooms({ ...plan, walls: [...updatedExisting, ...filteredNew] });
  return {
    plan: nextPlan,
    openings: currentOpenings,
    addedIds: filteredNew.map((w) => w.id),
  };
}

function findMergeablePair(
  walls: readonly Wall[],
  openings: readonly Opening[],
): {
  readonly removeIds: readonly [string, string];
  readonly wall: Wall;
  readonly openings: readonly Opening[];
} | null {
  for (const w1 of walls) {
    for (const junction of [w1.begin, w1.end]) {
      const incident = walls.filter(
        (w) => distPlan(w.begin, junction) <= WELD_TOL || distPlan(w.end, junction) <= WELD_TOL,
      );
      if (incident.length !== 2) continue;
      const other = incident.find((w) => w.id !== w1.id);
      if (!other || other.kind !== w1.kind || other.height !== w1.height) continue;
      const merged = tryMergeTwoWalls(w1, other, junction, openings);
      if (merged) return { removeIds: [w1.id, other.id], ...merged };
    }
  }
  return null;
}

/** Merges collinear same-kind walls meeting at a degree-2 junction (e.g. after deleting a T-wall). */
export function mergeCollinearWalls(
  plan: Plan,
  openings: readonly Opening[],
): { readonly plan: Plan; readonly openings: readonly Opening[] } {
  let walls = [...(plan.walls ?? [])];
  let currentOpenings = openings;
  let pair = findMergeablePair(walls, currentOpenings);
  while (pair) {
    const [id1, id2] = pair.removeIds;
    walls = walls.filter((w) => w.id !== id1 && w.id !== id2);
    walls.push(pair.wall);
    currentOpenings = pair.openings;
    pair = findMergeablePair(walls, currentOpenings);
  }
  return { plan: { ...plan, walls }, openings: currentOpenings };
}

function remapMergedOpening(
  opening: Opening,
  mergedId: string,
  w1Id: string,
  w2Id: string,
  len1: number,
  len2: number,
  w1Reversed: boolean,
  w2Reversed: boolean,
): Opening {
  const place = opening.place;
  if (!place) return opening;
  if (place.wall === w1Id) {
    const at = w1Reversed ? len1 - place.at : place.at;
    const side: WallSide = w1Reversed ? flipSide(place.side) : place.side;
    return { ...opening, place: { ...place, wall: mergedId, at: roundMm(at), side } };
  }
  if (place.wall === w2Id) {
    const at = len1 + (w2Reversed ? len2 - place.at : place.at);
    const side: WallSide = w2Reversed ? flipSide(place.side) : place.side;
    return { ...opening, place: { ...place, wall: mergedId, at: roundMm(at), side } };
  }
  return opening;
}

function tryMergeTwoWalls(
  w1: Wall,
  w2: Wall,
  junction: PlanPoint,
  openings: readonly Opening[],
): { readonly wall: Wall; readonly openings: readonly Opening[] } | null {
  const a = distPlan(w1.begin, junction) <= WELD_TOL ? w1.end : w1.begin;
  const c = distPlan(w2.begin, junction) <= WELD_TOL ? w2.end : w2.begin;
  const v1x = junction.x - a.x;
  const v1y = junction.y - a.y;
  const v2x = c.x - junction.x;
  const v2y = c.y - junction.y;
  const len1 = Math.hypot(v1x, v1y);
  const len2 = Math.hypot(v2x, v2y);
  if (len1 < 1e-4 || len2 < 1e-4) return null;
  const cross = Math.abs((v1x * v2y - v1y * v2x) / (len1 * len2));
  const dot = (v1x * v2x + v1y * v2y) / (len1 * len2);
  if (cross > 1e-3 || dot < 0.999) return null;

  const mergedWall: Wall = { ...w1, begin: a, end: c };
  const w1Rev = distPlan(w1.begin, junction) <= WELD_TOL;
  const w2Rev = distPlan(w2.end, junction) <= WELD_TOL;
  const nextOpenings = openings.map((o) =>
    remapMergedOpening(o, mergedWall.id, w1.id, w2.id, len1, len2, w1Rev, w2Rev),
  );
  return { wall: mergedWall, openings: nextOpenings };
}

function clampOpeningsToWalls(
  walls: readonly Wall[],
  openings: readonly Opening[],
): readonly Opening[] {
  const byId = new Map(walls.map((w) => [w.id, w]));
  return openings.map((opening) => {
    const place = opening.place;
    if (!place) return opening;
    const wall = byId.get(place.wall);
    if (!wall) return opening;
    const len = wallLength(wall);
    if (len < 0.3) return opening;
    const width = Math.min(place.width, len);
    const at = clamp(place.at, width / 2, Math.max(width / 2, len - width / 2));
    if (Math.abs(at - place.at) < EPSILON && Math.abs(width - place.width) < EPSILON) {
      return opening;
    }
    return { ...opening, place: { ...place, at: roundMm(at), width: roundMm(width) } };
  });
}

interface Shift {
  readonly dx: number;
  readonly dy: number;
}
const isAt = (a: PlanPoint, b: PlanPoint): boolean => distPlan(a, b) <= WELD_TOL;
const isLevel = ({ begin, end }: Wall): boolean => Math.abs(begin.y - end.y) < WELD_TOL;
const isUpright = ({ begin, end }: Wall): boolean => Math.abs(begin.x - end.x) < WELD_TOL;

/** This wall and all that go straight on from it, as a wall is divided wherever others meet it. */
function straightOn(walls: readonly Wall[], wall: Wall): Wall[] {
  const [ux, uy] = wallDirection(wall);
  const line = [wall];
  for (const known of line) {
    for (const other of walls) {
      if (line.includes(other)) continue;
      const [vx, vy] = wallDirection(other);
      if (Math.abs(ux * vy - uy * vx) > 0.01) continue;
      const corners = [known.begin, known.end];
      if (corners.some((c) => isAt(c, other.begin) || isAt(c, other.end))) line.push(other);
    }
  }
  return line;
}

const cornersOf = (walls: readonly Wall[]): PlanPoint[] => walls.flatMap((w) => [w.begin, w.end]);

/** Moves corners, and whatever is fixed to them. Nothing if a wall would fold over. */
function shiftCorners(
  plan: Plan,
  openings: readonly Opening[],
  shiftOf: (corner: PlanPoint) => Shift,
): { readonly plan: Plan; readonly openings: readonly Opening[] } | undefined {
  const moved = (corner: PlanPoint): PlanPoint => {
    const { dx, dy } = shiftOf(corner);
    return dx || dy ? { x: roundMm(corner.x + dx), y: roundMm(corner.y + dy) } : corner;
  };
  const walls: Wall[] = [];
  for (const wall of plan.walls) {
    const next = { ...wall, begin: moved(wall.begin), end: moved(wall.end) };
    if (next.begin === wall.begin && next.end === wall.end) {
      walls.push(wall);
      continue;
    }
    const [ux, uy] = wallDirection(wall);
    const [vx, vy] = wallDirection(next);
    if (wallLength(next) < 0.1 || ux * vx + uy * vy <= 0) return undefined;
    walls.push(next);
  }
  const rooms = plan.rooms.map((room) =>
    // Moved along, a room is found again however much smaller it gets.
    room.kind === "room"
      ? { ...room, outline: room.outline.map(moved) }
      : followWall(room, plan.walls, walls),
  );
  const next = syncRooms({ ...plan, walls, rooms });
  const placed = stayInPlace(openings, plan.walls, walls);
  return { plan: next, openings: clampOpeningsToWalls(next.walls, placed) };
}

/** A window is measured from where its wall begins, but does not move if only that does. */
function stayInPlace(
  openings: readonly Opening[],
  before: readonly Wall[],
  after: readonly Wall[],
): Opening[] {
  const along = new Map<string, number>();
  before.forEach((old, i) => {
    const next = after[i];
    if (!next || next === old) return;
    const [ux, uy] = wallDirection(old);
    along.set(old.id, (next.begin.x - old.begin.x) * ux + (next.begin.y - old.begin.y) * uy);
  });
  return openings.map((opening) => {
    const { place } = opening;
    const by = place && along.get(place.wall);
    return place && by ? { ...opening, place: { ...place, at: roundMm(place.at - by) } } : opening;
  });
}

/** A balcony stays at its wall, which can consist of several pieces. */
function followWall(
  room: Plan["rooms"][number],
  before: readonly Wall[],
  after: readonly Wall[],
): Plan["rooms"][number] {
  if (room.kind !== "balcony") return room;
  const moved = before.flatMap((old, i) => {
    const next = after[i];
    return next && next !== old ? [{ old, next }] : [];
  });
  const isOn = ({ x, y }: PlanPoint, { begin, end }: Wall): boolean =>
    projectPointToSegment([x, y], [begin.x, begin.y], [end.x, end.y]).distance < 0.03;
  for (const { old, next } of moved) {
    const [ux, uy] = wallDirection(old);
    const across = (next.begin.x - old.begin.x) * -uy + (next.begin.y - old.begin.y) * ux;
    // Only across the wall, as it may just have become longer.
    if (Math.abs(across) < EPSILON) continue;
    const line = moved
      .map((piece) => piece.old)
      .filter((piece) => {
        const [vx, vy] = wallDirection(piece);
        const away = (piece.begin.x - old.begin.x) * -uy + (piece.begin.y - old.begin.y) * ux;
        return Math.abs(ux * vy - uy * vx) < 0.01 && Math.abs(away) < 0.03;
      });
    if (room.outline.filter((corner) => line.some((piece) => isOn(corner, piece))).length < 2)
      continue;
    return {
      ...room,
      outline: room.outline.map(({ x, y }) => ({
        x: roundMm(x - uy * across),
        y: roundMm(y + ux * across),
      })),
    };
  }
  return room;
}

export interface WallMove {
  /** Without snapping, and without keeping the walls next to it straight. */
  readonly free?: boolean;
  /** Of the floor below, to snap to. */
  readonly referenceWalls?: readonly Wall[];
  readonly snapRadius?: number;
}

/**
 * Moves a wall. One that is connected only moves sideways, together with all that go straight on from
 * it, so that no corner gets crooked.
 */
export function moveWallConnected(
  plan: Plan,
  openings: readonly Opening[],
  wallId: string,
  dx: number,
  dy: number,
  { free = false, referenceWalls = [], snapRadius = 0.2 }: WallMove = {},
): { readonly plan: Plan; readonly openings: readonly Opening[] } {
  const same = { plan, openings };
  const wall = plan.walls.find((w) => w.id === wallId);
  if (!wall || (Math.abs(dx) < EPSILON && Math.abs(dy) < EPSILON)) return same;
  const line = free ? [wall] : straightOn(plan.walls, wall);
  const corners = cornersOf(line);
  const others = plan.walls.filter((w) => !line.includes(w));
  const isOwn = (corner: PlanPoint) => corners.some((own) => isAt(own, corner));
  // It must not snap back to where it comes from.
  const near = cornersOf([...others, ...referenceWalls]).filter((c) => !isOwn(c));
  const isTied = cornersOf(others).some((c) => corners.some((own) => isAt(own, c)));
  const shift = free ? { dx, dy } : straightShift(wall, { dx, dy }, isTied, near, snapRadius);
  return (
    shiftCorners(plan, openings, (corner) =>
      corners.some((own) => isAt(own, corner)) ? shift : { dx: 0, dy: 0 },
    ) ?? same
  );
}

function straightShift(
  wall: Wall,
  { dx, dy }: Shift,
  isTied: boolean,
  near: readonly PlanPoint[],
  radius: number,
): Shift {
  const { begin } = wall;
  const toX = () =>
    snapCoordinate(
      begin.x + dx,
      near.map(({ x }) => x),
      radius,
    ).value - begin.x;
  const toY = () =>
    snapCoordinate(
      begin.y + dy,
      near.map(({ y }) => y),
      radius,
    ).value - begin.y;
  if (!isTied) return { dx: toX(), dy: toY() };
  if (isLevel(wall)) return { dx: 0, dy: toY() };
  if (isUpright(wall)) return { dx: toX(), dy: 0 };
  const [ux, uy] = wallDirection(wall);
  const across = snapGrid(dx * -uy + dy * ux);
  return { dx: -uy * across, dy: ux * across };
}

/**
 * Moves a corner. The walls that meet there stay straight and move with it, as if one resized the
 * room. A loose end only turns and stretches its own wall.
 */
export function moveWallEndpointConnected(
  plan: Plan,
  openings: readonly Opening[],
  wallId: string,
  endpoint: "begin" | "end",
  to: PlanPoint,
  free = false,
): { readonly plan: Plan; readonly openings: readonly Opening[] } {
  const same = { plan, openings };
  const wall = plan.walls.find((w) => w.id === wallId);
  if (!wall) return same;
  const corner = wall[endpoint];
  const [dx, dy] = [to.x - corner.x, to.y - corner.y];
  const here = plan.walls.filter((w) => isAt(w.begin, corner) || isAt(w.end, corner));
  const lines = (isStraight: (wall: Wall) => boolean): PlanPoint[] =>
    free || here.length < 2
      ? []
      : cornersOf(here.filter(isStraight).flatMap((w) => straightOn(plan.walls, w)));
  const [upright, level] = [lines(isUpright), lines(isLevel)];
  const isIn = (corners: readonly PlanPoint[], c: PlanPoint) =>
    isAt(corner, c) || corners.some((own) => isAt(own, c));
  return (
    shiftCorners(plan, openings, (c) => ({
      dx: isIn(upright, c) ? dx : 0,
      dy: isIn(level, c) ? dy : 0,
    })) ?? same
  );
}

/** The walls that move along with a corner, which it must not snap to. */
export function wallsAtCorner(plan: Plan, corner: PlanPoint): ReadonlySet<string> {
  const here = plan.walls.filter((w) => isAt(w.begin, corner) || isAt(w.end, corner));
  if (here.length < 2) return new Set(here.map(({ id }) => id));
  return new Set(here.flatMap((w) => straightOn(plan.walls, w)).map(({ id }) => id));
}

/** Divides walls where others have been moved to, so that they are connected from now on. */
export function connectWalls(
  plan: Plan,
  openings: readonly Opening[],
  nextId: () => string,
): { readonly plan: Plan; readonly openings: readonly Opening[] } {
  let result: Wall[] = [];
  let current = openings;
  for (const wall of plan.walls) {
    let pieces: readonly Wall[] = [wall];
    for (const corner of cornersOf(plan.walls)) {
      if (isAt(corner, wall.begin) || isAt(corner, wall.end)) continue;
      const split = splitPiecesAtPoint(pieces, corner, nextId, current);
      pieces = split.walls;
      current = split.openings;
    }
    result.push(...pieces);
  }
  result = result.filter((w, i) => !result.slice(0, i).some((o) => sameWallEndpoints(o, w)));
  if (result.length === plan.walls.length) return { plan, openings };
  return { plan: syncRooms({ ...plan, walls: result }), openings: current };
}

/** Sets a wall's exact length by moving its `end` point (and any connected endpoints) along its axis. */
export function setWallLength(
  plan: Plan,
  openings: readonly Opening[],
  wallId: string,
  length: number,
): { readonly plan: Plan; readonly openings: readonly Opening[] } {
  const wall = (plan.walls ?? []).find((w) => w.id === wallId);
  if (!wall || !Number.isFinite(length) || length < 0.1) return { plan, openings };
  const [tx, ty] = wallDirection(wall);
  const newEnd: PlanPoint = {
    x: roundMm(wall.begin.x + tx * length),
    y: roundMm(wall.begin.y + ty * length),
  };
  return moveWallEndpointConnected(plan, openings, wallId, "end", newEnd);
}

/** Creates 4 connected walls forming an axis-aligned rectangle from `a` to `b`. */
export function buildRectangleWalls(
  a: PlanPoint,
  b: PlanPoint,
  kind: WallKind,
  nextId: () => string,
): readonly Wall[] {
  const x0 = roundMm(Math.min(a.x, b.x));
  const y0 = roundMm(Math.min(a.y, b.y));
  const x1 = roundMm(Math.max(a.x, b.x));
  const y1 = roundMm(Math.max(a.y, b.y));
  if (x1 - x0 < 0.2 || y1 - y0 < 0.2) return [];
  const tl: PlanPoint = { x: x0, y: y0 };
  const tr: PlanPoint = { x: x1, y: y0 };
  const br: PlanPoint = { x: x1, y: y1 };
  const bl: PlanPoint = { x: x0, y: y1 };
  return [
    { id: nextId(), kind, begin: tl, end: tr },
    { id: nextId(), kind, begin: tr, end: br },
    { id: nextId(), kind, begin: br, end: bl },
    { id: nextId(), kind, begin: bl, end: tl },
  ];
}

/** Moves every plan belonging to `buildingId` by `(dx, dy)` metres in lockstep. */
export function moveBuildingPlans(house: House, buildingId: string, dx: number, dy: number): House {
  if (Math.abs(dx) < EPSILON && Math.abs(dy) < EPSILON) return house;
  const shift = (pt: PlanPoint): PlanPoint => ({ x: roundMm(pt.x + dx), y: roundMm(pt.y + dy) });
  return {
    ...house,
    buildings: house.buildings.map((b) => {
      if (b.id !== buildingId) return b;
      const { roof, pivot } = b;
      return {
        ...b,
        ...(pivot && { pivot: shift(pivot) }),
        ...(roof?.parts && {
          roof: { ...roof, parts: roof.parts.map((part) => ({ ...part, ...shift(part) })) },
        }),
      };
    }),
    plans: house.plans.map((plan) => {
      if (plan.building !== buildingId) return plan;
      const { picture } = plan;
      return {
        ...plan,
        ...(picture && { picture: { ...picture, ...shift(picture) } }),
        walls: (plan.walls ?? []).map((w) => ({ ...w, begin: shift(w.begin), end: shift(w.end) })),
        rooms: (plan.rooms ?? []).map((r) => ({ ...r, outline: r.outline.map(shift) })),
        items: (plan.items ?? []).map((i) => ({
          ...i,
          x: roundMm(i.x + dx),
          y: roundMm(i.y + dy),
        })),
        objects: (plan.objects ?? []).map((o) => ({
          ...o,
          x: roundMm(o.x + dx),
          y: roundMm(o.y + dy),
        })),
        roofs: (plan.roofs ?? []).map((r) => ({
          ...r,
          x: roundMm(r.x + dx),
          y: roundMm(r.y + dy),
        })),
      };
    }),
  };
}

/** Where the middle of a building is, on its own plans. */
function middleOf(house: House, building: string): PlanPoint | undefined {
  const plans = house.plans.filter((p) => p.building === building);
  const walls = plans.flatMap((p) => p.walls.flatMap((w) => [w.begin, w.end]));
  // Before there are any walls, whatever else has been placed.
  const others = plans.flatMap((p) => [
    ...p.rooms.flatMap(({ outline }) => outline),
    ...[...p.items, ...p.objects, ...p.roofs].map(({ x, y }) => ({ x, y })),
  ]);
  const bounds = polygonBounds(walls.length > 0 ? walls : others);
  return bounds ? { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 } : undefined;
}

/** Where the middle of a building is on the plot. */
export function buildingCenter(house: House, id: string): PlanPoint | undefined {
  const building = house.buildings.find((b) => b.id === id);
  const middle = middleOf(house, id);
  if (!middle || !building?.angle || !building.pivot) return middle;
  return turner(building.angle, building.pivot)(middle);
}

/** Turns a building around its middle, whatever has been drawn since it was turned the last time. */
export function turnBuilding(house: House, id: string, degrees: number): House {
  const middle = middleOf(house, id);
  const center = buildingCenter(house, id);
  if (!middle || !center) return house;
  const angle = ((Math.round(degrees) % 360) + 360) % 360;
  const moved = moveBuildingPlans(house, id, center.x - middle.x, center.y - middle.y);
  const pivot = { x: roundMm(center.x), y: roundMm(center.y) };
  return {
    ...moved,
    buildings: moved.buildings.map((b) => {
      if (b.id !== id) return b;
      const { angle: _angle, pivot: _pivot, ...rest } = b;
      return angle === 0 ? rest : { ...rest, angle, pivot };
    }),
  };
}
