import type { House, Opening, Plan, PlanPoint, PlanRoom, RoomKind, Wall } from "#shared/domain";
import {
  boxOf,
  type Chimney,
  type Edge,
  GROUNDS,
  type Ground,
  hasFloor,
  heightOfRoom,
  isLevelGround,
  isStairs,
  LEVEL,
  OBJECT_SIZES,
  OPENING_SIZES,
  type RoofShape,
  railingOf,
  railingsOf,
  WALL_SIZES,
} from "#shared/house";
import {
  DARK,
  DOOR,
  FLOORS,
  FRAME,
  GATE,
  GLASS,
  GROUND,
  SHUTTER,
  SLAB,
  TALL,
  WALL_TOP,
  WALLS,
} from "./colors";
import { buildObject } from "./objects";
import { buildRoofs, type PlacedPart } from "./roofs";
import type { Vec3 } from "./shapes";
import { ALWAYS_STANDS, ALWAYS_YIELDS, Frame, type Paint, Shapes, type Yielding } from "./shapes";

/** What is drawn of a plan, in two parts, as one can see through glass. */
export interface Parts {
  readonly solid: Shapes;
  readonly clear: Shapes;
  /** The floor, if there are holes in it. */
  readonly floor?: Shapes;
}

/** What moves. */
export interface OpeningState {
  readonly isOpen: boolean;
  readonly secondOpen: boolean;
  /** How far the shutter or the gate is down, from 0 to 1. */
  readonly closed: number;
}

const FLOOR_THICKNESS = 0.22;
const GARDEN_WALL = 2.5;
const NEAR = 0.03;
/** What belongs to a wall yields like it, but a little less long tells it from the wall. */
const WITHIN = 0.9;
const SWUNG = 75;
export const isOutdoors = (plan: Plan): boolean => plan.building === null;

/** How high the floor of a plan is above the garden. */
export function elevationOf(house: House, plan: Plan): number {
  if (isOutdoors(plan)) return 0;
  const between = house.plans.filter(
    ({ building, level }) =>
      building === plan.building &&
      (plan.level >= 0 ? level >= 0 && level < plan.level : level < 0 && level >= plan.level),
  );
  const height = between.reduce((sum, { height }) => sum + height, 0);
  const { elevation = 0 } = house.buildings.find(({ id }) => id === plan.building) ?? {};
  return elevation + (plan.level >= 0 ? height : -height);
}

export interface WallShape {
  readonly wall: Wall;
  readonly frame: Frame;
  readonly length: number;
  readonly thickness: number;
  readonly height: number;
  readonly yielding: Yielding;
  /** How far it goes on below its floor, down to the ground. */
  readonly foot?: number;
  /** 1 if outdoors is on the right, -1 if it is on the left, 0 if on neither or both. */
  readonly outside: -1 | 0 | 1;
}

type Outlines = readonly (readonly PlanPoint[])[];

/** `footprint` is what walls enclose, whether or not somebody has said yet which rooms it is. */
export function wallShape(plan: Plan, wall: Wall, footprint: Outlines): WallShape {
  const { begin, end, kind } = wall;
  const length = Math.hypot(end.x - begin.x, end.y - begin.y);
  const degrees = (Math.atan2(end.y - begin.y, end.x - begin.x) * 180) / Math.PI;
  const { thickness, height } = WALL_SIZES[kind];
  const frame = new Frame(begin.x, begin.y, degrees);
  const outside = outsideOf(plan, frame, length, thickness, footprint);
  const [x0, , z0] = frame.at(0, 0, 0);
  const [x1, , z1] = frame.at(0, 0, outside);
  const isOuter = outside !== 0 && kind === "outer";
  return {
    wall,
    frame,
    length,
    thickness,
    height: wall.height ?? height ?? (isOutdoors(plan) ? GARDEN_WALL : plan.height),
    yielding: isOuter
      ? [x1 - x0, z1 - z0]
      : kind === "outer" || kind === "inner"
        ? ALWAYS_YIELDS
        : ALWAYS_STANDS,
    outside,
  };
}

