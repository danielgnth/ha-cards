import { expect, test, vi } from "vitest";
import type { Room } from "#shared/domain";
import type { HomeAssistantGateway } from "#shared/gateway";
import { createPreviewGateway, PREVIEW_SLUG } from "../src/pages/editor/preview-gateway";

import {
  type Defaults,
  detach,
  effective,
  follow,
  isFollowing,
} from "../src/pages/editor/shared-config";
import { errorText, textsFor } from "../src/pages/editor/texts";
import { room } from "./helpers";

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
    announce_volume: 100,
    climate_presets: [],
    links: ["garden"],
    tab_names: true,
    screen_notifications: true,
    screen_approach: true,
    screen_away: false,
    screen_night: false,
    screen_night_from: "22:00",
    screen_night_until: "06:00",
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
  // No voice of its own means the usual one, not the global.
  const spoken = { ...defaults, tts_engine: "tts.global" };
  expect(effective({ announce: true }, spoken, "notifications").tts_engine).toBeUndefined();
  expect(effective({ clock: true }, spoken, "notifications").tts_engine).toBe("tts.global");
  expect("tts_engine" in detach({}, defaults, "notifications")).toBe(false);
});
