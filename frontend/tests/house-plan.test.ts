import { describe, expect, test } from "vitest";
import {
  houseLightOutline,
  moveOpeningAlongWalls,
  movePlanItem,
  moveRoom,
  nudgeOpening,
  type Opening,
  openingGeometry,
  openingIconPlacements,
  type Plan,
  type PlanItem,
  type Point,
  planWalls,
  resizeRoom,
  roomAt,
  roomLabelPlacements,
  sashGeometry,
  snapCoordinate,
  viewBounds,
} from "#domain";

const covers = (area: readonly Point[], x: number, y: number): boolean =>
  area.filter(([toX, toY], index) => {
    const [fromX, fromY] = area[(index || area.length) - 1] ?? [toX, toY];
    return fromY > y !== toY > y && x < ((toX - fromX) * (y - fromY)) / (toY - fromY) + fromX;
  }).length %
    2 ===
  1;

const basePlan = (): Plan => ({
  id: "ground",
  name: "Ground floor",
  floor: "ground",
  rooms: [
    { id: "garden", area: "garden", x: 0, y: 0, width: 32, height: 24, is_outdoors: true },
    { id: "terrace", area: "terrace", x: 8, y: 3, width: 10, height: 5, is_outdoors: true },
    { id: "living", area: "living", x: 8, y: 8, width: 10, height: 8, is_outdoors: false },
    { id: "kitchen", area: "kitchen", x: 18, y: 8, width: 8, height: 8, is_outdoors: false },
  ],
  items: [
    { entity: "light.living", x: 13, y: 12, shape: "round", reach: 9 },
    { entity: "light.flood", x: 8.5, y: 7.4, shape: "beam", reach: 10, angle: 80, direction: -90 },
  ],
});

describe("planWalls and houseLightOutline", () => {
  test("deduplicates shared walls between different areas and omits shared walls inside the same area", () => {
    const plan: Plan = {
      id: "g",
      name: "G",
      floor: null,
      rooms: [
        { id: "l1", area: "living", x: 0, y: 0, width: 6, height: 6, is_outdoors: false },
        { id: "l2", area: "living", x: 6, y: 0, width: 4, height: 4, is_outdoors: false },
        { id: "k1", area: "kitchen", x: 6, y: 4, width: 4, height: 4, is_outdoors: false },
      ],
      items: [],
    };
    const walls = planWalls(plan, []);
    // Shared vertical segment at x=6 from y=0..4 (same area) must be omitted.
    const sameAreaWall = walls.some(
      ([[x1, y1], [x2, y2]]) => x1 === 6 && x2 === 6 && y1 <= 1 && y2 >= 3,
    );
    expect(sameAreaWall).toBe(false);
    // Shared vertical segment at x=6 from y=4..6 (living vs kitchen) must exist once.
    const diffAreaWalls = walls.filter(
      ([[x1, y1], [x2, y2]]) => x1 === 6 && x2 === 6 && y1 <= 4.5 && y2 >= 5.5,
    );
    expect(diffAreaWalls).toHaveLength(1);
  });

  test("light ends at walls and doors/windows, but passes through passages", () => {
    const plan = basePlan();
    const bounds = viewBounds(plan, { kind: "floor", planId: "ground" });
    const light: PlanItem = { entity: "light.living", x: 15, y: 12, shape: "round", reach: 9 };

    // Solid wall between living (x=8..18) and kitchen (x=18..26): kitchen stays dark.
    const solid = houseLightOutline(light, plan, [], bounds);
    expect(covers(solid, 16, 12)).toBe(true);
    expect(covers(solid, 21, 12)).toBe(false);

    // Door does NOT let light through.
    const door: Opening = {
      id: "d1",
      kind: "door",
      area: "living",
      place: { room: "living", side: "right", at: 4, width: 2.4 },
    };
    expect(covers(houseLightOutline(light, plan, [door], bounds), 21, 12)).toBe(false);

    // Passage DOES let light through into kitchen.
    const passage: Opening = { ...door, kind: "passage" };
    const withPassage = houseLightOutline(light, plan, [passage], bounds);
    expect(covers(withPassage, 21, 12)).toBe(true);
    // Outside the passage opening (far corner of kitchen) stays blocked by the remaining wall.
    expect(covers(withPassage, 18.6, 8.5)).toBe(false);
  });

  test("beam light shines along clockwise-from-right direction and is blocked by indoor walls", () => {
    const plan = basePlan();
    const bounds = viewBounds(plan, { kind: "outdoors", planId: "ground" });
    const flood: PlanItem = {
      entity: "light.flood",
      x: 13,
      y: 7.5,
      shape: "beam",
      reach: 8,
      angle: 60,
      direction: -90, // straight up into terrace/garden
    };
    const outline = houseLightOutline(flood, plan, [], bounds);
    expect(covers(outline, 13, 3)).toBe(true);
    expect(covers(outline, 13, 10)).toBe(false);

    const east: PlanItem = { ...flood, x: 27, y: 12, direction: 0 };
    const eastOutline = houseLightOutline(east, plan, [], bounds);
    expect(covers(eastOutline, 31, 12)).toBe(true);
    expect(covers(eastOutline, 22, 12)).toBe(false);
  });
});

