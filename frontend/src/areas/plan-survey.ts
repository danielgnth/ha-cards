import {
  type Building,
  type BuildingRoof,
  boxOf,
  buildingRoofs,
  footprintOf,
  type GroundGrid,
  groundOf,
  type House,
  type Neighbour,
  OVERHANG,
  onLot,
  type Plan,
  type PlanPoint,
  pointInPolygon,
  polygonArea,
  type RoofKind,
  roofAt,
  roundMm,
  type Surroundings,
  type Survey,
  type SurveyedBuilding,
  turner,
  WALL_SIZES,
  type Wall,
} from "#domain";

type Outline = readonly PlanPoint[];
type Triangle = readonly [Corner, Corner, Corner];
type Corner = readonly [x: number, y: number, height: number];

const STOREY = 2.75;
/** What is closer to straight than that was meant to be. */
const STRAIGHT = 7;
const SMALLEST_EDGE = 0.25;

const edgesOf = (outline: Outline): (readonly [PlanPoint, PlanPoint])[] =>
  outline.map((a, i) => [a, outline[(i + 1) % outline.length] ?? a] as const);

const lengthOf = (a: PlanPoint, b: PlanPoint): number => Math.hypot(b.x - a.x, b.y - a.y);

const signedArea = (outline: Outline): number =>
  edgesOf(outline).reduce((sum, [a, b]) => sum + a.x * b.y - b.x * a.y, 0) / 2;

/** Around several parts that touch each other. Those that do not stay on their own. */
export function joined(outlines: readonly Outline[]): Outline[] {
  const parts = outlines.map((o) => (signedArea(o) < 0 ? [...o].reverse() : o));
  const corners = parts.flat();
  const left = new Map<string, readonly [PlanPoint, PlanPoint]>();
  const key = (a: PlanPoint, b: PlanPoint): string =>
    [a.x, a.y, b.x, b.y].map((v) => Math.round(v * 20)).join();
  for (const [a, b] of parts.flatMap(edgesOf)) {
    const between = corners
      .filter((c) => isBetween(c, a, b))
      .sort((c, d) => lengthOf(a, c) - lengthOf(a, d));
    [...between, b].reduce((from, to) => {
      // Where two parts touch, there is an edge in each direction.
      if (lengthOf(from, to) > 0.03 && !left.delete(key(to, from)))
        left.set(key(from, to), [from, to]);
      return to;
    }, a);
  }
  return chained([...left.values()]);
}

function isBetween(c: PlanPoint, a: PlanPoint, b: PlanPoint): boolean {
  const length = lengthOf(a, b);
  const along = ((c.x - a.x) * (b.x - a.x) + (c.y - a.y) * (b.y - a.y)) / (length || 1);
  const off = ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / (length || 1);
  return Math.abs(off) < 0.05 && along > 0.05 && along < length - 0.05;
}

function chained(edges: (readonly [PlanPoint, PlanPoint])[]): Outline[] {
  const result: Outline[] = [];
  while (edges.length > 0) {
    const [first] = edges.splice(0, 1);
    if (!first) break;
    const outline = [first[0]];
    let end = first[1];
    for (;;) {
      const next = edges.findIndex(([a]) => lengthOf(a, end) < 0.06);
      const edge = next < 0 ? undefined : edges.splice(next, 1)[0];
      if (!edge) break;
      outline.push(edge[0]);
      end = edge[1];
    }
    // Holes go the other way around.
    if (outline.length >= 3 && signedArea(outline) > 0.5) result.push(outline);
  }
  return result.sort((a, b) => polygonArea(b) - polygonArea(a));
}

/** How far a building is turned, in whole degrees from -44 to 45. */
export function turnOfOutline(outline: Outline): number {
  let [sin, cos] = [0, 0];
  for (const [a, b] of edgesOf(outline)) {
    const angle = 4 * Math.atan2(b.y - a.y, b.x - a.x);
    sin += Math.sin(angle) * lengthOf(a, b);
    cos += Math.cos(angle) * lengthOf(a, b);
  }
  return Math.round((Math.atan2(sin, cos) * 45) / Math.PI);
}

