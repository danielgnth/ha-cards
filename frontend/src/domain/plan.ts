import type { PlanLight, PlanShape, RoomPlan } from "./protocol.generated";

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

type Point = readonly [x: number, y: number];
type Wall = readonly [from: Point, to: Point];

/** What plans are drawn on, in cells. As wide and high as fits the smallest display. */
export const PLAN_GRID: Box = { x: 0, y: 0, width: 24, height: 19 };
/** Around every shape, so that two rooms are as far apart as two cards. */
const INSET = 0.2;
export const CORNER = 0.6;
/** From a wall to a light on it. As much as a round corner takes away. */
const OFF_WALL = 0.25;
/** Shown around lights that are in none of the shapes, or if there are only lights. */
const SPACE = 2;
const SPACE_ALONE = 4;

const DEGREE = Math.PI / 180;
const FULL_TURN = 2 * Math.PI;
/** Of a round shape, or the end of a beam. */
const CURVE_STEPS = 48;
const CORNER_STEPS = 3;
/** Looks past both sides of a corner. */
const NUDGE = 1e-4;

/** The part of the grid that is used. */
export function planBounds({ shapes, lights }: Pick<RoomPlan, "shapes" | "lights">): Box {
  const space = shapes.length > 0 ? SPACE : SPACE_ALONE;
  const outside = lights
    .filter(({ x, y }) => !shapes.some((shape) => contains(shape, [x, y])))
    .map(({ x, y }) => ({ x: x - space, y: y - space, width: 2 * space, height: 2 * space }));
  const boxes: readonly Box[] = [...shapes, ...outside];
  if (boxes.length === 0) return PLAN_GRID;
  const x = Math.max(0, Math.min(...boxes.map((box) => box.x)));
  const y = Math.max(0, Math.min(...boxes.map((box) => box.y)));
  const right = Math.min(PLAN_GRID.width, Math.max(...boxes.map((box) => box.x + box.width)));
  const bottom = Math.min(PLAN_GRID.height, Math.max(...boxes.map((box) => box.y + box.height)));
  return { x, y, width: right - x, height: bottom - y };
}

/** Where a shape is drawn. */
export const drawnBox = ({ x, y, width, height }: Box): Box => ({
  x: x + INSET,
  y: y + INSET,
  width: Math.max(INSET, width - 2 * INSET),
  height: Math.max(INSET, height - 2 * INSET),
});

const contains = (box: Box, [x, y]: Point): boolean =>
  x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;

/** Rooms can overlap. A light belongs to the one on top. */
const placeOf = ({ x, y }: PlanLight, shapes: readonly PlanShape[]): PlanShape | undefined =>
  shapes.filter((shape) => shape.kind !== "building" && contains(shape, [x, y])).pop();

export const lightsIn = (shape: PlanShape, { shapes, lights }: RoomPlan): readonly PlanLight[] =>
  lights.filter((light) => placeOf(light, shapes) === shape);

/** Moves what is on a wall to its inner side. */
function inside(box: Box, [x, y]: Point): Point {
  const { x: left, y: top, width, height } = drawnBox(box);
  const within = (value: number, from: number, size: number): number =>
    Math.max(from + OFF_WALL, Math.min(from + size - OFF_WALL, value));
  return [within(x, left, width), within(y, top, height)];
}

/**
 * How far the light of a lamp gets, as a polygon: rays into all directions that end at the
 * first wall. Slow enough to do it only once for a plan, not whenever a light changes.
 */
