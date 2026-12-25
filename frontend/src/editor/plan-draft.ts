import { type Box, drawnBox, PLAN_GRID, type RoomPlan, type ShapeKind } from "#domain";
import { lightsOf } from "./draft";
import {
  DEFAULTS,
  type DraftPlan,
  type DraftPlanLight,
  type DraftShape,
  type RoomConfig,
} from "./protocol.generated";

export type Point = readonly [x: number, y: number];

/** Something on a plan that is chosen: a shape or a light. */
export interface PlanPart {
  readonly list: "shapes" | "lights";
  readonly index: number;
}

/** What is dragged of it: all, a corner of a shape, or how far and wide a light shines. */
export type Grip = "all" | "nw" | "ne" | "se" | "sw" | "reach" | "angle";

const SMALLEST = 1;
const DEGREES = 180 / Math.PI;
/** Handles of what goes beyond the plan stay this far within. */
const EDGE = 0.5;
/** Around a light, in cells. */
const LIGHT_SIZE = 1.4;
/** Closer to the edge, its icon would be cut off. */
const LIGHT_EDGE = 1;
/** Between a new light and the others. */
const DISTANCE = 3;

const shapesOf = ({ shapes = [] }: DraftPlan): readonly DraftShape[] => shapes;
const planLights = ({ lights = [] }: DraftPlan): readonly DraftPlanLight[] => lights;
const clamp = (value: number, low: number, high: number): number =>
  Math.max(low, Math.min(high, value));
const snap = (value: number, step = 0.5): number => Math.round(value / step) * step;

/** To begin with: one room or garden, with the first lights that are there already. */
export function newPlan(config: RoomConfig): DraftPlan {
  const lights = lightsOf(config).slice(0, 4);
  const { width, height } = PLAN_GRID;
  return {
    shapes: [{ kind: config.is_page ? "area" : "room", x: 0, y: 0, width, height }],
    lights: lights.map(({ entity, name, icon }, index) => ({
      entity,
      ...(name && { name }),
      ...(icon && { icon }),
      x: snap((width * (index + 0.5)) / lights.length),
      y: snap(height / 2),
    })),
  };
}

export const withShape = (plan: DraftPlan, kind: ShapeKind): DraftPlan => ({
  ...plan,
  shapes: [...shapesOf(plan), { kind, x: 8, y: 6, width: 8, height: 6 }],
});

export function withLight(plan: DraftPlan, entity: string): DraftPlan {
  const [x, y] = freePlace(plan);
  return { ...plan, lights: [...planLights(plan), { entity, x, y }] };
}

/** Next to the middle of the first shape, and not on top of another light. */
function freePlace(plan: DraftPlan): Point {
  const { x, y, width, height } = shapesOf(plan)[0] ?? PLAN_GRID;
  const [middleX, middleY] = [snap(x + width / 2), snap(y + height / 2)];
  const steps = [0, 1, -1, 2, -2, 3, -3].map((step) => step * DISTANCE);
  const places = steps
    .flatMap((down) => steps.map((across): Point => [middleX + across, middleY + down]))
    .filter(([toX, toY]) => toX >= x && toX <= x + width && toY >= y && toY <= y + height);
  const isFree = ([toX, toY]: Point): boolean =>
    planLights(plan).every((light) => Math.hypot(light.x - toX, light.y - toY) >= DISTANCE);
  return places.find(isFree) ?? [middleX, middleY];
}

export function withPart(
  plan: DraftPlan,
  { list, index }: PlanPart,
  changes: Partial<DraftShape> | Partial<DraftPlanLight>,
): DraftPlan {
  const parts: readonly object[] = plan[list] ?? [];
  return {
    ...plan,
    [list]: parts.map((part, at) => (at === index ? { ...part, ...changes } : part)),
  };
}

export function withoutPart(plan: DraftPlan, { list, index }: PlanPart): DraftPlan {
  const parts: readonly object[] = plan[list] ?? [];
  return { ...plan, [list]: parts.filter((_, at) => at !== index) };
}

/** What is at a point: the nearest light, or the shape on top. The last of several lights. */
export function partAt(plan: DraftPlan, [x, y]: Point): PlanPart | undefined {
  const distances = planLights(plan).map((light) => Math.hypot(light.x - x, light.y - y));
  const nearest = Math.min(...distances);
  if (nearest < LIGHT_SIZE) return { list: "lights", index: distances.lastIndexOf(nearest) };
  const hit = shapesOf(plan).map(
    (box) => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height,
  );
  // Buildings are drawn above everything else.
  const building = hit.map((isHit, at) => isHit && kindAt(plan, at) === "building");
  const index = building.includes(true) ? building.lastIndexOf(true) : hit.lastIndexOf(true);
  return index < 0 ? undefined : { list: "shapes", index };
}

const kindAt = (plan: DraftPlan, index: number): ShapeKind =>
  shapesOf(plan)[index]?.kind ?? DEFAULTS.DraftShape.kind;

/** Whether a part is the same in both, as after it was dragged by less than a step. */
export function isUnchanged(
  before: DraftPlan,
  after: DraftPlan,
  { list, index }: PlanPart,
): boolean {
  const [was, is] = [before[list]?.[index], after[list]?.[index]];
  return JSON.stringify(was) === JSON.stringify(is);
}

