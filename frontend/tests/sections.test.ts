import type { LitElement } from "lit";
import { expect, test, vi } from "vitest";
import { type Plan, type PlanBlock, type Wall, watchedEntityIds } from "#shared/domain";
import {
  editItems,
  isNewSection,
  originOf,
  shown,
  withSuggestion,
} from "../src/pages/editor/draft";
import type { DraftSection, Sources } from "../src/pages/editor/protocol.generated";
import { loadPlan } from "../src/pages/room/features";
import "../src/pages/editor/section";
import { settings } from "../src/pages/editor/section-fields";
import { textsFor } from "../src/pages/editor/texts";
import { entity, session } from "./helpers";

const one = { entity: "light.one" };
const two = { entity: "light.two", name: "Two" };
const section: DraftSection = { kind: "lights", id: "s", column: "left", areas: ["a", "b"] };
const sources: Sources = {
  areas: ["a", "b"].map((id) => ({
    id,
    name: id,
    icon: null,
    temperature: null,
    humidity: null,
    items: { lights: id === "a" ? [one, two] : [two] },
  })),
  plans: [],
};

/** One square room with sides of 4 metres. */
const floorOf = (area: string, items: Plan["items"] = []): Plan => {
  const corners = [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 4 },
    { x: 0, y: 4 },
  ];
  const walls = corners.map((begin, i): Wall => {
    const end = corners[(i + 1) % 4] ?? begin;
    return { id: `wall${i}`, kind: "outer", begin, end };
  });
  return {
    ...{ id: "floor", name: "Floor", building: "house", floor: null, level: 0, height: 2.6 },
    rooms: [{ id: "r1", kind: "room", area, outline: corners }],
    ...{ walls, items, objects: [], roofs: [] },
  };
};

test("hiding a light leaves its neighbours live and explicitly placing it restores it", () => {
  expect(shown(section, sources)).toEqual([one, two]);
  const hidden = editItems(section, [two], sources);
  expect(hidden.items).toEqual([]);
  expect(hidden.hidden).toEqual([one.entity]);
  const renamed = { ...one, name: "Desk" };
  const placed = editItems(hidden, [two, renamed], sources);
  expect(placed.hidden).toEqual([]);
  expect(shown(placed, sources)).toEqual([two, renamed]);
});

test("choosing another area replaces only untouched suggestions", () => {
  const first = { name: "A", config: { sections: [section] } };
  const next = { name: "B", config: { sections: [] } };
  const draft = withSuggestion({ slug: null, name: "", config: {} }, first);
  expect(withSuggestion(draft, next, first)).toEqual({ slug: null, ...next });
  const edited = { slug: null, name: "Mine", config: { sections: [{ ...section, name: "Desk" }] } };
  expect(withSuggestion(edited, next, first)).toEqual(edited);
});

test("a light changes its own plan button without redrawing the floor or its neighbours", async () => {
  await loadPlan();
  const lights = [one, two].map(({ entity }) => ({ entity, name: null, icon: null }));
  const block: PlanBlock = {
    id: "map",
    kind: "plan",
    column: "left",
    name: null,
    tap: "light",
    lights,
    icons: {},
    covers: [],
    content: {
      outdoors: false,
      is_whole: true,
      close_up: null,
      areas: [
        {
          id: "a",
          name: "A",
          icon: null,
          floor: null,
          temperature: "sensor.a",
          humidity: null,
          occupancy: null,
        },
      ],
      house: {
        plugins: ["lights"],
        areas: {},
        alarm: null,
        ...{ buildings: [], trackers: [], openings: [] },
        plans: [
          floorOf(
            "a",
            lights.map(({ entity }, index) => ({
              ...{ id: entity, kind: "light", entity, x: 1 + index * 1.5, y: 1.5 },
            })),
          ),
        ],
      },
    },
  };
  const value = session(
    { sections: [block] },
    { "light.one": entity("off"), "light.two": entity("off") },
  );
  expect(watchedEntityIds(value.room)).toEqual(["light.one", "light.two", "sensor.a"]);
  const host = document.createElement("rp-area-plan") as LitElement;
  Object.assign(host, { session: value, section: block });
  document.body.append(host);
  try {
    await host.updateComplete;
    const floor = host.shadowRoot?.querySelector("rp-floorplan");
    if (!floor) throw new Error("Missing floor");
    await floor.updateComplete;
    const button = (id: string) => floor.shadowRoot?.querySelector(`button[data-entity="${id}"]`);
    const unaffected = button(two.entity);
    expect(unaffected?.getAttribute("aria-pressed")).toBe("false");
    const redraw = vi.spyOn(floor, "requestUpdate");
    const update = vi.spyOn(host, "requestUpdate");
    value.entities.apply(new Map([[one.entity, entity("on")]]));
    expect(button(one.entity)?.getAttribute("aria-pressed")).toBe("true");
    expect(button(two.entity)).toBe(unaffected);
    expect(redraw).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  } finally {
    host.remove();
  }
});

