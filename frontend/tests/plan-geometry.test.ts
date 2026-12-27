import { describe, expect, test } from "vitest";
import type { Opening, Plan, PlanItem, Wall, WallKind } from "#shared/domain";
import {
  buildingSilhouettes,
  buildRectangleWalls,
  detectorConeOutline,
  findRoomFaces,
  houseLightOutline,
  openingGeometry,
  openingIconPlacements,
  type Point,
  planWalls,
  pointInPolygon,
  polygonArea,
  resolveRadarTargets,
  resolveTrackerPlacements,
  roomAt,
  roomLabelPlacements,
  sashGeometry,
  syncRooms,
  viewBounds,
  type WallSegment,
} from "#shared/house";
import { sampleHouse } from "./sample-house";

const wall = (x0: number, y0: number, x1: number, y1: number, kind: WallKind = "inner"): Wall => ({
  id: `${kind}_${x0}_${y0}_${x1}_${y1}`,
  kind,
  begin: { x: x0, y: y0 },
  end: { x: x1, y: y1 },
});

function planOf(walls: readonly Wall[], more: Partial<Plan> = {}): Plan {
  return {
    ...{ id: "ground", name: "Ground floor", building: "house", floor: null, level: 0 },
    ...{ height: 2.6, walls, rooms: [], items: [], objects: [], roofs: [] },
    ...more,
  };
}

let count = 0;
const box = (width = 10, height = 8): readonly Wall[] =>
  buildRectangleWalls({ x: 0, y: 0 }, { x: width, y: height }, "outer", () => `w${count++}`);
const sizes = (walls: readonly Wall[]): number[] =>
  findRoomFaces(planOf(walls))
    .map(({ area }) => Math.round(area * 100) / 100)
    .sort((a, b) => a - b);
const covers = (outline: readonly Point[], x: number, y: number): boolean =>
  pointInPolygon(
    [x, y],
    outline.map(([x, y]) => ({ x, y })),
    false,
  );
const must = <T>(value: T | null | undefined): T => {
  if (value === null || value === undefined) throw new Error("Expected value");
  return value;
};

describe("rooms follow from walls", () => {
  test("a wall that is not closed encloses nothing", () => {
    expect(sizes(box().slice(0, 3))).toEqual([]);
    expect(sizes([...box(), wall(5, 0, 5, 4)])).toEqual([80]);
  });

  test("walls divide where they meet or cross, wherever they begin", () => {
    expect(sizes([...box(), wall(4, 0, 4, 8)])).toEqual([32, 48]);
    expect(sizes([...box(), wall(4, 0, 4, 8), wall(4, 3, 10, 3)])).toEqual([18, 30, 32]);
    expect(sizes([...box(), wall(5, 0, 5, 8), wall(0, 4, 10, 4)])).toEqual([20, 20, 20, 20]);
    // A little too long, as nobody draws exactly.
    expect(sizes([...box(), wall(5, -0.01, 5, 8.01)])).toEqual([40, 40]);
  });

  test("a divider separates as well, a railing or a fence does not", () => {
    expect(sizes([...box(), wall(5, 0, 5, 8, "divider")])).toEqual([40, 40]);
    expect(sizes([...box(), wall(5, 0, 5, 8, "half")])).toEqual([40, 40]);
    expect(sizes([...box(), wall(5, 0, 5, 8, "railing")])).toEqual([80]);
  });

  test("closes corners that are a centimetre apart", () => {
    const [top, right, bottom] = box();
    const almost = wall(0, 8, 0.01, 0, "outer");
    expect(sizes([must(top), must(right), must(bottom), almost])[0]).toBeCloseTo(80, 0);
  });

  test("works with slanted walls", () => {
    const roof = [wall(0, 4, 5, 0), wall(5, 0, 10, 4), wall(10, 4, 10, 8), wall(0, 8, 0, 4)];
    expect(sizes([...roof, wall(10, 8, 0, 8)])).toEqual([60]);
    expect(sizes([...roof, wall(10, 8, 0, 8), wall(5, 0, 5, 8)])).toEqual([30, 30]);
  });

  test("a room inside of another one takes its place", () => {
    const inside = buildRectangleWalls(
      { x: 4, y: 3 },
      { x: 6, y: 5 },
      "inner",
      () => `i${count++}`,
    );
    expect(sizes([...box(), ...inside])).toEqual([4, 76]);
  });

  test("the same wall twice changes nothing", () => {
    expect(sizes([...box(), ...box(), wall(5, 0, 5, 8), wall(5, 2, 5, 6)])).toEqual([40, 40]);
  });

  test("does not depend on the order of the walls", () => {
    const walls = [...box(), wall(4, 0, 4, 8), wall(4, 3, 10, 3), wall(7, 3, 7, 8)];
    const expected = sizes(walls);
    for (let i = 0; i < 6; i++)
      expect(sizes([...walls.slice(i), ...walls.slice(0, i)])).toEqual(expected);
  });

  test("is fast enough to drag a wall of a large house", () => {
    const grid = Array.from({ length: 11 }, (_, i) => [
      wall(i * 2, 0, i * 2, 20),
      wall(0, i * 2, 20, i * 2),
    ]);
    const begin = performance.now();
    expect(findRoomFaces(planOf(grid.flat()))).toHaveLength(100);
    expect(performance.now() - begin).toBeLessThan(500);
  });

  test("keeps rooms while their walls move, and the larger one if two become one", () => {
    const outline = (x: number, width: number) => [
      ...[
        { x, y: 0 },
        { x: x + width, y: 0 },
      ],
      ...[
        { x: x + width, y: 8 },
        { x, y: 8 },
      ],
    ];
    const rooms = [
      { id: "a", kind: "room", area: "living", outline: outline(0, 4) },
      { id: "b", kind: "room", area: "kitchen", outline: outline(4, 6) },
    ] as const;
    const moved = syncRooms(planOf([...box(), wall(6, 0, 6, 8)], { rooms }));
    expect(moved.rooms.map(({ id, outline }) => [id, polygonArea(outline)])).toEqual(
      expect.arrayContaining([
        ["a", 48],
        ["b", 32],
      ]),
    );
    const merged = syncRooms(planOf(box(), { rooms }));
    expect(merged.rooms.map(({ area }) => area)).toEqual(["kitchen"]);
  });
});