export function lightOutline(light: PlanLight, shapes: readonly PlanShape[], within: Box): Point[] {
  const place = placeOf(light, shapes);
  const at = inside(within, inside(place?.kind === "room" ? place : within, [light.x, light.y]));
  const walls = shapes
    .filter(({ kind }) => kind !== "area")
    .filter((shape) => shape.kind === "room" || !contains(drawnBox(shape), at))
    .flatMap(wallsOf);
  walls.push(...wallsOf(within));

  const isBeam = light.shape === "beam";
  const spread = isBeam ? light.angle * DEGREE : FULL_TURN;
  const start = isBeam ? (light.direction - 90) * DEGREE - spread / 2 : 0;
  const turns = Array.from({ length: CURVE_STEPS + 1 }, (_, step) => (spread * step) / CURVE_STEPS);
  for (const [[x, y]] of walls) {
    const turn = Math.atan2(y - at[1], x - at[0]) - start;
    for (const nudged of [turn - NUDGE, turn, turn + NUDGE]) {
      const positive = ((nudged % FULL_TURN) + FULL_TURN) % FULL_TURN;
      if (positive < spread) turns.push(positive);
    }
  }
  const outline = turns
    .sort((a, b) => a - b)
    .map((turn) => rayEnd(at, start + turn, light.reach, walls));
  return isBeam ? [at, ...outline] : outline;
}

function wallsOf(shape: Box): Wall[] {
  const { x, y, width, height } = drawnBox(shape);
  const radius = Math.min(CORNER, width / 2, height / 2);
  const centers: readonly Point[] = [
    [x + width - radius, y + height - radius],
    [x + radius, y + height - radius],
    [x + radius, y + radius],
    [x + width - radius, y + radius],
  ];
  const corners = centers.flatMap(([centerX, centerY], quarter) =>
    Array.from({ length: CORNER_STEPS + 1 }, (_, step): Point => {
      const turn = (quarter + step / CORNER_STEPS) * (Math.PI / 2);
      return [centerX + Math.cos(turn) * radius, centerY + Math.sin(turn) * radius];
    }),
  );
  return corners.map((corner, index) => [corner, corners[(index + 1) % corners.length] ?? corner]);
}

function rayEnd([x, y]: Point, turn: number, reach: number, walls: readonly Wall[]): Point {
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  let distance = reach;
  for (const [[fromX, fromY], [toX, toY]] of walls) {
    const [wallX, wallY] = [toX - fromX, toY - fromY];
    const slope = cos * wallY - sin * wallX;
    if (Math.abs(slope) < 1e-9) continue;
    const hit = ((fromX - x) * wallY - (fromY - y) * wallX) / slope;
    const along = ((fromX - x) * sin - (fromY - y) * cos) / slope;
    if (hit > 0 && hit < distance && along >= 0 && along <= 1) distance = hit;
  }
  return [x + cos * distance, y + sin * distance];
}

/** Everything near a light that no other is nearer to, so that no tap has to be exact. */
export function touchArea(light: PlanLight, lights: readonly PlanLight[], radius: number): Point[] {
  const circle = Array.from({ length: 24 }, (_, step): Point => {
    const turn = (step / 24) * FULL_TURN;
    return [light.x + Math.cos(turn) * radius, light.y + Math.sin(turn) * radius];
  });
  return lights.reduce((area, other) => nearerTo(light, other, area), circle);
}

/** Cuts off what is on the other side of the middle between two lights. */
function nearerTo(light: PlanLight, other: PlanLight, area: readonly Point[]): Point[] {
  const [towardsX, towardsY] = [other.x - light.x, other.y - light.y];
  const middle = (towardsX * (other.x + light.x) + towardsY * (other.y + light.y)) / 2;
  if (towardsX === 0 && towardsY === 0) return [...area];
  const beyond = ([x, y]: Point): number => x * towardsX + y * towardsY - middle;
  return area.flatMap((point, index) => {
    const before = area[(index || area.length) - 1] ?? point;
    const [was, is] = [beyond(before), beyond(point)];
    const share = was / (was - is);
    const crossing: Point = [
      before[0] + (point[0] - before[0]) * share,
      before[1] + (point[1] - before[1]) * share,
    ];
    return [...(was > 0 !== is > 0 ? [crossing] : []), ...(is > 0 ? [] : [point])];
  });
}
