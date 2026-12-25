import { describe, expect, test, vi } from "vitest";
import type { Room } from "#domain";
import type { HomeAssistantGateway } from "#gateway";
import { moveSection, withItems, withLighting, withSuggestion } from "../src/editor/draft";
import { createPreviewGateway, PREVIEW_SLUG } from "../src/editor/preview-gateway";
import type { RoomDraft, SharedConfig } from "../src/editor/protocol.generated";
import { type Defaults, detach, follow, isFollowing } from "../src/editor/shared-config";
import { errorText, textsFor } from "../src/editor/texts";
import { room } from "./helpers";

describe("withSuggestion", () => {
  const suggestion = {
    name: "Office",
    config: {
      icon: "mdi:desk",
      heating: [{ climate: "climate.area", temperature: "sensor.area" }],
      lighting: [{ lights: [{ entity: "light.a" }, { entity: "light.b" }, { entity: "light.c" }] }],
      covers: [{ entity: "cover.a" }, { entity: "cover.a_slow" }],
    },
  };

  test("fills an empty room", () => {
    const draft: RoomDraft = { slug: null, name: "", config: { area: "office", icon: "" } };
    expect(withSuggestion(draft, suggestion)).toEqual({
      slug: null,
      name: "Office",
      config: { ...suggestion.config, area: "office", scenes: [] },
    });
  });

  test("only adds to what is there", () => {
    const draft: RoomDraft = {
      slug: "office",
      name: "Study",
      config: {
        heating: [{ name: "Radiator", climate: "climate.own" }, { climate: "climate.b" }],
        lighting: [
          { name: "Ceiling", lights: [{ entity: "light.b", name: "Lamp" }] },
          { name: "Corner", lights: [{ entity: "light.c" }] },
        ],
        covers: [{ entity: "cover.a" }],
        cover_targets: ["cover.a_slow"],
      },
    };
    const { name, config } = withSuggestion(draft, suggestion);
    expect(name).toBe("Study");
    expect(config.heating).toEqual([
      { name: "Radiator", climate: "climate.own", temperature: "sensor.area" },
      { climate: "climate.b" },
    ]);
    expect(config.lighting).toEqual([
      { name: "Ceiling", lights: [{ entity: "light.b", name: "Lamp" }, { entity: "light.a" }] },
      { name: "Corner", lights: [{ entity: "light.c" }] },
    ]);
    expect(config.covers).toEqual([{ entity: "cover.a" }]);
  });
});

test("what was removed is not filled in again, until someone adds it", () => {
  const suggestion = {
    name: "Office",
    config: { lighting: [{ lights: [{ entity: "light.a" }, { entity: "switch.coffee" }] }] },
  };
  const fill = (config: RoomDraft["config"]) =>
    withSuggestion({ slug: "office", name: "Office", config }, suggestion).config;
  const filled = fill({ area: "office" });
  expect(filled.lighting).toEqual(suggestion.config.lighting);

  const removed = withLighting(filled, [{ lights: [{ entity: "light.a" }] }]);
  expect(removed.ignored).toEqual(["switch.coffee"]);
  // Other lists do not matter.
  const other = withItems(removed, "scenes", [{ entity: "scene.a" }]);
  expect(fill(other).lighting).toEqual([{ lights: [{ entity: "light.a" }] }]);
  // In another section, it is not gone. Without its section, it is.
  const lamp = { lights: [{ entity: "light.a" }] };
  const moved = withLighting(other, [{ name: "Empty" }, lamp]);
  expect(moved.ignored).toEqual(["switch.coffee"]);
  expect(withLighting(moved, [{ name: "Empty" }]).ignored).toEqual(["switch.coffee", "light.a"]);

  const added = withLighting(other, suggestion.config.lighting);
  expect(added.ignored).toEqual([]);
});

test("the preview shows the draft, and real rooms behind tabs", () => {
  const watchRoom = vi.fn(() => () => undefined);
  const gateway = createPreviewGateway({ watchRoom } as unknown as HomeAssistantGateway);
  const seen: (Room | null)[] = [];
  const stop = gateway.watchRoom(PREVIEW_SLUG, (value) => seen.push(value));
  const [first, second, third] = ["a", "b", "c"].map((name) => room({ name })) as Room[];
  if (!first || !second || !third) throw new Error("Missing rooms");
  gateway.show(first);
  gateway.show(second);
  stop();
  gateway.show(third);
  expect(seen).toEqual([first, second]);
  expect(watchRoom).not.toHaveBeenCalled();
  gateway.watchRoom("garden", () => undefined);
  expect(watchRoom).toHaveBeenCalledOnce();
});

test("explains errors, also unexpected ones", () => {
  const texts = textsFor("en");
  expect(errorText(texts, "name_taken")).toContain("already");
  expect(errorText(texts, "timeout")).toBe(texts.error_unknown);
});

test("moves sections within and between columns", () => {
  const layout = { left: ["scenes", "lights"], right: ["covers", "climate"] } as const;
  expect(moveSection(layout, "scenes", "left", 1).left).toEqual(["lights", "scenes"]);
  expect(moveSection(layout, "climate", "left", 0)).toEqual({
    left: ["climate", "scenes", "lights"],
    right: ["covers"],
  });
});

test("a room follows the global settings group by group", () => {
  const defaults: Defaults = {
    language: "system",
    clock: true,
    section_spacing: 1,
    top_spacing: 2,
    popup_spacing: 3,
    button_size: 32,
    tab_size: 36,
    openings_after: 0,
    openings_ignored: [],
    doorbells: [],
    announce: false,
    climate_presets: [],
    links: ["garden"],
    tab_names: true,
  };
  const config = { icon: "mdi:desk", links: [] };
  // No tabs is a choice too.
  expect(isFollowing(config, "tabs")).toBe(false);
  expect(follow(config, "tabs")).toEqual({ icon: "mdi:desk" });

  const own = detach(config, defaults, "spacing");
  expect(own).toEqual({ ...config, section_spacing: 1, top_spacing: 2, popup_spacing: 3 });
  expect(isFollowing(own, "spacing")).toBe(false);
  expect(isFollowing(own, "clock")).toBe(true);
  expect(follow(own, "spacing")).toEqual(config);
  // Without a global layout, it starts with the one displays use.
  expect(detach<SharedConfig>({}, defaults, "layout").layout?.left).toEqual([
    "scenes",
    "lights",
    "actions",
  ]);
});
