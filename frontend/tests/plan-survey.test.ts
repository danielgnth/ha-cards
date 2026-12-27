import { describe, expect, test } from "vitest";
import { buildNeighbours } from "../src/features/house3d/terrain";
import { drawFromMap, type MapNames, surroundFromMap } from "../src/features/map-import/edits";
import { parsePlace } from "../src/features/map-import/map-import";
import { joined, sizeOfSurveyed } from "../src/features/map-import/survey";
import type { House, Plan, PlanPoint, Survey, SurveyedBuilding } from "../src/shared/domain";
import {
  buildingCenter,
  buildingRoofs,
  footprintOf,
  groundOf,
  onLot,
  turner,
  turnOfBuilding,
  turnPlot,
} from "../src/shared/house";
import { sampleHouse } from "./sample-house";

type Corner = readonly [x: number, y: number, z: number];

/** A house of 10 by 8 metres that is turned, on ground at 100 m, with a gable of 45 degrees. */
function gable(degrees: number, x = 0, y = 0): SurveyedBuilding {
  const move = turner(degrees, { x: 0, y: 0 });
  const at = ([px, py, z]: Corner): Corner => {
    const turned = move({ x: px, y: py });
    return [turned.x + x, turned.y + y, z];
  };
  const face = (...corners: Corner[]): number[] => {
    const [a, b, c, d] = corners.map(at);
    return a && b && c && d ? [...a, ...b, ...c, ...a, ...c, ...d] : [];
  };
  const point = (px: number, py: number): PlanPoint => {
    const [ax, ay] = at([px, py, 0]);
    return { x: ax, y: ay };
  };
  return {
    base: 100,
    has_roof: true,
    outlines: [[point(-5, -4), point(5, -4), point(5, 4), point(-5, 4)]],
    roof: [
      ...face([-5, 4, 105.5], [5, 4, 105.5], [5, 0, 109.5], [-5, 0, 109.5]),
      ...face([5, -4, 105.5], [-5, -4, 105.5], [-5, 0, 109.5], [5, 0, 109.5]),
    ],
  };
}

const surveyOf = (...buildings: SurveyedBuilding[]): Survey => ({
  buildings,
  sources: ["© State"],
  grids: [{ x: -50, y: -50, step: 50, columns: 3, heights: Array(9).fill(100) }],
});
const names: MapNames = { cellar: "Cellar", ground: "Ground", upper: "Floor {n}", outdoors: "Out" };
const choice = (surveyed: SurveyedBuilding) =>
  ({ surveyed, name: "Home", kind: "house", floors: 2, hasCellar: true }) as const;
const blank = { walls: [], rooms: [] } as unknown as Plan;
const empty: House = { ...sampleHouse, plans: [], buildings: [], openings: [], north: 0 };

const gardenOf = (house: House): Plan => {
  const plan = house.plans.find(({ building }) => building === null);
  if (!plan) throw new Error("No garden");
  return plan;
};
const middleOf = (house: House): PlanPoint => {
  const center = buildingCenter(house, house.buildings[0]?.id ?? "");
  if (!center) throw new Error("Nowhere");
  return center;
};

