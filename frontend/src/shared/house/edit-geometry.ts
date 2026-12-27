import type {
  House,
  Opening,
  OpeningKind,
  OpeningPlace,
  Plan,
  PlanHouse,
  PlanObject,
  PlanPoint,
  PlanRoom,
  Roof,
  Wall,
  WallSide,
} from "#shared/domain";
import { findRoomFaces, type RoomFace } from "./faces";
import {
  clamp,
  dist,
  EPSILON,
  isIndoorRoom,
  type Point,
  pointInPolygon,
  projectPointToSegment,
  roundMm,
  sideOfWall,
  snapGrid,
  wallDirection,
  wallLength,
  wallSideNormal,
  wallThicknessOf,
} from "./geometry";
import { type OpeningGeometry, planOpenings } from "./openings";

function defaultOpeningWidth(kind: OpeningKind): number {
  if (kind === "door") return 0.9;
  if (kind === "garage") return 2.5;
  if (kind === "passage") return 1;
  return 1.2;
}

const PROBE_DIST = 0.35;
const JAMB_GAP = 0.05;
const SMALLEST_OPENING = 0.3;

export interface OpeningPlacementCandidate {
  readonly place: OpeningPlace;
  readonly area: string | null;
  readonly distance: number;
}

export interface BalconyPlacement {
  readonly outline: readonly PlanPoint[];
}

function hasIndoorAt(
  point: Point,
  indoorRooms: readonly PlanRoom[],
  faces: readonly RoomFace[],
): boolean {
  if (indoorRooms.some((r) => pointInPolygon(point, r.outline, false))) return true;
  return faces.some((f) => pointInPolygon(point, f.outline, false));
}

function roomOnPoint(point: Point, indoorRooms: readonly PlanRoom[]): PlanRoom | undefined {
  return indoorRooms.find((r) => pointInPolygon(point, r.outline, false));
}

/** Finds the closest non-overlapping `at` on a wall for an opening of `width`. */
function fitOpeningOnWall(
  wallLen: number,
  desiredAt: number,
  width: number,
  others: readonly { readonly at: number; readonly width: number }[],
): number | null {
  if (width > wallLen + EPSILON) return null;
  const half = width / 2;
  const minAt = half;
  const maxAt = wallLen - half;
  if (minAt > maxAt + EPSILON) return null;

  const blocked = others
    .map(
      (o) => [o.at - o.width / 2 - JAMB_GAP - half, o.at + o.width / 2 + JAMB_GAP + half] as const,
    )
    .sort((a, b) => a[0] - b[0]);

  const freeSlots: [number, number][] = [];
  let cursor = minAt;
  for (const [bStart, bEnd] of blocked) {
    if (bStart > cursor + EPSILON) freeSlots.push([cursor, Math.min(maxAt, bStart)]);
    if (bEnd > cursor) cursor = bEnd;
  }
  if (cursor <= maxAt + EPSILON) freeSlots.push([cursor, maxAt]);
  if (freeSlots.length === 0) return null;

  let bestAt: number | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const [lo, hi] of freeSlots) {
    if (lo > hi + EPSILON) continue;
    const candidate = clamp(desiredAt, lo, hi);
    const d = Math.abs(candidate - desiredAt);
    if (d < bestDist) {
      bestDist = d;
      bestAt = candidate;
    }
  }
  return bestAt !== null ? roundMm(bestAt) : null;
}