const [ground, , , outdoors] = sampleHouse.plans.map((plan) => plan) as [Plan, Plan, Plan, Plan];
const opening = (id: string): Opening => must(sampleHouse.openings.find((o) => o.id === id));

describe("openings", () => {
  test("a sash swings to where its hinge and its direction say, seen from inside", () => {
    const window: Opening = { id: "w", kind: "window", area: null, is_double: true, hinge: "left" };
    // Outside is up, so left is where x is smaller.
    expect(sashGeometry(window, [10, 8], [0, -1], 4)).toMatchObject({
      ...{ hinge: [8, 8], openTip: [8, 10], closedTip: [10, 8], length: 2 },
    });
    const other: Opening = { ...window, is_double: false, opens_outwards: true, hinge: "right" };
    expect(sashGeometry(other, [10, 8], [0, -1], 3)).toMatchObject({
      ...{ hinge: [11.5, 8], openTip: [11.5, 5], closedTip: [8.5, 8], length: 3 },
    });
    expect(sashGeometry({ ...window, kind: "garage" }, [10, 8], [0, -1], 4)).toBeNull();
    expect(sashGeometry({ ...window, kind: "passage" }, [10, 8], [0, -1], 4)).toBeNull();
  });

  test("knows which ones are inside of the house", () => {
    expect(openingGeometry(opening("bath_door"), ground)?.isInterior).toBe(true);
    expect(openingGeometry(opening("window"), ground)?.isInterior).toBe(false);
  });

  test("puts icons outside, and never on top of each other", () => {
    const beside = (at: number, id: string): Opening => ({
      ...opening("window"),
      id,
      place: { plan: "ground", wall: "north", at, width: 1, side: "right" },
    });
    const clusters = openingIconPlacements(ground, [beside(2, "a"), beside(2.8, "b")], {
      alarmEnabled: false,
    });
    const [a, b] = clusters.map(({ center }) => center);
    expect(must(a)[1]).toBeLessThan(0);
    expect(Math.hypot(must(a)[0] - must(b)[0], must(a)[1] - must(b)[1])).toBeGreaterThan(1);
  });
});

describe("light", () => {
  const bounds = viewBounds(ground, { kind: "floor", planId: "ground" }, sampleHouse, false);
  const lamp: PlanItem = { id: "l", kind: "light", entity: "light.l", x: 5, y: 5.4, reach: 5 };

  test("ends at walls and doors, and passes through a passage", () => {
    // The hallway is on the other side of the wall at x = 6.
    expect(covers(houseLightOutline(lamp, ground, [], bounds, sampleHouse), 7, 5.4)).toBe(false);
    const door: Opening = { ...opening("passage"), kind: "door" };
    expect(covers(houseLightOutline(lamp, ground, [door], bounds, sampleHouse), 7, 5.4)).toBe(
      false,
    );
    const passage = [opening("passage")];
    expect(covers(houseLightOutline(lamp, ground, passage, bounds, sampleHouse), 7, 5.4)).toBe(
      true,
    );
    expect(covers(houseLightOutline(lamp, ground, passage, bounds, sampleHouse), 7, 7.8)).toBe(
      false,
    );
  });

  test("a divider is no wall", () => {
    const isDivider = ([[x1, y1], [x2, y2]]: WallSegment) =>
      y1 === 4.5 && y2 === 4.5 && x1 + x2 < 12;
    expect(planWalls(ground, []).some(isDivider)).toBe(false);
    expect(covers(houseLightOutline(lamp, ground, [], bounds, sampleHouse), 3, 3)).toBe(true);
  });

  test("outdoors, the houses stand in its way", () => {
    const view = viewBounds(outdoors, { kind: "outdoors", planId: "outdoors" }, sampleHouse, false);
    const flood = must(outdoors.items.find(({ id }) => id === "flood"));
    const outline = houseLightOutline(flood, outdoors, sampleHouse.openings, view, sampleHouse);
    expect(covers(outline, 13.7, 11)).toBe(true);
    expect(covers(outline, 13.7, 6)).toBe(false);
    const west = { ...flood, x: 11, y: 4, direction: 180 };
    expect(covers(houseLightOutline(west, outdoors, [], view, sampleHouse), 8, 4)).toBe(false);
  });

  test("a detector only sees in its direction, and not through walls", () => {
    const radar: PlanItem = {
      ...{ id: "r", kind: "presence", entity: "binary_sensor.r", x: 0.3, y: 2 },
      ...{ reach: 12, angle: 90, direction: 0 },
    };
    const seen = detectorConeOutline(radar, ground, [], bounds, sampleHouse);
    expect(covers(seen, 4, 2)).toBe(true);
    expect(covers(seen, 8, 2)).toBe(false);
    expect(covers(seen, 0.4, 4)).toBe(false);
  });
});

