import { mdiFloorLamp, mdiLightSwitch } from "@mdi/js";
import { Box3, Spherical, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import type { EntityStates, PlanItem } from "#shared/domain";
import { buildingRoofs, footprintOf, lightReachOutline, type RoofShape } from "#shared/house";
import { badgesOf } from "../src/features/house3d/badges";
import { buildOpenings, buildPlan, elevationOf, wallShape } from "../src/features/house3d/building";
import { poseOf, subjectOf, Viewpoint } from "../src/features/house3d/camera";
import { homeTime, midnightOf, timeAt } from "../src/features/house3d/house-view";
import { type Shapes, triangles } from "../src/features/house3d/shapes";
import { sunOf } from "../src/features/house3d/sun";
import { sampleHouse } from "./sample-house";

const plan = (id: string) => {
  const found = sampleHouse.plans.find((plan) => plan.id === id);
  if (!found) throw new Error(id);
  return found;
};
const wallOf = (planId: string, id: string) => {
  const wall = plan(planId).walls.find((wall) => wall.id === id);
  if (!wall) throw new Error(id);
  return wallShape(plan(planId), wall, footprintOf(plan(planId)));
};
const heights = (shapes: Shapes): number[] => shapes.corners.filter((_, i) => i % 3 === 1);

describe("triangles", () => {
  const area = (outline: { x: number; y: number }[]): number =>
    triangles(outline).reduce((sum, [a, b, c]) => {
      if (!a || !b || !c) return sum;
      return sum + Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2;
    }, 0);
  const bent = [
    ...[
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 2 },
    ],
    ...[
      { x: 2, y: 2 },
      { x: 2, y: 5 },
      { x: 0, y: 5 },
    ],
  ];

  it("covers a room with a corner inwards, in both directions", () => {
    expect(area(bent)).toBeCloseTo(14);
    expect(area([...bent].reverse())).toBeCloseTo(14);
  });

  it("ends with corners in line and with an outline that crosses itself", () => {
    const inLine = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 2, y: 2 },
    ];
    expect(area(inLine)).toBeCloseTo(2);
    const crossed = [
      { x: 0, y: 0 },
      { x: 2, y: 2 },
      { x: 2, y: 0 },
      { x: 0, y: 2 },
    ];
    expect(() => triangles(crossed)).not.toThrow();
  });
});

describe("the house", () => {
  it("puts floors on top of each other, and basements below", () => {
    expect(elevationOf(sampleHouse, plan("outdoors"))).toBe(0);
    expect(elevationOf(sampleHouse, plan("ground"))).toBe(0);
    expect(elevationOf(sampleHouse, plan("upper"))).toBeCloseTo(2.6);
    const basement = { ...plan("ground"), id: "basement", level: -1, height: 2.2 };
    const house = { ...sampleHouse, plans: [...sampleHouse.plans, basement] };
    expect(elevationOf(house, basement)).toBeCloseTo(-2.2);
    expect(elevationOf(house, plan("upper"))).toBeCloseTo(2.6);
  });

  it("knows on which side of a wall outdoors is", () => {
    // The outer walls of the sample run clockwise, so outdoors is on their left.
    expect(wallOf("ground", "north").outside).toBe(-1);
    expect(wallOf("ground", "middle").outside).toBe(0);
  });

  it("leaves a hole where a passage is", () => {
    const { solid } = buildPlan(plan("ground"), sampleHouse.openings, []);
    const closed = buildPlan(plan("ground"), [], []);
    expect(solid.count).toBeGreaterThan(closed.solid.count);
  });

  it("lowers a shutter as far as it is closed", () => {
    const only = sampleHouse.openings.filter(({ id }) => id === "kitchen_window");
    const vertices = (closed: number): number =>
      buildOpenings(plan("ground"), only, [], () => ({ isOpen: false, secondOpen: false, closed }))
        .solid.count;
    expect(vertices(1)).toBeGreaterThan(vertices(0.5));
    expect(vertices(0.5)).toBeGreaterThan(vertices(0));
  });

  it("only has roofs when all of it is shown", () => {
    const highest = (roofs?: readonly RoofShape[]): number =>
      Math.max(...heights(buildPlan(plan("upper"), [], [], roofs).solid));
    expect(highest()).toBeCloseTo(2.6);
    const roofs = buildingRoofs(sampleHouse).get("upper");
    // Half of its depth and the part that reaches over, with a pitch of 35 degrees.
    expect(highest(roofs)).toBeGreaterThan(4);
  });
});