function resolveOpeningSideAndArea(
  plan: Plan,
  wall: Wall,
  center: Point,
  pointer: Point,
  faces: readonly RoomFace[],
): { readonly side: WallSide; readonly area: string | null } {
  const indoorRooms = (plan.rooms ?? []).filter(isIndoorRoom);
  const leftN = wallSideNormal(wall, "left");
  const rightN = wallSideNormal(wall, "right");
  const leftProbe: Point = [center[0] + leftN[0] * PROBE_DIST, center[1] + leftN[1] * PROBE_DIST];
  const rightProbe: Point = [
    center[0] + rightN[0] * PROBE_DIST,
    center[1] + rightN[1] * PROBE_DIST,
  ];

  const leftIndoor = hasIndoorAt(leftProbe, indoorRooms, faces);
  const rightIndoor = hasIndoorAt(rightProbe, indoorRooms, faces);
  const leftRoom = roomOnPoint(leftProbe, indoorRooms);
  const rightRoom = roomOnPoint(rightProbe, indoorRooms);

  if (leftIndoor && !rightIndoor) return { side: "left", area: leftRoom?.area ?? null };
  if (rightIndoor && !leftIndoor) return { side: "right", area: rightRoom?.area ?? null };

  const pointerSide = sideOfWall(wall, pointer);
  if (leftIndoor && rightIndoor) {
    const room = pointerSide === "left" ? leftRoom : rightRoom;
    return { side: pointerSide, area: room?.area ?? null };
  }
  const anyRoom = (plan.rooms ?? []).find((r) => pointInPolygon(pointer, r.outline, true));
  return { side: pointerSide, area: anyRoom?.area ?? null };
}

function evaluateWallCandidate(
  plan: Plan,
  wall: Wall,
  openings: readonly Opening[],
  pointer: Point,
  desiredWidth: number,
  maxDistance: number,
  excludeOpeningId: string | undefined,
  free: boolean,
  faces: readonly RoomFace[],
): OpeningPlacementCandidate | null {
  if (wall.kind === "divider") return null;
  const len = wallLength(wall);
  if (len < 0.35) return null;
  const proj = projectPointToSegment(
    pointer,
    [wall.begin.x, wall.begin.y],
    [wall.end.x, wall.end.y],
  );
  if (proj.distance > maxDistance) return null;

  const width = Math.min(desiredWidth, Math.max(0.3, len));
  const others = openings
    .filter(
      (o) => o.id !== excludeOpeningId && o.place?.plan === plan.id && o.place.wall === wall.id,
    )
    .map((o) => ({ at: o.place?.at ?? 0, width: o.place?.width ?? 1 }));

  const rawAt = proj.t * len;
  const snappedAt = free ? rawAt : snapGrid(rawAt, 0.05);
  const fittedAt = fitOpeningOnWall(len, snappedAt, width, others);
  if (fittedAt === null) return null;

  const [tx, ty] = wallDirection(wall);
  const center: Point = [wall.begin.x + tx * fittedAt, wall.begin.y + ty * fittedAt];
  const distToSlot = Math.hypot(pointer[0] - center[0], pointer[1] - center[1]);
  const score = Math.min(proj.distance + Math.abs(fittedAt - rawAt) * 0.25, distToSlot);
  const { side, area } = resolveOpeningSideAndArea(plan, wall, center, pointer, faces);
  return {
    place: { plan: plan.id, wall: wall.id, at: fittedAt, width: roundMm(width), side },
    area,
    distance: score,
  };
}

/**
 * Finds the best non-overlapping wall placement for an opening near `pointer`.
 * Never overlaps other openings on the same wall or sticks past wall endpoints.
 */
export function findOpeningPlacement(
  plan: Plan,
  openings: readonly Opening[],
  kind: OpeningKind,
  pointer: Point,
  options: {
    readonly width?: number;
    readonly excludeOpeningId?: string;
    readonly maxDistance?: number;
    readonly free?: boolean;
  } = {},
): OpeningPlacementCandidate | null {
  const desiredWidth = options.width ?? defaultOpeningWidth(kind);
  const maxDistance = options.maxDistance ?? 1.2;
  const faces = findRoomFaces(plan);
  let best: OpeningPlacementCandidate | null = null;
  for (const wall of plan.walls ?? []) {
    const candidate = evaluateWallCandidate(
      plan,
      wall,
      openings,
      pointer,
      desiredWidth,
      maxDistance,
      options.excludeOpeningId,
      Boolean(options.free),
      faces,
    );
    if (candidate && (!best || candidate.distance < best.distance)) best = candidate;
  }
  return best;
}