describe("drawing from a map", () => {
  test("guesses the size", () => {
    const size = sizeOfSurveyed(gable(20), 100);
    expect(size.area).toBeCloseTo(80);
    expect(size.floors).toBe(2);
    expect(size.wallHeight).toBeCloseTo(5.5);
  });

  test("draws straight walls, a building along the grid and its real roof", () => {
    const real = gable(30);
    const result = drawFromMap(empty, surveyOf(real), [choice(real)], names, [
      { id: "eg", name: "Erdgeschoss", level: 0 },
    ]);
    const { house } = result ?? { house: empty };
    const [building] = house.buildings;
    expect(building).toMatchObject({ name: "Home", roof: { kind: "gable", pitch: 45 } });
    expect(house.plans.map(({ name, level }) => [name, level])).toEqual([
      ["Cellar", -1],
      ["Erdgeschoss", 0],
      ["Floor 1", 1],
      ["Out", 0],
    ]);
    const ground = house.plans[1];
    expect(ground?.floor).toBe("eg");
    expect(ground?.height).toBeCloseTo(2.75);
    expect(ground?.walls).toHaveLength(4);
    for (const { begin, end } of ground?.walls ?? []) {
      expect(Math.min(Math.abs(begin.x - end.x), Math.abs(begin.y - end.y))).toBeCloseTo(0);
      // From the outside to the middle of the walls.
      const length = Math.hypot(begin.x - end.x, begin.y - end.y);
      expect(Math.min(Math.abs(length - 9.7), Math.abs(length - 7.7))).toBeLessThan(0.02);
    }
    // It stands along the grid of the plot, and north is turned instead.
    expect(building?.angle).toBeUndefined();
    expect(house.north).toBe(330);
    const [outline = []] = footprintOf(onLot(house).plans[1] ?? blank);
    const wide = Math.max(...outline.map(({ x }) => x)) - Math.min(...outline.map(({ x }) => x));
    expect(wide).toBeCloseTo(9.7, 1);
    expect(buildingRoofs(house, true).size).toBeGreaterThan(0);
    expect(result?.surroundings.neighbours).toEqual([]);
    expect(groundOf(house, result?.surroundings).at(0, 0)).toBeCloseTo(0);
  });

  test("everything else on the map keeps its place around the house", () => {
    const [real, garage, other] = [gable(-24), gable(-24, 14, 2), gable(10, -20, 5)];
    const survey = surveyOf(real, garage, other);
    const result = drawFromMap(empty, survey, [choice(real), choice(garage)], names, []);
    if (!result) throw new Error("Nothing drawn");
    const { house, surroundings } = result;
    expect(house.north).toBe(24);
    expect(house.buildings.map(({ angle }) => angle)).toEqual([undefined, undefined]);
    const [a, b] = house.buildings.map(({ id }) => buildingCenter(house, id));
    if (!a || !b) throw new Error("Nowhere");
    const back = turner(-24, a);
    const { x, y } = back(b);
    expect([x - a.x, y - a.y]).toEqual([expect.closeTo(14, 1), expect.closeTo(2, 1)]);
    const corners = buildNeighbours(surroundings, house.north)[0]?.corners ?? [];
    const middle = (at: number): number => {
      const values = corners.filter((_, i) => i % 3 === at);
      return (Math.min(...values) + Math.max(...values)) / 2;
    };
    const next = back({ x: middle(0), y: middle(2) });
    expect(next.x - a.x).toBeCloseTo(-20, 0);
    expect(next.y - a.y).toBeCloseTo(5, 0);
  });

  test("a garden that is drawn already stays around the house", () => {
    const real = gable(0);
    const first = drawFromMap(empty, surveyOf(real), [choice(real)], names, [])?.house;
    const yard = first?.plans.find(({ building }) => building === null);
    if (!first || !yard) throw new Error("Nothing drawn");
    const tree = {
      ...{ id: "tree", kind: "tree" as const, width: 2, depth: 2 },
      x: 9,
      y: 0,
      angle: 0,
    };
    const planted = {
      ...first,
      plans: first.plans.map((plan) => (plan === yard ? { ...plan, objects: [tree] } : plan)),
    };
    // Somebody has turned the plot since, so the house is no longer along the grid.
    const { house: turned } = turnPlot({ house: planted, surroundings: null }, 20, { x: 0, y: 0 });
    const again = drawFromMap(turned, surveyOf(real), [choice(real)], names, [])?.house;
    const [plant] = again?.plans.find(({ building }) => building === null)?.objects ?? [];
    const center = again && buildingCenter(again, again.buildings[0]?.id ?? "");
    expect((plant?.x ?? 0) - (center?.x ?? 0)).toBeCloseTo(9, 1);
    expect((plant?.y ?? 0) - (center?.y ?? 0)).toBeCloseTo(0, 1);
  });

  test.each([60, 90, -75, 180])(
    "a garden stays on its side of the house, turned by %i",
    (degrees) => {
      const real = gable(30);
      const import30 = (into: House): House => {
        const result = drawFromMap(into, surveyOf(real), [choice(real)], names, []);
        if (!result) throw new Error("Nothing drawn");
        return result.house;
      };
      const first = import30(empty);
      const { x, y } = middleOf(first);
      const tree = { ...{ id: "tree", kind: "tree" as const, width: 2, depth: 2 }, angle: 0 };
      const garden = { ...gardenOf(first), objects: [{ ...tree, x: x + 9, y }] };
      const planted = { ...first, plans: [...first.plans.filter((p) => p.building), garden] };
      const { house } = turnPlot({ house: planted, surroundings: null }, degrees, { x: 1, y: 2 });
      const again = import30(house);
      const middle = middleOf(again);
      const [plant] = gardenOf(again).objects;
      if (!plant) throw new Error("Gone");
      // Seen from north, it is where it was.
      const seen = turner(first.north - again.north, middle)(plant);
      expect(seen.x - middle.x).toBeCloseTo(9, 1);
      expect(seen.y - middle.y).toBeCloseTo(0, 1);
      expect(turnOfBuilding(again, again.buildings[0]?.id ?? "") || 0).toBe(0);
    },
  );

  test("a garden without a house keeps its direction to north", () => {
    const tree = { ...{ id: "tree", kind: "tree" as const, width: 2, depth: 2 }, angle: 0 };
    const garden = { ...gardenOf(sampleHouse), objects: [{ ...tree, x: 0, y: -10 }] };
    const real = gable(30);
    for (const north of [0, 90]) {
      // Straight north of the middle, or in the west.
      const yard = { ...empty, plans: [garden], north };
      const result = drawFromMap(yard, surveyOf(real), [choice(real)], names, [])?.house;
      const [plant] = result ? gardenOf(result).objects : [];
      if (!result || !plant) throw new Error("Gone");
      const seen = turner(-result.north, middleOf(result))(plant);
      const expected = north === 0 ? [0, -10] : [-10, 0];
      expect([seen.x, seen.y]).toEqual(expected.map((value) => expect.closeTo(value, 1)));
    }
  });

  test("a garage lower down stays lower", () => {
    const low = gable(0, 30);
    const garage = { ...low, base: 98 };
    const heights = [100, 100, 98, 100, 100, 98, 100, 100, 98];
    const survey = {
      ...surveyOf(gable(0), garage),
      grids: [{ x: -30, y: -30, step: 30, columns: 3, heights }],
    };
    const result = drawFromMap(empty, survey, [choice(gable(0)), choice(garage)], names, []);
    const [house, other] = result?.house.buildings ?? [];
    expect(house?.elevation ?? 0).toBeCloseTo(0);
    expect(other?.elevation).toBeLessThan(-1.5);
  });

  test("puts the ground and the neighbours around what is drawn", () => {
    const drawn = drawFromMap(empty, surveyOf(gable(0)), [choice(gable(0))], names, [])?.house;
    if (!drawn) throw new Error("Nothing drawn");
    const next = gable(25, 20, 3);
    const real = gable(25);
    const result = surroundFromMap(drawn, surveyOf(real, next), [real], names);
    if (!result) throw new Error("Not placed");
    expect(result.house.buildings).toEqual(drawn.buildings);
    // North is to the left, because the drawing is not turned.
    expect(result.house.north).toBe(335);
    expect(result.surroundings.neighbours).toHaveLength(1);
    const [neighbour] = buildNeighbours(result.surroundings, result.house.north);
    const corners = neighbour?.corners ?? [];
    const xs = corners.filter((_, i) => i % 3 === 0);
    const center = buildingCenter(drawn, drawn.buildings[0]?.id ?? "");
    const middle = (Math.min(...xs) + Math.max(...xs)) / 2 - (center?.x ?? 0);
    expect(middle).toBeCloseTo(
      20 * Math.cos((25 * Math.PI) / 180) + 3 * Math.sin((25 * Math.PI) / 180),
      1,
    );
  });
});

test("parts that touch become one outline", () => {
  const box = (x: number, y: number, w: number, h: number) => [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
  const [outline, ...others] = joined([box(0, 0, 10, 8), box(10, 2, 4, 3)]);
  expect(others).toEqual([]);
  expect(outline).toHaveLength(8);
  expect(joined([box(0, 0, 5, 5), box(9, 9, 5, 5)])).toHaveLength(2);
});

test("reads places as maps show them", () => {
  expect(parsePlace("52.5163, 13.3777")).toEqual([52.5163, 13.3777]);
  expect(parsePlace(" -33.8568 151.2153 ")).toEqual([-33.8568, 151.2153]);
  expect(parsePlace("52,5163")).toBeNull();
  expect(parsePlace("Berlin")).toBeNull();
  expect(parsePlace("95, 13")).toBeNull();
});
