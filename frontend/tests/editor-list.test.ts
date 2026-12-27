import type { LitElement } from "lit";
import { afterEach, describe, expect, test } from "vitest";
import { arranged, grouped, put } from "../src/pages/editor/arrangement";
import type { Field } from "../src/pages/editor/fields";
import type { Hass } from "../src/pages/editor/hass";
import {
  DEFAULTS,
  type DraftSection,
  type RoomDraft,
  SHARED_GROUPS,
} from "../src/pages/editor/protocol.generated";
import type { Defaults } from "../src/pages/editor/shared-config";
import { textsFor } from "../src/pages/editor/texts";
import "../src/pages/editor/fields";
import "../src/pages/editor/form";
import "../src/pages/editor/global-form";
import "../src/pages/editor/sections";
import "../src/pages/editor/list";

const texts = textsFor("en");
const hass = { states: {} } as Hass;

afterEach(() => document.body.replaceChildren());

async function mount<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  properties: object,
): Promise<HTMLElementTagNameMap[K] & LitElement> {
  const element = Object.assign(document.createElement(tag), { hass, texts, ...properties });
  document.body.append(element);
  await (element as unknown as LitElement).updateComplete;
  return element as unknown as HTMLElementTagNameMap[K] & LitElement;
}

/** Collects what an element says about itself. */
function record<T>(element: Element, type: string): T[] {
  const details: T[] = [];
  element.addEventListener(type, (event) => details.push((event as CustomEvent<T>).detail));
  return details;
}

const inside = (element: Element, selector: string): HTMLElement => {
  const found = element.shadowRoot?.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`Missing ${selector}`);
  return found;
};

describe("list", () => {
  const rows = ["a", "b", "c"].map((key) => ({ key, title: key }));
  const tool = (list: Element, key: string, label: string) =>
    inside(list, `li[data-key="${key}"] button[title="${label}"]`);

  test("answers everything with the keys as they should be", async () => {
    const list = await mount("rp-editor-list", { rows, addSelector: {} });
    const keys = record<string[]>(list, "keys-changed");
    tool(list, "b", "Move up").click();
    tool(list, "b", "Move down").click();
    tool(list, "b", "Remove").click();
    const send = (selector: string, type: string, detail: object) =>
      inside(list, selector).dispatchEvent(new CustomEvent(type, { detail }));
    send("ha-sortable", "item-moved", { oldIndex: 0, newIndex: 2 });
    send("ha-sortable", "item-added", { index: 1, data: "from elsewhere" });
    send("ha-selector", "value-changed", { value: "chosen" });
    expect(keys).toEqual([
      ["b", "a", "c"],
      ["a", "c", "b"],
      ["a", "c"],
      ["b", "c", "a"],
      ["a", "from elsewhere", "b", "c"],
      ["a", "b", "c", "chosen"],
    ]);
    // Cleared, or there already.
    send("ha-selector", "value-changed", {});
    send("ha-selector", "value-changed", { value: "a" });
    expect(keys).toHaveLength(6);
  });

  test("offers only what makes sense", async () => {
    const list = await mount("rp-editor-list", { rows, isFixed: true });
    expect((tool(list, "a", "Move up") as HTMLButtonElement).disabled).toBe(true);
    expect((tool(list, "c", "Move down") as HTMLButtonElement).disabled).toBe(true);
    expect(list.shadowRoot?.querySelector('[title="Remove"], ha-selector, slot')).toBeNull();
  });

  test("a single section has no heading to move it by", async () => {
    const list = await mount("rp-editor-list", { rows: rows.slice(0, 1), details: "always" });
    expect(list.shadowRoot?.querySelector(".row")).toBeNull();
    expect(inside(list, "slot").getAttribute("name")).toBe("a");
    list.rows = rows;
    await list.updateComplete;
    expect(list.shadowRoot?.querySelectorAll(".row")).toHaveLength(3);
  });
});

test("a section of the layout is only in one place", async () => {
  const sections: DraftSection[] = (["scenes", "lights", "covers", "climate"] as const).map(
    (kind, i) => ({ id: kind, kind, column: i < 2 ? "left" : "right" }),
  );
  const element = await mount("rp-editor-sections", {
    sections,
    sources: { areas: [], plans: [] },
  });
  const layouts = record<DraftSection[]>(element, "sections-changed");
  const list = (side: string) => inside(element, `rp-editor-list[data-side="${side}"]`);
  expect(element.shadowRoot?.querySelectorAll("rp-editor-list")).toHaveLength(2);
  list("left").dispatchEvent(
    new CustomEvent("keys-changed", { detail: ["climate", "scenes", "lights"] }),
  );
  list("left").dispatchEvent(new CustomEvent("row-sent", { detail: "lights" }));
  inside(element, 'rp-editor-section[data-kind="lights"]').dispatchEvent(
    new CustomEvent("section-placed", { detail: "top" }),
  );
  list("right").dispatchEvent(new CustomEvent("keys-changed", { detail: ["covers"] }));
  const places = layouts.map((rows) => {
    const { top, left, right } = grouped(rows);
    return [top, left, right].map((group) => group.map(({ id }) => id));
  });
  expect(places).toEqual([
    [[], ["climate", "scenes", "lights"], ["covers"]],
    [[], ["scenes"], ["lights", "covers", "climate"]],
    [["lights"], ["scenes"], ["covers", "climate"]],
    // Removed.
    [[], ["scenes", "lights"], ["covers"]],
  ]);
});