/** Nudges an opening along its current wall without overlapping sibling openings. */
export function nudgeOpening(
  plan: Plan,
  openings: readonly Opening[],
  opening: Opening,
  delta: number,
): OpeningPlace | null {
  const place = opening.place;
  if (!place || place.plan !== plan.id) return null;
  const wall = (plan.walls ?? []).find((w) => w.id === place.wall);
  if (!wall) return null;
  const len = wallLength(wall);
  const others = openings
    .filter((o) => o.id !== opening.id && o.place?.plan === plan.id && o.place.wall === wall.id)
    .map((o) => ({ at: o.place?.at ?? 0, width: o.place?.width ?? 1 }));
  const fitted = fitOpeningOnWall(len, place.at + delta, place.width, others);
  if (fitted === null) return null;
  return { ...place, at: fitted };
}

/** Moves one end of an opening along its wall, up to the next one or the end of the wall. */
export function resizeOpening(
  plan: Plan,
  openings: readonly Opening[],
  opening: Opening,
  end: "begin" | "end",
  pointer: Point,
  free = false,
): OpeningPlace | null {
  const { place } = opening;
  const wall = plan.walls.find(({ id }) => id === place?.wall);
  if (!place || !wall) return null;
  const length = wallLength(wall);
  const { t } = projectPointToSegment(
    pointer,
    [wall.begin.x, wall.begin.y],
    [wall.end.x, wall.end.y],
  );
  const raw = free ? t * length : snapGrid(t * length, 0.05);
  const [from, to] = [place.at - place.width / 2, place.at + place.width / 2];
  const others = openings.flatMap(({ id, place: other }) =>
    other && id !== opening.id && other.wall === wall.id
      ? [[other.at - other.width / 2 - JAMB_GAP, other.at + other.width / 2 + JAMB_GAP] as const]
      : [],
  );
  const lowest = Math.max(0, ...others.map(([, high]) => high).filter((h) => h <= from + EPSILON));
  const highest = Math.min(length, ...others.map(([low]) => low).filter((l) => l >= to - EPSILON));
  const begin = end === "begin" ? clamp(raw, lowest, to - SMALLEST_OPENING) : from;
  const until = end === "end" ? clamp(raw, from + SMALLEST_OPENING, highest) : to;
  return { ...place, at: roundMm((begin + until) / 2), width: roundMm(until - begin) };
}

function syncSingleOpening(
  opening: Opening,
  planId: string,
  wallById: ReadonlyMap<string, Wall>,
  indoorRooms: readonly PlanRoom[],
  faces: readonly RoomFace[],
): Opening {
  const place = opening.place;
  if (!place || place.plan !== planId) return opening;
  const wall = wallById.get(place.wall);
  if (!wall) {
    const { place: _removed, ...rest } = opening;
    return rest;
  }

  const len = wallLength(wall);
  const width = Math.min(place.width, Math.max(0.3, len));
  const at = clamp(place.at, width / 2, Math.max(width / 2, len - width / 2));
  const [tx, ty] = wallDirection(wall);
  const center: Point = [wall.begin.x + tx * at, wall.begin.y + ty * at];

  const leftN = wallSideNormal(wall, "left");
  const rightN = wallSideNormal(wall, "right");
  const leftProbe: Point = [center[0] + leftN[0] * PROBE_DIST, center[1] + leftN[1] * PROBE_DIST];
  const rightProbe: Point = [
    center[0] + rightN[0] * PROBE_DIST,
    center[1] + rightN[1] * PROBE_DIST,
  ];
  const leftIndoor = hasIndoorAt(leftProbe, indoorRooms, faces);
  const rightIndoor = hasIndoorAt(rightProbe, indoorRooms, faces);

  let side = place.side;
  if (leftIndoor && !rightIndoor) side = "left";
  else if (rightIndoor && !leftIndoor) side = "right";

  const hostRoom = roomOnPoint(side === "left" ? leftProbe : rightProbe, indoorRooms);
  const nextArea = hostRoom ? hostRoom.area : opening.area;
  const nextPlace: OpeningPlace = { ...place, at: roundMm(at), width: roundMm(width), side };

  if (
    nextPlace.at === place.at &&
    nextPlace.width === place.width &&
    nextPlace.side === place.side &&
    nextArea === opening.area
  ) {
    return opening;
  }
  return { ...opening, area: nextArea, place: nextPlace };
}

