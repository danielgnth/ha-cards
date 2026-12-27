import type { Building, BuildingRoof, Plan, PlanPoint, Roof } from "./house.generated";
import { findRoomFaces } from "./plan-faces";
import { isIndoorRoom, pointInPolygon } from "./plan-geometry";
import { turner } from "./plan-lot";
import type { PlanHouse } from "./protocol.generated";

/** Over the outer side of a wall. */
export const OVERHANG = { flat: 0.1, shed: 0.35, gable: 0.35, hip: 0.35 } as const;
const THICKNESS = 0.14;
const HALF_WALL = 0.15;
const SMALLEST = 0.6;
const MOST_PARTS = 8;

type Side = "left" | "right" | "top" | "bottom";
const SIDES: readonly Side[] = ["left", "right", "top", "bottom"];
type Outline = readonly PlanPoint[];

/** In whole cells of the grid. The ends do not belong to it. */
interface Block {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/** What is drawn of the roof of a building. */
export interface RoofShape extends Roof {
  /** How far it reaches over the middle of the walls below, from which they are closed. */
  readonly over: number;
}

interface Part extends Block {
  /** Where it goes into a larger one. */
  readonly inner?: Side | undefined;
}

/** What a building of this kind has unless somebody chose something else. */
export function roofOf({ kind, roof }: Building): BuildingRoof | null {
  if (kind === "apartment") return null;
  if (roof) return roof;
  if (kind === "garage") return { kind: "flat", pitch: 30, turns: 0 };
  return kind === "shed"
    ? { kind: "shed", pitch: 10, turns: 0 }
    : { kind: "gable", pitch: 35, turns: 0 };
}

export const footprintOf = (plan: Plan): readonly Outline[] => {
  const faces = findRoomFaces(plan);
  if (faces.length > 0) return faces.map(({ outline }) => outline);
  return plan.rooms.filter(isIndoorRoom).map(({ outline }) => outline);
};

/**
 * The roofs of all buildings, by the floor they lie on. They follow the walls as they are drawn, and
 * turn with their building if they are wanted as they stand on the plot.
 */
export function buildingRoofs(
  house: PlanHouse,
  isOnLot = false,
): ReadonlyMap<string, readonly RoofShape[]> {
  const result = new Map<string, readonly RoofShape[]>();
  for (const building of house.buildings) {
    const look = roofOf(building);
    if (!look) continue;
    const floors = house.plans
      .filter((p) => p.building === building.id && p.level >= 0)
      .sort((a, b) => a.level - b.level)
      .map((plan) => ({ plan, outlines: footprintOf(plan) }))
      .filter(({ outlines }) => outlines.length > 0);
    floors.forEach(({ plan, outlines }, i) => {
      const above = floors[i + 1];
      const covered = above
        ? [...above.outlines, ...above.plan.rooms.map(({ outline }) => outline)]
        : [];
      // What a smaller floor above leaves free is covered as well.
      const { overhang: _overhang, ...rest } = look;
      const own = above ? { ...rest, kind: "flat" as const } : look;
      const shapes = roofsOn(plan, outlines, covered, own);
      const { angle, pivot } = building;
      if (!isOnLot || !angle || !pivot) {
        result.set(plan.id, shapes);
        return;
      }
      const move = turner(angle, pivot);
      const turned = shapes.map((s) => ({ ...s, ...move(s), angle: (s.angle + angle) % 360 }));
      result.set(plan.id, turned);
    });
  }
  return result;
}

function roofsOn(
  plan: Plan,
  outlines: readonly Outline[],
  covered: readonly Outline[],
  look: BuildingRoof,
): RoofShape[] {
  const degrees = directionOf(plan);
  const cos = Math.cos((degrees * Math.PI) / 180);
  const sin = Math.sin((degrees * Math.PI) / 180);
  const turned = ({ x, y }: PlanPoint): PlanPoint => ({
    x: x * cos + y * sin,
    y: y * cos - x * sin,
  });
  const grid = new Grid(
    outlines.map((outline) => outline.map(turned)),
    covered.map((outline) => outline.map(turned)),
  );
  const parts = grid.parts(look.kind === "flat" || look.kind === "shed");
  const slope = Math.tan((look.pitch * Math.PI) / 180);
  const isFlat = look.kind === "flat";
  const over = (look.overhang ?? OVERHANG[look.kind]) + HALF_WALL;
  const main = parts[0];
  const [mx0 = 0, mx1 = 0, my0 = 0, my1 = 0] = main ? grid.extent(main, look.kind, over) : [];
  return parts.map((part, i): RoofShape => {
    const [x0, x1, y0, y1] = grid.extent(part, look.kind, over);
    const [wide, deep] = [x1 - x0, y1 - y0];
    // All parts of a shed roof fall in the same direction.
    const isDeep = look.kind === "shed" ? my1 - my0 > mx1 - mx0 : deep > wide;
    // The ridge of a hip roof always follows the longer side.
    const turns = look.kind === "hip" ? 0 : look.turns;
    const quarters = quartersOf(part, isDeep, turns);
    const [width, depth] = quarters % 2 === 1 ? [deep, wide] : [wide, deep];
    const [x, y] = [(x0 + x1) / 2, (y0 + y1) / 2];
    return {
      id: `${plan.id}-roof-${i}`,
      kind: look.kind,
      x: x * cos - y * sin,
      y: x * sin + y * cos,
      width,
      depth,
      angle: (degrees + quarters * 90) % 360,
      base: isFlat ? plan.height : plan.height + THICKNESS - slope * (over - HALF_WALL),
      over,
      ...(look.color && { color: look.color }),
      rise: isFlat ? 0.22 : slope * (look.kind === "shed" ? depth : depth / 2),
    };
  });
}

/** The ridge follows the longer side. That of a wing leads into the larger roof. */
function quartersOf({ inner }: Part, isDeep: boolean, turns: number): number {
  if (inner) return inner === "top" || inner === "bottom" ? 1 : 0;
  return (Number(isDeep) + turns) % 4;
}

/** Of the longest wall, as a house can stand askew. */
function directionOf(plan: Plan): number {
  let longest = 0;
  let direction = 0;
  for (const { kind, begin, end } of plan.walls) {
    const length = Math.hypot(end.x - begin.x, end.y - begin.y);
    if (kind !== "outer" || length <= longest + 0.01) continue;
    longest = length;
    direction = (Math.atan2(end.y - begin.y, end.x - begin.x) * 180) / Math.PI;
  }
  return ((direction % 90) + 90) % 90;
}

/** Divides a floor along all of its corners, to find the rectangles it consists of. */
class Grid {
  private readonly xs: readonly number[];
  private readonly ys: readonly number[];
  private readonly free: boolean[][];
  private owner = new Map<string, Block>();
  private readonly outlines: readonly Outline[];