describe("light", () => {
  const lamp: PlanItem = { id: "lamp", kind: "light", entity: "light.lamp", x: 1, y: 1 };

  it("ends at a wall", () => {
    const wall = [
      { x: 2, y: -9 },
      { x: 2, y: 9 },
    ] as const;
    const outline = lightReachOutline(lamp, 4, [wall]);
    expect(Math.max(...outline.map(({ x }) => x))).toBeCloseTo(2);
    expect(Math.min(...outline.map(({ x }) => x))).toBeCloseTo(-3);
  });

  it("only shines where a spotlight points", () => {
    const outline = lightReachOutline({ ...lamp, shape: "beam", angle: 60, direction: 90 }, 4, []);
    expect(Math.min(...outline.map(({ y }) => y))).toBeCloseTo(1);
    expect(Math.max(...outline.map(({ y }) => y))).toBeCloseTo(5);
  });
});

describe("the camera", () => {
  const subject = subjectOf(new Box3(new Vector3(0, 0, 0), new Vector3(10, 2, 8)));
  const viewpoint = (ratio = 1) => {
    const result = new Viewpoint(document.createElement("canvas"), () => undefined);
    result.resize(ratio);
    result.frame(subject, ratio, false);
    result.flyTo(poseOf(subject, 0.9, ratio), true);
    return result;
  };

  it("shows everything at first, on wide and on narrow screens", () => {
    for (const ratio of [0.6, 1, 2]) {
      const { camera } = viewpoint(ratio);
      for (const x of [0, 10]) {
        for (const z of [0, 8]) {
          const at = new Vector3(x, 0, z).project(camera);
          expect(Math.abs(at.x)).toBeLessThan(1);
          expect(Math.abs(at.y)).toBeLessThan(1);
        }
      }
    }
  });

  it("shows the same after the picture became narrower", () => {
    const view = viewpoint(2);
    const away = (): number => view.camera.position.distanceTo(subject.sphere.center);
    const before = away();
    view.resize(0.5);
    expect(away()).toBeCloseTo(before * 2);
  });

  it("never looks from below, nor out of the ground", () => {
    const view = viewpoint();
    view.flyTo({ around: new Spherical(20, 3, 0), target: subject.sphere.center.clone() }, true);
    expect(view.towards.y).toBeGreaterThan(0);
    view.stayAbove(() => 40);
    expect(view.camera.position.y).toBe(41);
  });
});

