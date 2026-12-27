import type { House, Plan, PlanPoint, Surroundings } from "#shared/domain";
import { roundMm } from "./geometry";
import { onLot, turner, turnPlan } from "./lot";
import { footprintOf } from "./roof";
import { buildingCenter, moveBuildingPlans, turnBuilding } from "./walls";

/** How far something is turned from the lines of the grid, from -45 to 44 degrees. */
export const offGrid = (degrees: number): number => ((((degrees + 45) % 90) + 90) % 90) - 45;

/** The direction that most of an outline has, in whole degrees from -45 to 44. */
export const turnOfOutline = (outline: readonly PlanPoint[]): number =>
  turnOfLines(outline.map((a, i) => [a, outline[(i + 1) % outline.length] ?? a]));

function turnOfLines(lines: readonly (readonly [PlanPoint, PlanPoint])[]): number {
  let [sin, cos] = [0, 0];
  for (const [a, b] of lines) {
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const angle = 4 * Math.atan2(dy, dx);
    sin += Math.sin(angle) * Math.hypot(dx, dy);
    cos += Math.cos(angle) * Math.hypot(dx, dy);
  }
  return offGrid(Math.round((Math.atan2(sin, cos) * 45) / Math.PI));
}

/** How far the walls of a building are off the grid on the plot, if it has any. */
export function turnOfBuilding(house: House, id: string): number | undefined {
  const plans = onLot(house)
    .plans.filter(({ building, walls }) => building === id && walls.length > 0)
    .sort((a, b) => Math.abs(a.level) - Math.abs(b.level));
  const outline = plans.flatMap(footprintOf)[0];
  if (outline) return turnOfOutline(outline);
  // Its walls may not be closed yet.
  const lines = plans.flatMap(({ walls }) => walls.map(({ begin, end }) => [begin, end] as const));
  return lines.length > 0 ? turnOfLines(lines) : undefined;
}

interface Plot {
  readonly house: House;
  readonly surroundings: Surroundings | null | undefined;
}

/**
 * Turns everything on the plot clockwise around a point, and north with it. So nothing changes but
 * the direction of the grid. The floors of a building stay as they are drawn.
 */
export function turnPlot(
  { house, surroundings }: Plot,
  degrees: number,
  center: PlanPoint,
  hasGarden = true,
): Plot {
  const by = ((Math.round(degrees) % 360) + 360) % 360;
  if (by === 0) return { house, surroundings };
  const turn = turner(by, center);
  const move = (point: PlanPoint): PlanPoint => {
    const { x, y } = turn(point);
    return { x: roundMm(x), y: roundMm(y) };
  };
  let next: House = { ...house, north: (house.north + by) % 360 };
  for (const { id, angle = 0 } of house.buildings) {
    const before = buildingCenter(house, id);
    if (!before) continue;
    const after = move(before);
    next = turnBuilding(next, id, angle + by);
    next = moveBuildingPlans(next, id, after.x - before.x, after.y - before.y);
  }
  if (hasGarden) {
    next = {
      ...next,
      plans: next.plans.map((plan) => (plan.building === null ? turnGarden(plan, by, move) : plan)),
    };
  }
  return { house: next, surroundings: surroundings && { ...surroundings, ...move(surroundings) } };
}

function turnGarden(plan: Plan, by: number, move: (point: PlanPoint) => PlanPoint): Plan {
  const { ground, picture } = plan;
  return {
    ...turnPlan(plan, by, move),
    ...(ground && { ground: ground.map((point) => ({ ...point, ...move(point) })) }),
    // A picture always lies straight, so it can only go along.
    ...(picture && { picture: { ...picture, ...movedPicture(picture, move) } }),
  };
}

function movedPicture(
  { x, y, width, height }: NonNullable<Plan["picture"]>,
  move: (point: PlanPoint) => PlanPoint,
): PlanPoint {
  const middle = move({ x: x + width / 2, y: y + height / 2 });
  return { x: roundMm(middle.x - width / 2), y: roundMm(middle.y - height / 2) };
}

/** Turns the plot so that a building stands along the grid. */
export function alignPlot(plot: Plot, building: string, hasGarden = true): Plot {
  const off = turnOfBuilding(plot.house, building);
  const center = buildingCenter(plot.house, building);
  return off && center ? turnPlot(plot, -off, center, hasGarden) : plot;
}
