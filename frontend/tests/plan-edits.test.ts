import { describe, expect, test } from "vitest";
import type { House, OpeningKind, Plan, PlanObject, PlanPoint, Wall } from "#shared/domain";
import {
  addChimney,
  addGroundToPlan,
  alignPlot,
  chimneysOn,
  findOpeningPlacement,
  moveBuildingPlans,
  moveOutlineCorner,
  moveOutlineEdge,
  offGrid,
  onLot,
  type Point,
  polygonArea,
  railingsOf,
  removeChimneyAt,
  resizeOpening,
  roomAt,
  snapBalconyToWall,
  snapBoxToWalls,
  snapPorchRoof,
  snapWallPoint,
  stacked,
  stepsOf,
  turnBuilding,
  turner,
  turnOfBuilding,
  turnPlot,
  unassignedRoomFaces,
  updateChimney,
  wallLength,
} from "#shared/house";
import {
  addBuilding,
  addPlan,
  ensureOutdoorsPlan,
  fillAreas,
  hasAreaSettings,
  lampsOf,
  moveLightArea,
  removeBuilding,
} from "../src/shared/house/edits";
import {
  addBalconyToPlan,
  addItemToPlan,
  addObjectToPlan,
  addRoofToPlan,
  addWallRectToPlan,
  addWallToPlan,
  assignFaceToRoom,
  assignItemEntity,
  connectWallsInPlan,
  duplicatePlanItem,
  moveWallEndInPlan,
  moveWallInPlan,
  placeNewOpeningOnPlan,
  removeRoomFromPlan,
  removeWallFromPlan,
  resizeWallLengthInPlan,
  setOutline,
  updateObjectInPlan,
  updatePlanItem,
  updateRoomInPlan,
  updateWallInPlan,
} from "../src/shared/house/edits-plan";
import { sampleHouse } from "./sample-house";

const must = <T>(value: T | null | undefined): T => {
  if (value === null || value === undefined) throw new Error("Expected value");
  return value;
};

const EMPTY: House = { ...sampleHouse, buildings: [], plans: [], openings: [] };

/** One floor of a house, 10 by 8 metres, divided at x = 4. */
function start(): { house: House; id: string } {
  const { house, plan } = addBuilding(EMPTY, "House", "house", "Ground floor");
  const outer = addWallRectToPlan(house, plan.id, "outer", { x: 0, y: 0 }, { x: 10, y: 8 });
  const inner = addWallToPlan(outer.house, plan.id, "inner", { x: 4, y: 0 }, { x: 4, y: 8 });
  return { house: inner.house, id: plan.id };
}
const planOf = (house: House, id: string): Plan => must(house.plans.find((plan) => plan.id === id));

function assign(house: House, id: string, area: string, isIt: (x: number) => boolean): House {
  const face = unassignedRoomFaces(planOf(house, id)).find(({ labelPoint: [x] }) => isIt(x));
  return assignFaceToRoom(house, id, must(face).outline, { area }).house;
}

function place(house: House, id: string, kind: OpeningKind, at: Point): House {
  const found = must(findOpeningPlacement(planOf(house, id), house.openings, kind, at));
  return placeNewOpeningOnPlan(house, kind, found.place, found.area).house;
}

/** Where an opening is in the world, whatever wall it is on. */
function whereIs(house: House, index = 0): Point {
  const { wall, at, plan } = must(house.openings[index]?.place);
  const { begin, end } = must(planOf(house, plan).walls.find(({ id }) => id === wall));
  const share = at / Math.hypot(end.x - begin.x, end.y - begin.y);
  return [begin.x + (end.x - begin.x) * share, begin.y + (end.y - begin.y) * share];
}