  constructor(outlines: readonly Outline[], covered: readonly Outline[]) {
    this.outlines = outlines;
    const points = [...outlines, ...covered].flat();
    this.xs = lines(points.map(({ x }) => x));
    this.ys = lines(points.map(({ y }) => y));
    this.free = this.cells(
      (x, y) => this.isInside(x, y) && !covered.some((o) => pointInPolygon([x, y], o)),
    );
  }

  private isInside(x: number, y: number): boolean {
    return this.outlines.some((o) => pointInPolygon([x, y], o));
  }

  private cells(test: (x: number, y: number) => boolean): boolean[][] {
    return this.ys
      .slice(1)
      .map((y1, j) =>
        this.xs
          .slice(1)
          .map((x1, i) => test(((this.xs[i] ?? 0) + x1) / 2, ((this.ys[j] ?? 0) + y1) / 2)),
      );
  }

  /** The largest rectangle first, then what sticks out of it. */
  parts(isSimple: boolean): Part[] {
    const open = this.free.map((row) => [...row]);
    const owner = new Map<string, Block>();
    const result: Part[] = [];
    while (result.length < MOST_PARTS) {
      const block = this.largest(open);
      if (!block) break;
      for (const [i, j] of cellsOf(block)) (open[j] ?? [])[i] = false;
      const [x0, x1, y0, y1] = this.box(block);
      if (x1 - x0 < SMALLEST || y1 - y0 < SMALLEST) continue;
      const inner = isSimple ? undefined : this.innerSide(block, owner);
      for (const [i, j] of cellsOf(block)) owner.set(`${i},${j}`, block);
      result.push({ ...block, inner });
    }
    this.owner = owner;
    return result;
  }

  private largest(open: readonly (readonly boolean[])[]): Block | undefined {
    let best: Block | undefined;
    let most = 0;
    const corners = cellsOf({ left: 0, right: this.xs.length - 1, top: 0, bottom: open.length });
    for (const [left, top] of corners) {
      for (const block of this.blocksFrom(open, left, top)) {
        const [x0, x1, y0, y1] = this.box(block);
        const size = (x1 - x0) * (y1 - y0);
        if (size > most + 1e-6) [most, best] = [size, block];
      }
    }
    return best;
  }

  /** The widest one of each height that begins in this cell. */
  private *blocksFrom(
    open: readonly (readonly boolean[])[],
    left: number,
    top: number,
  ): Generator<Block> {
    let right = this.xs.length - 1;
    for (let bottom = top; bottom < open.length; bottom++) {
      let end = left;
      while (end < right && open[bottom]?.[end]) end++;
      if (end === left) return;
      right = end;
      yield { left, right, top, bottom: bottom + 1 };
    }
  }

  private box({ left, right, top, bottom }: Block): [number, number, number, number] {
    const { xs, ys } = this;
    return [xs[left] ?? 0, xs[right] ?? 0, ys[top] ?? 0, ys[bottom] ?? 0];
  }