describe("openings and sashes", () => {
  test("computes sash swing for single/double, inwards/outwards, hinge left/right seen from inside", () => {
    const opening: Opening = {
      id: "w1",
      kind: "window",
      area: "living",
      is_double: true,
      opens_outwards: false,
      hinge: "left",
    };
    // Top wall (outward = [0, -1], inward = [0, 1]): seen from inside, left is West (-x).
    const topLeft = sashGeometry(opening, [10, 8], [0, -1], 4);
    expect(topLeft).toEqual({
      hinge: [8, 8],
      openTip: [8, 10],
      closedTip: [10, 8],
      length: 2,
      sweep: 0,
    });

    // Outwards on top wall with right hinge: hinge is East (+x), swings North (-y).
    const topRightOut = sashGeometry(
      { ...opening, is_double: false, opens_outwards: true, hinge: "right" },
      [10, 8],
      [0, -1],
      3,
    );
    expect(topRightOut).toEqual({
      hinge: [11.5, 8],
      openTip: [11.5, 5],
      closedTip: [8.5, 8],
      length: 3,
      sweep: 0,
    });

    // Bottom wall (outward = [0, 1]): seen from inside facing South, left is East (+x).
    const bottomLeft = sashGeometry(
      { ...opening, is_double: false, opens_outwards: false, hinge: "left" },
      [10, 16],
      [0, 1],
      2,
    );
    expect(bottomLeft?.hinge).toEqual([11, 16]);
    expect(bottomLeft?.openTip).toEqual([11, 14]);
    expect(bottomLeft?.closedTip).toEqual([9, 16]);

    // Garage and passage have no sash.
    expect(sashGeometry({ ...opening, kind: "garage" }, [10, 8], [0, -1], 4)).toBeNull();
    expect(sashGeometry({ ...opening, kind: "passage" }, [10, 8], [0, -1], 2)).toBeNull();
  });

  test("detects interior vs exterior openings", () => {
    const plan = basePlan();
    const interior: Opening = {
      id: "d1",
      kind: "door",
      area: "living",
      place: { room: "living", side: "right", at: 4, width: 1.8 },
    };
    const exterior: Opening = {
      id: "w1",
      kind: "window",
      area: "living",
      place: { room: "living", side: "top", at: 5, width: 2.6 },
    };
    expect(openingGeometry(interior, plan)?.isInterior).toBe(true);
    expect(openingGeometry(exterior, plan)?.isInterior).toBe(false);
  });
});

describe("icon and label placements", () => {
  test("places opening icons outside walls and separates adjacent clusters", () => {
    const plan = basePlan();
    const openings: Opening[] = [
      {
        id: "w1",
        kind: "window",
        area: "living",
        contact: "binary_sensor.w1",
        shutter: "cover.w1",
        place: { room: "living", side: "top", at: 3, width: 2 },
      },
      {
        id: "w2",
        kind: "window",
        area: "living",
        contact: "binary_sensor.w2",
        shutter: "cover.w2",
        place: { room: "living", side: "top", at: 4, width: 2 },
      },
      {
        id: "int",
        kind: "door",
        area: "living",
        contact: "binary_sensor.int",
        place: { room: "living", side: "right", at: 4, width: 1.8 },
      },
    ];
    const clusters = openingIconPlacements(plan, openings, { alarmEnabled: false });
    expect(clusters).toHaveLength(2);
    const [a, b] = clusters;
    expect(
      a && b ? Math.hypot(b.center[0] - a.center[0], b.center[1] - a.center[1]) : 0,
    ).toBeGreaterThanOrEqual(2.7);
    // Both sit outside (above y=8) the top wall.
    expect(a?.center[1]).toBeLessThan(8);
    expect(b?.center[1]).toBeLessThan(8);
  });

  test("places outdoor garden label clear of the indoor house", () => {
    const plan = basePlan();
    const labels = roomLabelPlacements(plan, true);
    const garden = labels.find((l) => l.areaId === "garden");
    expect(garden).toBeDefined();
    // Indoor rooms occupy y=8..16; garden label should sit in the clear area below y=16.
    expect(garden?.center[1]).toBeGreaterThan(16);
  });
});