describe("walls and rooms", () => {
  test("a new wall splits the ones it meets", () => {
    const { house, id } = start();
    expect(planOf(house, id).walls).toHaveLength(7);
    expect(unassignedRoomFaces(planOf(house, id))).toHaveLength(2);
  });

  test("moving a wall takes its neighbours along, and rooms and windows follow", () => {
    const { house: empty, id } = start();
    let house = assign(empty, id, "living", (x) => x > 4);
    house = place(house, id, "window", [8, 0.1]);
    const inner = must(planOf(house, id).walls.find(({ kind }) => kind === "inner"));
    const moved = moveWallInPlan(house, id, inner.id, 1, 0);
    expect(planOf(moved, id).walls).toHaveLength(7);
    expect(planOf(moved, id).rooms.map(({ outline }) => polygonArea(outline))).toEqual([40]);
    const top = planOf(moved, id).walls.filter(({ begin, end }) => begin.y === 0 && end.y === 0);
    expect(top.map(wallLength).sort()).toEqual([5, 5]);
    expect(moved.openings[0]?.area).toBe("living");
  });

  test("a window stays where it is when its wall is divided or joined again", () => {
    const { house: before, id } = start();
    let house = place(before, id, "window", [8.5, 0.1]);
    expect(whereIs(house)[0]).toBeCloseTo(8.5);
    const divided = addWallToPlan(house, id, "inner", { x: 7, y: 0 }, { x: 7, y: 8 });
    expect(whereIs(divided.house)[0]).toBeCloseTo(8.5);
    house = removeWallFromPlan(divided.house, id, must(divided.wallIds[0]));
    expect(whereIs(house)[0]).toBeCloseTo(8.5);
    expect(planOf(house, id).walls).toHaveLength(7);
  });

  test("a wall that is removed leaves its door behind, but not on the plan", () => {
    const { house: before, id } = start();
    const house = place(before, id, "door", [4, 3]);
    const { wall } = must(house.openings[0]?.place);
    const removed = removeWallFromPlan(house, id, wall);
    expect(removed.openings).toHaveLength(1);
    expect(removed.openings[0]?.place).toBeUndefined();
  });

  test("openings never overlap, nor are they longer than their wall", () => {
    const { house: before, id } = start();
    let house = before;
    for (let i = 0; i < 12; i++) {
      const found = findOpeningPlacement(planOf(house, id), house.openings, "window", [2, 0.1]);
      if (!found || found.place.plan !== id) break;
      house = placeNewOpeningOnPlan(house, "window", found.place, found.area).house;
    }
    checkOpenings(house);
    const [first] = house.openings;
    const { wall } = must(first?.place);
    checkOpenings(resizeWallLengthInPlan(house, id, wall, 1), false);
  });

  test("a window belongs to the area inside, also if that is chosen later", () => {
    const { house: before, id } = start();
    let house = place(before, id, "window", [1, 0.1]);
    expect(house.openings[0]?.area).toBeNull();
    house = assign(house, id, "kitchen", (x) => x < 4);
    expect(house.openings[0]?.area).toBe("kitchen");
    const room = must(planOf(house, id).rooms[0]);
    house = updateRoomInPlan(house, id, room.id, { area: "study" });
    expect(house.openings[0]?.area).toBe("study");
  });

  test("another kind of wall can open a room", () => {
    const { house: before, id } = start();
    const house = assign(before, id, "living", (x) => x > 4);
    const inner = must(planOf(house, id).walls.find(({ kind }) => kind === "inner"));
    const opened = updateWallInPlan(house, id, inner.id, { kind: "railing" });
    expect(planOf(opened, id).rooms.map(({ outline }) => polygonArea(outline))).toEqual([80]);
  });
});

