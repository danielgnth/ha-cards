import { afterEach, describe, expect, test, vi } from "vitest";
import type { FloorplanElement } from "#features/floorplan";
import type {
  EntityState,
  House,
  HouseSnapshot,
  Plan,
  PlanItem,
  PlanRoom,
  RoomKind,
  Wall,
  WallKind,
} from "#shared/domain";
import type { RoomPanelsAreas } from "../src/pages/areas/areas-page";
import type { HouseGateway } from "../src/shared/areas-kit/gateway";
import type { AreasHass } from "../src/shared/areas-kit/hass";
import { openingDisplayName, textsFor } from "../src/shared/areas-kit/texts";
import "#pages/areas";

const EMPTY: House = {
  ...{ plugins: ["lights"], areas: {}, groups: [], openings: [], buildings: [], plans: [] },
  ...{
    trackers: [],
    presets: {},
    by_hand: { minutes: 120, end: "duration" },
    north: 0,
    schedules: [],
  },
  alarm: null,
};

const plan = (id: string, more: Partial<Plan>): Plan => ({
  ...{ id, name: id, building: null, floor: null, level: 0, height: 2.6 },
  ...{ walls: [], rooms: [], items: [], objects: [], roofs: [] },
  ...more,
});

const wall = (
  id: string,
  ...[x0, y0, x1, y1, kind = "outer"]: [number, number, number, number, WallKind?]
): Wall => ({ id, kind, begin: { x: x0, y: y0 }, end: { x: x1, y: y1 } });

const room = (
  ...[id, area, x, y, width, height, kind = "room"]: [
    string,
    string,
    ...[number, number, number, number],
    RoomKind?,
  ]
): PlanRoom => ({
  ...{ id, area, kind },
  outline: [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ],
});

const light = (entity: string, x: number, y: number, reach: number): PlanItem => ({
  ...{ id: entity, kind: "light", entity, x, y, shape: "round", reach },
});

function makeHouse(): House {
  return {
    ...EMPTY,
    plugins: ["lights", "heating", "openings", "presence", "alarm"],
    areas: {
      living: {
        lights: [{ entity: "light.living_ceiling", name: "Ceiling", icon: "mdi:ceiling-light" }],
        heating: { climate: "climate.living" },
      },
      kitchen: {
        lights: [{ entity: "light.kitchen_counter", name: "Counter" }],
      },
    },
    groups: [{ id: "g_main", name: "Living zone", icon: "mdi:home", areas: ["living", "kitchen"] }],
    openings: [
      {
        id: "kit_win",
        kind: "window",
        area: "kitchen",
        name: "Kitchen window",
        contact: "binary_sensor.kitchen_window",
        shutter: "cover.kitchen_shutter",
        is_double: true,
        is_alarmed: true,
        place: { plan: "ground", wall: "kitchen_north", at: 2, width: 1.3, side: "right" },
      },
      {
        id: "liv_win",
        kind: "window",
        area: "living",
        name: "Living window",
        contact: "binary_sensor.living_window",
        place: { plan: "ground", wall: "west", at: 2, width: 1.2, side: "right" },
      },
    ],
    buildings: [{ id: "house", name: "House", kind: "house" }],
    plans: [
      plan("ground", {
        ...{ name: "Ground floor", building: "house", floor: "ground" },
        walls: [
          ...[wall("north", 3, 3, 8, 3), wall("kitchen_north", 8, 3, 12, 3)],
          ...[wall("east", 12, 3, 12, 7), wall("kitchen_south", 12, 7, 8, 7)],
          ...[wall("south", 8, 7, 3, 7), wall("west", 3, 7, 3, 3)],
          wall("middle", 8, 3, 8, 7, "inner"),
        ],
        rooms: [room("r_living", "living", 3, 3, 5, 4), room("r_kitchen", "kitchen", 8, 3, 4, 4)],
        items: [light("light.living_ceiling", 5.5, 5, 4), light("light.kitchen_counter", 10, 5, 3)],
      }),
      plan("outdoors", {
        name: "Outdoors",
        rooms: [room("r_garden", "garden", 0, 0, 16, 11, "lawn")],
      }),
    ],
    schedules: [],
    alarm: "alarm_control_panel.home",
  };
}

function makeSnapshot(revision = 1, house = makeHouse()): HouseSnapshot {
  return {
    house,
    areas: [
      {
        id: "garden",
        name: "Garden",
        icon: "mdi:tree",
        floor: "ground",
        temperature: "sensor.garden_temp",
        humidity: null,
        occupancy: null,
      },
      {
        id: "living",
        name: "Living room",
        icon: "mdi:sofa",
        floor: "ground",
        temperature: "sensor.living_temp",
        humidity: "sensor.living_hum",
        occupancy: "binary_sensor.living_motion",
      },
      {
        id: "kitchen",
        name: "Kitchen",
        icon: "mdi:silverware-fork-knife",
        floor: "ground",
        temperature: "sensor.kitchen_temp",
        humidity: null,
        occupancy: null,
      },
    ],
    floors: [{ id: "ground", name: "Ground floor", level: 0 }],
    hints: [
      { kind: "contact_missing", subject: "liv_win", area: "living" },
      { kind: "without_area", subject: "cover.attic", area: null },
    ],
    has_occupancy: true,
    revision,
    surroundings: 0,
  };
}

