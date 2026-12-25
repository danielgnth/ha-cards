import { describe, expect, test } from "vitest";
import {
  activeSceneId,
  type CoverView,
  climateView,
  completeLayout,
  coverPositions,
  coverView,
  followMove,
  lightView,
  startMove,
  steppedTarget,
  watchedEntityIds,
  withMove,
} from "#domain";
import { entity, heating, lighting, room } from "./helpers";

const scene = (name: string, entityId: string) => ({
  entity: entityId,
  name,
  icon: null,
  color: null,
});

describe("watchedEntityIds", () => {
  test("lists what is shown, once, and not what is only commanded", () => {
    const ids = watchedEntityIds(
      room({
        covers: [{ entity: "cover.window", name: null, icon: null, positions: null }],
        cover_targets: ["cover.window_slow"],
        lighting: ["light.a", "light.b"].map((id) =>
          lighting({ lights: [{ entity: id, name: null, icon: null }] }),
        ),
        heating: [
          heating({
            climate: { entity: "climate.room", presets: [] },
            temperature: "sensor.temperature",
          }),
          heating({ climate: { entity: "climate.floor", presets: [] } }),
          heating({ temperature: "sensor.temperature", humidity: "sensor.humidity" }),
        ],
      }),
    );
    expect(ids).toEqual([
      "climate.floor",
      "climate.room",
      "cover.window",
      "light.a",
      "light.b",
      "sensor.humidity",
      "sensor.temperature",
    ]);
  });
});

describe("completeLayout", () => {
  test("has a default", () => {
    expect(completeLayout(null)).toEqual({
      left: ["scenes", "plan", "lights", "actions"],
      right: ["covers", "climate", "status", "cameras"],
    });
  });

  test("shows every section once, whatever was stored", () => {
    const stored = { left: ["climate", "climate", "gone"], right: ["scenes", "climate"] };
    expect(completeLayout(stored as unknown as Parameters<typeof completeLayout>[0])).toEqual({
      left: ["climate", "plan", "lights", "actions"],
      right: ["scenes", "covers", "status", "cameras"],
    });
  });
});

describe("activeSceneId", () => {
  const scenes = [scene("On", "scene.on"), scene("Night light", "scene.night")];
  const active = (states: Record<string, string>) =>
    activeSceneId(scenes, (id) => (states[id] === undefined ? undefined : entity(states[id])));

  test("is the scene activated last", () => {
    const states = {
      "scene.on": "2026-01-02T00:00:00.5+00:00",
      "scene.night": "2026-01-01T00:00:00+00:00",
    };
    expect(active(states)).toBe("scene.on");
    expect(active({ ...states, "scene.night": "2026-01-03T00:00:00+00:00" })).toBe("scene.night");
  });

  test("ignores scenes that were never activated or are gone", () => {
    expect(active({ "scene.night": "2026-01-01T00:00:00+00:00", "scene.on": "unavailable" })).toBe(
      "scene.night",
    );
  });

  test("is none when no scene was ever activated", () => {
    expect(active({ "scene.on": "unknown", "scene.night": "unknown" })).toBeUndefined();
    expect(active({})).toBeUndefined();
  });
});