describe("walls stay straight", () => {
  const isStraight = ({ begin, end }: Wall) => begin.x === end.x || begin.y === end.y;
  const at = (house: House, id: string, x: number, y: number) =>
    planOf(house, id).walls.some(({ begin, end }) =>
      [begin, end].some((p) => p.x === x && p.y === y),
    );

  test("one that is divided by others moves as a whole", () => {
    const { house: before, id } = start();
    const house = addWallToPlan(before, id, "inner", { x: 6, y: 0 }, { x: 6, y: 8 }).house;
    const north = must(
      planOf(house, id).walls.find((w) => w.begin.y === 0 && w.end.y === 0 && w.end.x === 6),
    );
    // Sideways only, and onto the grid.
    const moved = moveWallInPlan(house, id, north.id, 0.7, -1.04);
    expect(planOf(moved, id).walls.every(isStraight)).toBe(true);
    expect(at(moved, id, 0, -1) && at(moved, id, 6, -1) && at(moved, id, 10, -1)).toBe(true);
    expect(planOf(moveWallInPlan(house, id, north.id, 0, 9), id)).toEqual(planOf(house, id));
    const free = moveWallInPlan(house, id, north.id, 0, -1.04, { free: true });
    expect(planOf(free, id).walls.every(isStraight)).toBe(false);
  });

  test("a small step is enough to move a wall", () => {
    const { house, id } = start();
    const west = must(planOf(house, id).walls.find((w) => w.begin.x === 0 && w.end.x === 0));
    const moved = moveWallInPlan(house, id, west.id, -0.1, 0, { snapRadius: 0 });
    expect(at(moved, id, -0.1, 0) && at(moved, id, -0.1, 8)).toBe(true);
    expect(at(moveWallInPlan(house, id, west.id, -0.1, 0), id, -0.1, 0)).toBe(true);
  });

  test("rooms keep their area and windows their place while a corner is pulled far", () => {
    const { house: before, id } = start();
    let house = assign(before, id, "kitchen", (x) => x < 4);
    house = assign(house, id, "living", (x) => x > 4);
    house = place(house, id, "window", [3, 0]);
    const west = must(planOf(house, id).walls.find((w) => w.begin.x === 0 && w.end.x === 0));
    const end = west.begin.y === 0 ? "begin" : "end";
    const small = moveWallEndInPlan(house, id, west.id, end, { x: 2.2, y: 6.5 });
    const rooms = planOf(small, id).rooms.map(({ area, outline }) => [area, polygonArea(outline)]);
    expect(rooms).toContainEqual(["kitchen", expect.closeTo(1.8 * 1.5)]);
    expect(rooms).toContainEqual(["living", expect.closeTo(6 * 1.5)]);
    expect(whereIs(small)).toEqual([expect.closeTo(3), expect.closeTo(6.5)]);
  });

  test("a corner takes both of its walls along", () => {
    const { house, id } = start();
    const east = must(planOf(house, id).walls.find((w) => w.begin.x === 10 && w.end.x === 10));
    const end = east.begin.y === 8 ? "begin" : "end";
    const moved = moveWallEndInPlan(house, id, east.id, end, { x: 12, y: 9 });
    expect(planOf(moved, id).walls.every(isStraight)).toBe(true);
    expect(at(moved, id, 12, 0) && at(moved, id, 12, 9) && at(moved, id, 0, 9)).toBe(true);
    const free = moveWallEndInPlan(house, id, east.id, end, { x: 12, y: 9 }, true);
    expect(at(free, id, 10, 0) && at(free, id, 12, 9)).toBe(true);
  });

  test("what one draws goes straight on, even where it meets a crooked wall", () => {
    const { house, id } = start();
    const plan = planOf(house, id);
    const anchor = { x: 2, y: 3 };
    const snap = (x: number, y: number) => snapWallPoint(plan, [x, y], { anchor }).point;
    expect(snap(5.13, 3.4)).toEqual({ x: 5.1, y: 3 });
    expect(snap(3.3, 4.26)).toEqual({ x: 3.3, y: 4.3 });
    expect(snap(2.1, 7.9)).toEqual({ x: 2, y: 8 });
    const slanted = addWallToPlan(house, id, "inner", { x: 5, y: 1 }, { x: 7, y: 5 }).house;
    const met = snapWallPoint(planOf(slanted, id), [6.05, 3.1], { anchor });
    expect(met).toMatchObject({ snappedTo: "wall" });
  });

  test("a wall that is let go next to another one is connected", () => {
    const { house: before, id } = start();
    const loose = addWallToPlan(before, id, "inner", { x: 6, y: 2 }, { x: 6, y: 5 }).house;
    const inner = must(planOf(loose, id).walls.find(({ begin }) => begin.x === 6 && begin.y > 0));
    const moved = moveWallEndInPlan(loose, id, inner.id, "begin", { x: 6, y: 0 });
    expect(planOf(moved, id).walls).toHaveLength(8);
    expect(planOf(connectWallsInPlan(moved, id), id).walls).toHaveLength(9);
  });
});