function makeHass(
  overrides: Record<string, { state: string; attributes?: Record<string, unknown> }> = {},
): AreasHass {
  const base: Record<string, { state: string; attributes: Record<string, unknown> }> = {
    "light.living_ceiling": {
      state: "on",
      attributes: { friendly_name: "Ceiling", brightness: 255 },
    },
    "light.kitchen_counter": { state: "off", attributes: { friendly_name: "Counter" } },
    "climate.living": {
      state: "heat",
      attributes: { temperature: 21.0, current_temperature: 21.4 },
    },
    "sensor.living_temp": {
      state: "21.4",
      attributes: { device_class: "temperature", friendly_name: "Living temp" },
    },
    "sensor.living_hum": {
      state: "48",
      attributes: { device_class: "humidity", friendly_name: "Living hum" },
    },
    "sensor.kitchen_temp": {
      state: "20.8",
      attributes: { device_class: "temperature", friendly_name: "Kitchen temp" },
    },
    "sensor.garden_temp": {
      state: "4.1",
      attributes: { device_class: "temperature", friendly_name: "Garden temp" },
    },
    "binary_sensor.living_motion": { state: "on", attributes: { device_class: "occupancy" } },
    "binary_sensor.kitchen_window": {
      state: "on",
      attributes: { friendly_name: "Kitchen contact" },
    },
    "binary_sensor.living_window": {
      state: "off",
      attributes: { friendly_name: "Living contact" },
    },
    "cover.kitchen_shutter": {
      state: "open",
      attributes: { current_position: 60, friendly_name: "Kitchen shutter" },
    },
    "cover.attic": {
      state: "closed",
      attributes: { current_position: 0, friendly_name: "Attic shutter" },
    },
    "alarm_control_panel.home": {
      state: "armed_away",
      attributes: { friendly_name: "Home alarm" },
    },
  };
  for (const [id, val] of Object.entries(overrides)) {
    base[id] = { state: val.state, attributes: val.attributes ?? {} };
  }
  return {
    connection: {
      sendMessagePromise: vi.fn(async () => ({}) as never),
      subscribeMessage: vi.fn(async () => () => undefined),
    },
    locale: { language: "en" },
    states: base,
  };
}

function makeStatesMap(hass: AreasHass): Map<string, EntityState> {
  const map = new Map<string, EntityState>();
  for (const [id, raw] of Object.entries(hass.states)) {
    if (raw) map.set(id, { state: raw.state, attributes: raw.attributes, changedAt: 0 });
  }
  return map;
}

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("Expected value");
  return value;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("rp-floorplan", () => {
  test("renders rooms, lights, openings, shutter ring, alarm shield, presence, and fires events", async () => {
    const house = makeHouse();
    const snapshot = makeSnapshot(1, house);
    const hass = makeHass();
    const el = document.createElement("rp-floorplan") as FloorplanElement;
    el.house = house;
    el.areas = snapshot.areas;
    el.states = makeStatesMap(hass);
    el.view = { kind: "floor", planId: "ground" };
    document.body.append(el);
    await el.updateComplete;

    const root = must(el.shadowRoot);
    expect(root.textContent).toContain("Living room");
    expect(root.textContent).toContain("21.4 °C → 21.0");
    expect(root.textContent).toContain("Kitchen");
    // Living and kitchen are both occupied because they are in the same group.
    expect(root.querySelectorAll(".presence.on")).toHaveLength(2);

    // Alarm armed + open kitchen window => red alert badge fill #4a1d19 and red line #e0564a.
    expect(root.innerHTML).toContain("#4a1d19");
    expect(root.innerHTML).toContain("#e0564a");

    // Tap a light fires light-toggle.
    const onLight = vi.fn();
    el.addEventListener("light-toggle", onLight);
    must(root.querySelector<HTMLButtonElement>('[data-entity="light.living_ceiling"]')).click();
    expect(onLight).toHaveBeenCalledOnce();
    expect((must(onLight.mock.calls[0]?.[0]) as CustomEvent).detail).toEqual({
      ...{ entity: "light.living_ceiling", itemId: "light.living_ceiling" },
    });

    // Tap a room fires room-select.
    const onRoom = vi.fn();
    el.addEventListener("room-select", onRoom);
    must(root.querySelector<HTMLButtonElement>('[data-room="r_kitchen"]')).click();
    expect(onRoom).toHaveBeenCalledOnce();
    expect((must(onRoom.mock.calls[0]?.[0]) as CustomEvent).detail).toEqual({
      areaId: "kitchen",
      roomId: "r_kitchen",
    });

    // Tap an opening fires opening-select.
    const onOpening = vi.fn();
    el.addEventListener("opening-select", onOpening);
    must(root.querySelector<HTMLButtonElement>('[data-opening="kit_win"]')).click();
    expect(onOpening).toHaveBeenCalledOnce();
    expect((must(onOpening.mock.calls[0]?.[0]) as CustomEvent).detail).toEqual({
      openingId: "kit_win",
    });

    // Hiding lights layer removes light buttons.
    el.layers = { lights: false, climate: true, openings: true, presence: true };
    await el.updateComplete;
    expect(root.querySelectorAll(".light-btn")).toHaveLength(0);
  });
  test("draws selected room outline with non-scaling 2px stroke", async () => {
    const house = makeHouse();
    const snapshot = makeSnapshot(1, house);
    const hass = makeHass();
    const el = document.createElement("rp-floorplan") as FloorplanElement;
    el.house = house;
    el.areas = snapshot.areas;
    el.states = makeStatesMap(hass);
    el.view = { kind: "floor", planId: "ground" };
    el.selected = { kind: "area", id: "living", roomId: "r_living" };
    document.body.append(el);
    await el.updateComplete;

    const selRect = must(must(el.shadowRoot).querySelector(".selection-layer polygon"));
    expect(selRect.getAttribute("stroke-width")).toBe("2");
    expect(selRect.getAttribute("vector-effect")).toBe("non-scaling-stroke");
  });

  test("an opening is never wider than its wall", async () => {
    const place = { plan: "ground", wall: "short", at: 0.5, width: 3, side: "right" } as const;
    const house: House = {
      ...EMPTY,
      plugins: ["openings"],
      openings: [{ id: "big", kind: "window", area: "living", place }],
      plans: [
        plan("ground", {
          building: "house",
          walls: [wall("short", 0, 0, 1, 0)],
          rooms: [room("r1", "living", 0, 0, 1, 2)],
        }),
      ],
    };
    const el = document.createElement("rp-floorplan") as FloorplanElement;
    el.house = house;
    el.view = { kind: "floor", planId: "ground" };
    document.body.append(el);
    await el.updateComplete;
    const [pane] = must(el.shadowRoot).querySelectorAll('svg.svg-layer rect[fill="#7fa9bd"]');
    expect(pane?.getAttribute("width")).toBe("1");
  });

  test("uses the sensor temperature unit and falls back to temperatureUnit", async () => {
    const house = makeHouse();
    const snapshot = makeSnapshot(1, house);
    const hass = makeHass({
      "sensor.living_temp": {
        state: "72",
        attributes: { device_class: "temperature", unit_of_measurement: "°F" },
      },
      "sensor.kitchen_temp": {
        state: "68",
        attributes: { device_class: "temperature" },
      },
    });
    const el = document.createElement("rp-floorplan") as FloorplanElement;
    el.house = house;
    el.areas = snapshot.areas;
    el.states = makeStatesMap(hass);
    el.view = { kind: "floor", planId: "ground" };
    (el as unknown as { temperatureUnit: string }).temperatureUnit = "°F";
    document.body.append(el);
    await el.updateComplete;

    const text = must(el.shadowRoot).textContent ?? "";
    expect(text).toContain("72.0 °F");
    expect(text).toContain("68.0 °F");
    expect(text).not.toContain("°C");
  });
});

