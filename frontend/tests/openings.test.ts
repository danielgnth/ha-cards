import { render } from "lit";
import { expect, test, vi } from "vitest";
import { isOpeningOpen, renderOpeningRotated } from "#features/floorplan";
import { collectHouseEntityIds, openingFields, textsFor } from "#shared/areas-kit";
import { type House, type Opening, watchedEntityIds } from "#shared/domain";
import { applyDraftHouse, openingGeometry, togglePlugin, updateOpening } from "#shared/house";
import { entity, room } from "./helpers";
import { sampleHouse } from "./sample-house";

const first = "binary_sensor.left";
const second = "binary_sensor.right";
const window: Opening = {
  id: "window",
  area: "office",
  kind: "window",
  contact: first,
  second_contact: second,
  shutter: "cover.blind",
  is_double: true,
  place: { plan: "ground", wall: "north", at: 3, width: 2, side: "right" },
};
const house: House = { ...sampleHouse, openings: [window] };

test("a double window has one status and two watched contacts", () => {
  expect(isOpeningOpen(window, new Map([[second, entity("on")]]))).toBe(true);
  expect(
    isOpeningOpen(
      window,
      new Map([
        [first, entity("off")],
        [second, entity("off")],
      ]),
    ),
  ).toBe(false);
  expect(collectHouseEntityIds(house, [], []).has(second)).toBe(true);
  const panel = room({
    sections: [
      {
        id: "floor",
        kind: "plan",
        name: null,
        column: "left",
        tap: "light",
        lights: [],
        covers: [],
        icons: {},
        content: { house, areas: [], is_whole: true, close_up: null, outdoors: false },
      },
    ],
  });
  expect(watchedEntityIds(panel)).toEqual(expect.arrayContaining([first, second]));
  const draft: House = {
    ...house,
    openings: [{ id: "other", kind: "window", area: "office", contact: second }],
  };
  expect(applyDraftHouse(house, draft).openings).toEqual([window]);
  expect(updateOpening(house, "window", { is_double: false }).openings[0]).not.toHaveProperty(
    "second_contact",
  );
});

test("only the sash of the reporting contact swings, opposite the other hinge", () => {
  const plan = house.plans.find((item) => item.id === "ground");
  const geometry = plan && openingGeometry(window, plan);
  if (!geometry) throw new Error("Missing geometry");
  const host = document.createElement("div");
  for (const [left, right] of [
    [true, false],
    [false, true],
    [true, true],
  ] as const) {
    render(renderOpeningRotated(geometry, left, true, false, false, right), host);
    const sashes = Array.from(host.querySelectorAll(".sash"));
    expect(sashes.map((sash) => sash.getAttribute("opacity"))).toEqual([
      left ? "1" : "0",
      right ? "1" : "0",
    ]);
    const paths = sashes.map((sash) => sash.querySelector(".sash-leaf")?.getAttribute("d"));
    expect(paths[0]).not.toEqual(paths[1]);
  }
});

test("the opening fields offer a second contact and an opt-out only where useful", () => {
  const host = document.createElement("div");
  const change = vi.fn();
  const draw = (value: House, item: Opening) =>
    render(openingFields(value, item, [], undefined, textsFor("de"), change, change), host);
  const enabled = togglePlugin(house, "airing");
  draw(enabled, window);
  expect(host.querySelector('[data-field="second_contact"]')).toBeTruthy();
  host.querySelector<HTMLButtonElement>('[aria-label="Rollladen nicht bewegen"]')?.click();
  expect(change).toHaveBeenCalledOnce();
  draw(house, { ...window, is_double: false });
  expect(host.querySelector('[data-field="second_contact"]')).toBeNull();
  expect(host.querySelector('[data-toggle="stays_shut"]')).toBeNull();
  draw(enabled, { ...window, shutter: undefined });
  expect(host.querySelector('[data-toggle="stays_shut"]')).toBeNull();
  expect(togglePlugin(enabled, "openings").plugins).not.toContain("airing");
});