describe("what is placed", () => {
  test("a light belongs to the area it is in, a sensor tells whether somebody is there", () => {
    const { house: before, id } = start();
    let house = assign(before, id, "living", (x) => x > 4);
    const light = addItemToPlan(house, id, "light", 7, 4);
    house = assignItemEntity(light.house, id, light.item.id, "light.ceiling").house;
    const radar = addItemToPlan(house, id, "presence", 9, 1);
    house = assignItemEntity(radar.house, id, radar.item.id, "binary_sensor.radar").house;
    expect(house.areas["living"]?.lights).toEqual([{ entity: "light.ceiling" }]);
    expect(house.areas["living"]?.presence?.sensors).toEqual(["binary_sensor.radar"]);
    // A copy is another lamp on the same switch, but another sensor.
    expect(duplicatePlanItem(house, id, light.item.id)?.item.entity).toBe("light.ceiling");
    expect(duplicatePlanItem(house, id, radar.item.id)?.item.entity).toBeNull();
  });

  test("a light stays in every room that has a lamp on the same switch", () => {
    const { house: before, id } = start();
    let house = assign(before, id, "living", (x) => x > 4);
    house = assign(house, id, "kitchen", (x) => x < 4);
    const first = addItemToPlan(house, id, "light", 7, 4);
    house = assignItemEntity(first.house, id, first.item.id, "switch.lamps").house;
    const other = addItemToPlan(house, id, "light", 1, 4);
    house = assignItemEntity(other.house, id, other.item.id, "switch.lamps").house;
    const areasOf = (h: House): string[] =>
      Object.keys(h.areas).filter((area) =>
        h.areas[area]?.lights?.some(({ entity }) => entity === "switch.lamps"),
      );
    expect(areasOf(house).sort()).toEqual(["kitchen", "living"]);
    expect(lampsOf(house, "switch.lamps")).toHaveLength(2);
    const moved = moveLightArea(house, "switch.lamps", "hall", first.item.id);
    expect(areasOf(moved).sort()).toEqual(["hall", "kitchen"]);
    // Pulled next to the other one, the first room has none of them any more.
    const pulled = updatePlanItem(house, id, first.item.id, { x: 2, y: 4 });
    expect(areasOf(pulled)).toEqual(["kitchen"]);
    expect(areasOf(updatePlanItem(pulled, id, first.item.id, { x: 7 })).sort()).toEqual([
      "kitchen",
      "living",
    ]);
    // A copy may be in the next room at once.
    const beside = updatePlanItem(pulled, id, first.item.id, { x: 3.8, y: 4 });
    const copied = must(duplicatePlanItem(beside, id, first.item.id));
    expect(copied.item.x).toBeGreaterThan(4);
    expect(areasOf(copied.house).sort()).toEqual(["kitchen", "living"]);
  });

  test("a balcony has railings where it is free, changes its size and follows its wall", () => {
    const { house: before, id } = start();
    const { outline } = must(snapBalconyToWall(planOf(before, id), [7, 9]));
    expect(Math.min(...outline.map(({ y }) => y))).toBe(8);
    const { house, room } = addBalconyToPlan(before, id, outline);
    const balcony = (h: House) => must(planOf(h, id).rooms.find((r) => r.id === room.id));
    expect(railingsOf(planOf(house, id), balcony(house))).toHaveLength(3);
    // Its floor is all there is, so nothing can come apart.
    expect(planOf(house, id).walls).toEqual(planOf(before, id).walls);

    const deep = setOutline(house, id, room.id, (o) =>
      moveOutlineEdge(
        o,
        o.findIndex((a, i) => a.y > 8 && must(o[(i + 1) % 4]).y > 8),
        [7, 10.52],
      ),
    );
    expect(Math.max(...balcony(deep).outline.map(({ y }) => y))).toBe(10.5);
    expect(balcony(deep).outline.filter(({ y }) => y === 8)).toHaveLength(2);
    const wide = setOutline(deep, id, room.id, (o) =>
      moveOutlineCorner(
        o,
        o.findIndex((p) => p.y > 8 && p.x > 7),
        [9.04, 11],
      ),
    );
    const xs = balcony(wide)
      .outline.map(({ x }) => x)
      .sort((a, b) => a - b);
    expect(xs).toEqual([5.5, 5.5, 9, 9]);

    const south = must(planOf(wide, id).walls.find((w) => w.begin.y === 8 && w.end.y === 8));
    const moved = moveWallInPlan(wide, id, south.id, 0, 1);
    expect(Math.min(...balcony(moved).outline.map(({ y }) => y))).toBe(9);
    // Even where another wall divides it behind the balcony.
    const divided = addWallToPlan(wide, id, "inner", { x: 7, y: 8 }, { x: 7, y: 4 }).house;
    const piece = must(planOf(divided, id).walls.find((w) => w.begin.y === 8 && w.end.y === 8));
    const both = moveWallInPlan(divided, id, piece.id, 0, 1);
    expect(Math.min(...balcony(both).outline.map(({ y }) => y))).toBe(9);
    expect(planOf(removeRoomFromPlan(house, id, room.id), id).rooms).toEqual([]);
  });

  test("a window changes its size at one end, as far as there is space", () => {
    const { house: before, id } = start();
    const one = place(before, id, "window", [5.5, 0]);
    const house = place(one, id, "window", [8.5, 0]);
    const [left, right] = house.openings;
    const resize = (to: Point, free = false) =>
      must(resizeOpening(planOf(house, id), house.openings, must(left), "end", to, free));
    expect(resize([7.02, 0.3])).toMatchObject({ width: 2.1 });
    expect(resize([7.023, 0], true).width).toBeCloseTo(2.123, 3);
    // Not into the next one, and never smaller than one can see.
    expect(resize([9, 0]).at + resize([9, 0]).width / 2).toBeCloseTo(
      must(right?.place).at - must(right?.place).width / 2 - 0.05,
    );
    expect(resize([0, 0]).width).toBeCloseTo(0.3);
  });

  test("a porch roof goes above the door, on the outside, high at the wall", () => {
    const { house: before, id } = start();
    const house = place(before, id, "door", [7, 8]);
    const roof = must(snapPorchRoof(planOf(house, id), house.openings, [7.4, 8.6]));
    expect(roof.x).toBeCloseTo(7);
    expect(roof.y).toBeGreaterThan(8);
    expect(roof.angle).toBe(0);
    const above = must(snapPorchRoof(planOf(house, id), [], [2, -0.5]));
    expect(above.y).toBeLessThan(0);
    expect(above.angle).toBe(180);
  });

  test("a building moves with all its floors", () => {
    const { house: before, id } = start();
    const { building } = planOf(before, id);
    const { house, plan } = addPlan(before, { name: "Upstairs", building });
    const lamp = addItemToPlan(house, plan.id, "light", 1, 1);
    const moved = moveBuildingPlans(lamp.house, must(building), 2.5, -1);
    expect(planOf(moved, id).walls[0]?.begin).toEqual({ x: 2.5, y: -1 });
    expect(planOf(moved, plan.id).items[0]).toMatchObject({ x: 3.5, y: 0 });
    const removed = removeBuilding(place(moved, id, "window", [5, -1]), must(building));
    expect(removed.plans).toEqual([]);
    expect(removed.openings[0]?.place).toBeUndefined();
  });
});