test("following an area on a covers section clears old cover_targets", async () => {
  const coverSources: Sources = {
    areas: [
      {
        id: "hall",
        name: "Hall",
        icon: null,
        temperature: null,
        humidity: null,
        items: { covers: [{ entity: "cover.hall" }] },
      },
    ],
    plans: [],
  };
  const coversSection: DraftSection = {
    id: "c1",
    kind: "covers",
    column: "right",
    items: [{ entity: "cover.old" }],
    cover_targets: ["cover.old"],
  };
  const el = document.createElement("rp-editor-section") as LitElement;
  Object.assign(el, {
    hass: { states: {} },
    texts: textsFor("en"),
    sources: coverSources,
    section: coversSection,
  });
  let accepted: DraftSection | undefined;
  el.addEventListener("section-changed", (e) => {
    accepted = (e as CustomEvent<DraftSection>).detail;
  });
  document.body.append(el);
  try {
    await customize(el);
    el.shadowRoot?.querySelector<HTMLButtonElement>('button[data-id="hall"]')?.click();
    await el.updateComplete;
    el.shadowRoot?.querySelector<HTMLButtonElement>("button.confirm")?.click();
    expect(accepted?.areas).toEqual(["hall"]);
    expect(accepted?.cover_targets).toBeUndefined();
  } finally {
    el.remove();
  }
});

test("outdoor-only plan excludes area occupancy from watchedEntityIds", () => {
  const { rooms, ...yard } = floorOf("yard");
  const lawn = rooms.map((room) => ({ ...room, kind: "lawn" as const }));
  const outdoors: Plan = { ...yard, building: null, walls: [], rooms: lawn };
  const block: PlanBlock = {
    id: "out",
    kind: "plan",
    column: "left",
    name: null,
    tap: "light",
    lights: [],
    icons: {},
    covers: [],
    content: {
      outdoors: true,
      is_whole: true,
      close_up: null,
      areas: [
        {
          id: "yard",
          name: "Yard",
          icon: null,
          floor: null,
          temperature: "sensor.yard_temp",
          humidity: null,
          occupancy: "binary_sensor.busy",
        },
      ],
      house: {
        plugins: ["presence"],
        areas: {},
        alarm: null,
        ...{ buildings: [], trackers: [], openings: [] },
        plans: [outdoors],
      },
    },
  };
  const value = session({ sections: [block] }, {});
  expect(watchedEntityIds(value.room)).toEqual(["sensor.yard_temp"]);
});

