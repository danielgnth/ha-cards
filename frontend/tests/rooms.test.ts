import { afterEach, expect, test } from "vitest";
import type { AreaInfo, EntityStates, FloorInfo, House } from "#shared/domain";
import { roomStatus, roomsByFloor } from "../src/features/rooms/status";
import { sampleHouse } from "./sample-house";
import "#features/rooms";

const area = (id: string, floor: string | null = null): AreaInfo => ({
  ...{ id, floor, name: id, icon: null },
  ...{ temperature: null, humidity: null, occupancy: null },
});
const floors: FloorInfo[] = [
  { id: "up", name: "Upstairs", level: 1 },
  { id: "down", name: "Downstairs", level: 0 },
];
const drawn = sampleHouse.plans.flatMap(({ rooms }) => rooms).find((room) => room.area)?.area ?? "";

afterEach(() => document.body.replaceChildren());

test("rooms are listed by floor, as Home Assistant orders them", () => {
  const areas = [area("attic"), area(drawn), area("hall", "down"), area("bath", "up")];
  const plans = sampleHouse.plans.map((plan) => ({ ...plan, floor: "down" }));
  const listed = roomsByFloor(areas, floors, { ...sampleHouse, plans });
  expect(listed.map(({ name, areas }) => [name, ...areas.map(({ id }) => id)])).toEqual([
    ["Upstairs", "bath"],
    // Home Assistant does not know its floor, but it is drawn there.
    ["Downstairs", drawn, "hall"],
    [undefined, "attic"],
  ]);
  const unknown = roomsByFloor([area(drawn)], [], sampleHouse);
  expect(unknown).toHaveLength(1);
  expect(unknown[0]?.name).toBeTruthy();
});

const house: House = {
  ...sampleHouse,
  plugins: ["lights", "openings", "heating", "schedules"],
  areas: { hall: { lights: [{ entity: "light.a" }, { entity: "light.b" }] } },
  openings: [{ id: "w", kind: "window", area: "hall", contact: "binary_sensor.w" }],
};
const states: EntityStates = new Map([
  ["light.a", { state: "on", attributes: {}, changedAt: 0 }],
  ["light.b", { state: "off", attributes: {}, changedAt: 0 }],
  ["binary_sensor.w", { state: "on", attributes: {}, changedAt: 0 }],
]);

test("the status only says what the plugins are for", () => {
  const areas = [area("hall"), area("attic")];
  const all = roomStatus(area("hall"), { house, areas, states });
  expect([all.lightsOn, all.open.length, all.isSetUp]).toEqual([1, 1, true]);
  const none = roomStatus(area("hall"), { house: { ...house, plugins: [] }, areas, states });
  expect([none.lightsOn, none.open.length]).toEqual([0, 0]);
  expect(roomStatus(area("attic"), { house, areas, states }).isSetUp).toBe(false);
});

test("a card opens its room, and the room leads back and to the plan", async () => {
  const rooms = document.createElement("rp-areas-rooms");
  Object.assign(rooms, { house, areas: [area("hall", "up")], floors, states });
  const seen: unknown[] = [];
  for (const type of ["room-open", "light-toggle", "place-area"])
    rooms.addEventListener(type, (event) => seen.push([type, (event as CustomEvent).detail]));
  document.body.append(rooms);
  await rooms.updateComplete;
  const card = rooms.shadowRoot?.querySelector<HTMLElement>('[data-area="hall"]');
  expect(card?.textContent).toContain("1 light on");
  expect(card?.textContent).toContain("1 open");
  card?.click();
  rooms.roomId = "hall";
  await rooms.updateComplete;
  const page = rooms.shadowRoot?.querySelector("rp-areas-room");
  await page?.updateComplete;
  const press = (selector: string) =>
    page?.shadowRoot?.querySelector<HTMLElement>(selector)?.click();
  press('[role="switch"]');
  // It is not on a plan, so it can only be drawn.
  expect(page?.shadowRoot?.querySelector('slot[name="map"]')).toBeNull();
  press("header .lnk");
  expect(seen).toEqual([
    ["room-open", "hall"],
    ["light-toggle", { entity: "light.a" }],
    ["room-open", null],
  ]);
});

test("marks an active override in its color on the room status card", async () => {
  const houseWithOverride: House = {
    ...house,
    schedules: [
      {
        id: "guests",
        name: "Guests",
        color: "#9966cc",
        is_enabled: true,
        condition: { kind: "manual", options: {} },
        rows: {},
      },
      ...house.schedules,
    ],
  };
  const rooms = document.createElement("rp-areas-rooms");
  Object.assign(rooms, {
    house: houseWithOverride,
    areas: [area("hall", "up")],
    floors,
    states,
    scheduleState: {
      day: "2026-12-25",
      layers: ["guests", "normal"],
      today: [],
      presets: [],
      now: [
        {
          kind: "heating",
          area: "hall",
          value: "comfort",
          reason: "schedule",
          layer: "guests",
          until: null,
          temperature: 21,
        },
      ],
    },
  });
  document.body.append(rooms);
  await rooms.updateComplete;
  const pill = rooms.shadowRoot?.querySelector<HTMLElement>('[data-area="hall"] .ov-pill');
  expect(pill?.textContent?.trim()).toBe("Guests");
  expect(pill?.getAttribute("style")).toContain("#9966cc");
});