function checkOpenings(house: House, isApart = true): void {
  const byWall = new Map<string, (readonly [number, number])[]>();
  for (const { place } of house.openings) {
    if (!place) continue;
    const wall = must(planOf(house, place.plan).walls.find(({ id }) => id === place.wall));
    const span = [place.at - place.width / 2, place.at + place.width / 2] as const;
    expect(span[0]).toBeGreaterThanOrEqual(-0.002);
    expect(span[1]).toBeLessThanOrEqual(wallLength(wall) + 0.002);
    byWall.set(wall.id, [...(byWall.get(wall.id) ?? []), span]);
  }
  if (!isApart) return;
  for (const spans of byWall.values()) {
    spans.sort(([a], [b]) => a - b);
    spans.slice(1).forEach(([from], i) => {
      expect(from).toBeGreaterThanOrEqual(must(spans[i])[1] - 0.002);
    });
  }
}

/** The same numbers each time, as a test that only sometimes fails helps nobody. */
function dice(seed: number): (sides: number) => number {
  let state = seed;
  return (sides) => {
    state = (state * 48271) % 2147483647;
    return state % sides;
  };
}

function randomEdit(house: House, id: string, roll: (sides: number) => number): House {
  const plan = planOf(house, id);
  const point = () => ({ x: roll(120) / 10, y: roll(100) / 10 });
  const wall = (): Wall => must(plan.walls[roll(plan.walls.length)]);
  switch (plan.walls.length < 4 ? 0 : roll(12)) {
    case 0:
      return addWallRectToPlan(house, id, "outer", point(), point()).house;
    case 1:
    case 2:
      return addWallToPlan(house, id, roll(3) ? "inner" : "divider", point(), point()).house;
    case 3:
      return moveWallInPlan(house, id, wall().id, roll(20) / 10 - 1, roll(20) / 10 - 1);
    case 4:
      return moveWallEndInPlan(house, id, wall().id, roll(2) ? "begin" : "end", point());
    case 5:
      return removeWallFromPlan(house, id, wall().id);
    case 6: {
      const face = unassignedRoomFaces(plan)[0];
      if (!face) return house;
      return assignFaceToRoom(house, id, face.outline, { area: `area_${roll(5)}` }).house;
    }
    case 7:
    case 8: {
      const kind = (["window", "door", "garage", "passage"] as const)[roll(4)] ?? "door";
      const { x, y } = point();
      const found = findOpeningPlacement(plan, house.openings, kind, [x, y]);
      if (!found) return house;
      return placeNewOpeningOnPlan(house, kind, found.place, found.area).house;
    }
    case 9: {
      const { x, y } = point();
      const { house: next, item } = addItemToPlan(house, id, "light", x, y, { shape: "beam" });
      const patch = {
        direction: roll(3600) / 10,
        angle: 20 + roll(100) / 3,
        reach: 1 + roll(9) / 7,
      };
      return updatePlanItem(next, id, item.id, patch);
    }
    case 10: {
      const { x, y } = point();
      const { house: next, object } = addObjectToPlan(house, id, "sofa", x, y, roll(360));
      return updateObjectInPlan(next, id, object.id, { angle: roll(1000) / 7, width: 1 / 3 + 1 });
    }
    default: {
      const roof = snapPorchRoof(plan, house.openings, [roll(120) / 10, roll(100) / 10]);
      return roof
        ? addRoofToPlan(house, id, roof).house
        : turnBuilding(house, must(plan.building), roll(360));
    }
  }
}