describe("places", () => {
  test("a point is in the smallest room around it", () => {
    expect(roomAt(ground, [2, 2])?.area).toBe("living_room");
    expect(roomAt(outdoors, [-2, 3])?.area).toBe("terrace");
    expect(roomAt(outdoors, [-3.5, -4])?.area).toBe("garden");
    expect(roomAt(ground, [99, 99])).toBeUndefined();
  });

  test("a view is as large as what it shows", () => {
    const view = (target: Parameters<typeof viewBounds>[1]) =>
      viewBounds(target.kind === "outdoors" ? outdoors : ground, target, sampleHouse, false).width;
    const all = view({ kind: "outdoors", planId: "outdoors" });
    const floor = view({ kind: "floor", planId: "ground" });
    const kitchen = view({ kind: "area", planId: "ground", areaId: "kitchen" });
    expect(all).toBeGreaterThan(floor);
    expect(floor).toBeGreaterThan(kitchen);
  });

  test("a label keeps clear of icons", () => {
    const placements = roomLabelPlacements(ground);
    expect(placements).toHaveLength(4);
    for (const { center, areaId } of placements) {
      const [x, y] = center;
      const isCovered = ground.items.some((i) => Math.abs(i.x - x) < 1 && Math.abs(i.y - y) < 0.5);
      expect(isCovered, areaId ?? "").toBe(false);
    }
  });

  test("the label of the lawn is beside the house, not in it", () => {
    const lawn = {
      ...{ id: "lawn", kind: "lawn" as const, area: "garden" },
      outline: [
        { x: -4, y: -4 },
        { x: 25, y: -4 },
        { x: 25, y: 20 },
        { x: -4, y: 20 },
      ],
    };
    const houses = buildingSilhouettes(sampleHouse);
    const [label] = roomLabelPlacements({ ...outdoors, items: [], rooms: [lawn] }, [], houses);
    const [x, y] = must(label).center;
    expect(houses.length).toBeGreaterThan(0);
    for (const { bounds: box } of houses) {
      const isInside = x > box.x && x < box.x + box.width && y > box.y && y < box.y + box.height;
      expect(isInside).toBe(false);
    }
  });

  test("finds trackers by the name, the id or the slug of an area", () => {
    const area = { id: "living_room", name: "Living room", icon: null, floor: null };
    const areas = [{ ...area, temperature: null, humidity: null, occupancy: null }];
    const house = {
      ...sampleHouse,
      trackers: [{ id: "t", name: "Watch", icon: null, entity: "sensor.watch_area" }],
    };
    const labels = roomLabelPlacements(ground);
    const find = (state: string) =>
      resolveTrackerPlacements(house, ground, labels, areas, {
        get: () => ({ state, attributes: {}, changedAt: 0 }),
      }).map(({ areaId }) => areaId);
    for (const state of ["Living room", "living_room", " LIVING ROOM "]) {
      expect(find(state)).toEqual(["living_room"]);
    }
    for (const state of ["unknown", "unavailable", "not_home", "Attic", ""]) {
      expect(find(state)).toEqual([]);
    }
  });

  test("a radar shows people where they are, in its own direction", () => {
    const radar: PlanItem = {
      ...{ id: "r", kind: "presence", entity: "binary_sensor.r", x: 1, y: 1, direction: 0 },
      targets: [{ x: "sensor.x", y: "sensor.y" }],
    };
    const states = (x: string, y: string) => ({
      get: (id: string) => ({
        ...{ state: id === "sensor.x" ? x : y, changedAt: 0 },
        attributes: { unit_of_measurement: "mm" },
      }),
    });
    const [person] = resolveRadarTargets(radar, states("0", "2000"));
    expect(person?.x).toBeCloseTo(3);
    expect(person?.y).toBeCloseTo(1);
    // It reports the origin while there is nobody.
    expect(resolveRadarTargets(radar, states("0", "0"))).toEqual([]);
    expect(resolveRadarTargets(radar, states("unavailable", "2000"))).toEqual([]);
  });
});
