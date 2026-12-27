import {
  type Edge,
  GROUNDS,
  type House,
  hasFloor,
  OBJECT_SIZES,
  OPENING_SIZES,
  type Opening,
  PANEL,
  type Plan,
  type PlanPoint,
  type PlanRoom,
  PUT_UP,
  type Roof,
  type RoofPart,
  type RoofShape,
  type RoofSpot,
  type RoomKind,
  railingOf,
  railingsOf,
  rowStep,
  WALL_SIZES,
  type Wall,
} from "#domain";
import {
  CHOSEN,
  DARK,
  DOOR,
  FLOORS,
  FRAME,
  GATE,
  GLASS,
  GROUND,
  METAL,
  PANELS,
  ROOFS,
  SHUTTER,
  SLAB,
  TALL,
  WALL_TOP,
  WALLS,
} from "./colors";
import {
  ALWAYS_STANDS,
  ALWAYS_YIELDS,
  type Color,
  Frame,
  Mesh,
  type Place,
  type Yielding,
} from "./mesh";
import { buildObject } from "./objects";
import type { Vec3 } from "./vector";

/** What is drawn of a plan, in two parts, as one can see through glass. */
export interface Meshes {
  readonly solid: Mesh;
  readonly clear: Mesh;
}

/** What moves. */
export interface OpeningState {
  readonly isOpen: boolean;
  /** How far the shutter or the gate is down, from 0 to 1. */
  readonly closed: number;
}

const FLOOR_THICKNESS = 0.22;
const GARDEN_WALL = 2.5;
const NEAR = 0.03;
/** What belongs to a wall yields like it, but a little less long tells it from the wall. */
const WITHIN = 0.9;
const SWUNG = 75;
/** So that the light in a room does not shine through the roof. */
const NOWHERE = [-1e5, -1e5] as const;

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
  return plan.level >= 0 ? height : -height;
}

export interface WallShape {
  readonly wall: Wall;
  readonly frame: Frame;
  readonly length: number;
  readonly thickness: number;
  readonly height: number;
  readonly yielding: Yielding;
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

const meshes = (): Meshes => ({ solid: new Mesh(), clear: new Mesh() });

/** Something on the roof, with its place. */
export interface PlacedPart {
  readonly part: RoofPart;
  readonly spot: RoofSpot;
  readonly isChosen: boolean;
}

/** Everything that never moves. Without roofs, one looks into it. */
export function buildPlan(
  plan: Plan,
  openings: readonly Opening[],
  footprint: Outlines,
  roofs?: readonly RoofShape[],
  onRoof: readonly PlacedPart[] = [],
): Meshes {
  const { solid, clear } = meshes();
  for (const outline of footprint) solid.slab(outline, -FLOOR_THICKNESS, -0.004, SLAB, WALLS.outer);
  for (const room of plan.rooms) {
    buildGround(solid, room, isOutdoors(plan));
    for (const edge of railingsOf(plan, room)) buildRailing({ solid, clear }, edge, room);
  }

  const shapes = plan.walls.map((wall) => wallShape(plan, wall, footprint));
  for (const shape of shapes) {
    solid.yielding = shape.yielding;
    buildWall(solid, shape, shapes, holesIn(plan, shape, openings), !roofs);
  }
  solid.yielding = ALWAYS_STANDS;

  for (const object of plan.objects) {
    solid.yielding = TALL.has(object.kind) ? ALWAYS_YIELDS : ALWAYS_STANDS;
    const height = object.height ?? OBJECT_SIZES[object.kind].height;
    buildObject(object.kind === "shower" ? clear : solid, object, height);
  }
  if (roofs) {
    buildRoofs({ solid, clear }, plan, roofs, onRoof);
  }
  return { solid, clear };
}

function buildRoofs(
  { solid, clear }: Meshes,
  plan: Plan,
  roofs: readonly RoofShape[],
  onRoof: readonly PlacedPart[],
): void {
  solid.litFrom = NOWHERE;
  for (const roof of plan.roofs) buildRoof(solid, roof);
  for (const roof of roofs) buildRoof(solid, roof, roof.over - 0.1);
  for (const placed of onRoof) buildRoofPart({ solid, clear }, placed);
}

function buildGround(mesh: Mesh, room: PlanRoom, isInGarden: boolean): void {
  // Each kind lies a little higher than the one below, so that they never flicker.
  const layer = (GROUNDS as readonly RoomKind[]).indexOf(room.kind) + 1;
  const top = isInGarden ? layer * 0.012 : 0;
  const hasEdge = isInGarden || room.kind !== "room";
  const below = isInGarden ? -0.06 : -FLOOR_THICKNESS;
  mesh.slab(
    room.outline,
    hasEdge ? below : top,
    top,
    room.floor && hasFloor(room) ? FLOORS[room.floor] : GROUND[room.kind],
  );
}

const RAILING = 1;

function buildRailing({ solid, clear }: Meshes, [begin, end]: Edge, room: PlanRoom): void {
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
  mesh: Mesh,
  shape: WallShape,
  all: readonly WallShape[],
  holes: readonly Hole[],
  isCut: boolean,
): void {
  const { wall, frame, length, thickness, height } = shape;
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
    piece(at, from, 0, height);
    piece(from, to, 0, sill);
    piece(from, to, head, height);
    at = to;
  }
  piece(at, length + reachOver(mesh, shape, all, wall.end, top), 0, height);
}