describe("room-panels-areas", () => {
  function setupPage(hass: AreasHass = makeHass()) {
    let pushSnapshot: ((s: HouseSnapshot) => void) | undefined;
    const unsubscribe = vi.fn();
    const gateway: HouseGateway = {
      subscribe: vi.fn(async (cb) => {
        pushSnapshot = cb;
        return unsubscribe;
      }),
      save: vi.fn(async (_house, revision) => ({ revision: revision + 1 })),
      suggest: vi.fn(async () => ({ heating: { climate: "climate.living" } })),
      draft: vi.fn(async () => makeHouse()),
      updateArea: vi.fn(async () => undefined),
      setEntityArea: vi.fn(async () => undefined),
      toggleLight: vi.fn(async () => undefined),
      setCoverPosition: vi.fn(async () => undefined),
    };
    const page = document.createElement("room-panels-areas") as RoomPanelsAreas;
    page.gateway = gateway;
    page.hass = hass;
    document.body.append(page);
    return { page, gateway, unsubscribe, push: (s: HouseSnapshot) => must(pushSnapshot)(s) };
  }

  /** The bar above the drawing, where floors and buildings are. */
  async function topBar(page: RoomPanelsAreas): Promise<ShadowRoot> {
    await page.updateComplete;
    const editor = must(must(page.shadowRoot).querySelector("rp-plan-editor"));
    await editor.updateComplete;
    const bar = must(must(editor.shadowRoot).querySelector("rp-editor-topbar"));
    await bar.updateComplete;
    return must(bar.shadowRoot);
  }

  async function addFromMenu(
    page: RoomPanelsAreas,
    what: "above" | "below" | "building",
  ): Promise<void> {
    const press = async (selector: string) =>
      must((await topBar(page)).querySelector<HTMLButtonElement>(selector)).click();
    await press(".add-btn");
    await press(`[data-open="${what}"]`);
    await press(what === "above" ? '[data-floor-id="up"]' : ".form-actions .btn-primary");
    await page.updateComplete;
  }

  async function inspector(page: RoomPanelsAreas): Promise<ShadowRoot> {
    await page.updateComplete;
    const editor = must(must(page.shadowRoot).querySelector("rp-plan-editor"));
    await editor.updateComplete;
    const panel = must(must(editor.shadowRoot).querySelector("rp-editor-inspector"));
    await panel.updateComplete;
    return must(panel.shadowRoot);
  }

  test("renders plan, areas, hints, edits, undo, save, and conflict banner with fake gateway", async () => {
    const { page, gateway, push } = setupPage();
    await page.updateComplete;
    push(makeSnapshot(1));
    await page.updateComplete;

    const root = must(page.shadowRoot);
    expect(root.textContent).toContain("Better Areas");
    expect(root.textContent).toContain("Outdoors");
    expect(root.textContent).toContain("Ground floor");

    // Overview renders areas, groups, and hints.
    const overview = must(root.querySelector("rp-areas-overview"));
    await overview.updateComplete;
    const overviewRoot = must(overview.shadowRoot);
    expect(overviewRoot.textContent).toContain("Living zone");
    expect(overviewRoot.textContent).toContain("To sort out");

    // Assign area to hint via entity registry.
    const hintSelect = must(overviewRoot.querySelector<HTMLSelectElement>("select.hint-select"));
    hintSelect.value = "kitchen";
    hintSelect.dispatchEvent(new Event("change"));
    expect(gateway.setEntityArea).toHaveBeenCalledWith("cover.attic", "kitchen");

    // Select Living room and update native HA temperature sensor -> config/area_registry/update.
    must(overviewRoot.querySelector<HTMLButtonElement>('[data-area="living"]')).click();
    await page.updateComplete;
    const detail = must(root.querySelector("rp-areas-detail"));
    await detail.updateComplete;
    const detailRoot = must(detail.shadowRoot);
    const tempSelect = must(
      detailRoot.querySelector<HTMLSelectElement>('[data-field="temperature_entity_id"]'),
    );
    tempSelect.value = "sensor.kitchen_temp";
    tempSelect.dispatchEvent(new Event("change"));
    expect(gateway.updateArea).toHaveBeenCalledWith("living", {
      temperature_entity_id: "sensor.kitchen_temp",
    });

    // Adding a building in the editor is an unsaved change.
    must(root.querySelector<HTMLButtonElement>('[data-mode="edit"]')).click();
    await page.updateComplete;
    await addFromMenu(page, "building");
    expect(root.textContent).toContain("Unsaved changes");

    // Remote snapshot arrives while dirty -> conflict banner appears and unsaved changes survive.
    push(makeSnapshot(2));
    await page.updateComplete;
    expect(root.querySelector('[role="alert"]')?.textContent).toContain("Someone else changed");

    // Overwrite saves with latest revision (2).
    must(root.querySelector<HTMLButtonElement>('[role="alert"] .btn-primary')).click();
    await new Promise((r) => setTimeout(r, 0));
    await page.updateComplete;
    expect(gateway.save).toHaveBeenCalledWith(expect.anything(), 2, undefined);
  });

  test("toggles plugins on the Plugins tab and supports German texts", async () => {
    const { page, push } = setupPage();
    await page.updateComplete;
    push(makeSnapshot(1));
    await page.updateComplete;

    const root = must(page.shadowRoot);
    must(root.querySelector<HTMLButtonElement>('[data-tab="plugins"]')).click();
    await page.updateComplete;

    const pluginsView = must(root.querySelector("rp-areas-plugins"));
    await pluginsView.updateComplete;
    const alarmSwitch = must(
      must(pluginsView.shadowRoot).querySelector<HTMLButtonElement>('[data-plugin="alarm"]'),
    );
    expect(alarmSwitch.getAttribute("aria-checked")).toBe("true");
    alarmSwitch.click();
    await page.updateComplete;
    await pluginsView.updateComplete;
    expect(alarmSwitch.getAttribute("aria-checked")).toBe("false");

    // German localization works.
    expect(textsFor("de").tab_plan).toBe("Grundriss");
    expect(textsFor("de").to_sort_out).toBe("Noch zu klären");
  });

  test("shows friendly start for empty house, drafts from areas, or links to HA when no areas exist", async () => {
    const emptyHouse: House = {
      ...EMPTY,
      plugins: ["lights", "alarm"],
      areas: {},
      groups: [{ id: "g_keep", name: "Keep group", icon: null, areas: ["living"] }],
      openings: [],
      plans: [],
      schedules: [
        { id: "normal", name: "Normal", color: null, is_enabled: true, condition: null, rows: {} },
      ],
      alarm: "alarm_control_panel.keep",
    };

    // No HA areas -> link to /config/areas/dashboard.
    const { page, gateway, push } = setupPage();
    await page.updateComplete;
    push({ ...makeSnapshot(1, emptyHouse), areas: [], floors: [], hints: [] });
    await page.updateComplete;
    const startNoAreas = must(must(page.shadowRoot).querySelector("rp-areas-start"));
    await startNoAreas.updateComplete;
    const link = must(must(startNoAreas.shadowRoot).querySelector<HTMLAnchorElement>("a"));
    expect(link.getAttribute("href")).toBe("/config/areas/dashboard");

    // With HA areas -> "Start with my areas" drafts house while keeping plugins/groups/schedules/alarm.
    push({ ...makeSnapshot(2, emptyHouse), hints: [] });
    await page.updateComplete;
    const start = must(must(page.shadowRoot).querySelector("rp-areas-start"));
    await start.updateComplete;
    must(must(start.shadowRoot).querySelector<HTMLButtonElement>(".btn-primary")).click();
    await new Promise((r) => setTimeout(r, 0));
    await page.updateComplete;

    expect(gateway.draft).toHaveBeenCalledOnce();
    expect(must(page.shadowRoot).textContent).toContain("Unsaved changes");
    expect(must(page.shadowRoot).querySelector("rp-plan-editor")).not.toBeNull();
  });

  test("two fingers only zoom, whatever tool is chosen, and a selection goes with what is undone", async () => {
    const { page, push } = setupPage();
    await page.updateComplete;
    push(makeSnapshot(1));
    await page.updateComplete;
    must(must(page.shadowRoot).querySelector<HTMLButtonElement>('[data-mode="edit"]')).click();
    await page.updateComplete;
    const editor = must(must(page.shadowRoot).querySelector("rp-plan-editor"));
    await editor.updateComplete;
    const canvas = must(must(editor.shadowRoot).querySelector("rp-plan-canvas"));
    await canvas.updateComplete;
    const svg = must(must(canvas.shadowRoot).querySelector("svg"));
    svg.setPointerCapture = () => undefined;
    const finger = async (type: string, pointerId: number, clientX: number) => {
      const init = { pointerId, clientX, clientY: 90, pointerType: "touch", bubbles: true };
      svg.dispatchEvent(new PointerEvent(type, init));
      await page.updateComplete;
      await editor.updateComplete;
      await canvas.updateComplete;
    };
    const items = () => editor.house.plans.flatMap((plan) => plan.items).length;
    const before = items();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "i" }));
    await editor.updateComplete;
    await finger("pointerdown", 1, 100);
    expect(items()).toBe(before + 1);
    await finger("pointerdown", 2, 200);
    expect(items()).toBe(before);
    expect(editor.canUndo).toBe(false);
    await finger("pointerup", 1, 100);
    await finger("pointerup", 2, 200);
    expect(items()).toBe(before);

    await finger("pointerdown", 3, 100);
    await finger("pointerup", 3, 100);
    expect((await inspector(page)).querySelector(".hint-box")).toBeNull();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "z", metaKey: true }));
    expect((await inspector(page)).querySelector(".hint-box")).not.toBeNull();
  });

  test("adds, renames and removes floors, which never deletes their windows", async () => {
    const { page, gateway, push } = setupPage();
    await page.updateComplete;
    push({
      ...makeSnapshot(1),
      floors: [
        { id: "ground", name: "Ground floor", level: 0 },
        { id: "up", name: "Upstairs", level: 1 },
      ],
    });
    await page.updateComplete;
    const root = must(page.shadowRoot);
    must(root.querySelector<HTMLButtonElement>('[data-mode="edit"]')).click();
    await addFromMenu(page, "above");
    expect((await topBar(page)).textContent).toContain("Upstairs");
    // It begins with the walls of the floor below it.
    expect((await inspector(page)).textContent).not.toContain("sketch the outer walls");

    const name = must((await inspector(page)).querySelector<HTMLInputElement>("input[type=text]"));
    name.value = "First floor";
    name.dispatchEvent(new Event("change"));
    await page.updateComplete;
    expect((await topBar(page)).textContent).toContain("First floor");

    must((await topBar(page)).querySelector<HTMLButtonElement>('[data-plan="ground"]')).click();
    const press = async (text: string) => {
      const buttons = [...(await inspector(page)).querySelectorAll("button")];
      must(buttons.find((button) => button.textContent?.includes(text))).click();
    };
    await press("Remove floor");
    expect((await inspector(page)).querySelector('[role="alert"]')).not.toBeNull();
    must((await inspector(page)).querySelector<HTMLButtonElement>(".btn-danger")).click();
    await page.updateComplete;
    must(root.querySelector<HTMLButtonElement>(".header-actions .btn-primary")).click();
    await new Promise((r) => setTimeout(r, 0));
    const saved = (gateway.save as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as House;
    expect(saved.plans.map(({ name }) => name)).toEqual(["Outdoors", "First floor"]);
    expect(saved.openings.map(({ id, place }) => [id, place])).toEqual([
      ["kit_win", undefined],
      ["liv_win", undefined],
    ]);
  });

  test("lists unplaced areas and unnamed openings with Place button and friendly fallback name", async () => {
    const house = makeHouse();
    const withUnnamed: House = {
      ...house,
      openings: [...house.openings, { id: "open_raw_id", kind: "window", area: "kitchen" }],
    };
    const baseSnap = makeSnapshot(1, withUnnamed);
    const snap: HouseSnapshot = {
      ...baseSnap,
      areas: [
        ...baseSnap.areas,
        {
          id: "hallway",
          name: "Hallway",
          icon: null,
          floor: null,
          temperature: null,
          humidity: null,
          occupancy: null,
        },
      ],
    };
    expect(
      openingDisplayName(
        { id: "open_raw_id", kind: "window", area: "kitchen" },
        snap.areas,
        textsFor("en"),
      ),
    ).toBe("Window, Kitchen");
    expect(
      openingDisplayName(
        { id: "open_raw_id", kind: "window", area: "kitchen" },
        snap.areas,
        textsFor("de"),
      ),
    ).toBe("Fenster, Kitchen");

    const { page, push } = setupPage();
    await page.updateComplete;
    push(snap);
    await page.updateComplete;

    const overview = must(must(page.shadowRoot).querySelector("rp-areas-overview"));
    await overview.updateComplete;
    const overviewRoot = must(overview.shadowRoot);
    expect(overviewRoot.textContent).toContain("Not on the plan");
    expect(overviewRoot.textContent).toContain("Hallway");
    expect(overviewRoot.textContent).toContain("Window, Kitchen");
    expect(overviewRoot.textContent).not.toContain("open_raw_id");

    // A room has to be drawn first, so this only opens the editor.
    must(overviewRoot.querySelector<HTMLButtonElement>('button.lnk[data-area="hallway"]')).click();
    await page.updateComplete;
    expect(must(page.shadowRoot).querySelector("rp-plan-editor")).not.toBeNull();
  });

  test("re-subscribes in connectedCallback after removal and keeps unsaved changes", async () => {
    const { page, gateway, unsubscribe, push } = setupPage();
    await page.updateComplete;
    push(makeSnapshot(1));
    await page.updateComplete;
    expect(gateway.subscribe).toHaveBeenCalledTimes(1);

    // Make an unsaved edit.
    const root = must(page.shadowRoot);
    must(root.querySelector<HTMLButtonElement>('[data-tab="plugins"]')).click();
    await page.updateComplete;
    const pluginsView = must(root.querySelector("rp-areas-plugins"));
    await pluginsView.updateComplete;
    must(
      must(pluginsView.shadowRoot).querySelector<HTMLButtonElement>('[data-plugin="alarm"]'),
    ).click();
    await page.updateComplete;
    expect(root.textContent).toContain("Unsaved changes");

    // Simulate Home Assistant detaching and later re-attaching the same element.
    page.remove();
    expect(unsubscribe).toHaveBeenCalledTimes(1);

    document.body.append(page);
    await new Promise((r) => setTimeout(r, 0));
    await page.updateComplete;
    expect(gateway.subscribe).toHaveBeenCalledTimes(2);
    expect(root.textContent).toContain("Unsaved changes");
  });

  test("ignores Ctrl/Cmd+Z inside text fields and starts new groups with no areas", async () => {
    const { page, push } = setupPage();
    await page.updateComplete;
    push(makeSnapshot(1));
    await page.updateComplete;

    // Combine areas starts with no areas selected.
    const overview = must(must(page.shadowRoot).querySelector("rp-areas-overview"));
    await overview.updateComplete;
    const combineBtn = must(
      [...must(overview.shadowRoot).querySelectorAll<HTMLButtonElement>("button")].find((b) =>
        b.textContent?.includes("Combine areas"),
      ),
    );
    combineBtn.click();
    await page.updateComplete;
    const detail = must(must(page.shadowRoot).querySelector("rp-areas-detail"));
    await detail.updateComplete;
    const detailRoot = must(detail.shadowRoot);
    expect(detailRoot.textContent).toContain("Choose areas below");
    expect(detailRoot.querySelectorAll(".chip")).toHaveLength(0);

    // Ctrl+Z inside the group name input must NOT undo the group creation.
    const nameInput = must(detailRoot.querySelector<HTMLInputElement>('input[type="text"]'));
    nameInput.dispatchEvent(
      new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, composed: true }),
    );
    await page.updateComplete;
    expect(must(page.shadowRoot).textContent).toContain("Unsaved changes");

    // Ctrl+Z on window (outside inputs) DOES undo.
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true }));
    await page.updateComplete;
    expect(must(page.shadowRoot).textContent).not.toContain("Unsaved changes");
  });

  test("renders Device card for area and group when HA device exists, and hides it otherwise", async () => {
    const hassWithDevices: AreasHass = {
      ...makeHass({
        "binary_sensor.living_occupied": { state: "on" },
        "sensor.living_lights_on": { state: "2" },
        "sensor.living_zone_temperature": {
          state: "21.1",
          attributes: { unit_of_measurement: "°C" },
        },
        "sensor.living_zone_humidity": {
          state: "46",
          attributes: { unit_of_measurement: "%" },
        },
      }),
      devices: {
        dev_living: {
          id: "dev_living",
          name: "Living room",
          identifiers: [["room_panels", "area_living"]],
        },
        dev_group: {
          id: "dev_group",
          name: "Living zone",
          identifiers: [["room_panels", "area_g_main"]],
        },
      },
      entities: {
        "binary_sensor.living_occupied": {
          entity_id: "binary_sensor.living_occupied",
          device_id: "dev_living",
          translation_key: "occupied",
        },
        "sensor.living_lights_on": {
          entity_id: "sensor.living_lights_on",
          device_id: "dev_living",
          translation_key: "lights_on",
        },
        "sensor.living_zone_temperature": {
          entity_id: "sensor.living_zone_temperature",
          device_id: "dev_group",
          translation_key: "temperature",
        },
        "sensor.living_zone_humidity": {
          entity_id: "sensor.living_zone_humidity",
          device_id: "dev_group",
          translation_key: "humidity",
        },
      },
    };

    const { page, push } = setupPage(hassWithDevices);
    await page.updateComplete;
    push(makeSnapshot(1));
    await page.updateComplete;

    // Area with device shows Device card and link.
    const overview = must(must(page.shadowRoot).querySelector("rp-areas-overview"));
    await overview.updateComplete;
    must(
      must(overview.shadowRoot).querySelector<HTMLButtonElement>('[data-area="living"]'),
    ).click();
    await page.updateComplete;
    let detail = must(must(page.shadowRoot).querySelector("rp-areas-detail"));
    await detail.updateComplete;
    let detailRoot = must(detail.shadowRoot);
    expect(detailRoot.textContent).toContain('Device "Living room"');
    expect(detailRoot.textContent).toContain("Occupied");
    expect(detailRoot.textContent).toContain("Yes");
    expect(detailRoot.querySelector<HTMLAnchorElement>("a.device-link")?.getAttribute("href")).toBe(
      "/config/devices/device/dev_living",
    );

    // Kitchen has no device -> no Device card.
    must(detailRoot.querySelector<HTMLButtonElement>(".back")).click();
    await page.updateComplete;
    const overview2 = must(must(page.shadowRoot).querySelector("rp-areas-overview"));
    await overview2.updateComplete;
    must(
      must(overview2.shadowRoot).querySelector<HTMLButtonElement>('[data-area="kitchen"]'),
    ).click();
    await page.updateComplete;
    detail = must(must(page.shadowRoot).querySelector("rp-areas-detail"));
    await detail.updateComplete;
    expect(must(detail.shadowRoot).textContent).not.toContain("Device ");

    // Group with device shows temperature and humidity + device link.
    must(must(detail.shadowRoot).querySelector<HTMLButtonElement>(".back")).click();
    await page.updateComplete;
    const overview3 = must(must(page.shadowRoot).querySelector("rp-areas-overview"));
    await overview3.updateComplete;
    must(
      must(overview3.shadowRoot).querySelector<HTMLButtonElement>('[data-group="g_main"]'),
    ).click();
    await page.updateComplete;
    detail = must(must(page.shadowRoot).querySelector("rp-areas-detail"));
    await detail.updateComplete;
    detailRoot = must(detail.shadowRoot);
    expect(detailRoot.textContent).toContain('Device "Living zone"');
    expect(detailRoot.textContent).toContain("21.1 °C");
    expect(detailRoot.textContent).toContain("46 %");
    expect(detailRoot.querySelector<HTMLAnchorElement>("a.device-link")?.getAttribute("href")).toBe(
      "/config/devices/device/dev_group",
    );
  });

  test("Remove from the plan keeps the opening; Delete opening requires confirmation", async () => {
    const { page, gateway, push } = setupPage();
    await page.updateComplete;
    push(makeSnapshot(1));
    await page.updateComplete;

    const root = must(page.shadowRoot);
    const floor = must(root.querySelector("rp-floorplan"));
    await floor.updateComplete;
    must(
      must(floor.shadowRoot).querySelector<HTMLButtonElement>('[data-opening="kit_win"]'),
    ).click();
    await page.updateComplete;

    const detail = must(root.querySelector("rp-areas-detail"));
    await detail.updateComplete;
    const detailRoot = must(detail.shadowRoot);
    const removeFromPlan = must(
      [...detailRoot.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
        b.textContent?.includes("Remove from the plan"),
      ),
    );
    removeFromPlan.click();
    await page.updateComplete;

    // Opening is detached from the plan, still listed under "Not on the plan".
    const overview = must(root.querySelector("rp-areas-overview"));
    await overview.updateComplete;
    const overviewRoot = must(overview.shadowRoot);
    expect(overviewRoot.textContent).toContain("Not on the plan");
    expect(overviewRoot.textContent).toContain("Kitchen window");

    // Open it again and delete it for good with confirmation.
    must(
      overviewRoot.querySelector<HTMLButtonElement>('button.unplaced-main[data-opening="kit_win"]'),
    ).click();
    await page.updateComplete;
    const detail2 = must(root.querySelector("rp-areas-detail"));
    await detail2.updateComplete;
    const detailRoot2 = must(detail2.shadowRoot);
    const deleteBtn = must(
      [...detailRoot2.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
        b.textContent?.includes("Delete opening"),
      ),
    );
    deleteBtn.click();
    await detail2.updateComplete;
    expect(detailRoot2.querySelector('[role="alert"]')?.textContent).toContain("Kitchen window");
    must(detailRoot2.querySelector<HTMLButtonElement>(".btn-danger")).click();
    await page.updateComplete;

    must(root.querySelector<HTMLButtonElement>(".header-actions .btn-primary")).click();
    await new Promise((r) => setTimeout(r, 0));
    const saved = (gateway.save as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as House;
    expect(saved.openings.find((o) => o.id === "kit_win")).toBeUndefined();
  });

  test("preserves unsaved draft, revision, and undo history across element replacement for same connection", async () => {
    const subscribers: ((s: HouseSnapshot) => void)[] = [];
    const connection = {
      sendMessagePromise: vi.fn(async () => ({ revision: 2 }) as never),
      subscribeMessage: vi.fn(async (cb: (s: never) => void, msg: Record<string, unknown>) => {
        if (msg["type"] === "room_panels/areas/subscribe") {
          subscribers.push(cb as unknown as (s: HouseSnapshot) => void);
        }
        return () => undefined;
      }),
    };
    const hass: AreasHass = { ...makeHass(), connection };

    const first = document.createElement("room-panels-areas") as RoomPanelsAreas;
    first.hass = hass;
    document.body.append(first);
    await first.updateComplete;
    subscribers[0]?.(makeSnapshot(1));
    await first.updateComplete;

    // Make an unsaved edit on the first element.
    const root1 = must(first.shadowRoot);
    must(root1.querySelector<HTMLButtonElement>('[data-tab="plugins"]')).click();
    await first.updateComplete;
    const plugins1 = must(root1.querySelector("rp-areas-plugins"));
    await plugins1.updateComplete;
    must(
      must(plugins1.shadowRoot).querySelector<HTMLButtonElement>('[data-plugin="alarm"]'),
    ).click();
    await first.updateComplete;
    expect(root1.textContent).toContain("Unsaved changes");

    // Navigate away: HA removes the element. beforeunload must still ask while unsaved!
    first.remove();
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);

    // Navigate back: HA mounts a brand new element with the same connection.
    const second = document.createElement("room-panels-areas") as RoomPanelsAreas;
    second.hass = hass;
    document.body.append(second);
    await second.updateComplete;
    subscribers[subscribers.length - 1]?.(makeSnapshot(1));
    await second.updateComplete;

    const root2 = must(second.shadowRoot);
    expect(root2.textContent).toContain("Unsaved changes");
    // Undo works on the new element too.
    must(root2.querySelector<HTMLButtonElement>(".header-actions .btn-ghost")).click();
    await second.updateComplete;
    expect(root2.textContent).not.toContain("Unsaved changes");
  });

  test("records text edits on input as one undo step until blur and survives incoming saves", async () => {
    const { page, push } = setupPage();
    await page.updateComplete;
    push(makeSnapshot(1));
    await page.updateComplete;

    const root = must(page.shadowRoot);
    const overview = must(root.querySelector("rp-areas-overview"));
    await overview.updateComplete;
    must(
      must(overview.shadowRoot).querySelector<HTMLButtonElement>('[data-group="g_main"]'),
    ).click();
    await page.updateComplete;

    const detail = must(root.querySelector("rp-areas-detail"));
    await detail.updateComplete;
    const input = must(
      must(detail.shadowRoot).querySelector<HTMLInputElement>('input[type="text"]'),
    );
    input.dispatchEvent(new FocusEvent("focus"));
    input.value = "My unsaved";
    input.dispatchEvent(new Event("input"));
    await page.updateComplete;
    input.value = "My unsaved group";
    input.dispatchEvent(new Event("input"));
    await page.updateComplete;

    // Incoming remote save while still focused must raise conflict and NOT erase typed text.
    const remoteHouse: House = {
      ...makeHouse(),
      groups: [
        { id: "g_main", name: "Changed elsewhere", icon: "mdi:home", areas: ["living", "kitchen"] },
      ],
    };
    push(makeSnapshot(2, remoteHouse));
    await page.updateComplete;
    await detail.updateComplete;
    expect(root.querySelector('[role="alert"]')?.textContent).toContain("Someone else changed");
    expect(input.value).toBe("My unsaved group");

    // Blur finishes the transaction, and ONE Undo reverts the whole typing session.
    input.dispatchEvent(new FocusEvent("blur"));
    await page.updateComplete;
    const undoBtn = must(
      [...root.querySelectorAll<HTMLButtonElement>(".header-actions button")].find((b) =>
        b.textContent?.includes("Undo"),
      ),
    );
    undoBtn.click();
    await page.updateComplete;
    await detail.updateComplete;
    expect(input.value).toBe("Living zone");
  });

  test("gates HA occupancy on has_occupancy and shows ordered AreaPresence.sensors", async () => {
    const hass = makeHass({
      "binary_sensor.hall_motion": {
        state: "off",
        attributes: { device_class: "motion", friendly_name: "Hall motion" },
      },
      "media_player.tv": {
        state: "idle",
        attributes: { friendly_name: "Apple TV" },
      },
      "device_tracker.phone": {
        state: "home",
        attributes: { friendly_name: "A Phone" },
      },
    });
    const { page, gateway, push } = setupPage(hass);
    await page.updateComplete;
    push({ ...makeSnapshot(1), has_occupancy: false });
    await page.updateComplete;

    const root = must(page.shadowRoot);
    const overview = must(root.querySelector("rp-areas-overview"));
    await overview.updateComplete;
    must(
      must(overview.shadowRoot).querySelector<HTMLButtonElement>('[data-area="living"]'),
    ).click();
    await page.updateComplete;

    const detail = must(root.querySelector("rp-areas-detail"));
    await detail.updateComplete;
    const detailRoot = must(detail.shadowRoot);
    // Must NOT render HA occupancy_entity_id selector when has_occupancy is false.
    expect(detailRoot.querySelector('[data-field="occupancy_entity_id"]')).toBeNull();

    // Presence sensor select must exist, list motion/occupancy/presence first, then media_player/device_tracker.
    const presenceSelect = must(
      detailRoot.querySelector<HTMLElementTagNameMap["rp-entity-select"]>(
        'rp-entity-select[data-presence-add="1"]',
      ),
    );
    const optionIds = presenceSelect.options.map(({ id }) => id);
    const motionIdx = optionIds.indexOf("binary_sensor.hall_motion");
    const tvIdx = optionIds.indexOf("media_player.tv");
    const phoneIdx = optionIds.indexOf("device_tracker.phone");
    expect(motionIdx).toBeGreaterThanOrEqual(0);
    expect(tvIdx).toBeGreaterThan(motionIdx);
    expect(phoneIdx).toBeGreaterThan(motionIdx);

    // Adding a sensor stores it in AreaPresence.sensors without calling area registry update.
    presenceSelect.value = "media_player.tv";
    presenceSelect.dispatchEvent(new Event("change"));
    await page.updateComplete;
    expect(gateway.updateArea).not.toHaveBeenCalled();
    expect(root.textContent).toContain("Unsaved changes");

    // When has_occupancy is true, BOTH HA occupancy selector and our own presence sensors are offered.
    push({ ...makeSnapshot(1), has_occupancy: true });
    await page.updateComplete;
    await detail.updateComplete;
    expect(detailRoot.querySelector('[data-field="occupancy_entity_id"]')).not.toBeNull();
    expect(detailRoot.querySelector('rp-entity-select[data-presence-add="1"]')).not.toBeNull();
  });

  test("chooses an entity by searching, and those of the area come first", async () => {
    const hass = makeHass();
    const area = { "binary_sensor.kitchen_window": { area_id: "kitchen" } };
    const entities = Object.fromEntries(
      Object.entries(area).map(([entity_id, entry]) => [entity_id, { entity_id, ...entry }]),
    );
    const { page, push } = setupPage({ ...hass, entities });
    await page.updateComplete;
    push(makeSnapshot(1));
    await page.updateComplete;
    const root = must(page.shadowRoot);
    const floor = must(root.querySelector("rp-floorplan"));
    await floor.updateComplete;
    must(must(floor.shadowRoot).querySelector<HTMLElement>('[data-opening="kit_win"]')).click();
    await page.updateComplete;
    const detail = must(root.querySelector("rp-areas-detail"));
    await detail.updateComplete;
    const field = must(must(detail.shadowRoot).querySelector("rp-entity-select"));
    await field.updateComplete;
    must(must(field.shadowRoot).querySelector<HTMLButtonElement>(".current")).click();
    await field.updateComplete;
    const picker = must(must(field.shadowRoot).querySelector("rp-entity-picker"));
    await picker.updateComplete;
    const list = must(picker.shadowRoot);
    const titles = () => [...list.querySelectorAll(".group-head")].map((head) => head.textContent);
    // The contact of the other window is already used, so it comes last.
    expect(titles()).toEqual(["In Kitchen", "Others", "Already used"]);
    const search = must(list.querySelector("input"));
    search.value = "living contact";
    search.dispatchEvent(new Event("input"));
    await picker.updateComplete;
    const [found] = list.querySelectorAll<HTMLButtonElement>(".opt");
    expect(found?.dataset["entity"]).toBe("binary_sensor.living_window");
    must(found).click();
    await page.updateComplete;
    expect(root.textContent).toContain("Unsaved changes");
    expect(field.value).toBe("binary_sensor.living_window");
  });

  test("offers to take over what is in the areas while nothing is known about them", async () => {
    const { page, push } = setupPage();
    await page.updateComplete;
    push(makeSnapshot(1, { ...makeHouse(), areas: {} }));
    await page.updateComplete;
    const overview = must(must(page.shadowRoot).querySelector("rp-areas-overview"));
    await overview.updateComplete;
    const button = () =>
      must(overview.shadowRoot).querySelector<HTMLButtonElement>(".card .btn-primary");
    must(button()).click();
    await vi.waitFor(() => expect(button()).toBeNull());
    expect(overview.house.areas).toEqual(makeHouse().areas);
    expect(must(page.shadowRoot).textContent).toContain("Added what Home Assistant knows");
    // It can be asked again at any time, such as after an import that only brought thermostats.
    const again = [
      ...must(overview.shadowRoot).querySelectorAll<HTMLButtonElement>("button.lnk"),
    ].find(({ textContent }) => textContent.includes("Take over from Home Assistant"));
    must(again).click();
    await vi.waitFor(() => expect(must(page.shadowRoot).textContent).toContain("is here already"));
  });

  test("a single light state update does not rebuild floorplan geometry in Better Areas", async () => {
    const hass1 = makeHass();
    const { page, push } = setupPage(hass1);
    await page.updateComplete;
    push(makeSnapshot(1));
    await page.updateComplete;

    const root = must(page.shadowRoot);
    const floor = must(root.querySelector("rp-floorplan")) as FloorplanElement;
    await floor.updateComplete;
    const prepareSpy = vi.spyOn(floor as unknown as { prepare(): unknown }, "prepare");

    // Toggle one light in HA states -> should NOT trigger floorplan.prepare().
    page.hass = {
      ...hass1,
      states: {
        ...hass1.states,
        "light.living_ceiling": {
          state: "off",
          attributes: { friendly_name: "Ceiling" },
        },
      },
    };
    await page.updateComplete;
    await floor.updateComplete;
    expect(prepareSpy).not.toHaveBeenCalled();
  });
});