/**
 * Re-synchronizes opening `side` and `area` on `planId` after walls or room assignments change,
 * and detaches any opening whose host wall was removed.
 */
export function syncOpeningsForPlan(house: House, planId: string): House {
  const plan = house.plans.find((p) => p.id === planId);
  if (!plan) return house;
  const wallById = new Map((plan.walls ?? []).map((w) => [w.id, w]));
  const indoorRooms = (plan.rooms ?? []).filter(isIndoorRoom);
  const faces = findRoomFaces(plan);

  let changed = false;
  const nextOpenings = house.openings.map((opening) => {
    const updated = syncSingleOpening(opening, planId, wallById, indoorRooms, faces);
    if (updated !== opening) changed = true;
    return updated;
  });

  return changed ? { ...house, openings: nextOpenings } : house;
}

/** The next floor towards the ground, for faint orientation: the one below, or above a basement. */
export function neighborFloor(house: PlanHouse, plan: Plan): Plan | undefined {
  if (!plan.building) return undefined;
  const step = plan.level < 0 ? 1 : -1;
  return house.plans
    .filter((p) => p.building === plan.building && (p.level - plan.level) * step > 0)
    .sort((a, b) => (a.level - b.level) * step)[0];
}

/**
 * Snaps furniture (`PlanObject`) against the nearest wall when close, placing its back flush
 * against the wall face and rotating it to face away from the wall.
 */
export function snapObjectToWall(
  plan: Plan,
  rawPos: Point,
  depth: number,
  currentAngle: number,
  free = false,
): { readonly x: number; readonly y: number; readonly angle: number; readonly snapped: boolean } {
  if (free) {
    return { x: roundMm(rawPos[0]), y: roundMm(rawPos[1]), angle: currentAngle, snapped: false };
  }
  const snapThreshold = depth / 2 + 0.4;
  let bestWall: Wall | undefined;
  let bestProj: { readonly point: Point; readonly distance: number } | undefined;

  for (const wall of plan.walls ?? []) {
    if (wall.kind === "divider") continue;
    const proj = projectPointToSegment(
      rawPos,
      [wall.begin.x, wall.begin.y],
      [wall.end.x, wall.end.y],
    );
    if (proj.distance <= snapThreshold && (!bestProj || proj.distance < bestProj.distance)) {
      bestWall = wall;
      bestProj = proj;
    }
  }

  if (!bestWall || !bestProj) {
    return { x: snapGrid(rawPos[0]), y: snapGrid(rawPos[1]), angle: currentAngle, snapped: false };
  }

  const side = sideOfWall(bestWall, rawPos);
  const normal = wallSideNormal(bestWall, side);
  const offset = (wallThicknessOf(bestWall.kind) || 0.12) / 2 + depth / 2;
  const angle = Math.round(((Math.atan2(-normal[0], normal[1]) * 180) / Math.PI + 360) % 360);
  return {
    x: roundMm(bestProj.point[0] + normal[0] * offset),
    y: roundMm(bestProj.point[1] + normal[1] * offset),
    angle,
    snapped: true,
  };
}

const NEAR_WALL = 0.25;

/**
 * Puts something that does not stand with its back to a wall, such as stairs, right next to walls that
 * are near, and otherwise on the grid. It is never turned.
 */