test("removing and restoring a selected shutter on rp-area-plan does not reopen its dialog", async () => {
  await loadPlan();
  const makeBlock = (withShutter: boolean): PlanBlock => ({
    id: "map",
    kind: "plan",
    column: "left",
    name: null,
    tap: "light",
    lights: [],
    icons: {},
    covers: withShutter ? [{ entity: "cover.win", name: "Win", icon: null, positions: null }] : [],
    content: {
      outdoors: false,
      is_whole: true,
      close_up: null,
      areas: [
        {
          id: "a",
          name: "A",
          icon: null,
          floor: null,
          temperature: null,
          humidity: null,
          occupancy: null,
        },
      ],
      house: {
        plugins: ["openings"],
        areas: {},
        alarm: null,
        ...{ buildings: [], trackers: [] },
        openings: withShutter
          ? [
              {
                id: "o1",
                kind: "window",
                area: "a",
                shutter: "cover.win",
                place: { plan: "floor", wall: "wall0", at: 2, width: 1, side: "right" },
              },
            ]
          : [],
        plans: [floorOf("a")],
      },
    },
  });
  const blockWith = makeBlock(true);
  const value = session({ sections: [blockWith] }, { "cover.win": entity("open") });
  const host = document.createElement("rp-area-plan") as LitElement;
  Object.assign(host, { session: value, section: blockWith });
  document.body.append(host);
  try {
    await host.updateComplete;
    const floor = host.shadowRoot?.querySelector("rp-floorplan");
    if (!floor) throw new Error("Missing floor");
    await floor.updateComplete;
    floor.shadowRoot?.querySelector<HTMLButtonElement>('[data-opening="o1"]')?.click();
    await host.updateComplete;
    expect(host.shadowRoot?.querySelector("rp-cover-dialog")).not.toBeNull();

    // Remove the shutter from the section -> dialog disappears.
    Object.assign(host, { section: makeBlock(false) });
    await host.updateComplete;
    expect(host.shadowRoot?.querySelector("rp-cover-dialog")).toBeNull();

    // Restore the shutter -> dialog must stay closed without another tap.
    Object.assign(host, { section: makeBlock(true) });
    await host.updateComplete;
    expect(host.shadowRoot?.querySelector("rp-cover-dialog")).toBeNull();
  } finally {
    host.remove();
  }
});

test("heating group adoption previews member area sensors instead of group summary", async () => {
  const groupSources = {
    areas: [
      {
        id: "study",
        name: "Study",
        icon: null,
        temperature: "sensor.warmth",
        humidity: null,
        items: { climate: [{ entity: "climate.study" }] },
      },
      {
        id: "hall",
        name: "Hall",
        icon: null,
        temperature: "sensor.hall_temp",
        humidity: null,
        items: { climate: [{ entity: "climate.hall" }] },
      },
      {
        id: "both",
        name: "Both",
        icon: null,
        temperature: "sensor.both_temperature",
        humidity: null,
        members: ["study", "hall"],
        items: { climate: [{ entity: "climate.study" }, { entity: "climate.hall" }] },
      },
    ],
    plans: [],
  } as unknown as Sources;
  const climateSection: DraftSection = {
    id: "h1",
    kind: "climate",
    column: "right",
    items: [{ entity: "climate.old" }],
  };
  const el = document.createElement("rp-editor-section") as LitElement;
  Object.assign(el, {
    hass: { states: {} },
    texts: textsFor("en"),
    sources: groupSources,
    section: climateSection,
  });
  document.body.append(el);
  try {
    await customize(el);
    el.shadowRoot?.querySelector<HTMLButtonElement>('button[data-id="both"]')?.click();
    await el.updateComplete;
    const proposal = el.shadowRoot?.querySelector(".proposal")?.textContent ?? "";
    expect(proposal).toContain("sensor.warmth");
    expect(proposal).toContain("sensor.hall_temp");
    expect(proposal).not.toContain("sensor.both_temperature");
  } finally {
    el.remove();
  }
});

