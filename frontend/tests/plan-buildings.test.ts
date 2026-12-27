import { Vector3 } from "three";
import { describe, expect, test } from "vitest";
import type { Building, BuildingRoof, House, PlanPoint, Roof } from "#shared/domain";
import {
  buildingRoofs,
  fromLot,
  moveBuildingPlans,
  newRoofPart,
  onLot,
  roofAt,
  roofPartAt,
  spotOfPart,
  turnBuilding,
} from "#shared/house";
import { touchRoof } from "../src/features/house3d/roof-touch";
import type { Vec3 } from "../src/features/house3d/shapes";
import { addPlan, EMPTY_PLAN_HOUSE } from "./sample-buildings";

/** A building with one floor and these corners. */
const floorOf = (
  corners: readonly (readonly [number, number])[],
  kind: Building["kind"] = "house",
) => addPlan(EMPTY_PLAN_HOUSE, corners, kind);

const BOX = [
  [0, 0],
  [10, 0],
  [10, 6],
  [0, 6],
] as const;
const L_SHAPE = [
  [0, 0],
  [12, 0],
  [12, 6],
  [5, 6],
  [5, 10],
  [0, 10],
] as const;

const roofs = (house: House, plan = "floor0"): readonly Roof[] =>
  buildingRoofs(house).get(plan) ?? [];
const withRoof = (house: House, roof: Partial<BuildingRoof>): House => ({
  ...house,
  buildings: house.buildings.map((b) => ({
    ...b,
    roof: { kind: "gable", pitch: 35, turns: 0, ...roof },
  })),
});
const near = ({ x, y }: PlanPoint) => ({ x: expect.closeTo(x, 2), y: expect.closeTo(y, 2) });

describe("turning a building", () => {
  test("keeps its floors straight, and its middle where it is", () => {
    const turned = turnBuilding(floorOf(BOX), "building", 90);
    expect(turned.plans[0]?.walls[0]).toMatchObject({
      begin: { x: 0, y: 0 },
      end: { x: 10, y: 0 },
    });
    const [wall] = onLot(turned).plans[0]?.walls ?? [];
    expect(wall?.begin).toEqual(near({ x: 8, y: -2 }));
    expect(wall?.end).toEqual(near({ x: 8, y: 8 }));
  });

  test("works again after moving it and drawing more", () => {
    const moved = moveBuildingPlans(turnBuilding(floorOf(BOX), "building", 90), "building", 3, 1);
    expect(onLot(moved).plans[0]?.walls[0]?.begin).toEqual(near({ x: 11, y: -1 }));
    const back = turnBuilding(moved, "building", 360);
    expect(back.buildings[0]).not.toHaveProperty("angle");
    expect(back.plans[0]?.walls[0]?.begin).toEqual(near({ x: 3, y: 1 }));
    expect(onLot(back)).toBe(back);
  });
});

