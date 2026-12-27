import { describe, expect, test } from "vitest";
import { Frame, Shapes } from "../src/features/house3d/shapes";
import { dayOfSun, sunAt } from "../src/features/house3d/sun";
import { buildTerrain, cutsOf } from "../src/features/house3d/terrain";
import type { GroundPoint, House, PlanRoom, Surroundings } from "../src/shared/domain";
import { contoursOf, groundOf } from "../src/shared/house";
import { sampleHouse } from "./sample-house";

const square = (x: number, y: number, size: number) => [
  { x, y },
  { x: x + size, y },
  { x: x + size, y: y + size },
  { x, y: y + size },
];
const room = (kind: PlanRoom["kind"], size: number, rest: Partial<PlanRoom> = {}): PlanRoom => ({
  id: kind + size,
  kind,
  area: null,
  outline: square(20, 20, size),
  ...rest,
});
const outside = (rooms: readonly PlanRoom[], ground: readonly GroundPoint[] = []): House => ({
  ...sampleHouse,
  plans: sampleHouse.plans.map((plan) =>
    plan.building === null ? { ...plan, rooms, ground } : plan,
  ),
});
const point = (id: string, x: number, y: number, height: number, reach = 8): GroundPoint => ({
  id,
  x,
  y,
  height,
  reach,
});

describe("the ground", () => {
  test("is level until somebody shapes it", () => {
    expect(groundOf(sampleHouse).isLevel).toBe(true);
    expect(groundOf(outside([room("lawn", 10)])).isLevel).toBe(true);
  });

  test("goes through every point and back to where it was", () => {
    const { at } = groundOf(outside([], [point("a", 0, 0, -1.5), point("b", 6, 0, -2)]));
    expect(at(0, 0)).toBe(-1.5);
    expect(at(6, 0)).toBe(-2);
    expect(at(3, 0)).toBeLessThan(-1.3);
    expect(at(3, 0)).toBeGreaterThan(-2);
    expect(at(30, 0)).toBe(0);
  });

  test("has the height of a lawn on all of it, with a slope around it", () => {
    const { at } = groundOf(outside([room("lawn", 10, { elevation: -1, slope: 4 })]));
    expect(at(25, 25)).toBe(-1);
    expect(at(20.01, 20.01)).toBeCloseTo(-1);
    expect(at(18, 25)).toBeCloseTo(-0.5);
    expect(at(15, 25)).toBe(0);
  });

  test("a terrace stays level above it, and the ground never comes through", () => {
    const lawn = room("lawn", 30, { elevation: -1.2 });
    const ground = groundOf(outside([lawn, room("terrace", 5)]));
    expect(ground.on(22, 22)).toBe(0);
    expect(ground.at(22, 22)).toBeCloseTo(-1.2);
    const hill = groundOf(outside([{ ...lawn, elevation: 1 }, room("terrace", 5)]));
    expect(hill.at(22, 22)).toBeLessThan(0);
  });

  test("the smaller area wins", () => {
    const beds = [room("lawn", 30, { elevation: -1 }), room("flowerbed", 5, { elevation: -0.5 })];
    expect(groundOf(outside(beds)).at(22, 22)).toBe(-0.5);
    expect(groundOf(outside([...beds].reverse())).at(22, 22)).toBe(-0.5);
  });

  test("knows what maps know, turned like the plot", () => {
    const heights = [0, 1, 2].flatMap(() => [0, 1, 2]);
    const surroundings: Surroundings = {
      x: 0,
      y: 0,
      grids: [{ x: -10, y: -10, step: 10, columns: 3, heights }],
      neighbours: [],
      sources: [],
    };
    // It rises towards the east.
    const { at } = groundOf(outside([]), surroundings);
    expect(at(10, 0) - at(-10, 0)).toBeCloseTo(2, 1);
    expect(at(5, 0)).toBeCloseTo(1.5);
    // North is on the right now, so east is at the bottom.
    const turned = groundOf({ ...outside([]), north: 90 }, surroundings);
    expect(turned.at(0, 5)).toBeCloseTo(1.5);
  });

  test("shows lines of the same height", () => {
    const ground = groundOf(outside([], [point("a", 0, 0, -1)]));
    const contours = contoursOf(ground, { x0: -10, y0: -10, x1: 10, y1: 10 });
    expect(contours.map(({ height }) => height)).toContain(-0.5);
    for (const { height, lines } of contours) {
      for (const [{ x, y }] of lines) expect(ground.at(x, y)).toBeCloseTo(height, 1);
    }
  });
});

test("walls are only darker where they meet the ground, however low that is", () => {
  const shapes = new Shapes();
  shapes.box(new Frame(0, 0), [0, -5, 0], [1, -2, 1], [1, 1, 1]);
  const { footing, position } = shapes.geometry((x) => -5 + x).attributes;
  if (!footing || !position) throw new Error("Nothing built");
  for (let i = 0; i < position.count; i++) expect(footing.getX(i)).toBe(-5 + position.getX(i));
});

test("the ground is cut out where a building stands, but covers a cellar below it", () => {
  const ground = groundOf(outside([room("lawn", 30, { elevation: -1 })]));
  const outline = square(24, 24, 6);
  const isCovered = (top: number): boolean => {
    const box = { x0: 24, y0: 24, x1: 30, y1: 30 };
    const area = { x: 18, y: 18, width: 34, height: 34 };
    const { corners } = buildTerrain(ground, area, [{ outline, box, top }], false).top;
    for (let i = 0; i < corners.length; i += 9) {
      const [x, z] = [corners[i] ?? 0, corners[i + 2] ?? 0];
      if (x > 25 && x < 29 && z > 25 && z < 29) return true;
    }
    return false;
  };
  expect(isCovered(2.6)).toBe(false);
  expect(isCovered(-1.5)).toBe(true);
  const cuts = cutsOf(sampleHouse, new Map([["ground", [outline]]]), () => 0);
  expect(cuts).toHaveLength(1);
});

describe("the sun", () => {
  const berlin = [52.5163, 13.3777] as const;
  test("is where almanacs say", () => {
    // Noon in Berlin on the longest and on the shortest day.
    const summer = sunAt(Date.parse("2026-06-21T11:08:00Z"), ...berlin);
    expect(summer.elevation).toBeCloseTo(60.9, 0);
    expect(summer.azimuth).toBeCloseTo(180, -1);
    const winter = sunAt(Date.parse("2026-12-21T11:04:00Z"), ...berlin);
    expect(winter.elevation).toBeCloseTo(14.0, 0);
  });
  test("goes its way through a day, low in winter and high in summer", () => {
    const start = (day: string): number => Date.parse(`${day}T00:00:00+01:00`);
    const highest = (day: string): number =>
      Math.max(...dayOfSun(start(day), start(day) + 86_400_000, ...berlin).map((s) => s.elevation));
    expect(highest("2026-12-21")).toBeCloseTo(14.0, 0);
    expect(highest("2026-06-21")).toBeCloseTo(60.9, 0);
  });
  test("rises in the east and sets in the west", () => {
    const sunrise = sunAt(Date.parse("2026-03-20T05:14:00Z"), ...berlin);
    expect(Math.abs(sunrise.elevation)).toBeLessThan(1.5);
    expect(sunrise.azimuth).toBeCloseTo(90, -1);
    const sunset = sunAt(Date.parse("2026-03-20T17:21:00Z"), ...berlin);
    expect(Math.abs(sunset.elevation)).toBeLessThan(1.5);
    expect(sunset.azimuth).toBeCloseTo(270, -1);
  });
});
