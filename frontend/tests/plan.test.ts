import { describe, expect, test } from "vitest";
import type { PlanLight } from "#domain";
import { lightOutline, lightsIn, PLAN_GRID, planBounds, touchArea } from "#domain";
import { planLight, planShape } from "./helpers";

type Points = readonly (readonly [number, number])[];

/** Whether a polygon contains a point: a ray from there crosses its edge an odd number of times. */
const covers = (area: Points, x: number, y: number): boolean =>
  area.filter(([toX, toY], index) => {
    const [fromX, fromY] = area[(index || area.length) - 1] ?? [toX, toY];
    return fromY > y !== toY > y && x < ((toX - fromX) * (y - fromY)) / (toY - fromY) + fromX;
  }).length %
    2 ===
  1;

describe("light", () => {
  test("shines as far as it reaches, in all directions", () => {
    const outline = lightOutline(planLight(), [], PLAN_GRID);
    expect([covers(outline, 12, 5.5), covers(outline, 12, 14.5)]).toEqual([true, true]);
    expect([covers(outline, 12, 4.5), covers(outline, 17.5, 10)]).toEqual([false, false]);
  });

  test("shines upwards in a beam", () => {
    const beam = planLight({ shape: "beam", reach: 8 });
    const outline = lightOutline(beam, [], PLAN_GRID);
    expect([covers(outline, 12, 4), covers(outline, 14, 5)]).toEqual([true, true]);
    expect([covers(outline, 12, 11), covers(outline, 18, 9)]).toEqual([false, false]);
    const right = lightOutline({ ...beam, direction: 90 }, [], PLAN_GRID);
    expect([covers(right, 18, 10), covers(right, 12, 4)]).toEqual([true, false]);
  });

  test("ends at the walls of its room and at a building, but not at an area", () => {
    const room = planShape({ width: 14, height: 19 });
    const wide = planLight({ reach: 10 });
    const inRoom = lightOutline(wide, [room], PLAN_GRID);
    expect([covers(inRoom, 13, 10), covers(inRoom, 15, 10)]).toEqual([true, false]);

    const shed = { x: 12, y: 5, width: 3, height: 2 };
    const besideShed = lightOutline(wide, [planShape({ ...shed, kind: "building" })], PLAN_GRID);
    // In its shadow, and next to that.
    expect([covers(besideShed, 13, 3), covers(besideShed, 10, 3)]).toEqual([false, true]);
    const onTerrace = lightOutline(wide, [planShape({ ...shed, kind: "area" })], PLAN_GRID);
    expect(covers(onTerrace, 13, 3)).toBe(true);
  });

  test("on the wall of a house shines away from it", () => {
    const house = planShape({ kind: "building", y: 13, height: 6 });
    const flood = planLight({ y: 13, shape: "beam", reach: 9 });
    const outline = lightOutline(flood, [house], PLAN_GRID);
    expect([covers(outline, 12, 6), covers(outline, 12, 14)]).toEqual([true, false]);
  });
});

test("a light on a wall shines into its room", () => {
  const rooms = [planShape({ width: 14 }), planShape({ x: 14, width: 10 })];
  const shines = (light: Partial<PlanLight>, x: number, y: number) =>
    covers(lightOutline(planLight({ reach: 6, ...light }), rooms, PLAN_GRID), x, y);
  expect(shines({ x: 0, shape: "beam", direction: 90 }, 5, 10)).toBe(true);
  expect(shines({ x: 24, y: 0 }, 21, 3)).toBe(true);
  // Between two rooms it belongs to the one on top.
  expect([shines({ x: 14 }, 17, 10), shines({ x: 14 }, 11, 10)]).toEqual([true, false]);
});

test("a tap belongs to the nearest light, unless it is far away", () => {
  const [left, right] = [planLight({ x: 10 }), planLight({ x: 14 })];
  const area = touchArea(left, [left, right], 4.5);
  expect([covers(area, 11.8, 10), covers(area, 12.2, 10)]).toEqual([true, false]);
  expect([covers(area, 6, 10), covers(area, 5, 10)]).toEqual([true, false]);
  // Two at the same place share it.
  expect(touchArea(left, [left, { ...left }], 4.5)).toHaveLength(24);
});

test("a light belongs to the room on top, and never to a building", () => {
  const shapes = [
    planShape(),
    planShape({ width: 14 }),
    planShape({ kind: "building", x: 11, y: 9, width: 3, height: 3 }),
  ];
  const plan = { name: null, tap: "room" as const, shapes, lights: [planLight()] };
  expect(shapes.map((shape) => lightsIn(shape, plan).length)).toEqual([0, 1, 0]);
});

test("only the part of the grid that is used is shown", () => {
  const shapes = [
    planShape({ x: 2, width: 6, height: 5 }),
    planShape({ x: 8, y: 3, width: 4, height: 4 }),
  ];
  expect(planBounds({ shapes, lights: [] })).toEqual({ x: 2, y: 0, width: 10, height: 7 });
  expect(planBounds({ shapes: [], lights: [planLight()] })).toMatchObject({ x: 8, width: 8 });
  expect(planBounds({ shapes: [], lights: [] })).toBe(PLAN_GRID);
  // A light outside of all shapes has to be seen as well.
  const outside = [planLight({ x: 18, y: 5 }), planLight({ x: 3, y: 1 })];
  expect(planBounds({ shapes, lights: outside })).toEqual({ x: 2, y: 0, width: 18, height: 7 });
});
