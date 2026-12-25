import { afterEach, expect, test } from "vitest";
import "../src/editor/plan";
import type { DraftPlan, RoomConfig } from "../src/editor/protocol.generated";
import { textsFor } from "../src/editor/texts";

type Element = HTMLElementTagNameMap["rp-editor-plan"];

afterEach(() => document.body.replaceChildren());

const two: DraftPlan = {
  shapes: [
    { x: 0, y: 0, width: 10, height: 8, name: "Left" },
    { x: 10, y: 0, width: 10, height: 8, name: "Right" },
  ],
  lights: [{ entity: "light.a", x: 5, y: 4 }],
};

async function open(config: RoomConfig) {
  const element = document.createElement("rp-editor-plan") as Element;
  const plans: (DraftPlan | undefined)[] = [];
  Object.assign(element, { hass: { states: {} }, texts: textsFor("en"), config });
  element.addEventListener("plan-changed", (event) => {
    const { detail } = event as CustomEvent<DraftPlan | undefined>;
    plans.push(detail);
    element.config = detail ? { plan: detail } : {};
  });
  document.body.append(element);
  await element.updateComplete;
  const find = <T extends HTMLElement>(selector: string) =>
    element.shadowRoot?.querySelector<T>(selector) ?? undefined;
  const select = async (list: string, index: number) => {
    find("rp-editor-plan-canvas")?.dispatchEvent(
      new CustomEvent("part-selected", { detail: { list, index } }),
    );
    await element.updateComplete;
  };
  /** Those of the whole plan come first. */
  const fields = () => element.shadowRoot?.querySelectorAll("rp-editor-fields")[1];
  const latest = () => plans[plans.length - 1];
  return { element, fields, find, latest, plans, select };
}

test("what is still reported for one part does not end up in another", async () => {
  const { fields, latest, select } = await open({ plan: two });
  await select("shapes", 0);
  const before = fields();
  await select("lights", 0);
  expect(fields()).not.toBe(before);
  before?.dispatchEvent(new CustomEvent("fields-changed", { detail: { action: "scene.a" } }));
  expect(latest()?.shapes?.[0]).toMatchObject({ name: "Left", action: "scene.a" });
  expect(latest()?.lights).toEqual(two.lights);
});

test("nothing stays chosen after changes were discarded", async () => {
  const { element, find, latest, select } = await open({ plan: two });
  await select("shapes", 0);
  find(".remove")?.click();
  await element.updateComplete;
  expect(latest()?.shapes?.map(({ name }) => name)).toEqual(["Right"]);
  await select("shapes", 0);
  expect(find(".remove")).toBeDefined();
  element.config = { plan: two };
  await element.updateComplete;
  expect(find(".remove")).toBeUndefined();
});

test("without anything on it, there is no plan", async () => {
  const { find, plans, select } = await open({ plan: { lights: two.lights ?? [] } });
  await select("lights", 0);
  find(".remove")?.click();
  // Events have no `undefined`.
  expect(plans).toEqual([null]);
});

test("a keyboard chooses and moves everything as well", async () => {
  const { element, find, latest } = await open({ plan: two });
  const canvas = find<HTMLElementTagNameMap["rp-editor-plan-canvas"]>("rp-editor-plan-canvas");
  await canvas?.updateComplete;
  const parts = [...(canvas?.shadowRoot?.querySelectorAll<HTMLElement>(".part") ?? [])];
  expect(parts.map((part) => part.getAttribute("aria-label"))).toEqual([
    "Left",
    "Right",
    "light.a",
  ]);
  parts[2]?.click();
  await element.updateComplete;
  expect(find(".remove")).toBeDefined();
  parts[2]?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
  expect(latest()?.lights?.[0]).toMatchObject({ x: 5.5, y: 4 });
});