/** How much longer a wall has to be so that a corner is complete. */
function reachOver(
  mesh: Mesh,
  shape: WallShape,
  all: readonly WallShape[],
  corner: PlanPoint,
  color: Color,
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
  mesh: Mesh,
  { frame, length, height, wall }: Pick<WallShape, "frame" | "length" | "height" | "wall">,
  color: Color,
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
): Meshes {
  const result = meshes();
  for (const wall of plan.walls) {
    const shape = wallShape(plan, wall, footprint);
    for (const hole of holesIn(plan, shape, openings)) {
      const [x, z] = shape.yielding;
      for (const mesh of [result.solid, result.clear]) mesh.yielding = [x * WITHIN, z * WITHIN];
      buildOpening(result, shape, hole, stateOf(hole.opening));
    }
  }
  return result;
}

function buildOpening(
  { solid, clear }: Meshes,
  shape: WallShape,
  hole: Hole,
  { isOpen, closed }: OpeningState,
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
  if (opening.is_double) leaf(!isAtBegin, false);
  clear.litFrom = null;

  if (opening.shutter) buildShutter(solid, shape, hole, outwards, closed);
}

function buildShutter(
  mesh: Mesh,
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
  { solid, clear }: Meshes,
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

const ROOF_THICKNESS = 0.14;

/** A plate whose corners are counterclockwise from above. */
function plate(mesh: Mesh, top: readonly Vec3[], color: Color): void {
  const below = top.map(([x, y, z]): Vec3 => [x, y - ROOF_THICKNESS, z]);
  mesh.polygon(top, color);
  mesh.polygon([...below].reverse(), color);
  top.forEach((a, i) => {
    const next = (i + 1) % top.length;
    const [b, c, d] = [top[next], below[next], below[i]];
    if (b && c && d) mesh.polygon([d, c, b, a], color);
  });
}

/** That of a building needs walls up to it, this far inside of its edges. */
function buildRoof(mesh: Mesh, roof: Roof, over?: number): void {
  const { kind, x, y, angle, base, rise } = roof;
  const frame = new Frame(x, y, angle, base);
  const w = roof.width / 2;
  const d = roof.depth / 2;
  const color = ROOFS[roof.color ?? (kind === "flat" ? "gray" : "brown")];
  const at = (px: number, py: number, pz: number): Vec3 => frame.at(px, py, pz);
  if (roof.has_posts) {
    for (const side of [-1, 1]) {
      const post = side * (w - 0.1);
      mesh.box(frame, [post - 0.05, -base, d - 0.15], [post + 0.05, 0, d - 0.05], FRAME);
    }
  }
  if (kind === "flat") {
    mesh.box(frame, [-w, 0, -d], [w, Math.max(rise, 0.05), d], color);
    return;
  }
  if (kind === "shed") {
    plate(mesh, [at(-w, 0, d), at(w, 0, d), at(w, rise, -d), at(-w, rise, -d)], color);
    if (over !== undefined) closeShed(mesh, frame, w, d, rise, over);
    return;
  }
  const ridge = kind === "hip" ? Math.max(0, w - d) : w;
  plate(mesh, [at(-w, 0, d), at(w, 0, d), at(ridge, rise, 0), at(-ridge, rise, 0)], color);
  plate(mesh, [at(w, 0, -d), at(-w, 0, -d), at(-ridge, rise, 0), at(ridge, rise, 0)], color);
  if (kind === "hip") {
    plate(mesh, [at(w, 0, d), at(w, 0, -d), at(ridge, rise, 0)], color);
    plate(mesh, [at(-w, 0, -d), at(-w, 0, d), at(-ridge, rise, 0)], color);
    return;
  }
  // The wall below the ridge stands back, because the roof reaches over it.
  closeGable(mesh, at, w, d, rise, over ?? Math.min(0.4, w / 4, d / 4));
}

function closeGable(
  mesh: Mesh,
  at: (x: number, y: number, z: number) => Vec3,
  w: number,
  d: number,
  rise: number,
  over: number,
): void {
  const low = (rise * over) / d - ROOF_THICKNESS;
  for (const side of [-1, 1]) {
    const px = side * (w - over);
    const inner = px - side * 0.2;
    const front = d - over;
    const gable = (z: number): Vec3[] => [
      at(z, -0.3, side * front),
      at(z, -0.3, -side * front),
      at(z, low, -side * front),
      at(z, rise - ROOF_THICKNESS, 0),
      at(z, low, side * front),
    ];
    mesh.polygon(gable(px), WALLS.outer);
    mesh.polygon(gable(inner).reverse(), WALLS.outer);
  }
}

function closeShed(
  mesh: Mesh,
  frame: Frame,
  w: number,
  d: number,
  rise: number,
  over: number,
): void {
  const [right, front] = [w - over, d - over];
  const under = (z: number): number => (rise * (d - z)) / (2 * d) - ROOF_THICKNESS;
  const both = (corners: readonly Vec3[]): void => {
    mesh.polygon(corners, WALLS.outer);
    mesh.polygon([...corners].reverse(), WALLS.outer);
  };
  for (const x of [-right, right]) {
    both([
      frame.at(x, -0.3, front),
      frame.at(x, -0.3, -front),
      frame.at(x, under(-front), -front),
      frame.at(x, under(front), front),
    ]);
  }
  both([
    frame.at(right, -0.3, -front),
    frame.at(-right, -0.3, -front),
    frame.at(-right, under(-front), -front),
    frame.at(right, under(-front), -front),
  ]);
}

/** On a slope: x goes across it, y away from it, and z down. */
class Slope implements Place {
  private readonly from: Vec3;
  private readonly falls: number;
  private readonly slope: number;

  constructor(from: Vec3, falls: number, slope: number) {
    this.from = from;
    this.falls = (falls * Math.PI) / 180;
    this.slope = (slope * Math.PI) / 180;
  }

  at(x: number, y: number, z: number): Vec3 {
    const [cos, sin] = [Math.cos(this.falls), Math.sin(this.falls)];
    const flat = z * Math.cos(this.slope) + y * Math.sin(this.slope);
    return [
      this.from[0] + x * sin + flat * cos,
      this.from[1] + y * Math.cos(this.slope) - z * Math.sin(this.slope),
      this.from[2] - x * cos + flat * sin,
    ];
  }
}

function buildRoofPart({ solid, clear }: Meshes, { part, spot, isChosen }: PlacedPart): void {
  const { x, y, kind } = part;
  const { height, falls, slope } = spot;
  const rim = isChosen ? CHOSEN : METAL;
  if (kind === "chimney") {
    const top = part.height ?? 0.9;
    const frame = new Frame(x, y, falls, height);
    solid.box(frame, [-0.3, -1.2, -0.3], [0.3, top, 0.3], isChosen ? CHOSEN : WALLS.outer);
    solid.box(frame, [-0.36, top, -0.36], [0.36, top + 0.08, 0.36], DARK);
    return;
  }
  if (kind === "skylight") {
    const place = new Slope([x, height, y], falls, slope);
    solid.box(place, [-0.4, -0.05, -0.6], [0.4, 0.07, 0.6], isChosen ? CHOSEN : DARK);
    clear.box(place, [-0.33, 0.07, -0.53], [0.33, 0.09, 0.53], GLASS);
    solid.box(place, [-0.33, 0.069, -0.53], [0.33, 0.075, 0.53], PANELS);
    return;
  }
  buildPanels(solid, part, spot, rim);
}

function buildPanels(solid: Mesh, part: RoofPart, spot: RoofSpot, rim: Color): void {
  const { x, y } = part;
  const { height, falls, slope } = spot;
  const { columns = 1, rows = 1, is_landscape } = part;
  const [wide, high] = is_landscape ? [PANEL.height, PANEL.width] : [PANEL.width, PANEL.height];
  const isPutUp = slope < 3;
  const step = isPutUp ? rowStep(high) : high;
  const [cos, sin] = [Math.cos((falls * Math.PI) / 180), Math.sin((falls * Math.PI) / 180)];
  for (let row = 0; row < rows; row++) {
    const down = (row - (rows - 1) / 2) * step;
    const lift = isPutUp ? (high / 2) * Math.sin((PUT_UP * Math.PI) / 180) + 0.08 : 0;
    // On a slope, all rows lie in the same plane.
    const place = isPutUp
      ? new Slope([x + cos * down, height + lift, y + sin * down], falls, PUT_UP)
      : new Slope([x, height, y], falls, slope);
    const middle = isPutUp ? 0 : down;
    for (let column = 0; column < columns; column++) {
      const left = (column - columns / 2) * wide + 0.01;
      const [from, to] = [middle - high / 2 + 0.01, middle + high / 2 - 0.01];
      solid.box(place, [left, 0.05, from], [left + wide - 0.02, 0.1, to], rim);
      solid.box(
        place,
        [left + 0.03, 0.1, from + 0.03],
        [left + wide - 0.05, 0.106, to - 0.03],
        PANELS,
      );
    }
  }
}

/** Keeps the sun out of a floor whose ceiling is not drawn, so that it only shines in at windows. */
export function buildCeiling(plan: Plan, footprint: Outlines): Mesh {
  const mesh = new Mesh();
  for (const outline of footprint) mesh.slab(outline, plan.height - 0.02, plan.height, SLAB);
  return mesh;
}