test("a form only tells what changed, not what it was shown", async () => {
  const fields = await mount("rp-editor-fields", {
    data: { shown: true, name: "A", other: 1 },
    fields: ["shown", "name"].map((name) => ({ name, selector: {} })),
  });
  const changes = record<object>(fields, "fields-changed");
  const send = (value: object) =>
    inside(fields, "ha-form").dispatchEvent(
      new CustomEvent("value-changed", { detail: { value } }),
    );
  send({ shown: true, name: "B", other: 1 });
  send({ shown: true, name: "A", other: 2 });
  send({ shown: true, other: 1 });
  expect(changes).toEqual([{ name: "B" }, { name: undefined }]);
});

test("the global settings show every group", async () => {
  const element = await mount("rp-editor-global", {
    defaults: {} as Defaults,
    rooms: [],
    hasScreens: true,
  });
  const groups = [...(element.shadowRoot?.querySelectorAll("rp-editor-shared") ?? [])];
  const layout = inside(element, "rp-editor-layout");
  const drawn = [...(layout.shadowRoot?.querySelectorAll<HTMLElement>("[data-field]") ?? [])];
  const shown = [
    ...groups.flatMap(({ group }) => SHARED_GROUPS[group]),
    ...drawn.map(({ dataset }) => dataset["field"]),
  ];
  expect(shown.sort()).toEqual(Object.values(SHARED_GROUPS).flat().sort());
});

test("full sections are above or below both columns", () => {
  const sections: DraftSection[] = (["full", "right", "left", "full", "right"] as const).map(
    (column, i) => ({ kind: "lights", id: String(i), column }),
  );
  const ids = (rows: readonly DraftSection[]) => rows.map(({ id }) => id).join("");
  const rows = arranged(grouped(sections));
  expect(ids(rows)).toBe("02143");
  expect(ids(put(rows, "bottom", ["0", "3"]))).toBe("21403");
  expect(put(rows, "left", ["3", "2"])[1]?.column).toBe("left");
});

test("a room has a layout of its own only if it wants to", async () => {
  const draft = { slug: "a", name: "A", config: { tab_size: 37 } } as unknown as RoomDraft;
  const form = await mount("rp-editor-form", {
    draft,
    defaults: DEFAULTS.SharedConfig as Defaults,
    sources: { areas: [], plans: [] },
  });
  const drafts = record<RoomDraft>(form, "draft-changed");
  const card = () => inside(form, '.panel-options [data-card="layout"]');
  card()
    .querySelector("rp-editor-layout")
    ?.dispatchEvent(new CustomEvent("shared-changed", { detail: { clock: true } }));
  // The other settings of its group stay what they were.
  expect(drafts[0]?.config).toMatchObject({ tab_size: 37, clock: true });
  card()
    .querySelector("rp-editor-choice")
    ?.dispatchEvent(new CustomEvent("choice-changed", { detail: "global" }));
  expect(drafts[1]?.config).toEqual({});
  form.draft = { ...draft, config: {} };
  await form.updateComplete;
  expect(card().querySelector("rp-editor-layout")).toBeNull();
});

test("a panel is linked to the displays that show it", async () => {
  const draft: RoomDraft = { slug: "a", name: "A", config: {} };
  const form = await mount("rp-editor-form", {
    draft,
    defaults: DEFAULTS.SharedConfig as Defaults,
    sources: { areas: [], plans: [] },
  });
  const card = () => inside(form, '.panel-options [data-card="screens"]');
  expect(card().textContent).toContain("Add yours with the Shelly integration");
  form.screens = [
    {
      ...{ id: "d1", name: "Hall", area: null, turn_on: "button.on", turn_off: "button.off" },
      ...{ panel: null, is_placed: false },
    },
  ];
  await form.updateComplete;
  expect(card().querySelector("[data-button]")).toBeNull();
  expect(card().querySelector('[data-group="screen"]')).toBeNull();

  // One of them was removed from Home Assistant meanwhile.
  form.draft = { ...draft, config: { screens: ["d1", "gone"] } };
  await form.updateComplete;
  expect(card().querySelector('[data-group="screen"]')).not.toBeNull();
  const pressed = record<string[]>(form, "screen-switch");
  card().querySelector<HTMLElement>('[data-button="turn_off"]')?.click();
  expect(pressed).toEqual([["button.off"]]);
});