test("whatever one draws, the result makes sense and can be stored", async () => {
  const results: House[] = [];
  for (let seed = 1; seed <= 12; seed++) {
    const roll = dice(seed * 7919);
    const { house: empty, plan } = addBuilding(EMPTY, "House", "house", "Ground floor");
    let house = empty;
    for (let step = 0; step < 25; step++) {
      house = randomEdit(house, plan.id, roll);
      checkOpenings(house, false);
      const { walls, rooms } = planOf(house, plan.id);
      expect(new Set(walls.map(({ id }) => id)).size).toBe(walls.length);
      for (const { begin, end } of walls)
        expect(Math.hypot(end.x - begin.x, end.y - begin.y)).toBeGreaterThan(0);
      for (const { outline } of rooms) expect(polygonArea(outline)).toBeGreaterThan(0);
    }
    const garden = ensureOutdoorsPlan(house, "Outdoors");
    const lawn = [
      { x: -5, y: -5 },
      { x: 15.333, y: -5 },
      { x: 15.333, y: 12 },
    ];
    results.push(addGroundToPlan(garden.house, garden.plan.id, "lawn", lawn, "garden").house);
  }
  // Home Assistant reads this file in `tests/test_areas.py`. The ids contain the time.
  const ids = new Map<string, string>();
  const text = JSON.stringify(results).replaceAll(/"([a-z]+)_[a-z0-9]{7,}_\d+"/g, (id, kind) => {
    if (!ids.has(id)) ids.set(id, `"${kind}_${ids.size}"`);
    return ids.get(id) ?? id;
  });
  await expect(`${text}\n`).toMatchFileSnapshot("../../tests/drawn-houses.json");
});