function outsideOf(
  plan: Plan,
  frame: Frame,
  length: number,
  thickness: number,
  footprint: Outlines,
): -1 | 0 | 1 {
  const isRoom = (side: number): boolean =>
    [0.25, 0.5, 0.75].some((share) => {
      const [x, , y] = frame.at(length * share, 0, side * (thickness / 2 + 0.2));
      return footprint.some((outline) => contains(outline, { x, y }));
    });
  const right = isRoom(1);
  const left = isRoom(-1);
  if (right !== left) return right ? -1 : 1;
  if (right) return 0;
  // While the walls are not closed yet, it is where the rest of the plan is not.
  const corners = plan.walls.flatMap(({ begin, end }) => [begin, end]);
  const [x, , y] = frame.at(length / 2, 0, 0);
  const [rightX, , rightY] = frame.at(length / 2, 0, 1);
  const side = corners.reduce(
    (sum, c) => sum + (c.x - x) * (rightX - x) + (c.y - y) * (rightY - y),
    0,
  );
  return side > 0 ? -1 : 1;
}

export function contains(outline: readonly PlanPoint[], { x, y }: PlanPoint): boolean {
  let isIn = false;
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length] ?? a;
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) isIn = !isIn;
  });
  return isIn;
}

interface Hole {
  readonly opening: Opening;
  readonly from: number;
  readonly to: number;
  readonly sill: number;
  readonly head: number;
}

function holesIn(plan: Plan, shape: WallShape, openings: readonly Opening[]): Hole[] {
  return openings
    .flatMap((opening): Hole[] => {
      const { place, kind } = opening;
      if (place?.plan !== plan.id || place.wall !== shape.wall.id) return [];
      const size = OPENING_SIZES[kind];
      const sill = opening.sill ?? size.sill;
      const from = Math.max(0, place.at - place.width / 2);
      const to = Math.min(shape.length, place.at + place.width / 2);
      const head = Math.min(sill + (opening.height ?? size.height), shape.height);
      return to > from && head > sill ? [{ opening, from, to, sill, head }] : [];
    })
    .sort((a, b) => a.from - b.from);
}

const parts = (): Parts => ({ solid: new Shapes(), clear: new Shapes() });

/** What a plan stands on. */
export interface Stand {
  readonly ground: Ground;
  /** The ground is drawn on its own, with the lawns and paths on it. */
  readonly hasTerrain: boolean;
  /** How far the ground is below the lowest floor of a building. */
  readonly foot: number;
  readonly chimneys?: readonly Chimney[];
  /** Whether one looks through the holes in the floor. */
  readonly hasHoles?: boolean;
}

const ON_LEVEL: Stand = { ground: LEVEL, hasTerrain: false, foot: 0 };

/** Everything that never moves. Without roofs, one looks into it. */
export function buildPlan(
  plan: Plan,
  openings: readonly Opening[],
  footprint: Outlines,
  roofs?: readonly RoofShape[],
  onRoof: readonly PlacedPart[] = [],
  stand: Stand = ON_LEVEL,
): Parts {
  const result: Parts = { ...parts(), ...(stand.hasHoles && { floor: new Shapes() }) };
  const { solid, floor = solid } = result;
  const ground = isOutdoors(plan) ? stand.ground : LEVEL;
  for (const outline of footprint) {
    floor.slab(outline, -FLOOR_THICKNESS - stand.foot, -0.004, SLAB, WALLS.outer);
  }
  buildRooms(result, plan, stand);
  const shapes = plan.walls.flatMap((wall) =>
    piecesOf(plan, wall, openings, ground).map((piece) => ({
      ...wallShape(plan, piece, footprint),
      foot: stand.foot + (ground.isLevel ? 0 : dropAlong(piece, ground)),
    })),
  );
  for (const shape of shapes) {
    solid.yielding = shape.yielding;
    solid.lift = liftOf(shape.wall, ground);
    buildWall(solid, shape, shapes, holesIn(plan, shape, openings), !roofs);
  }
  buildObjects(result, plan, ground);
  buildChimneys(solid, plan, stand.chimneys ?? [], !roofs);
  if (roofs) buildRoofs(result, plan, roofs, onRoof, ground);
  return result;
}

function buildRooms(result: Parts, plan: Plan, { ground, hasTerrain }: Stand): void {
  for (const room of plan.rooms) {
    if (room.kind === "hole")
      result.floor && result.solid.rim(room.outline, -FLOOR_THICKNESS, 0, SLAB);
    else if (!isOutdoors(plan)) buildFloor(result.floor ?? result.solid, room);
    else if (!hasTerrain || isLevelGround(room)) buildGround(result.solid, room, ground);
    for (const edge of railingsOf(plan, room)) buildRailing(result, edge, room);
  }
}