test("climate section uses thermostat sensor labels when no area or sensor_area is selected", () => {
  const en = textsFor("en");
  const standalone = settings({ id: "c1", kind: "climate", column: "right" }, en);
  expect(standalone.find((f) => f.name === "temperature")?.label).toBe("heating_temperature");
  expect(standalone.find((f) => f.name === "humidity")?.label).toBe("heating_humidity");

  const withArea = settings({ id: "c2", kind: "climate", column: "right", areas: ["study"] }, en);
  expect(withArea.find((f) => f.name === "temperature")?.label).toBeUndefined();
  expect(withArea.find((f) => f.name === "humidity")?.label).toBeUndefined();

  const withSensorArea = settings(
    { id: "c3", kind: "climate", column: "right", sensor_area: "study" },
    en,
  );
  expect(withSensorArea.find((f) => f.name === "temperature")?.label).toBeUndefined();
  expect(withSensorArea.find((f) => f.name === "humidity")?.label).toBeUndefined();
});

test("a plan of some areas only is looked at closely", async () => {
  await loadPlan();
  const plan = floorOf("a");
  const [first] = plan.rooms;
  if (!first) throw new Error("Missing room");
  const second = { ...first, id: "second", area: "b" };
  const info = { icon: null, floor: null, temperature: null, humidity: null, occupancy: null };
  const viewOf = async (rooms: Plan["rooms"], isWhole: boolean) => {
    const block: PlanBlock = {
      ...{ id: "map", kind: "plan", column: "left", name: null, tap: "light" },
      ...{ lights: [], covers: [], icons: {} },
      content: {
        outdoors: false,
        is_whole: isWhole,
        close_up: null,
        areas: [{ ...info, id: "a", name: "Attic" }],
        house: {
          ...{ plugins: [], areas: {}, alarm: null, buildings: [], trackers: [], openings: [] },
          plans: [{ ...plan, rooms }],
        },
      },
    };
    const host = document.createElement("rp-area-plan") as LitElement;
    Object.assign(host, { session: session({ sections: [block] }, {}), section: block });
    document.body.append(host);
    await host.updateComplete;
    const view = host.shadowRoot?.querySelector("rp-floorplan")?.view;
    const heading = host.shadowRoot?.querySelector("rp-section")?.heading;
    host.remove();
    return [view?.kind, heading];
  };
  expect(await viewOf([first], true)).toEqual(["floor", plan.name]);
  expect(await viewOf([first], false)).toEqual(["area", "Attic"]);
  expect(await viewOf([first, second], false)).toEqual(["group", plan.name]);
});

/** What a section shows is only changed after opening its settings. */
async function customize(element: LitElement): Promise<void> {
  await element.updateComplete;
  expect(element.shadowRoot?.querySelector("button[data-id]")).toBeNull();
  const details = element.shadowRoot?.querySelector("details");
  if (!details) throw new Error("Missing settings");
  details.open = true;
  details.dispatchEvent(new Event("toggle"));
  await element.updateComplete;
}

test("a section says where its content comes from", () => {
  const texts = textsFor("en");
  const area = { icon: null, items: {}, temperature: null, humidity: null };
  const known: Sources = {
    areas: [
      { ...area, id: "a", name: "Kitchen" },
      { ...area, id: "b", name: "Hall" },
    ],
    plans: [
      {
        id: "p",
        name: "Ground floor",
        areas: ["a"],
        outdoors: true,
        buildings: [{ id: "shed", name: "Shed" }],
      },
    ],
  };
  const origin = (more: Partial<DraftSection>) =>
    originOf({ id: "x", kind: "lights", column: "left", ...more }, known, texts);
  expect(origin({ areas: ["a", "b"] })).toBe("Kitchen, Hall");
  expect(origin({ areas: ["gone"] })).toBe("gone");
  expect(origin({ items: [{ entity: "light.a" }] })).toBe("Chosen one by one");
  expect(origin({})).toBe("");
  expect(origin({ kind: "plan", plan: "p" })).toBe("Ground floor");
  expect(origin({ kind: "plan", plan: "p", areas: ["a"] })).toBe("Ground floor · Kitchen");
  expect(origin({ kind: "plan", plan: "p", outdoors: true })).toBe("Ground floor · Outdoors");
  expect(origin({ kind: "plan", plan: "p", building: "shed" })).toBe("Ground floor · Shed");
  expect(isNewSection({ id: "x", kind: "lights", column: "left", areas: [] })).toBe(true);
  expect(isNewSection({ id: "x", kind: "lights", column: "left", name: "A" })).toBe(false);
});