export function snapBoxToWalls(
  plan: Plan,
  [x, y]: Point,
  {
    width,
    depth,
    angle,
  }: { readonly width: number; readonly depth: number; readonly angle: number },
  free = false,
): PlanPoint {
  if (free) return { x: roundMm(x), y: roundMm(y) };
  const radians = (angle * Math.PI) / 180;
  const [cos, sin] = [Math.cos(radians), Math.sin(radians)];
  const near = plan.walls
    .flatMap((wall) => {
      if (wall.kind === "divider" || wallLength(wall) < EPSILON) return [];
      const [nx, ny] = wallSideNormal(wall, sideOfWall(wall, [x, y]));
      const [across, along] = [Math.abs(nx * cos + ny * sin), Math.abs(ny * cos - nx * sin)];
      // Only sides that are parallel to it can touch a wall.
      if (Math.max(across, along) < 0.998) return [];
      const reach = (across * width + along * depth) / 2;
      const [ax, ay] = [x - wall.begin.x, y - wall.begin.y];
      const apart = ax * nx + ay * ny;
      const length = wallLength(wall);
      const [ux, uy] = [(wall.end.x - wall.begin.x) / length, (wall.end.y - wall.begin.y) / length];
      const beside = ax * ux + ay * uy;
      const half = (across * depth + along * width) / 2;
      const off = wallThicknessOf(wall.kind) / 2 + reach - apart;
      const isBeside = beside > -half && beside < length + half;
      return isBeside && Math.abs(off) < NEAR_WALL ? [{ nx, ny, off }] : [];
    })
    .sort((a, b) => Math.abs(a.off) - Math.abs(b.off));
  const [first] = near;
  if (!first) return { x: snapGrid(x), y: snapGrid(y) };
  const second = near.find(({ nx, ny }) => Math.abs(nx * first.nx + ny * first.ny) < 0.1);
  const moved = [first, ...(second ? [second] : [])].reduce(
    (at, { nx, ny, off }) => ({ x: at.x + nx * off, y: at.y + ny * off }),
    // Along a single wall, it still follows the grid.
    second ? { x, y } : alongGrid(x, y, first.nx, first.ny),
  );
  return { x: roundMm(moved.x), y: roundMm(moved.y) };
}

const alongGrid = (x: number, y: number, nx: number, ny: number): PlanPoint => ({
  x: Math.abs(ny) > 0.998 ? snapGrid(x) : x,
  y: Math.abs(nx) > 0.998 ? snapGrid(y) : y,
});

function outwardFromOuterWall(
  plan: Plan,
  wall: Wall,
  center: Point,
  fallbackPointer: Point,
): Point {
  const indoors = (plan.rooms ?? []).filter(isIndoorRoom);
  const faces = findRoomFaces(plan);
  const leftN = wallSideNormal(wall, "left");
  const rightN = wallSideNormal(wall, "right");
  const probeL: Point = [center[0] + leftN[0] * 0.35, center[1] + leftN[1] * 0.35];
  const probeR: Point = [center[0] + rightN[0] * 0.35, center[1] + rightN[1] * 0.35];
  const inL = hasIndoorAt(probeL, indoors, faces);
  const inR = hasIndoorAt(probeR, indoors, faces);
  if (inL && !inR) return rightN;
  if (inR && !inL) return leftN;
  return wallSideNormal(wall, sideOfWall(wall, fallbackPointer));
}

/**
 * Snaps a balcony rectangle to the outside of the nearest outer wall and computes its 3 free-side
 * railing wall segments.
 */
export function snapBalconyToWall(
  plan: Plan,
  pointer: Point,
  width = 3,
  depth = 1.4,
): BalconyPlacement | null {
  const outerWalls = (plan.walls ?? []).filter((w) => w.kind === "outer");
  let bestWall: Wall | undefined;
  let bestProj:
    | { readonly t: number; readonly point: Point; readonly distance: number }
    | undefined;

  for (const wall of outerWalls) {
    if (wallLength(wall) < 0.8) continue;
    const proj = projectPointToSegment(
      pointer,
      [wall.begin.x, wall.begin.y],
      [wall.end.x, wall.end.y],
    );
    if (proj.distance <= 2.5 && (!bestProj || proj.distance < bestProj.distance)) {
      bestWall = wall;
      bestProj = proj;
    }
  }
  if (!bestWall || !bestProj) return null;

  const len = wallLength(bestWall);
  const actualW = Math.min(width, len);
  const halfW = actualW / 2;
  const along = Math.max(halfW, Math.min(len - halfW, snapGrid(bestProj.t * len)));
  const [tx, ty] = wallDirection(bestWall);
  const centerOnWall: Point = [bestWall.begin.x + tx * along, bestWall.begin.y + ty * along];
  const [ox, oy] = outwardFromOuterWall(plan, bestWall, centerOnWall, pointer);

  const p0: PlanPoint = {
    x: roundMm(centerOnWall[0] - tx * halfW),
    y: roundMm(centerOnWall[1] - ty * halfW),
  };
  const p1: PlanPoint = {
    x: roundMm(centerOnWall[0] + tx * halfW),
    y: roundMm(centerOnWall[1] + ty * halfW),
  };
  const p2: PlanPoint = { x: roundMm(p1.x + ox * depth), y: roundMm(p1.y + oy * depth) };
  const p3: PlanPoint = { x: roundMm(p0.x + ox * depth), y: roundMm(p0.y + oy * depth) };

  return { outline: [p0, p1, p2, p3] };
}