describe("coverView", () => {
  test.each([
    ["closed", { current_position: 0 }, { canOpen: true, canClose: false }],
    ["open", { current_position: 100 }, { canOpen: false, canClose: true }],
    ["open", { current_position: 40 }, { canOpen: true, canClose: true }],
    ["open", {}, { canOpen: false, canClose: true }],
    ["closed", { assumed_state: true }, { canOpen: true, canClose: true }],
    ["unknown", {}, { canOpen: true, canClose: true }],
    ["unavailable", {}, { canOpen: false, canClose: false }],
  ])("%s with %o", (state, attributes, expected) => {
    const cover = entity(state, { supported_features: 15, ...attributes });
    expect(coverView(cover)).toMatchObject(expected);
  });

  test.each([
    ["closed", 4, 0, true],
    ["opening", 15, 35, true],
    ["open", 11, 40, false],
    ["open", 4, undefined, true],
    ["unknown", 15, 40, false],
    ["unavailable", 15, 40, false],
  ])(
    "position control for %s with features %i and position %s",
    (state, features, position, expected) => {
      const cover = entity(state, { supported_features: features, current_position: position });
      expect(coverView(cover).canSetPosition).toBe(expected);
    },
  );

  test("offers positions in the order in which the cover reaches them", () => {
    const shutter = coverView(entity("open", { device_class: "shutter" }));
    expect(coverPositions(null, shutter)).toEqual([75, 50, 25]);
    expect(coverPositions([0, 10, 60, 100], shutter)).toEqual([60, 10]);
    // Removed on purpose.
    expect(coverPositions([], shutter)).toEqual([]);
    const awning = coverView(entity("open", { device_class: "awning" }));
    expect(coverPositions([10, 60], awning)).toEqual([10, 60]);
  });

  test("guesses how far it is open without a position", () => {
    const openness = (state: string) => coverView(entity(state)).openness;
    expect(["open", "closing", "closed", "opening"].map(openness)).toEqual([100, 100, 0, 0]);
    expect(openness("unknown")).toBeUndefined();
  });

  test("offers only commands the cover supports", () => {
    const cover = entity("open", { current_position: 50, supported_features: 3 });
    expect(coverView(cover)).toMatchObject({ canOpen: true, canClose: true, canStop: false });
  });
});

describe("a move of a cover", () => {
  const cover = (state: string, position?: number) =>
    coverView(entity(state, { supported_features: 15, current_position: position }));

  /** Reports by seconds since the command. Returns what is shown at each of them. */
  function play(
    before: CoverView,
    target: number | undefined,
    reports: readonly [second: number, view: CoverView][],
  ): string[] {
    let move = startMove(before, target, 0);
    const describe = (view: CoverView) => `${view.status} ${view.target ?? view.position}`;
    const shown = [describe(withMove(before, move))];
    for (const [second, view] of reports) {
      if (move && second * 1_000 >= move.until) move = undefined;
      move = move && followMove(move, view, second * 1_000);
      shown.push(describe(withMove(view, move)));
    }
    return shown;
  }

  test("is steady with a motor that starts late and only reports the end", () => {
    const shown = play(cover("open", 75), 30, [
      // It has not even started.
      [2, cover("open", 30)],
      [3, cover("open", 75)],
      [9, cover("closing", 75)],
      [40, cover("open", 75)],
      [41, cover("open", 29)],
      [45, cover("open", 29)],
    ]);
    expect(shown).toEqual([
      "closing 30",
      "open 30",
      "closing 30",
      "closing 30",
      "closing 30",
      "open 29",
      "open 29",
    ]);
  });

  test("ignores the end of the movement before", () => {
    const shown = play(cover("opening", 40), 10, [
      [1, cover("opening", 48)],
      [2, cover("open", 52)],
      [4, cover("closing", 45)],
      [8, cover("closed", 0)],
    ]);
    expect(shown.slice(0, 4)).toEqual(["closing 10", "closing 10", "closing 10", "closing 10"]);
  });

  test("ends when it stops early or someone sends it back", () => {
    const stopped = play(cover("open", 0), 100, [
      [2, cover("opening", 10)],
      [6, cover("open", 40)],
      [10, cover("open", 40)],
    ]);
    expect(stopped).toEqual(["opening 100", "opening 100", "opening 100", "open 40"]);
    const reversed = play(cover("open", 20), 100, [
      [2, cover("opening", 40)],
      [6, cover("closing", 38)],
      [8, cover("closing", 30)],
      [10, cover("closing", 20)],
    ]);
    expect(reversed.slice(-3)).toEqual(["opening 100", "opening 100", "closing 20"]);
  });

  test("keeps going with positions alone", () => {
    const shown = play(cover("open", 30), 90, [
      [12, cover("open", 45)],
      [24, cover("open", 60)],
      [36, cover("open", 88)],
    ]);
    expect(shown).toEqual(["opening 90", "opening 90", "opening 90", "open 88"]);
  });

  test("shows a stop at once, although the cover still reports to be moving", () => {
    const shown = play(cover("closing", 60), undefined, [
      [1, cover("closing", 55)],
      [2, cover("open", 52)],
      [9, cover("closing", 50)],
    ]);
    expect(shown).toEqual(["open 60", "open 55", "open 52", "closing 50"]);
  });

  test("can be turned around, and does not wait for nothing", () => {
    const closed = cover("closed", 0);
    const opening = withMove(closed, startMove(closed, 100, 0));
    expect(opening).toMatchObject({ canOpen: false, canClose: true, isMoving: true });
    expect(startMove(closed, 0, 0)).toBeUndefined();
    const move = startMove(closed, 100, 0);
    expect(move && followMove(move, coverView(entity("unavailable")), 1)).toBeUndefined();
  });
});