  /** The side along which it touches the others most. */
  private innerSide(block: Block, owner: ReadonlyMap<string, Block>): Side | undefined {
    let longest = 0;
    let result: Side | undefined;
    for (const side of SIDES) {
      const length = neighbors(block, side)
        .filter(([i, j]) => owner.has(`${i},${j}`))
        .reduce((sum, [i, j]) => {
          const [x0, x1, y0, y1] = this.box({ left: i, right: i + 1, top: j, bottom: j + 1 });
          return sum + (side === "left" || side === "right" ? y1 - y0 : x1 - x0);
        }, 0);
      if (length > longest + 1e-6) [longest, result] = [length, side];
    }
    return result;
  }

  /** From wall to wall and a little further, and into the roof that it leads to. */
  extent(part: Part, kind: BuildingRoof["kind"], over: number): [number, number, number, number] {
    const [x0, x1, y0, y1] = this.box(part);
    const into = (side: Side): number => {
      if (part.inner !== side) return over;
      const other = neighbors(part, side)
        .map(([i, j]) => this.owner.get(`${i},${j}`))
        .find((b) => b !== undefined);
      if (!other) return over;
      const [ox0, ox1, oy0, oy1] = this.box(other);
      const isWide = side === "left" || side === "right";
      const deep = isWide ? ox1 - ox0 : oy1 - oy0;
      const own = isWide ? y1 - y0 : x1 - x0;
      return deep / 2 + (kind === "hip" ? Math.min(own, deep) / 2 : 0);
    };
    return [x0 - into("left"), x1 + into("right"), y0 - into("top"), y1 + into("bottom")];
  }
}

function lines(values: readonly number[]): number[] {
  const result: number[] = [];
  for (const value of [...values].sort((a, b) => a - b)) {
    if (value - (result[result.length - 1] ?? Number.NEGATIVE_INFINITY) > 0.05) result.push(value);
  }
  // A round tower has too many corners. Every other one is enough for its roof.
  while (result.length > 40) {
    for (let i = result.length - 2; i > 0; i -= 2) result.splice(i, 1);
  }
  return result;
}

function* cellsOf({ left, right, top, bottom }: Block): Generator<[number, number]> {
  for (let j = top; j < bottom; j++) for (let i = left; i < right; i++) yield [i, j];
}

function neighbors({ left, right, top, bottom }: Block, side: Side): [number, number][] {
  const isWide = side === "left" || side === "right";
  const fixed = { left: left - 1, right, top: top - 1, bottom }[side];
  const [from, to] = isWide ? [top, bottom] : [left, right];
  return Array.from({ length: to - from }, (_, k) =>
    isWide ? [fixed, from + k] : [from + k, fixed],
  );
}

export interface RoofSpot {
  /** The floor the roof lies on. */
  readonly planId: string;
  /** Above that floor. */
  readonly height: number;
  /** In degrees, clockwise, to where the roof falls. */
  readonly falls: number;
  /** In degrees. */
  readonly slope: number;
}

/** What is on top at a point of a building, if anything. */
export function roofAt(
  roofs: ReadonlyMap<string, readonly RoofShape[]>,
  plans: readonly Plan[],
  { x, y }: PlanPoint,
): RoofSpot | undefined {
  // Floors above come later, and cover the ones below.
  for (const plan of [...plans].sort((a, b) => b.level - a.level)) {
    const spots = (roofs.get(plan.id) ?? []).flatMap((roof) => spotOn(roof, x, y) ?? []);
    const [top] = spots.sort((a, b) => b.height - a.height);
    if (top) return { ...top, planId: plan.id };
  }
  return undefined;
}

function spotOn(roof: RoofShape, x: number, y: number): Omit<RoofSpot, "planId"> | undefined {
  const angle = (roof.angle * Math.PI) / 180;
  const [dx, dy] = [x - roof.x, y - roof.y];
  const along = dx * Math.cos(angle) + dy * Math.sin(angle);
  const across = dy * Math.cos(angle) - dx * Math.sin(angle);
  const [w, d] = [roof.width / 2, roof.depth / 2];
  if (Math.abs(along) > w || Math.abs(across) > d) return undefined;
  const { kind, base, rise } = roof;
  if (kind === "flat") return { height: base + rise, falls: roof.angle + 90, slope: 0 };
  if (kind === "shed") {
    const slope = (Math.atan2(rise, 2 * d) * 180) / Math.PI;
    return { height: base + (rise * (d - across)) / (2 * d), falls: roof.angle + 90, slope };
  }
  const down = Math.abs(across) / d;
  // How long the slope at the ends of a hip roof is.
  const run = Math.min(w, d);
  const out = kind === "hip" ? Math.max(0, (Math.abs(along) - (w - run)) / run) : 0;
  const isEnd = out > down;
  return {
    height: base + rise * (1 - Math.max(down, out)),
    falls: roof.angle + (isEnd ? (along >= 0 ? 0 : 180) : across >= 0 ? 90 : 270),
    slope: (Math.atan2(rise, isEnd ? run : d) * 180) / Math.PI,
  };
}