/** Makes nearly straight walls straight, and leaves out what nobody would draw. */
export function straightened(outline: Outline): Outline {
  const points = simplified(outline);
  const place = { x: points.map(({ x }) => x), y: points.map(({ y }) => y) };
  for (const [axis, other] of [
    ["x", "y"],
    ["y", "x"],
  ] as const) {
    // All corners along a straight wall share its place.
    const group = points.map((_, i) => i);
    const find = (i: number): number => (group[i] === i ? i : find(group[i] ?? i));
    edgesOf(points).forEach(([a, b], i) => {
      const lean =
        (Math.atan2(Math.abs(b[axis] - a[axis]), Math.abs(b[other] - a[other])) * 180) / Math.PI;
      if (lean < STRAIGHT) group[find((i + 1) % points.length)] = find(i);
    });
    points.forEach((_, i) => {
      const members = points.flatMap((p, k) => (find(k) === find(i) ? [p[axis]] : []));
      place[axis][i] = members.reduce((sum, v) => sum + v, 0) / members.length;
    });
  }
  return simplified(
    points.map((_, i) => ({ x: roundMm(place.x[i] ?? 0), y: roundMm(place.y[i] ?? 0) })),
  );
}

function simplified(outline: Outline): PlanPoint[] {
  const points = [...outline];
  for (let i = 0; points.length > 4 && i < points.length; ) {
    const [a, b, c] = [
      points[(i + points.length - 1) % points.length],
      points[i],
      points[(i + 1) % points.length],
    ];
    if (!a || !b || !c) break;
    const off =
      Math.abs((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / (lengthOf(a, c) || 1);
    if (off < 0.12 || lengthOf(a, b) < SMALLEST_EDGE / 2) {
      points.splice(i, 1);
      i = Math.max(0, i - 1);
    } else i++;
  }
  return points;
}

/** From the outside of the walls to their middle. */
export function inset(outline: Outline, by: number): Outline {
  const sides = edgesOf(outline).map(([a, b]) => {
    const length = lengthOf(a, b) || 1;
    // Clockwise as seen on the screen, so that inside is on the right.
    const [nx, ny] = [-(b.y - a.y) / length, (b.x - a.x) / length];
    return {
      x: a.x + nx * by,
      y: a.y + ny * by,
      dx: (b.x - a.x) / length,
      dy: (b.y - a.y) / length,
    };
  });
  return outline.map((corner, i) => {
    const [before, after] = [sides[(i + sides.length - 1) % sides.length], sides[i]];
    if (!before || !after) return corner;
    const cross = before.dx * after.dy - before.dy * after.dx;
    if (Math.abs(cross) < 0.05) return { x: roundMm(after.x), y: roundMm(after.y) };
    const t = ((after.x - before.x) * after.dy - (after.y - before.y) * after.dx) / cross;
    return { x: roundMm(before.x + before.dx * t), y: roundMm(before.y + before.dy * t) };
  });
}

const trianglesOf = ({ roof }: Neighbour): Triangle[] => {
  const corner = (i: number): Corner => [roof[i] ?? 0, roof[i + 1] ?? 0, roof[i + 2] ?? 0];
  return Array.from({ length: Math.floor(roof.length / 9) }, (_, i) => [
    corner(i * 9),
    corner(i * 9 + 3),
    corner(i * 9 + 6),
  ]);
};

/** How high a surveyed roof is at a place, or nothing next to it. */
function heightAt(triangles: readonly Triangle[], x: number, y: number): number | undefined {
  let highest: number | undefined;
  for (const [a, b, c] of triangles) {
    const all = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    if (Math.abs(all) < 1e-9) continue;
    const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / all;
    const v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / all;
    if (u < -0.001 || v < -0.001 || u + v > 1.001) continue;
    const height = u * a[2] + v * b[2] + (1 - u - v) * c[2];
    highest = Math.max(highest ?? height, height);
  }
  return highest;
}

/** The slope that most of the roof has, in degrees, without what is flat. */
function pitchOf(triangles: readonly Triangle[]): number {
  let [sum, all] = [0, 0];
  for (const [a, b, c] of triangles) {
    const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const normal = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx] as const;
    const size = Math.hypot(...normal);
    const slope = (Math.acos(Math.min(1, Math.abs(normal[2]) / (size || 1))) * 180) / Math.PI;
    if (slope < 5 || slope > 75) continue;
    sum += slope * size;
    all += size;
  }
  return all ? sum / all : 0;
}

export interface SurveyedSize {
  /** From the ground to where the roof begins. */
  readonly wallHeight: number;
  readonly floors: number;
  /** In square metres. */
  readonly area: number;
}

/** What one would guess about a building from outside. */
export function sizeOfSurveyed(building: SurveyedBuilding, zero: number): SurveyedSize {
  const area = building.outlines.reduce((sum, outline) => sum + polygonArea(outline), 0);
  const heights = building.outlines
    .flatMap(edgesOf)
    .map(([a, b]) => heightAt(trianglesOf(building), (a.x + b.x) / 2, (a.y + b.y) / 2))
    .filter((height) => height !== undefined)
    .sort((a, b) => a - b);
  // Gables reach higher than the walls, and annexes less.
  const eaves = heights[Math.floor(heights.length * 0.3)] ?? building.base + STOREY;
  const wallHeight = Math.max(2, eaves - zero);
  return { wallHeight, floors: Math.max(1, Math.round(wallHeight / STOREY)), area };
}

/** The ground around a building, which its ground floor is at. */
export function groundAt(building: SurveyedBuilding, grids: readonly GroundGrid[]): number {
  if (grids.length === 0) return building.base;
  const ground = groundOf(EMPTY, { x: 0, y: 0, grids, neighbours: [], sources: [] });
  const heights = building.outlines
    .flat()
    .map(({ x, y }) => ground.at(x, y))
    .sort((a, b) => a - b);
  return heights[Math.floor(heights.length / 2)] ?? building.base;
}

const EMPTY = { plans: [], buildings: [], north: 0 } as unknown as House;

export interface Wanted {
  readonly name: string;
  readonly kind: Building["kind"];
  readonly floors: number;
  readonly hasCellar: boolean;
  /** Of the floors, from the lowest one. */
  readonly floorNames: (level: number) => string;
  readonly makeId: (prefix: string) => string;
}

/** Draws a building as somebody would, from what is known about it from outside. */
export function drawnFrom(
  surveyed: SurveyedBuilding,
  wanted: Wanted,
  zero: number,
  ground: number,
): { readonly building: Building; readonly plans: readonly Plan[] } {
  const around = joined(surveyed.outlines);
  const outlines = around.length > 0 ? around : surveyed.outlines;
  const main = outlines[0] ?? [];
  const angle = turnOfOutline(main);
  const box = main.reduce(
    (sum, { x, y }) => ({ x: sum.x + x / main.length, y: sum.y + y / main.length }),
    { x: 0, y: 0 },
  );
  const pivot = { x: roundMm(box.x), y: roundMm(box.y) };
  const back = turner(-angle, pivot);
  const drawn = outlines.map((outline) =>
    inset(straightened(outline.map(back)), (WALL_SIZES.outer.thickness ?? 0.3) / 2),
  );
  const { wallHeight } = sizeOfSurveyed(surveyed, ground);
  const height = Math.min(6, Math.max(1.8, Math.round((wallHeight / wanted.floors) * 20) / 20));
  const elevation = Math.round((ground - zero) * 20) / 20;
  const base: Building = {
    id: wanted.makeId("bld"),
    name: wanted.name,
    kind: wanted.kind,
    ...(angle && { angle: (angle + 360) % 360, pivot }),
    ...(elevation && { elevation }),
  };
  const levels = Array.from({ length: wanted.floors }, (_, level) => level);
  if (wanted.hasCellar) levels.unshift(-1);
  const plans = levels.map(
    (level): Plan => ({
      id: wanted.makeId("plan"),
      name: wanted.floorNames(level),
      building: base.id,
      floor: null,
      level,
      height: level < 0 ? 2.3 : height,
      walls: drawn.flatMap((outline) => wallsAround(outline, wanted.makeId)),
      rooms: [],
      items: [],
      objects: [],
      roofs: [],
    }),
  );
  if (!surveyed.has_roof) return { building: base, plans };
  const roof = fittingRoof(base, plans, surveyed, ground);
  return { building: { ...base, roof }, plans };
}

const wallsAround = (outline: Outline, makeId: Wanted["makeId"]): Wall[] =>
  edgesOf(outline).map(([begin, end]) => ({ id: makeId("wall"), kind: "outer", begin, end }));

const KINDS: readonly RoofKind[] = ["gable", "hip", "shed", "flat"];

/** Tries all roofs that we can draw, and takes the one that is closest to the real one. */
function fittingRoof(
  building: Building,
  plans: readonly Plan[],
  surveyed: SurveyedBuilding,
  ground: number,
): BuildingRoof {
  const triangles = trianglesOf(surveyed);
  const real = pitchOf(triangles);
  const pitch = Math.round(Math.min(60, Math.max(5, real)));
  const { angle, pivot } = building;
  const move = angle && pivot ? turner(angle, pivot) : (p: PlanPoint) => p;
  const floors = plans.filter(({ level }) => level >= 0);
  const top = floors[floors.length - 1];
  const samples = top ? samplesIn(top.walls) : [];
  const below = floors.slice(0, -1).reduce((sum, { height }) => sum + height, 0);
  const known = samples.flatMap((point) => {
    const { x, y } = move(point);
    const height = heightAt(triangles, x, y);
    return height === undefined ? [] : [{ point, height: height - ground - below }];
  });
  const errorOf = (roof: BuildingRoof): number => {
    const house = { buildings: [{ ...building, roof }], plans: floors } as unknown as House;
    const roofs = buildingRoofs(house);
    const errors = known.map(({ point, height }) => {
      const spot = roofAt(roofs, floors, point);
      return spot && spot.planId === top?.id ? Math.abs(spot.height - height) : 3;
    });
    return errors.reduce((sum, e) => sum + e, 0) / (errors.length || 1);
  };
  const candidates = KINDS.flatMap((kind): BuildingRoof[] =>
    kind === "flat" || real === 0
      ? [{ kind: "flat", pitch: 30, turns: 0 }]
      : [0, 1, 2, 3].map((turns) => ({ kind, pitch, turns, overhang: OVERHANG[kind] })),
  );
  const [best] = candidates
    // Many look the same from both sides. Then it is not turned.
    .map((roof) => ({ roof, error: errorOf(roof) + roof.turns * 0.01 }))
    .sort((a, b) => a.error - b.error);
  return best?.roof ?? { kind: "gable", pitch, turns: 0 };
}

function samplesIn(walls: readonly Wall[]): PlanPoint[] {
  const xs = walls.map(({ begin }) => begin.x);
  const ys = walls.map(({ begin }) => begin.y);
  const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
  const [width, depth] = [Math.max(...xs) - x0, Math.max(...ys) - y0];
  return Array.from({ length: 144 }, (_, i) => ({
    x: x0 + (width * ((i % 12) + 0.5)) / 12,
    y: y0 + (depth * (Math.floor(i / 12) + 0.5)) / 12,
  }));
}

/** What is left of a survey once one's own buildings are drawn. `zero` is above sea level. */
export function surroundingsFrom(
  survey: Survey,
  own: readonly SurveyedBuilding[],
  zero: number,
  place: PlanPoint,
): Surroundings {
  const lower = (value: number): number => Math.round((value - zero) * 100) / 100;
  return {
    x: roundMm(place.x),
    y: roundMm(place.y),
    grids: survey.grids.map((grid) => ({ ...grid, heights: grid.heights.map(lower) })),
    neighbours: survey.buildings
      .filter((building) => !own.includes(building))
      .map(({ base, roof }) => ({
        base: lower(base),
        roof: roof.map((value, i) => (i % 3 === 2 ? lower(value) : value)),
      })),
    sources: survey.sources,
  };
}

/**
 * Where the middle of a survey is on the plot, and where north, so that one of its buildings stands
 * where somebody has already drawn it.
 */
export function placedAround(
  house: House,
  buildingId: string,
  surveyed: SurveyedBuilding,
): { readonly north: number; readonly place: PlanPoint } | undefined {
  const lot = onLot(house);
  const drawn = lot.plans
    .filter(({ building }) => building === buildingId)
    .sort((a, b) => Math.abs(a.level) - Math.abs(b.level))
    .map(footprintOf)
    .find((outlines) => outlines.length > 0);
  const mine = joined(drawn ?? [])[0] ?? drawn?.[0];
  const real = joined(surveyed.outlines)[0];
  if (!mine || !real) return undefined;
  const [here, there] = [middleOf(mine), middleOf(real)];
  const turn = turnOfOutline(mine) - turnOfOutline(real);
  const options = [0, 90, 180, 270].map((quarter) => {
    const north = (((turn + quarter) % 360) + 360) % 360;
    const move = turner(north, { x: 0, y: 0 });
    const middle = move(there);
    const place = { x: roundMm(here.x - middle.x), y: roundMm(here.y - middle.y) };
    const turned = real.map(move).map(({ x, y }) => ({ x: x + place.x, y: y + place.y }));
    const away = Math.abs(((north - house.north + 540) % 360) - 180);
    // Which way around it is only matters if both look alike.
    return { north, place, score: overlap(mine, turned) - away / 3600 };
  });
  return options.sort((a, b) => b.score - a.score)[0];
}

function middleOf(outline: Outline): PlanPoint {
  const { x0, y0, x1, y1 } = boxOf(outline);
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
}

/** How much of two outlines is the same, from 0 to 1. */
function overlap(a: Outline, b: Outline): number {
  const { x0, y0, x1, y1 } = boxOf([...a, ...b]);
  let [both, any] = [0, 0];
  for (let i = 0; i < 900; i++) {
    const point = [
      x0 + ((x1 - x0) * ((i % 30) + 0.5)) / 30,
      y0 + ((y1 - y0) * (Math.floor(i / 30) + 0.5)) / 30,
    ] as const;
    const [inA, inB] = [pointInPolygon(point, a), pointInPolygon(point, b)];
    if (inA && inB) both++;
    if (inA || inB) any++;
  }
  return any ? both / any : 0;
}