function buildObjects({ solid, clear }: Parts, plan: Plan, ground: Ground): void {
  for (const object of plan.objects) {
    const mesh = object.kind === "shower" ? clear : solid;
    mesh.yielding = TALL.has(object.kind) ? ALWAYS_YIELDS : ALWAYS_STANDS;
    mesh.lift = ground.on(object.x, object.y);
    // Stairs lead up to the next floor, unless somebody wants something else.
    const usual = isStairs(object.kind) ? plan.height : OBJECT_SIZES[object.kind].height;
    buildObject(mesh, object, object.height ?? usual);
  }
  for (const mesh of [solid, clear]) {
    mesh.yielding = ALWAYS_STANDS;
    mesh.lift = 0;
  }
}

function buildChimneys(
  mesh: Shapes,
  plan: Plan,
  chimneys: readonly Chimney[],
  isCut: boolean,
): void {
  mesh.yielding = ALWAYS_YIELDS;
  for (const { x, y, width, depth, angle } of chimneys) {
    const [w, d] = [width / 2, depth / 2];
    const frame = new Frame(x, y, angle);
    const top = isCut ? DARK : WALLS.outer;
    mesh.box(frame, [-w, 0, -d], [w, plan.height, d], WALLS.outer, top);
  }
  mesh.yielding = ALWAYS_STANDS;
}

const PIECE = 1.2;

/** Fences and hedges go up and down with the ground, in steps. One with a gate stays in one piece. */
function piecesOf(
  plan: Plan,
  wall: Wall,
  openings: readonly Opening[],
  ground: Ground,
): readonly Wall[] {
  if (ground.isLevel || openings.some(({ place }) => isIn(plan, wall, place))) return [wall];
  const { begin, end } = wall;
  const count = Math.ceil(Math.hypot(end.x - begin.x, end.y - begin.y) / PIECE);
  const at = (i: number): PlanPoint => ({
    x: begin.x + ((end.x - begin.x) * i) / count,
    y: begin.y + ((end.y - begin.y) * i) / count,
  });
  return Array.from({ length: count }, (_, i) => ({ ...wall, begin: at(i), end: at(i + 1) }));
}

const isIn = (plan: Plan, wall: Wall, place: Opening["place"]): boolean =>
  place?.plan === plan.id && place.wall === wall.id;

const liftOf = ({ begin, end }: Wall, ground: Ground): number =>
  ground.on((begin.x + end.x) / 2, (begin.y + end.y) / 2);

const dropAlong = ({ begin, end }: Wall, ground: Ground): number =>
  Math.abs(ground.on(begin.x, begin.y) - ground.on(end.x, end.y)) / 2 + 0.05;

function buildFloor(mesh: Shapes, room: PlanRoom): void {
  const below = room.kind === "room" ? 0 : -FLOOR_THICKNESS;
  mesh.slab(room.outline, below, 0, colorOf(room));
}

const colorOf = (room: PlanRoom): Paint =>
  room.floor && hasFloor(room) ? FLOORS[room.floor] : GROUND[room.kind];

function buildGround(mesh: Shapes, room: PlanRoom, ground: Ground): void {
  // Each kind lies a little higher than the one below, so that they never flicker.
  const layer = (GROUNDS as readonly RoomKind[]).indexOf(room.kind) + 1;
  const top = heightOfRoom(room, ground) + layer * 0.012;
  mesh.slab(room.outline, lowestAt(room, ground) - 0.06, top, colorOf(room));
}

/** The lowest ground along the edge of a room. */
function lowestAt({ outline }: PlanRoom, ground: Ground): number {
  if (ground.isLevel) return 0;
  return lowestAlong(outline, ground);
}

/** The lowest ground along an outline, which is where a wall has to end. */
export function lowestAlong(outline: readonly PlanPoint[], ground: Ground): number {
  const { x0, y0, x1, y1 } = boxOf(outline);
  const step = Math.max(0.5, (x1 - x0 + y1 - y0) / 80);
  let lowest = Number.POSITIVE_INFINITY;
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length] ?? a;
    const count = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
    for (let k = 0; k < count; k++) {
      const share = k / count;
      lowest = Math.min(lowest, ground.at(a.x + (b.x - a.x) * share, a.y + (b.y - a.y) * share));
    }
  });
  return lowest;
}

const RAILING = 1;