test("areas without anything of a kind are offered as well, but say so", async () => {
  const area = { icon: null, temperature: null, humidity: null };
  const sources: Sources = {
    areas: [
      { ...area, id: "a", name: "Kitchen", items: { lights: [{ entity: "light.a" }] } },
      { ...area, id: "b", name: "Bedroom", items: {} },
    ],
    plans: [],
  };
  const element = document.createElement("rp-editor-section") as LitElement;
  const show = async (section: DraftSection) => {
    Object.assign(element, { hass: { states: {} }, texts: textsFor("en"), sources, section });
    await element.updateComplete;
  };
  document.body.append(element);
  const names = () =>
    [...(element.shadowRoot?.querySelectorAll("button[data-id]") ?? [])].map((button) =>
      button.textContent?.trim(),
    );
  await show({ id: "x", kind: "lights", column: "left" });
  expect(names()).toEqual(["Kitchen"]);
  element.shadowRoot?.querySelector<HTMLButtonElement>("button.more")?.click();
  await element.updateComplete;
  expect(names()).toEqual(["Kitchen", "Bedroom"]);
  expect(element.shadowRoot?.textContent).not.toContain("nothing like this");
  await show({ id: "x", kind: "lights", column: "left", areas: ["b"] });
  expect(element.shadowRoot?.textContent).toContain("Bedroom: nothing like this");
  element.remove();
});

test("outdoors, one of the buildings can be looked at closely", async () => {
  const plan = { name: "", areas: ["a"] };
  const sources: Sources = {
    areas: [{ id: "a", name: "Terrace", icon: null, items: {}, temperature: null, humidity: null }],
    plans: [
      { ...plan, id: "in", outdoors: false, buildings: [] },
      { ...plan, id: "out", outdoors: true, buildings: [{ id: "shed", name: "Shed" }] },
    ],
  };
  const element = document.createElement("rp-editor-section") as LitElement;
  Object.assign(element, { hass: { states: {}, language: "en" }, texts: textsFor("en"), sources });
  const show = async (section: DraftSection) => {
    Object.assign(element, { section });
    await element.updateComplete;
    return [...(element.shadowRoot?.querySelectorAll<HTMLElement>("button[data-id]") ?? [])];
  };
  document.body.append(element);
  try {
    const changes: DraftSection[] = [];
    element.addEventListener("section-changed", (event) => {
      changes.push((event as CustomEvent<DraftSection>).detail);
    });
    const start: DraftSection = { id: "x", kind: "plan", column: "left", plan: "out" };
    await show(start);
    await customize(element);
    const chips = await show({ ...start, outdoors: true });
    expect(chips.map((chip) => chip.textContent?.trim())).toEqual(["Outdoors", "Shed", "Terrace"]);
    expect(chips.map((chip) => chip.ariaPressed ?? chip.getAttribute("aria-pressed"))).toEqual([
      "true",
      "false",
      "false",
    ]);
    chips[1]?.click();
    expect(changes[0]).toMatchObject({ building: "shed", areas: [], outdoors: false });
    const after = await show({ ...start, building: "shed" });
    expect(after[1]?.getAttribute("aria-pressed")).toBe("true");
    after[2]?.click();
    expect(changes[1]).toMatchObject({ building: "", areas: ["a"] });
    const inside = await show({ ...start, plan: "in" });
    expect(inside.map((chip) => chip.textContent?.trim())).toEqual(["Whole floor", "Terrace"]);
  } finally {
    element.remove();
  }
});