describe("the roof of a building", () => {
  test("follows the walls, with its ridge along the longer side", () => {
    const [roof, ...others] = roofs(floorOf(BOX));
    expect(others).toEqual([]);
    expect(roof).toMatchObject({ kind: "gable", x: 5, y: 3, width: 11, depth: 7, angle: 0 });
    const [turned] = roofs(withRoof(floorOf(BOX), { turns: 1 }));
    expect(turned).toMatchObject({ width: 7, depth: 11, angle: 90 });
    // A shed roof can fall in four directions.
    expect(roofs(withRoof(floorOf(BOX), { kind: "shed", turns: 2 }))[0]?.angle).toBe(180);
  });

  test("turns with the building", () => {
    const [roof] = roofs(onLot(turnBuilding(floorOf(BOX), "building", 30)));
    expect(roof).toMatchObject({ ...near({ x: 5, y: 3 }), angle: expect.closeTo(30, 1) });
    expect(roof?.width).toBeCloseTo(11, 2);
  });

  test("has a wing for each part that sticks out", () => {
    const [main, wing, ...others] = roofs(floorOf(L_SHAPE));
    expect(others).toEqual([]);
    expect(main).toMatchObject({ x: 6, y: 3, width: 13, depth: 7 });
    // Its ridge leads into the middle of the larger one.
    expect(wing).toMatchObject({ x: 2.5, angle: 90, depth: 6, width: 4.5 + 3 });
    expect(wing && wing.y - wing.width / 2).toBeCloseTo(3);
  });

  test("covers what the floor above leaves free", () => {
    const ground = floorOf(L_SHAPE);
    const house = addPlan(ground, BOX, "house", 1);
    expect(roofs(house, "floor1")[0]).toMatchObject({ kind: "gable", width: 11 });
    const free = roofs(house);
    expect(free.every(({ kind }) => kind === "flat")).toBe(true);
    const size = free.reduce((sum, r) => sum + (r.width - 0.5) * (r.depth - 0.5), 0);
    expect(size).toBeCloseTo(12 * 6 + 5 * 4 - 10 * 6, 1);
  });

  test("a flat has none, and neither has a basement", () => {
    expect(roofs(floorOf(BOX, "apartment"))).toEqual([]);
    expect(roofs(floorOf(BOX, "garage"))[0]?.kind).toBe("flat");
    const house = addPlan(floorOf(BOX), L_SHAPE, "house", -1);
    expect(roofs(house, "floor-1")).toEqual([]);
  });

  test("reaches as far over the walls as one likes", () => {
    const [roof] = roofs(withRoof(floorOf(BOX), { overhang: 1, color: "red" }));
    // From the middle of a wall that is 30 cm thick.
    expect(roof).toMatchObject({ width: 12.3, color: "red" });
    expect(roof?.depth).toBeCloseTo(8.3);
  });

  test("carries what lies on it, wherever the building stands", () => {
    const panels = { ...newRoofPart("sun", "solar", { x: 5, y: 1 }), columns: 3 };
    const house = turnBuilding(withRoof(floorOf(BOX), { parts: [panels] }), "building", 90);
    const spot = (h: House) => {
      const part = h.buildings[0]?.roof?.parts?.[0];
      return part && spotOfPart(part, buildingRoofs(h), h.plans);
    };
    // The back half falls to the back, and to the right once it is turned.
    expect(spot(house)).toMatchObject({ planId: "floor0", slope: expect.closeTo(35), falls: 270 });
    expect(spot(house)?.height).toBeGreaterThan(2.7);
    expect((spot(onLot(house))?.falls ?? 0) % 360).toBeCloseTo(0);
    const [lot] = onLot(house).buildings;
    const [part] = lot?.roof?.parts ?? [];
    expect(lot && part && fromLot(lot, part)).toEqual(near({ x: 5, y: 1 }));
    const found = (x: number, y: number) =>
      roofPartAt([panels], buildingRoofs(house), house.plans, { x, y })?.id;
    expect([found(6.5, 1.2), found(8, 1), found(5, 3.9)]).toEqual(["sun", undefined, undefined]);
  });

  test("turns by any angle without losing its direction", () => {
    const shed = withRoof(floorOf(BOX, "shed"), { kind: "shed" });
    const angle = (degrees: number) =>
      buildingRoofs(turnBuilding(shed, "building", degrees), true).get("floor0")?.[0]?.angle;
    expect([0, 90, 180, 270].map(angle)).toEqual([0, 90, 180, 270]);
  });

  test("all parts of a shed roof fall the same way, and a hip roof is as high as it looks", () => {
    const shed = roofs(withRoof(floorOf(L_SHAPE), { kind: "shed", turns: 1 }));
    expect(new Set(shed.map((roof) => roof.angle)).size).toBe(1);
    const house = withRoof(floorOf(BOX), { kind: "hip", turns: 1 });
    const [roof] = roofs(house);
    // The ridge still follows the longer side.
    expect(roof?.width).toBeGreaterThan(roof?.depth ?? 0);
    const at = (x: number, y: number) => roofAt(buildingRoofs(house), house.plans, { x, y });
    expect(at(5, 3)?.height).toBeCloseTo((roof?.base ?? 0) + (roof?.rise ?? 0));
    expect(at(0.5, 3)).toMatchObject({ falls: 180, slope: expect.closeTo(35) });
  });

  test("is only touched from above, not through a wall", () => {
    const panels = { ...newRoofPart("sun", "solar", { x: 3, y: 3 }), columns: 2, rows: 4 };
    const pipe = newRoofPart("pipe", "chimney", { x: 8, y: 3 });
    const house = withRoof(floorOf(BOX), { kind: "flat", parts: [panels, pipe] });
    const [building] = house.buildings;
    const touch = (from: Vec3, to: Vec3) =>
      building &&
      touchRoof(
        house,
        building,
        {
          from,
          direction: new Vector3(...to)
            .sub(new Vector3(...from))
            .normalize()
            .toArray(),
        },
        20,
      );
    expect(touch([5, 15, 3], [5, 0, 3.1])).toMatchObject({ x: expect.closeTo(5, 1) });
    // The outer rows, with the space between them.
    expect(touch([3, 15, 6.1], [3, 0, 6.1])?.part).toBe("sun");
    expect(touch([5, 5, 30], [5, 1, 6.1])).toBeUndefined();
    expect(touch([8, 5, 30], [8, 3.4, 3])?.part).toBe("pipe");
  });
});
