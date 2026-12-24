import { mdiPalette } from "@mdi/js";
import type { LitElement } from "lit";
import { afterEach, describe, expect, test, vi } from "vitest";
import { createRoomActions } from "#gateway";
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
    const covers = ["cover.a", "cover.b"].map((id) => ({
      entity: id,
      name: id,
      icon: null,
      positions: null,
    }));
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

describe("covers", () => {
  const shutter = (state: string, position?: number) =>
    entity(state, { supported_features: 15, current_position: position, device_class: "shutter" });

  const setup = async (
    initial = shutter("open", 30),
    positions: readonly number[] | null = null,
  ) => {
    const cover = { entity: "cover.a", name: "Window", icon: null, positions };
    const callService = vi.fn(async () => undefined);
    const actions = createRoomActions({ callService }, vi.fn());
    const value = session({ covers: [cover] }, { "cover.a": initial }, actions);
    const element = await mount("rp-covers", value);
    const tile = query(element, "rp-cover-tile") as LitElement & HTMLElement;
    await tile.updateComplete;
    const open = async () => {
      query(tile, 'button[aria-haspopup="dialog"]').click();
      return vi.waitFor(() => query(element, "rp-cover-dialog") as LitElement & HTMLElement);
    };
    const report = async (state: string, position?: number) => {
      value.entities.apply(new Map([["cover.a", shutter(state, position)]]));
      await tile.updateComplete;
      await element.shadowRoot?.querySelector("rp-cover-dialog")?.updateComplete;
    };
    const commands = () =>
      [...(tile.shadowRoot?.querySelectorAll<HTMLElement>("[data-command]") ?? [])].map(
        (button) => button.dataset["command"],
      );
    return { element, tile, open, callService, report, commands };
  };
  const windowOf = (dialog: Element) =>
    query(dialog, "rp-cover-window") as HTMLElementTagNameMap["rp-cover-window"];
  const state = (dialog: Element) => query(dialog, ".state").textContent?.trim();
  const hint = (dialog: Element) => query(dialog, ".changed").textContent?.trim();

  test("only the card itself opens the popup, not its buttons", async () => {
    const { element, tile, open, callService } = await setup();
    const selected = vi.fn();
    tile.addEventListener("cover-selected", selected);
    query(tile, '[data-command="open"]').click();
    expect(callService).toHaveBeenLastCalledWith("cover", "open_cover", ["cover.a"]);
    expect(selected).not.toHaveBeenCalled();
    expect(query(tile, ".surface").getAttribute("aria-label")).toBe("Window, Open · 30%");
    const dialog = await open();
    expect(callService).toHaveBeenCalledTimes(1);
    expect(state(dialog)).toBe("Open · 30%");
    query(dialog, "rp-popup").dispatchEvent(new CustomEvent("closed"));
    await element.updateComplete;
    expect(element.shadowRoot?.querySelector("rp-cover-dialog")).toBeNull();
  });

  test("offers to stop while it moves", async () => {
    const { report, commands } = await setup();
    expect(commands()).toEqual(["open", "close"]);
    await report("closing", 20);
    expect(commands()).toEqual(["stop"]);
    await report("open", 15);
    expect(commands()).toEqual(["open", "close"]);
  });

  test("offers to stop shutters that do not report moving", async () => {
    vi.useFakeTimers();
    const { tile, report, commands, callService } = await setup();
    const press = async (command: string) => {
      query(tile, `[data-command="${command}"]`).click();
      await tile.updateComplete;
    };
    await press("close");
    expect(commands()).toEqual(["stop"]);
    await report("open", 10);
    expect(commands()).toEqual(["stop"]);
    await report("closed", 0);
    expect(commands()).toEqual(["open", "close"]);

    await press("open");
    await press("stop");
    expect(callService).toHaveBeenLastCalledWith("cover", "stop_cover", ["cover.a"]);
    expect(commands()).toEqual(["open", "close"]);

    // Nothing was heard of it anymore.
    await press("open");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(commands()).toEqual(["open", "close"]);
  });

  test("offers no stop for shutters that cannot", async () => {
    const { commands } = await setup(entity("opening", { supported_features: 3 }));
    expect(commands()).toEqual(["open", "close"]);
  });

  test("keeps the chosen position through a long move and follows later changes", async () => {
    vi.useFakeTimers();
    const { open, callService, report } = await setup();
    const dialog = await open();
    const view = windowOf(dialog);
    view.dispatchEvent(new CustomEvent("window-dragged", { detail: 80 }));
    await dialog.updateComplete;
    expect([state(dialog), hint(dialog)]).toEqual(["80%", "Currently 30%"]);
    view.dispatchEvent(new CustomEvent("window-dragged", { detail: null }));
    view.dispatchEvent(new CustomEvent("window-changed", { detail: 80 }));
    await dialog.updateComplete;
    expect(callService).toHaveBeenCalledExactlyOnceWith(
      "cover",
      "set_cover_position",
      ["cover.a"],
      { position: 80 },
    );
    expect([state(dialog), hint(dialog)]).toEqual(["Open · 30%", "On the way to 80%"]);
    // Reports nothing for longer than guesses usually last.
    await report("opening", 50);
    for (let second = 0; second < 20; second++) await vi.advanceTimersByTimeAsync(1_000);
    expect([view.value, view.target, view.moving]).toEqual([50, 80, "up"]);
    await report("open", 80);
    expect([view.value, view.target]).toEqual([80, undefined]);
    await report("closing", 65);
    expect([view.value, view.target, view.moving]).toEqual([65, undefined, "down"]);
  });

  test("releases the target on a stop, reversal or missing feedback", async () => {
    const { open, report } = await setup();
    const dialog = await open();
    vi.useFakeTimers();
    const view = windowOf(dialog);
    const pick = () => view.dispatchEvent(new CustomEvent("window-changed", { detail: 90 }));
    pick();
    await report("opening", 50);
    expect(view.target).toBe(90);
    await report("open", 50);
    expect(view.target).toBeUndefined();
    pick();
    await report("opening", 60);
    await report("closing", 55);
    expect(view.target).toBeUndefined();
    // Sent back while it still moves the other way.
    pick();
    await report("closing", 53);
    expect(view.target).toBe(90);
    await vi.advanceTimersByTimeAsync(6_000);
    expect(view.target).toBeUndefined();
  });

  test("keeps the target of a shutter that reports only its position", async () => {
    const { open, report } = await setup();
    const dialog = await open();
    vi.useFakeTimers();
    const view = windowOf(dialog);
    view.dispatchEvent(new CustomEvent("window-changed", { detail: 90 }));
    for (const position of [40, 55, 70]) {
      await vi.advanceTimersByTimeAsync(3_000);
      await report("open", position);
      expect(view.target).toBe(90);
    }
    // It was sent back.
    await report("open", 60);
    expect(view.target).toBeUndefined();
  });

  test("shows positions on the left, the favorites if there are any", async () => {
    const labels = (dialog: Element) =>
      [...(dialog.shadowRoot?.querySelectorAll(".positions button") ?? [])].map((button) =>
        button.textContent?.trim(),
      );
    const usual = await setup();
    const dialog = await usual.open();
    expect(labels(dialog)).toEqual(["Open", "75%", "50%", "25%", "Closed"]);
    query(dialog, '[data-position="25"]').click();
    await dialog.updateComplete;
    expect(usual.callService).toHaveBeenLastCalledWith("cover", "set_cover_position", ["cover.a"], {
      position: 25,
    });
    expect(query(dialog, '[aria-pressed="true"]').dataset["position"]).toBe("25");
    document.body.replaceChildren();

    const own = await setup(shutter("open", 30), [15, 80]);
    expect(labels(await own.open())).toEqual(["80%", "15%"]);
    document.body.replaceChildren();
    const none = await setup(shutter("open", 30), []);
    expect(labels(await none.open())).toEqual([]);
  });

  test("reverts a refused position", async () => {
    const { open, callService } = await setup();
    const dialog = await open();
    const view = windowOf(dialog);
    callService.mockRejectedValueOnce(new Error("Refused"));
    view.dispatchEvent(new CustomEvent("window-changed", { detail: 60 }));
    await dialog.updateComplete;
    expect(view.target).toBe(60);
    await vi.waitFor(() => expect(view.target).toBeUndefined());
  });

  test("only offers commands without a position, and nothing when unavailable", async () => {
    const { open, callService, report } = await setup(shutter("unknown"));
    const dialog = await open();
    expect(dialog.shadowRoot?.querySelector(".positions")).toBeNull();
    expect(windowOf(dialog).interactive).toBe(false);
    expect(state(dialog)).toBe("Unknown");
    query(dialog, '[data-command="open"]').click();
    expect(callService).toHaveBeenCalledExactlyOnceWith("cover", "open_cover", ["cover.a"]);
    await report("unavailable");
    expect(dialog.shadowRoot?.querySelectorAll(".commands button:disabled")).toHaveLength(3);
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