function buildRailing({ solid, clear }: Parts, [begin, end]: Edge, room: PlanRoom): void {
  const length = Math.hypot(end.x - begin.x, end.y - begin.y);
  const degrees = (Math.atan2(end.y - begin.y, end.x - begin.x) * 180) / Math.PI;
  const frame = new Frame(begin.x, begin.y, degrees);
  const kind = railingOf(room);
  if (kind === "bars") {
    const wall: Wall = { id: "", kind: "railing", begin, end };
    buildFence(solid, { frame, length, height: RAILING, wall }, WALLS.railing);
  } else if (kind === "solid") {
    solid.box(frame, [-0.06, -FLOOR_THICKNESS, -0.06], [length + 0.06, RAILING, 0.06], WALLS.outer);
  } else {
    clear.box(frame, [0.02, 0.04, -0.01], [length - 0.02, RAILING - 0.04, 0.01], GLASS);
    solid.box(frame, [0, RAILING - 0.04, -0.025], [length, RAILING, 0.025], WALLS.railing);
    solid.box(frame, [0, 0, -0.025], [length, 0.04, 0.025], WALLS.railing);
  }
}

function buildWall(
  mesh: Shapes,
  shape: WallShape,
  all: readonly WallShape[],
  holes: readonly Hole[],
  isCut: boolean,
): void {
  const { wall, frame, length, thickness, height, foot = 0 } = shape;
  const color = WALLS[wall.kind];
  if (wall.kind === "divider" || length < 0.01) return;
  if (wall.kind === "railing" || wall.kind === "fence") {
    buildFence(mesh, shape, color);
    return;
  }
  const top = isCut && wall.kind !== "hedge" ? WALL_TOP : color;
  const half = thickness / 2;
  const piece = (from: number, to: number, low: number, high: number): void =>
    mesh.box(frame, [from, low, -half], [to, high, half], color, top);

  let at = -reachOver(mesh, shape, all, wall.begin, top);
  for (const { from, to, sill, head } of holes) {
    piece(at, from, -foot, height);
    piece(from, to, -foot, sill);
    piece(from, to, head, height);
    at = to;
  }
  piece(at, length + reachOver(mesh, shape, all, wall.end, top), -foot, height);
}

/** How much longer a wall has to be so that a corner is complete. */
function reachOver(
  mesh: Shapes,
  shape: WallShape,
  all: readonly WallShape[],
  corner: PlanPoint,
  color: Paint,
): number {
  const isAt = ({ x, y }: PlanPoint): boolean => Math.hypot(x - corner.x, y - corner.y) < 0.02;
  let longest = 0;
  for (const other of all) {
    const { wall, thickness, height } = other;
    if (other === shape || thickness < 0.1 || !(isAt(wall.begin) || isAt(wall.end))) continue;
    const angle = Math.abs(((other.frame.degrees - shape.frame.degrees) * Math.PI) / 180);
    if (Math.abs(Math.sin(angle)) < 0.02) continue;
    if (Math.abs(Math.cos(angle)) < 0.02) {
      longest = Math.max(longest, thickness / 2);
      continue;
    }
    const radius = Math.min(thickness, shape.thickness) / 2;
    const top = Math.min(height, shape.height) - 0.002;
    mesh.round(new Frame(corner.x, corner.y), [0, 0], [0, top], [radius, radius], color, 12);
  }
  return longest;
}

function buildFence(
  mesh: Shapes,
  { frame, length, height, wall }: Pick<WallShape, "frame" | "length" | "height" | "wall">,
  color: Paint,
): void {
  const isRailing = wall.kind === "railing";
  const posts = Math.max(1, Math.round(length / (isRailing ? 1.2 : 1.8)));
  for (let i = 0; i <= posts; i++) {
    const x = (i / posts) * length;
    mesh.box(frame, [x - 0.025, 0, -0.025], [x + 0.025, height, 0.025], color);
  }
  const rails = isRailing ? [0.12, 0.34, 0.56, 0.78] : [0.08, 0.32, 0.56, 0.8];
  const width = isRailing ? 0.02 : height * 0.17;
  for (const share of rails) {
    mesh.box(frame, [0, share * height, -0.012], [length, share * height + width, 0.012], color);
  }
  if (isRailing) mesh.box(frame, [0, height - 0.04, -0.03], [length, height, 0.03], color);
}

/** Doors, windows and shutters. */
export function buildOpenings(
  plan: Plan,
  openings: readonly Opening[],
  footprint: Outlines,
  stateOf: (opening: Opening) => OpeningState,
  ground: Ground = LEVEL,
): Parts {
  const result = parts();
  for (const wall of plan.walls) {
    const shape = wallShape(plan, wall, footprint);
    const lift = isOutdoors(plan) ? liftOf(wall, ground) : 0;
    for (const mesh of [result.solid, result.clear]) mesh.lift = lift;
    for (const hole of holesIn(plan, shape, openings)) {
      const [x, z] = shape.yielding;
      for (const mesh of [result.solid, result.clear]) mesh.yielding = [x * WITHIN, z * WITHIN];
      buildOpening(result, shape, hole, stateOf(hole.opening));
    }
  }
  return result;
}

