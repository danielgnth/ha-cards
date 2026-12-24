import { mdiPalette } from "@mdi/js";
import type { LitElement } from "lit";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { RoomSession } from "#session";
import "#features";
import { entity, session } from "./helpers";

type Feature = LitElement & { session: RoomSession };

async function mount(tag: string, value: RoomSession): Promise<Feature> {
  const element = document.createElement(tag) as Feature;
  element.session = value;
  document.body.append(element);
  await element.updateComplete;
  return element;
}

const query = (element: Element | null | undefined, selector: string): HTMLElement => {
  const found = element?.shadowRoot?.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`Missing ${selector}`);
  return found;
};

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe("rendering", () => {
  test("only the tile of a changed entity renders again", async () => {
    const covers = ["cover.a", "cover.b"].map((id) => ({ entity: id, name: id, icon: null }));
    const value = session({ covers }, { "cover.a": entity("open"), "cover.b": entity("open") });
    const element = await mount("rp-covers", value);
    const tiles = [...(element.shadowRoot?.querySelectorAll("rp-cover-tile") ?? [])];
    await Promise.all(tiles.map((tile) => tile.updateComplete));
    const updates = [element, ...tiles].map((item) => vi.spyOn(item, "requestUpdate"));

    value.entities.apply(new Map([["cover.b", entity("closed")]]));

    expect(updates.map((spy) => spy.mock.calls.length)).toEqual([0, 0, 1]);
  });

  test("elements stop listening when they are removed", async () => {
    const value = session(
      { lights: [{ entity: "light.a", name: "A", icon: null }] },
      { "light.a": entity("on") },
    );
    const element = await mount("rp-lights", value);
    const tile = query(element, "rp-light-tile") as LitElement & HTMLElement;
    await tile.updateComplete;
    element.remove();
    const update = vi.spyOn(tile, "requestUpdate");
    value.entities.apply(new Map([["light.a", entity("off")]]));
    expect(update).not.toHaveBeenCalled();
  });
});

describe("scenes", () => {
  const scenes = [
    { entity: "scene.on", name: "On", icon: mdiPalette, color: "rgb(1, 2, 3)" },
    { entity: "scene.off", name: "Off", icon: null, color: null },
  ];
  const pressed = (element: Element) =>
    [...(element.shadowRoot?.querySelectorAll("button") ?? [])].map((button) =>
      button.getAttribute("aria-pressed"),
    );

  test("highlights a tapped scene at once and reverts when it fails", async () => {
    let finish: (success: boolean) => void = () => undefined;
    const activateScene = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          finish = resolve;
        }),
    );
    const element = await mount(
      "rp-scenes",
      session(
        { scenes },
        { "scene.on": entity("unknown"), "scene.off": entity("2026-01-01T00:00:00+00:00") },
        { activateScene },
      ),
    );
    expect(pressed(element)).toEqual(["false", "true"]);

    query(element, '[data-entity="scene.on"]').click();
    await element.updateComplete;
    expect(activateScene).toHaveBeenCalledWith("scene.on");
    expect(pressed(element)).toEqual(["true", "false"]);

    finish(false);
    await vi.waitFor(() => expect(pressed(element)).toEqual(["false", "true"]));
  });
});

describe("lights", () => {
  test("two quick taps are not undone by the answer to the first", async () => {
    const setLightPower = vi.fn(async () => true);
    const value = session(
      { lights: [{ entity: "light.a", name: "A", icon: null }] },
      { "light.a": entity("off") },
      { setLightPower },
    );
    const element = await mount("rp-lights", value);
    const tile = query(element, "rp-light-tile") as LitElement & HTMLElement;
    await tile.updateComplete;
    const report = async (state: string) => {
      value.entities.apply(new Map([["light.a", entity(state)]]));
      await tile.updateComplete;
    };
    const isOn = () => query(tile, ".icon").getAttribute("aria-pressed");

    query(tile, ".icon").click();
    await tile.updateComplete;
    query(tile, ".icon").click();
    await tile.updateComplete;
    expect(setLightPower.mock.calls).toEqual([
      ["light.a", true],
      ["light.a", false],
    ]);
    await report("on");
    expect(isOn()).toBe("false");
    await report("off");
    expect(isOn()).toBe("false");
    // The guess is settled, so later changes from elsewhere show again.
    await report("on");
    expect(isOn()).toBe("true");
  });
});

describe("tapping a light", () => {
  const setup = async (modes: string[]) => {
    const setLightPower = vi.fn(async () => true);
    const value = session(
      { lights: [{ entity: "light.a", name: "A", icon: null }] },
      { "light.a": entity("on", { supported_color_modes: modes, brightness: 100 }) },
      { setLightPower },
    );
    const element = await mount("rp-lights", value);
    const tile = query(element, "rp-light-tile") as LitElement & HTMLElement;
    await tile.updateComplete;
    return { element, setLightPower, tile };
  };

  test("opens the popup of a dimmable light", async () => {
    const { element, setLightPower, tile } = await setup(["brightness"]);
    query(tile, ".surface").click();
    await vi.waitFor(() => query(element, "rp-light-dialog"));
    expect(setLightPower).not.toHaveBeenCalled();
    query(element, "rp-light-dialog").dispatchEvent(new CustomEvent("closed"));
    await element.updateComplete;
    expect(element.shadowRoot?.querySelector("rp-light-dialog")).toBeNull();
  });

  test("switches a light without anything to adjust", async () => {
    const { setLightPower, tile } = await setup(["onoff"]);
    query(tile, ".surface").click();
    expect(setLightPower).toHaveBeenCalledWith("light.a", false);
  });
});