test("displays with the same name are told apart by their area, the one here first", async () => {
  const screen = (id: string, area: string | null) => ({
    ...{ id, area, name: "Wall display", panel: null, is_placed: false },
    ...{ turn_on: `button.${id}_on`, turn_off: `button.${id}_off` },
  });
  const area = { icon: null, items: {}, temperature: null, humidity: null };
  const form = await mount("rp-editor-form", {
    draft: { slug: "a", name: "A", config: { area: "study" } } satisfies RoomDraft,
    defaults: DEFAULTS.SharedConfig as Defaults,
    sources: { areas: [{ ...area, id: "study", name: "Study" }], plans: [] },
    screens: [screen("x", null), screen("k", "Kitchen"), screen("s", "Study")],
  });
  const card = inside(form, '.panel-options [data-card="screens"]');
  const labels = () => {
    const fields = card.querySelector<HTMLElement & { fields: Field[] }>("rp-editor-fields");
    const selector = fields?.fields[0]?.selector as
      | { select: { options: { label: string }[] } }
      | undefined;
    return selector?.select.options.map(({ label }) => label);
  };
  expect(labels()).toEqual(["Study · Wall display", "Wall display", "Kitchen · Wall display"]);
  // One that hangs on a floor plan is linked there, and only there.
  form.screens = [
    { ...screen("k", "Kitchen"), panel: "a", is_placed: true },
    { ...screen("s", "Study"), panel: "b", is_placed: true },
    screen("x", null),
  ];
  await form.updateComplete;
  expect(labels()).toEqual(["Wall display"]);
  expect(card.textContent).toContain("Kitchen · Wall display");
  expect(card.textContent).not.toContain("Study");
  const pressed = record<string[]>(form, "screen-switch");
  card.querySelector<HTMLElement>('[data-button="turn_on"]')?.click();
  expect(pressed).toEqual([["button.k_on"]]);
});

test("the drawing changes one setting", async () => {
  const layout = await mount("rp-editor-layout", { values: { tab_size: 37, clock: true } });
  const changes = record<object>(layout, "shared-changed");
  expect(layout.shadowRoot?.querySelectorAll(".panel button")).toHaveLength(6);
  inside(layout, '[data-field="tab_size"]').click();
  await layout.updateComplete;
  expect(inside(layout, ".tiles [aria-pressed=true]").textContent).toContain("Custom");
  expect(
    (inside(layout, "rp-editor-stepper") as HTMLElementTagNameMap["rp-editor-stepper"]).value,
  ).toBe(37);
  inside(layout, '[data-preset="48"]').click();
  expect(changes).toEqual([{ tab_size: 48 }]);
  inside(layout, '[data-field="clock"]').click();
  await layout.updateComplete;
  inside(layout, '[data-preset="false"]').click();
  expect(changes[1]).toEqual({ clock: false });
});

test("the global drawing starts at model defaults and offers custom values", async () => {
  const layout = await mount("rp-editor-layout", { values: DEFAULTS.SharedConfig });
  expect(inside(layout, ".tiles [aria-pressed=true]").textContent).toContain("Normal");
  inside(layout, '[data-preset=""]').click();
  await layout.updateComplete;
  const stepper = inside(layout, "rp-editor-stepper");
  const changes = record<object>(layout, "shared-changed");
  stepper.dispatchEvent(new CustomEvent("number-changed", { detail: 18 }));
  expect(changes).toEqual([{ section_spacing: 18 }]);
});

test("stepper accepts keys, clamps and snaps typed values, and restores an empty input", async () => {
  const stepper = await mount("rp-editor-stepper", { value: 10, min: 5, max: 100, step: 5 });
  const changes = record<number>(stepper, "number-changed");
  const input = inside(stepper, "input") as HTMLInputElement;
  inside(stepper, "button").click();
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp" }));
  for (const value of ["22", "200", "-1", ""]) {
    input.value = value;
    input.dispatchEvent(new Event("change"));
  }
  expect(changes).toEqual([5, 15, 20, 100, 5]);
  expect(input.value).toBe("10");
  stepper.value = 5;
  await stepper.updateComplete;
  expect((inside(stepper, "button") as HTMLButtonElement).disabled).toBe(true);
});

test("notifications keep half steps and custom reminder times", async () => {
  const shared = await mount("rp-editor-shared", {
    group: "notifications",
    config: { announce: true, announce_volume: 55, openings_after: 25 },
  });
  const changes = record<object>(shared, "shared-changed");
  const controls = shared.shadowRoot?.querySelectorAll("rp-notification-controls");
  const reminder = controls?.[0],
    volume = controls?.[1];
  if (!reminder || !volume) throw new Error("Missing notification controls");
  expect(inside(reminder, "[aria-pressed=true]").textContent).toContain("Custom");
  expect(inside(reminder, "rp-editor-stepper").shadowRoot?.querySelector("input")?.value).toBe(
    "25",
  );
  expect(volume.shadowRoot?.querySelectorAll(".volume button")).toHaveLength(10);
  expect(inside(volume, ".half").getAttribute("data-number")).toBe("60");
  inside(volume, '[data-number="80"]').click();
  inside(reminder, '[data-number="0"]').click();
  expect(changes).toEqual([{ announce_volume: 80 }, { openings_after: 0 }]);
});