describe("time at home", () => {
  it.each([
    ["Europe/Berlin", "2026-03-29", "2026-03-29T10:00:00Z", 23],
    ["Europe/Berlin", "2026-10-25", "2026-10-25T11:00:00Z", 25],
    ["Europe/Berlin", "2026-06-21", "2026-06-21T10:00:00Z", 24],
    ["Australia/Sydney", "2026-10-04", "2026-10-04T01:00:00Z", 23],
    ["America/New_York", "2026-11-01", "2026-11-01T17:00:00Z", 25],
    ["Pacific/Honolulu", "2026-01-01", "2026-01-01T22:00:00Z", 24],
  ])("noon in %s on %s", (zone, day, noon, hours) => {
    expect(timeAt(day, 12 * 60, zone)).toBe(Date.parse(noon));
    expect(homeTime(midnightOf(day, zone), zone)).toEqual({ day, minutes: 0 });
    const next = new Date(Date.parse(`${day}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    expect((midnightOf(next, zone) - midnightOf(day, zone)) / 3_600_000).toBe(hours);
    // A time between two minutes stays there, or the sun would jerk while time goes on.
    expect(timeAt(day, 720.5, zone) - timeAt(day, 720, zone)).toBe(30_000);
  });
});

describe("badges", () => {
  const states: EntityStates = new Map([
    ["light.ceiling", { state: "on", attributes: {}, changedAt: 0 }],
  ]);
  const area = { id: "living_room", name: "Living room", icon: null, floor: null };
  const areas = [{ ...area, temperature: null, humidity: null, occupancy: null }];

  it("shows rooms and lights of the floor one looks into", () => {
    const badges = badgesOf(sampleHouse, areas, states, plan("ground"), "°C");
    expect(badges.find(({ name }) => name === "Living room")?.kind).toBe("label");
    expect(badges.find(({ name }) => name === "light.ceiling")).toMatchObject({ isOn: true });
    expect(badges.some(({ name }) => name === "light.bedroom")).toBe(false);
  });

  it("shows the icons that entities have in Home Assistant", () => {
    const ground = plan("ground");
    const items: PlanItem[] = [
      { id: "a", kind: "light", entity: "switch.lamp", x: 1, y: 1 },
      { id: "b", kind: "light", entity: "switch.plain", x: 1, y: 1 },
    ];
    const known: EntityStates = new Map(
      ["switch.lamp", "switch.plain"].map((id) => [
        id,
        {
          state: "on",
          attributes: id === "switch.lamp" ? { icon: "mdi:floor-lamp" } : {},
          changedAt: 0,
        },
      ]),
    );
    const icons = badgesOf(sampleHouse, areas, known, { ...ground, items }, "°C").flatMap(
      (badge) => (badge.kind === "item" ? badge.icon : []),
    );
    expect(icons).toEqual([mdiFloorLamp, mdiLightSwitch]);
  });

  it("shows displays on the wall with the name of what they show", () => {
    const ground = plan("ground");
    const panels = [{ slug: "hall", name: "Hallway" }];
    const items: PlanItem[] = [
      { id: "p1", kind: "panel", entity: null, panel: "hall", x: 1, y: 1 },
      { id: "p2", kind: "panel", entity: null, x: 2, y: 1 },
    ];
    const badges = badgesOf(
      sampleHouse,
      areas,
      states,
      { ...ground, items },
      "°C",
      undefined,
      panels,
    );
    expect(badges.filter(({ kind }) => kind === "item").map(({ name }) => name)).toEqual([
      "Hallway",
    ]);
  });

  it("only shows what is outdoors from outside", () => {
    const names = badgesOf(sampleHouse, areas, states, undefined, "°C").map(({ name }) => name);
    expect(names).toContain("light.terrace");
    expect(names).not.toContain("light.ceiling");
  });
});

describe("the sun", () => {
  const at = (azimuth: number, elevation: number, north = 0) =>
    sunOf({ azimuth, elevation }, north);

  it("shines from where it is, seen from north", () => {
    const [x, y, z] = at(90, 45).direction;
    expect([x, y, z]).toEqual([Math.SQRT1_2, Math.SQRT1_2, 0].map((n) => expect.closeTo(n)));
    // At noon it is in the south, which is at the top if north is at the bottom.
    expect(at(180, 45).direction[2]).toBeCloseTo(Math.SQRT1_2);
    expect(at(180, 45, 180).direction[2]).toBeCloseTo(-Math.SQRT1_2);
  });

  it("is gone at night", () => {
    expect(at(0, -20).day).toBe(0);
    expect(at(120, 2).day).toBeGreaterThan(0);
    expect(at(120, 30).day).toBe(1);
    expect(sunOf(undefined, 0).day).toBe(1);
  });
});

it("knows outdoors before anybody has named a room or closed the walls", () => {
  const { rooms: _rooms, ...ground } = plan("ground");
  const bare = { ...ground, rooms: [] };
  const outer = bare.walls.filter(({ kind }) => kind === "outer");
  const sides = outer.map((wall) => wallShape(bare, wall, footprintOf(bare)).outside);
  expect(sides).toEqual(outer.map(() => -1));
  const open = { ...bare, walls: outer.slice(0, 3) };
  expect(open.walls.map((wall) => wallShape(open, wall, []).outside)).toEqual([-1, -1, -1]);
});