describe("roomAt, views, moving and resizing", () => {
  test("roomAt prefers indoor rooms over outdoor rooms, and smaller outdoor zones over garden", () => {
    const plan = basePlan();
    expect(roomAt(plan, [12, 12])?.id).toBe("living");
    expect(roomAt(plan, [12, 5])?.id).toBe("terrace");
    expect(roomAt(plan, [2, 2])?.id).toBe("garden");
    expect(roomAt(plan, [99, 99])).toBeUndefined();
  });

  test("viewBounds frames floor, outdoors, and single area", () => {
    const plan = basePlan();
    const floor = viewBounds(plan, { kind: "floor", planId: "ground" });
    const out = viewBounds(plan, { kind: "outdoors", planId: "ground" });
    const area = viewBounds(plan, { kind: "area", planId: "ground", areaId: "kitchen" });
    expect(out.width).toBeGreaterThan(floor.width);
    expect(floor.width).toBeGreaterThan(area.width);
    expect(area.x).toBeLessThan(18);
    expect(area.x + area.width).toBeGreaterThan(26);
  });

  test("snaps coordinates to neighboring edges within threshold and half-cells otherwise", () => {
    expect(snapCoordinate(10.2, [10, 15])).toBe(10);
    expect(snapCoordinate(12.3, [10, 15])).toBe(12.5);
  });

  test("moveRoom snaps to neighbor edges and carries lights inside it", () => {
    const plan = basePlan();
    const moved = moveRoom(plan, "kitchen", 2.2, 0.3);
    const kitchen = moved.rooms.find((r) => r.id === "kitchen");
    expect(kitchen?.x).toBe(20);
    expect(kitchen?.y).toBe(8); // snapped back to living room's y=8 edge!

    const movedLiving = moveRoom(plan, "living", -2, 0);
    const livingLight = movedLiving.items.find((i) => i.entity === "light.living");
    expect(livingLight?.x).toBe(11);
  });

  test("resizeRoom enforces minimum size and clamps openings on resized walls", () => {
    const plan = basePlan();
    const openings: Opening[] = [
      {
        id: "w1",
        kind: "window",
        area: "kitchen",
        place: { room: "kitchen", side: "top", at: 6.5, width: 2 },
      },
    ];
    const { plan: nextPlan, openings: nextOpenings } = resizeRoom(
      plan,
      openings,
      "kitchen",
      "se",
      [22, 12],
    );
    const kitchen = nextPlan.rooms.find((r) => r.id === "kitchen");
    expect(kitchen?.width).toBe(4);
    expect(kitchen?.height).toBe(4);
    // Opening was at 6.5 on an 8-cell wall; clamped inside the 4-cell wall.
    expect(nextOpenings[0]?.place?.at).toBeLessThanOrEqual(2.8);
  });

  test("moveOpeningAlongWalls slides along walls and switches sides around corners", () => {
    const plan = basePlan();
    const opening: Opening = {
      id: "w1",
      kind: "window",
      area: "living",
      place: { room: "living", side: "top", at: 5, width: 2 },
    };
    const movedLeft = moveOpeningAlongWalls(plan, opening, [8.1, 11.4]);
    expect(movedLeft?.place.room).toBe("living");
    expect(movedLeft?.place.side).toBe("left");
    expect(movedLeft?.place.at).toBe(3.5);

    const nudged = nudgeOpening(plan, opening, 1);
    expect(nudged?.at).toBe(6);
  });

  test("movePlanItem snaps to half cells and detects new room", () => {
    const plan = basePlan();
    const moved = movePlanItem(plan, "light.living", [21.3, 11.8]);
    expect(moved.plan.items.find((i) => i.entity === "light.living")).toMatchObject({
      x: 21.5,
      y: 12,
    });
    expect(moved.room?.area).toBe("kitchen");
  });
});