describe("the direction of the grid", () => {
  test("turning the plot moves everything with it, and turning it back changes nothing", () => {
    const center = { x: 3, y: 2 };
    const plot = { house: sampleHouse, surroundings: null };
    const turned = turnPlot(plot, 30, center).house;
    expect(turned.north).toBe((sampleHouse.north + 30) % 360);
    // Floors stay as they are drawn, only their building stands differently.
    expect(turned.buildings.map(({ angle }) => angle)).toEqual([30, 30]);
    const move = turner(30, center);
    const corner = (house: House): PlanPoint => must(must(onLot(house).plans[0]).walls[0]).begin;
    const { x, y } = move(corner(sampleHouse));
    expect(corner(turned).x).toBeCloseTo(x, 2);
    expect(corner(turned).y).toBeCloseTo(y, 2);
    const back = turnPlot({ house: turned, surroundings: null }, -30, center).house;
    expect(back.north).toBe(sampleHouse.north);
    expect(corner(back).x).toBeCloseTo(corner(sampleHouse).x, 2);
    const trees = (house: House) => must(house.plans.find((p) => p.building === null)).objects;
    trees(back).forEach((tree, i) => {
      expect(tree.x).toBeCloseTo(must(trees(sampleHouse)[i]).x, 2);
      expect(tree.angle).toBe(must(trees(sampleHouse)[i]).angle);
    });
  });

  test("furniture before there are walls turns as well, and lamps stay within what one can set", () => {
    const { house, plan } = addBuilding(EMPTY, "House", "house", "Ground floor");
    let filled = addItemToPlan(house, plan.id, "light", 4, 2).house;
    filled = addItemToPlan(filled, plan.id, "light", 8, 2).house;
    const turned = turnPlot({ house: filled, surroundings: null }, 90, { x: 0, y: 0 }).house;
    const at = onLot(turned).plans[0]?.items.map(({ x, y }) => [x, y]);
    expect(at).toEqual([
      [expect.closeTo(-2), expect.closeTo(4)],
      [expect.closeTo(-2), expect.closeTo(8)],
    ]);
    const lit = {
      ...sampleHouse,
      plans: sampleHouse.plans.map((p) =>
        p.building === null
          ? { ...p, items: p.items.map((i) => ({ ...i, shape: "beam" as const, direction: 0 })) }
          : p,
      ),
    };
    const { house: tilted } = turnPlot({ house: lit, surroundings: null }, -10, { x: 0, y: 0 });
    const garden = tilted.plans.find((p) => p.building === null);
    expect(garden?.items.map(({ direction }) => direction)).toEqual([-10, -10]);
  });

  test("knows how far a building is off, and puts it straight", () => {
    const id = must(sampleHouse.buildings[0]).id;
    expect(turnOfBuilding(sampleHouse, id) || 0).toBe(0);
    const off = turnBuilding(sampleHouse, id, 336);
    expect(turnOfBuilding(off, id)).toBe(-24);
    const open = {
      ...off,
      plans: off.plans.map((p) => (p.level === 0 ? { ...p, walls: p.walls.slice(0, 2) } : p)),
    };
    expect(turnOfBuilding(open, id)).toBe(-24);
    const lines = { ...open, plans: open.plans.filter((p) => p.level === 0) };
    expect(turnOfBuilding(lines, id)).toBe(-24);
    const { house } = alignPlot({ house: off, surroundings: null }, id);
    expect(house.north).toBe((sampleHouse.north + 24) % 360);
    expect(turnOfBuilding(house, id) || 0).toBe(0);
    expect([offGrid(0), offGrid(336), offGrid(89), offGrid(-30)]).toEqual([0, -24, -1, -30]);
  });
});