/**
 * Snaps a porch roof (default 1.6 x 1.0 m, shed, base 2.4 m) to the outside of an outer wall,
 * centering above a door if one is nearby.
 */
export function snapPorchRoof(
  plan: Plan,
  openings: readonly Opening[],
  pointer: Point,
): Omit<Roof, "id"> | null {
  const width = 1.6;
  const depth = 1.0;

  const doors = planOpenings(plan, openings).filter(
    (g) => g.opening.kind === "door" && g.wall.kind === "outer" && !g.isInterior,
  );
  let bestDoor: OpeningGeometry | undefined;
  let bestDoorDist = 1.5;
  for (const door of doors) {
    const d = dist(pointer, door.center);
    if (d < bestDoorDist) {
      bestDoorDist = d;
      bestDoor = door;
    }
  }
  if (bestDoor) {
    const [ox, oy] = bestDoor.outward;
    const offset = bestDoor.wallThickness / 2 + depth / 2;
    const angle = Math.round(((Math.atan2(-ox, oy) * 180) / Math.PI + 360) % 360);
    return {
      kind: "shed",
      x: roundMm(bestDoor.center[0] + ox * offset),
      y: roundMm(bestDoor.center[1] + oy * offset),
      width: roundMm(Math.max(width, bestDoor.width + 0.5)),
      depth,
      angle,
      base: 2.4,
      rise: 0.35,
      has_posts: false,
    };
  }

  const outerWalls = (plan.walls ?? []).filter((w) => w.kind === "outer");
  let bestWall: Wall | undefined;
  let bestProj: { readonly point: Point; readonly distance: number } | undefined;
  for (const wall of outerWalls) {
    const proj = projectPointToSegment(
      pointer,
      [wall.begin.x, wall.begin.y],
      [wall.end.x, wall.end.y],
    );
    if (proj.distance <= 2.0 && (!bestProj || proj.distance < bestProj.distance)) {
      bestWall = wall;
      bestProj = proj;
    }
  }
  if (!bestWall || !bestProj) return null;

  const [ox, oy] = outwardFromOuterWall(plan, bestWall, bestProj.point, pointer);
  const offset = (wallThicknessOf(bestWall.kind) || 0.3) / 2 + depth / 2;
  const angle = Math.round(((Math.atan2(-ox, oy) * 180) / Math.PI + 360) % 360);
  return {
    kind: "shed",
    x: roundMm(bestProj.point[0] + ox * offset),
    y: roundMm(bestProj.point[1] + oy * offset),
    width,
    depth,
    angle,
    base: 2.4,
    rise: 0.35,
    has_posts: false,
  };
}

/** Corners of a rotated rectangle (`PlanObject` or `Roof`) in world coordinates: [nw, ne, se, sw]. */
export function rotatedRectCorners(
  rect: Pick<PlanObject, "x" | "y" | "width" | "depth" | "angle">,
): readonly [Point, Point, Point, Point] {
  const rad = (rect.angle * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const hw = rect.width / 2;
  const hd = rect.depth / 2;
  const pt = (lx: number, ly: number): Point => [
    rect.x + lx * cos - ly * sin,
    rect.y + lx * sin + ly * cos,
  ];
  return [pt(-hw, -hd), pt(hw, -hd), pt(hw, hd), pt(-hw, hd)];
}

/** Snaps angle in degrees to 15-degree steps unless `free` is true. */
export function snapAngle15(angleDeg: number, free = false): number {
  const norm = ((angleDeg % 360) + 360) % 360;
  return free ? Math.round(norm) : (Math.round(norm / 15) * 15) % 360;
}
