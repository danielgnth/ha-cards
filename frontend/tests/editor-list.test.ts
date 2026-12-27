import type { LitElement } from "lit";
import { afterEach, describe, expect, test } from "vitest";
import type { Hass } from "../src/editor/hass";
import type { DraftSection } from "../src/editor/protocol.generated";
import { SHARED_GROUPS } from "../src/editor/protocol.generated";
import type { Defaults } from "../src/editor/shared-config";
import { textsFor } from "../src/editor/texts";
import "../src/editor/fields";
import "../src/editor/global-form";
import "../src/editor/sections";
import "../src/editor/list";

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

test("a section of the layout is only in one column", async () => {
  const sections: DraftSection[] = (["scenes", "lights", "covers", "climate"] as const).map(
    (kind, i) => ({ id: kind, kind, column: i < 2 ? "left" : "right" }),
  );
  const element = await mount("rp-editor-sections", {
    sections,
    sources: { areas: [], plans: [] },
  });
  const layouts = record<DraftSection[]>(element, "sections-changed");
  const side = (name: string) => inside(element, `[data-side="${name}"]`);
  side("left").dispatchEvent(
    new CustomEvent("keys-changed", { detail: ["climate", "scenes", "lights"] }),
  );
  side("left").dispatchEvent(new CustomEvent("row-sent", { detail: "lights" }));
  expect(
    layouts.map((rows) => ({
      left: rows.filter((s) => s.column === "left").map((s) => s.id),
      right: rows.filter((s) => s.column === "right").map((s) => s.id),
    })),
  ).toEqual([
    { left: ["climate", "scenes", "lights"], right: ["covers"] },
    { left: ["scenes"], right: ["lights", "covers", "climate"] },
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
  const element = await mount("rp-editor-global", { defaults: {} as Defaults, rooms: [] });
  const groups = [...(element.shadowRoot?.querySelectorAll("rp-editor-shared") ?? [])];
  expect(groups.map(({ group }) => group).sort()).toEqual(Object.keys(SHARED_GROUPS).sort());
});
