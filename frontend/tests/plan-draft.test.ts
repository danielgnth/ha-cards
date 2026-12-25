import { describe, expect, test } from "vitest";
import {
  dragged,
  drawnPlan,
  gripsOf,
  isUnchanged,
  newPlan,
  type PlanPart,
  partAt,
  withLight,
  withoutPart,
  withPart,
  withShape,
} from "../src/editor/plan-draft";
import type { DraftPlan } from "../src/editor/protocol.generated";

const plan: DraftPlan = {
  shapes: [
    { kind: "area", x: 0, y: 0, width: 24, height: 19 },
    { kind: "building", x: 4, y: 12, width: 10, height: 6 },
  ],
  lights: [{ entity: "light.a", x: 12, y: 8 }],
};
const house: PlanPart = { list: "shapes", index: 1 };
const lamp: PlanPart = { list: "lights", index: 0 };

test("begins with the lights that are there", () => {
  const lights = ["a", "b"].map((id) => ({ entity: `light.${id}`, name: id }));
  const begun = newPlan({ lighting: [{ lights }] });
  expect(begun.shapes).toEqual([{ kind: "room", x: 0, y: 0, width: 24, height: 19 }]);
  expect(begun.lights?.map(({ name, x }) => [name, x])).toEqual([
    ["a", 6],
    ["b", 18],
  ]);
  expect(newPlan({ is_page: true })).toMatchObject({ shapes: [{ kind: "area" }], lights: [] });
});

test("finds the light or the shape on top", () => {
  expect(partAt(plan, [12.8, 8.8])).toEqual(lamp);
  expect(partAt(plan, [5, 13])).toEqual(house);
  expect(partAt(plan, [20, 3])).toEqual({ list: "shapes", index: 0 });
  expect(partAt({}, [5, 5])).toBeUndefined();
});

test("a building is on top, whatever was drawn first", () => {
  const [lawn, building] = plan.shapes ?? [];
  if (!lawn || !building) throw new Error("Missing shapes");
  const reversed = { shapes: [building, lawn] };
  expect(partAt(reversed, [5, 13])).toEqual({ list: "shapes", index: 0 });
  expect(partAt(reversed, [20, 3])).toEqual({ list: "shapes", index: 1 });
});

test("new lights do not cover each other", () => {
  const small: DraftPlan = { shapes: [{ x: 0, y: 0, width: 10, height: 8 }] };
  const { lights = [] } = ["a", "b", "c", "d"].reduce(withLight, small);
  expect(lights[0]).toMatchObject({ x: 5, y: 4 });
  expect(new Set(lights.map(({ x, y }) => `${x} ${y}`)).size).toBe(4);
  expect(lights.every(({ x, y }) => x <= 10 && y <= 8)).toBe(true);
});

test("less than a step changes nothing", () => {
  expect(isUnchanged(plan, dragged(plan, lamp, "all", [12, 8], [12.2, 7.9]), lamp)).toBe(true);
  expect(isUnchanged(plan, dragged(plan, lamp, "all", [12, 8], [13, 8]), lamp)).toBe(false);
});

test("adds, changes and removes", () => {
  const more = withLight(withShape(plan, "room"), "light.b");
  expect([more.shapes?.length, more.lights?.length]).toEqual([3, 2]);
  expect(withPart(more, house, { name: "House" }).shapes?.[1]).toMatchObject({
    name: "House",
    x: 4,
  });
  expect(withoutPart(more, house).shapes).toHaveLength(2);
});

describe("dragging", () => {
  const drag = (
    part: PlanPart,
    grip: Parameters<typeof dragged>[2],
    from: number[],
    to: number[],
  ) => {
    const point = ([x = 0, y = 0]: number[]) => [x, y] as const;
    return dragged(plan, part, grip, point(from), point(to))[part.list]?.[part.index];
  };

  test("moves in steps, and never out of the plan", () => {
    expect(drag(house, "all", [5, 13], [7.2, 12.1])).toMatchObject({ x: 6, y: 11 });
    expect(drag(house, "all", [5, 13], [30, 30])).toMatchObject({ x: 14, y: 13, width: 10 });
    expect(drag(lamp, "all", [12, 8], [-5, 9])).toMatchObject({ x: 1, y: 9 });
  });

  test("pulls a corner while the opposite one stays", () => {
    const small = { x: 6, y: 14, width: 8, height: 4 };
    expect(drag(house, "nw", [4, 12], [6, 14])).toMatchObject(small);
    expect(drag(house, "se", [14, 18], [1, 1])).toMatchObject({ x: 4, y: 12, width: 1, height: 1 });
  });

  test("turns a beam and changes how far and wide it shines", () => {
    expect(drag(lamp, "reach", [20, 8], [17, 8])).toMatchObject({ reach: 5 });
    const beam = withPart(plan, lamp, { shape: "beam" });
    const turned = dragged(beam, lamp, "reach", [12, 0.5], [19.5, 8]).lights?.[0];
    expect(turned).toMatchObject({ direction: 90, reach: 8 });
    const wider = dragged(beam, lamp, "angle", [8, 2], [18, 2]).lights?.[0];
    expect(wider).toMatchObject({ angle: 90 });
  });
});

test("handles stay within the plan, however far a light reaches", () => {
  const far = withPart(plan, lamp, { shape: "beam", reach: 24, angle: 40 });
  const points = gripsOf(far, lamp).map(([, point]) => point);
  expect(points).toHaveLength(3);
  for (const [x, y] of points) {
    expect(x).toBeGreaterThan(0);
    expect(y).toBeGreaterThan(0);
  }
  expect(gripsOf(plan, house)).toHaveLength(4);
  expect(gripsOf(plan, { list: "lights", index: 9 })).toEqual([]);
});

test("is drawn with names, whatever a tap does later", () => {
  const drawn = drawnPlan({ ...plan, tap: "room" }, (id) => `The ${id}`);
  expect(drawn.tap).toBe("light");
  expect(drawn.lights[0]).toMatchObject({ name: "The light.a", shape: "around", reach: 8 });
});