function buildOpening(
  { solid, clear }: Parts,
  shape: WallShape,
  hole: Hole,
  { isOpen, secondOpen, closed }: OpeningState,
): void {
  const { opening, from, to, sill, head } = hole;
  const { frame, thickness } = shape;
  const { kind } = opening;
  if (kind === "passage") return;
  // Positive is to the right of the wall. The area is on the inner side.
  const outwards = opening.place?.side === "right" ? -1 : 1;
  const width = to - from;
  if (kind === "garage") {
    // Even an open gate shows a little of itself.
    const low = Math.min(head - 0.2, head - (head - sill) * closed);
    const panels = 5;
    for (let i = 0; i < panels; i++) {
      const y0 = sill + ((head - sill) * i) / panels;
      const y1 = sill + ((head - sill) * (i + 1)) / panels - 0.02;
      if (y1 > low) solid.box(frame, [from, Math.max(low, y0), -NEAR], [to, y1, NEAR], GATE);
    }
    return;
  }

  const isGlass = kind === "window" || opening.is_double === true;
  const middle = frame.at((from + to) / 2, 0, -outwards * (thickness / 2 + 0.4));
  clear.litFrom = [middle[0], middle[2]];
  const swing = opening.opens_outwards ? 1 : -1;
  // Seen from inside, left is where the wall begins if the area is on its right.
  const isAtBegin = ((opening.hinge ?? "left") === "left") === (outwards === -1);
  const leafWidth = opening.is_double ? width / 2 : width;
  const leaf = (fromBegin: boolean, moves: boolean): void => {
    const hinge = frame.moved(fromBegin ? from : to, 0, 0);
    const towards = fromBegin ? 1 : -1;
    const turned = moves ? hinge.turned(towards * outwards * swing * SWUNG) : hinge;
    buildLeaf({ solid, clear }, turned, towards * leafWidth, sill, head, isGlass);
  };
  leaf(isAtBegin, isOpen);
  if (opening.is_double) leaf(!isAtBegin, secondOpen);
  clear.litFrom = null;

  if (opening.shutter) buildShutter(solid, shape, hole, outwards, closed);
}

function buildShutter(
  mesh: Shapes,
  { frame, thickness }: WallShape,
  { from, to, sill, head }: Hole,
  outwards: 1 | -1,
  closed: number,
): void {
  const near = outwards * (thickness / 2 + 0.01);
  const far = outwards * (thickness / 2 + 0.05);
  const back = Math.min(near, far);
  const front = Math.max(near, far);
  const box = (low: number, high: number, inset: number): void =>
    mesh.box(frame, [from + inset, low, back], [to - inset, high, front], SHUTTER);
  box(head - 0.02, head + 0.14, -0.04);
  const slat = 0.11;
  const end = head - (head - sill) * closed;
  for (let y = head; y > end + 0.02; y -= slat) box(Math.max(end, y - slat + 0.012), y, 0);
}

function buildLeaf(
  { solid, clear }: Parts,
  hinge: Frame,
  width: number,
  low: number,
  high: number,
  isGlass: boolean,
): void {
  const x0 = Math.min(0, width);
  const x1 = Math.max(0, width);
  if (!isGlass) {
    solid.box(hinge, [x0 + 0.01, low, -0.025], [x1 - 0.01, high, 0.025], DOOR);
    return;
  }
  const rim = 0.06;
  const bar = (from: Vec3, to: Vec3): void => solid.box(hinge, from, to, FRAME);
  bar([x0, low, -NEAR], [x1, low + rim, NEAR]);
  bar([x0, high - rim, -NEAR], [x1, high, NEAR]);
  bar([x0, low + rim, -NEAR], [x0 + rim, high - rim, NEAR]);
  bar([x1 - rim, low + rim, -NEAR], [x1, high - rim, NEAR]);
  clear.box(hinge, [x0 + rim, low + rim, -0.008], [x1 - rim, high - rim, 0.008], GLASS);
}

/** Keeps the sun out of a floor whose ceiling is not drawn, so that it only shines in at windows. */
export function buildCeiling(plan: Plan, footprint: Outlines): Shapes {
  const mesh = new Shapes();
  for (const outline of footprint) mesh.slab(outline, plan.height - 0.02, plan.height, SLAB);
  return mesh;
}