describe("stairs, chimneys and holes", () => {
  const area = (outline: readonly PlanPoint[]): number => polygonArea(outline);
  const sizes = { width: 2.4, depth: 2.8 };

  test.each(["stairs", "quarter_stairs", "half_stairs", "curved_stairs"] as const)(
    "%s go up step by step, within their space",
    (kind) => {
      const steps = stepsOf({ kind, ...sizes });
      expect(steps.length).toBeGreaterThanOrEqual(14);
      for (const step of steps) {
        expect(area(step)).toBeGreaterThan(0.05);
        for (const { x, y } of step) {
          expect(Math.abs(x)).toBeLessThan(sizes.width / 2 + 0.001);
          expect(Math.abs(y)).toBeLessThan(sizes.depth / 2 + 0.001);
        }
      }
      // Each one begins where the one before ends.
      steps.slice(1).forEach((step, i) => {
        const before = must(steps[i]);
        const shared = step.filter((a) =>
          before.some((b) => Math.hypot(a.x - b.x, a.y - b.y) < 0.02),
        );
        expect(shared.length).toBeGreaterThanOrEqual(1);
      });
      // The first one is at the front.
      expect(Math.max(...must(steps[0]).map(({ y }) => y))).toBeCloseTo(sizes.depth / 2);
      const mirrored = stepsOf({ kind, ...sizes, is_mirrored: true });
      expect(mirrored[0]?.[0]?.x).toBeCloseTo(-must(must(steps[0])[0]).x);
    },
  );

  test("stairs stay where they are put, and only touch walls that are near", () => {
    const { house, id } = start();
    const plan = planOf(house, id);
    const size = { width: 1, depth: 3, angle: 0 };
    // In the middle of a room of 6 by 8 metres.
    expect(snapBoxToWalls(plan, [7, 4], size)).toEqual({ x: 7, y: 4 });
    // Next to the wall between the rooms, which is 12 cm thick.
    expect(snapBoxToWalls(plan, [4.7, 4], size)).toEqual({ x: 4.56, y: 4 });
    expect(snapBoxToWalls(plan, [4.7, 1.8], size)).toEqual({ x: 4.56, y: 1.65 });
    expect(snapBoxToWalls(plan, [4.71, 4.03], size, true)).toEqual({ x: 4.71, y: 4.03 });
    // Turned by a quarter, it is the other side that touches.
    expect(snapBoxToWalls(plan, [5.7, 4], { ...size, angle: 90 })).toEqual({ x: 5.56, y: 4 });
    expect(snapBoxToWalls(plan, [4.83, 4], { ...size, angle: 30 }).x).toBe(4.8);
  });

  test("a chimney goes through all floors, and out of the roof", () => {
    const building = must(sampleHouse.buildings[0]).id;
    const { house, id } = addChimney(sampleHouse, building, { x: 5, y: 3 });
    const again = addChimney(house, building, { x: 5.3, y: 3.2 });
    expect(again).toEqual({ house, id });
    const floors = house.plans.filter((p) => p.building === building);
    expect(floors.length).toBeGreaterThan(1);
    for (const plan of floors) expect(chimneysOn(house, plan).map((c) => c.id)).toEqual([id]);
    const [garage] = house.plans.filter((p) => p.building && p.building !== building);
    expect(chimneysOn(house, must(garage))).toEqual([]);
    const later = updateChimney(house, building, id, { level: 1, width: 0.4 });
    const on = (level: number) => chimneysOn(later, must(floors.find((p) => p.level === level)));
    expect([on(0).length, on(1)[0]?.width]).toEqual([0, 0.4]);
    expect(chimneysOn(removeChimneyAt(house, must(floors[0]).id, id), must(floors[0]))).toEqual([]);
  });

  test("a lamp above a hole still belongs to its room", () => {
    const { house: before, id } = start();
    const house = assign(before, id, "living", (x) => x > 4);
    const outline = [
      { x: 6, y: 2 },
      { x: 7, y: 2 },
      { x: 7, y: 5 },
      { x: 6, y: 5 },
    ];
    const { house: open } = addGroundToPlan(house, id, "hole", outline);
    expect(roomAt(planOf(open, id), [6.5, 3])?.area).toBe("living");
  });
});

test("a rug never lies on top of other furniture, whenever it was placed", () => {
  const place = (id: string, kind: PlanObject["kind"], width: number, depth: number) => ({
    ...{ id, kind, width, depth },
    ...{ x: 0, y: 0, angle: 0 },
  });
  const objects = [
    place("chair", "chair", 0.5, 0.5),
    place("bed", "bed", 4, 4),
    place("mat", "rug", 1, 0.5),
    place("rug", "rug", 2.4, 1.6),
    place("table", "table", 1.8, 0.9),
  ];
  expect(stacked(objects).map(({ id }) => id)).toEqual(["rug", "mat", "bed", "table", "chair"]);
});

describe("areas that nobody has filled in", () => {
  const lamp = { lights: [{ entity: "light.hall" }], heating: { climate: "climate.hall" } };
  const drafted: House = {
    ...sampleHouse,
    areas: { hall: lamp, bath: { heating: { climate: "climate.bath" } } },
    openings: [{ id: "new", kind: "window", area: "hall", contact: "binary_sensor.new" }],
    plans: [],
  };

  test("get what Home Assistant knows, and the plans stay", () => {
    const empty: House = { ...sampleHouse, areas: { hall: { heating: { presets: { eco: 17 } } } } };
    expect(hasAreaSettings(empty)).toBe(false);
    const filled = fillAreas(empty, drafted);
    expect(hasAreaSettings(filled)).toBe(true);
    expect(filled.areas["hall"]?.lights).toEqual(lamp.lights);
    expect(filled.areas["hall"]?.heating).toEqual({
      climate: "climate.hall",
      presets: { eco: 17 },
    });
    expect(filled.areas["bath"]?.heating?.climate).toBe("climate.bath");
    expect(filled.plans).toBe(empty.plans);
    expect(filled.openings).toHaveLength(empty.openings.length + 1);

    // What somebody has moved to another area stays there.
    const moved: House = {
      ...empty,
      areas: { attic: { lights: lamp.lights, heating: { climate: "climate.bath" } } },
    };
    const again = fillAreas(moved, drafted).areas;
    expect(again["hall"]).toEqual({ heating: { climate: "climate.hall" } });
    expect(again["bath"]).toBeUndefined();
  });
});