/** The plan after something was dragged from one point to another. */
export function dragged(
  plan: DraftPlan,
  part: PlanPart,
  grip: Grip,
  from: Point,
  to: Point,
): DraftPlan {
  if (part.list === "shapes") {
    const shape = shapesOf(plan)[part.index];
    if (!shape) return plan;
    return withPart(
      plan,
      part,
      grip === "all" ? movedBox(shape, from, to) : resized(shape, grip, to),
    );
  }
  const light = planLights(plan)[part.index];
  if (!light) return plan;
  if (grip === "all") {
    const { x, y } = movedBox({ ...light, width: 0, height: 0 }, from, to);
    return withPart(plan, part, {
      x: clamp(x, LIGHT_EDGE, PLAN_GRID.width - LIGHT_EDGE),
      y: clamp(y, LIGHT_EDGE, PLAN_GRID.height - LIGHT_EDGE),
    });
  }
  return withPart(plan, part, turned(light, grip, from, to));
}

function movedBox({ x, y, width, height }: Box, from: Point, to: Point): Box {
  return {
    x: clamp(snap(x + to[0] - from[0]), 0, PLAN_GRID.width - width),
    y: clamp(snap(y + to[1] - from[1]), 0, PLAN_GRID.height - height),
    width,
    height,
  };
}

function resized({ x, y, width, height }: Box, grip: Grip, to: Point): Box {
  const [right, bottom] = [x + width, y + height];
  const toX = clamp(snap(to[0]), 0, PLAN_GRID.width);
  const toY = clamp(snap(to[1]), 0, PLAN_GRID.height);
  const left = grip.endsWith("w") ? Math.min(toX, right - SMALLEST) : x;
  const top = grip.startsWith("n") ? Math.min(toY, bottom - SMALLEST) : y;
  return {
    x: left,
    y: top,
    width: (grip.endsWith("e") ? Math.max(toX, x + SMALLEST) : right) - left,
    height: (grip.startsWith("s") ? Math.max(toY, y + SMALLEST) : bottom) - top,
  };
}

function turned(
  light: DraftPlanLight,
  grip: Grip,
  from: Point,
  to: Point,
): Partial<DraftPlanLight> {
  const { shape, reach, direction, x, y } = { ...DEFAULTS.DraftPlanLight, ...light };
  const heading = (Math.atan2(to[0] - x, y - to[1]) * DEGREES + 360) % 360;
  if (grip === "angle") {
    const side = Math.abs(((heading - direction + 540) % 360) - 180);
    return { angle: clamp(snap(side * 2, 5), 10, 180) };
  }
  // The handle can be closer than the light reaches, so only the way it goes counts.
  const way = Math.hypot(to[0] - x, to[1] - y) - Math.hypot(from[0] - x, from[1] - y);
  const further = { reach: clamp(snap(reach + way), 2, PLAN_GRID.width) };
  return shape === "beam" ? { ...further, direction: snap(heading, 5) % 360 } : further;
}

/** Where the handles of a part are. */
export function gripsOf(
  plan: DraftPlan,
  { list, index }: PlanPart,
): readonly (readonly [Grip, Point])[] {
  if (list === "shapes") {
    const shape = shapesOf(plan)[index];
    if (!shape) return [];
    const { x, y, width, height } = drawnBox(shape);
    return [
      ["nw", [x, y]],
      ["ne", [x + width, y]],
      ["se", [x + width, y + height]],
      ["sw", [x, y + height]],
    ];
  }
  const light = planLights(plan)[index];
  if (!light) return [];
  const { shape, reach, angle, direction, x, y } = { ...DEFAULTS.DraftPlanLight, ...light };
  if (shape === "around") {
    return [["reach", endOf([x, y], x > PLAN_GRID.width / 2 ? 270 : 90, reach)]];
  }
  return [
    ["reach", endOf([x, y], direction, reach)],
    ["angle", endOf([x, y], direction - angle / 2, reach)],
    ["angle", endOf([x, y], direction + angle / 2, reach)],
  ];
}

function endOf([x, y]: Point, direction: number, reach: number): Point {
  const [towardsX, towardsY] = [Math.sin(direction / DEGREES), -Math.cos(direction / DEGREES)];
  const until = (at: number, towards: number, size: number): number =>
    Math.abs(towards) < 0.01 ? reach : ((towards > 0 ? size - EDGE : EDGE) - at) / towards;
  const length = Math.min(
    reach,
    until(x, towardsX, PLAN_GRID.width),
    until(y, towardsY, PLAN_GRID.height),
  );
  return [x + towardsX * length, y + towardsY * length];
}

/** As displays would receive it, except for icons, which only Home Assistant can look up. */
export function drawnPlan(plan: DraftPlan, nameOf: (entity: string) => string): RoomPlan {
  return {
    name: null,
    // Every light has to be there to choose it, whatever a tap does later.
    tap: "light",
    shapes: shapesOf(plan).map((shape) => ({
      ...DEFAULTS.DraftShape,
      ...shape,
      name: shape.name || null,
      icon: null,
      action: null,
    })),
    lights: planLights(plan).map((light) => ({
      ...DEFAULTS.DraftPlanLight,
      ...light,
      name: light.name || nameOf(light.entity),
      icon: null,
    })),
  };
}