describe("climate", () => {
  const ALL_FEATURES = 401;
  const thermostat = (temperature: number) =>
    entity("heat", {
      temperature,
      supported_features: ALL_FEATURES,
      preset_modes: ["eco"],
      preset_mode: "none",
    });
  const setup = async () => {
    vi.useFakeTimers();
    const actions = {
      setClimateTarget: vi.fn(async () => true),
      setClimatePreset: vi.fn(async () => true),
    };
    const states = { "climate.a": thermostat(20), "climate.b": thermostat(10) };
    const value = session({ climate: { entity: "climate.a", presets: [] } }, states, actions);
    await import("../src/features/climate/dialog/climate-dialog");
    const element = await mount("rp-climate-dialog", value);
    return { ...actions, element, value };
  };
  const target = (element: Element) => query(element, ".target").getAttribute("aria-label");

  test("sends quick taps as one command and waits for the thermostat", async () => {
    const { element, value, setClimateTarget } = await setup();
    query(element, '[data-direction="1"]').click();
    query(element, '[data-direction="1"]').click();
    await element.updateComplete;
    expect(target(element)).toBe("21.0 °C");
    expect(setClimateTarget).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(setClimateTarget).toHaveBeenCalledExactlyOnceWith("climate.a", 21);
    // Accepted, but the thermostat has not reported the new target yet.
    expect(target(element)).toBe("21.0 °C");
    value.entities.apply(new Map([["climate.a", thermostat(21)]]));
    await element.updateComplete;
    expect(target(element)).toBe("21.0 °C");
  });

  test("never sends a pending target to another thermostat", async () => {
    const { element, value, setClimateTarget } = await setup();
    query(element, '[data-direction="1"]').click();
    element.session = {
      ...value,
      room: { ...value.room, climate: { entity: "climate.b", presets: [] } },
    };
    await vi.advanceTimersByTimeAsync(1_000);
    expect(setClimateTarget).toHaveBeenCalledExactlyOnceWith("climate.a", 20.5);
    expect(target(element)).toBe("10.0 °C");
  });

  test("a preset replaces a pending target", async () => {
    const { element, setClimateTarget, setClimatePreset } = await setup();
    query(element, '[data-direction="1"]').click();
    query(element, "rp-button-group").dispatchEvent(
      new CustomEvent("choice-pressed", { detail: "eco" }),
    );
    await vi.advanceTimersByTimeAsync(1_000);
    expect(setClimatePreset).toHaveBeenCalledWith("climate.a", "eco");
    expect(setClimateTarget).not.toHaveBeenCalled();
  });

  test("the dial sends its value at once", async () => {
    const { element, setClimateTarget } = await setup();
    const dial = query(element, "rp-dial");
    dial.dispatchEvent(new CustomEvent("slider-moved", { detail: 23.5 }));
    await element.updateComplete;
    expect(target(element)).toBe("23.5 °C");
    expect(setClimateTarget).not.toHaveBeenCalled();
    dial.dispatchEvent(new CustomEvent("slider-moved"));
    dial.dispatchEvent(new CustomEvent("slider-changed", { detail: 23.5 }));
    expect(setClimateTarget).toHaveBeenCalledExactlyOnceWith("climate.a", 23.5);
    await element.updateComplete;
    expect(target(element)).toBe("23.5 °C");
  });

  test("closing the popup does not lose a change", async () => {
    const { element, setClimateTarget } = await setup();
    query(element, '[data-direction="1"]').click();
    element.remove();
    expect(setClimateTarget).toHaveBeenCalledExactlyOnceWith("climate.a", 20.5);
  });

  test("a thermostat without presets shows its target", async () => {
    const thermostat = entity("heat", { temperature: 20, supported_features: ALL_FEATURES });
    const value = session(
      { climate: { entity: "climate.a", presets: [] } },
      { "climate.a": thermostat },
    );
    const element = await mount("rp-climate", value);
    expect(query(element, ".open").textContent).toContain("20.0 °C");
  });

  test("shows a sensor in its own unit", async () => {
    const element = await mount(
      "rp-climate",
      session(
        { temperature: "sensor.a" },
        { "sensor.a": entity("68", { unit_of_measurement: "°F" }) },
      ),
    );
    expect(query(element, '[data-reading="temperature"]').textContent?.trim()).toBe("68.0 °F");
  });
});

describe("clock", () => {
  test("shows the time of the home and follows it", async () => {
    vi.useFakeTimers({ now: new Date("2026-07-01T10:59:30Z") });
    const clock = document.createElement("rp-clock");
    clock.timeZone = "Europe/Berlin";
    document.body.append(clock);
    await clock.updateComplete;
    const time = () => query(clock, "time").textContent;
    expect(time()).toBe("12:59");
    await vi.advanceTimersByTimeAsync(31_000);
    expect(time()).toBe("13:00");
  });

  test("copes with an unknown time zone", async () => {
    const clock = document.createElement("rp-clock");
    clock.timeZone = "Mars/Base";
    document.body.append(clock);
    await clock.updateComplete;
    expect(query(clock, "time").textContent).toMatch(/^\d\d:\d\d$/);
  });
});