describe("climateView", () => {
  const thermostat = entity("heat", {
    preset_modes: ["none", "eco", "comfort"],
    preset_mode: "eco",
  });

  test("offers only supported presets, in the configured order", () => {
    const view = climateView(
      { entity: "climate.a", presets: ["comfort", "boost", "none"] },
      thermostat,
    );
    expect(view.presets).toEqual(["comfort", "none"]);
  });

  test("offers everything by default", () => {
    expect(climateView({ entity: "climate.a", presets: [] }, thermostat).presets).toHaveLength(3);
  });

  test("has no active preset while off", () => {
    const off = entity("off", thermostat.attributes);
    expect(climateView({ entity: "climate.a", presets: [] }, off).preset).toBeUndefined();
  });
});

describe("steppedTarget", () => {
  const limits = { current: 20, step: 0.1, min: 7, max: 21 };

  test("avoids rounding errors", () => {
    expect(steppedTarget({ ...limits, target: 20.2 }, 1)).toBe(20.3);
  });

  test("stops at the limits", () => {
    expect(steppedTarget({ ...limits, target: 21 }, 1)).toBeUndefined();
    expect(steppedTarget({ ...limits, target: 20.95 }, 1)).toBe(21);
  });
});

describe("lightView", () => {
  test("knows what can be adjusted", () => {
    const onlySwitch = lightView(entity("on", { supported_color_modes: ["onoff"] }));
    expect(onlySwitch.adjustable).toBe(false);
    const dimmable = lightView(entity("on", { supported_color_modes: ["brightness"] }));
    expect(dimmable).toMatchObject({
      adjustable: true,
      hueSaturation: undefined,
      kelvin: undefined,
    });
  });

  test("shows either a color or a color temperature", () => {
    const attributes = {
      supported_color_modes: ["hs", "color_temp"],
      hs_color: [30, 80],
      color_temp_kelvin: 3000,
      min_color_temp_kelvin: 2000,
    };
    const color = lightView(entity("on", { ...attributes, color_mode: "hs" }));
    expect(color.hueSaturation?.value).toEqual([30, 80]);
    expect(color.kelvin).toEqual({ value: undefined, min: 2000, max: 6500 });
    const white = lightView(entity("on", { ...attributes, color_mode: "color_temp" }));
    expect(white.hueSaturation?.value).toBeUndefined();
    expect(white.kelvin?.value).toBe(3000);
  });

  test("never rounds a dim light down to nothing", () => {
    expect(lightView(entity("on", { brightness: 1 })).brightness).toBe(1);
  });

  test("gives pale colors enough contrast", () => {
    const color = (rgb_color: number[]) => lightView(entity("on", { rgb_color })).color;
    expect(color([255, 0, 0])).toBe("rgb(255, 0, 0)");
    expect(color([255, 255, 255])).toBe("rgb(225, 225, 225)");
    expect(color([255, 204, 204])).toBe("rgb(255, 153, 153)");
  });
});
