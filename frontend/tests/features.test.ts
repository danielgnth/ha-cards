import { mdiPalette } from "@mdi/js";
import type { LitElement } from "lit";
import { afterEach, describe, expect, test, vi } from "vitest";
import type {
  EntityState,
  HouseStatus,
  Room,
  RoomHeating,
  RoomLighting,
  RoomPlan,
  StatusRequest,
} from "#domain";
import { createRoomActions } from "#gateway";
import type { RoomSession } from "#session";
import { evenRows } from "#ui";
import "#features";
import { entity, heating, lighting, planLight, planShape, session } from "./helpers";

type Feature = LitElement & { session: RoomSession };

async function mount(tag: string, value: RoomSession, properties = {}): Promise<Feature> {
  const element = document.createElement(tag) as Feature;
  Object.assign(element, properties, { session: value });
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

/** The buttons next to a heading, which are elements of their own. */
const bar = async (element: LitElement) => {
  const found = query(element, "rp-button-bar") as HTMLElementTagNameMap["rp-button-bar"];
  await found.updateComplete;
  const buttons = [...(found.shadowRoot?.querySelectorAll("button") ?? [])];
  return {
    labels: buttons.map((button) => button.textContent?.trim()),
    press: (key: string) => query(found, `[data-key="${key}"]`).click(),
  };
};
const pressHeading = async (element: LitElement) => {
  const section = query(element, "rp-section") as HTMLElementTagNameMap["rp-section"];
  await section.updateComplete;
  query(section, '[aria-haspopup="dialog"]').click();
};

const oneLight = {
  lighting: lighting({ lights: [{ entity: "light.a", name: "A", icon: null }] }),
};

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
    const value = session({}, { "light.a": entity("on") });
    const element = await mount("rp-lights", value, oneLight);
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
    const activate = vi.fn(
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
        { activate },
      ),
    );
    expect(pressed(element)).toEqual(["false", "true"]);

    query(element, '[data-entity="scene.on"]').click();
    await element.updateComplete;
    expect(activate).toHaveBeenCalledWith("scene.on");
    expect(pressed(element)).toEqual(["true", "false"]);

    finish(false);
    await vi.waitFor(() => expect(pressed(element)).toEqual(["false", "true"]));
  });
});

describe("all lights", () => {
  const show = async (count: number, settings: { buttons?: boolean; collapsed?: boolean }) => {
    const lights = ["light.a", "switch.b"]
      .slice(0, count)
      .map((id) => ({ entity: id, name: id, icon: null }));
    const setPower = vi.fn(async () => true);
    const states = {
      "light.a": entity("on", { supported_color_modes: ["brightness"] }),
      "switch.b": entity("on"),
    };
    const section = lighting({
      name: "Corner",
      lights,
      lights_buttons: settings.buttons ?? true,
      lights_collapsed: settings.collapsed ?? false,
    });
    const value = session({}, states, { setPower });
    const element = await mount("rp-lights", value, { lighting: section });
    const tiles = () => [...(element.shadowRoot?.querySelectorAll("rp-light-tile") ?? [])];
    return { element, setPower, tiles, ...(await bar(element)) };
  };

  test("switches all of them, and shows that at once", async () => {
    const { labels, press, setPower, tiles } = await show(2, {});
    expect(labels).toEqual(["All off", "All on"]);
    press("off");
    expect(setPower).toHaveBeenCalledExactlyOnceWith(["light.a", "switch.b"], false);
    await Promise.all(tiles().map((tile) => tile.updateComplete));
    const pressed = tiles().map((tile) => query(tile, "button").getAttribute("aria-pressed"));
    expect(pressed).toEqual(["false", "false"]);
  });

  test("one that cannot be reached is not lit by that", async () => {
    const lights = ["light.a", "light.b"].map((id) => ({ entity: id, name: id, icon: null }));
    const states = { "light.a": entity("off"), "light.b": entity("unavailable") };
    const value = session({}, states, { setPower: vi.fn(async () => true) });
    const element = await mount("rp-lights", value, { lighting: lighting({ lights }) });
    (await bar(element)).press("on");
    const tiles = [...(element.shadowRoot?.querySelectorAll("rp-light-tile") ?? [])];
    await Promise.all(tiles.map((tile) => tile.updateComplete));
    const pressed = tiles.map((tile) => query(tile, "button").getAttribute("aria-pressed"));
    expect(pressed).toEqual(["true", "false"]);
  });

  test("has no buttons if nobody wants them, or for a single light", async () => {
    expect((await show(2, { buttons: false })).labels).toEqual([]);
    expect((await show(1, {})).labels).toEqual([]);
    expect((await show(1, { collapsed: true })).labels).toEqual(["Off", "On"]);
  });

  test("shows only the heading, and the lights in a popup", async () => {
    const { element, tiles } = await show(2, { collapsed: true });
    expect(tiles()).toHaveLength(0);
    await pressHeading(element);
    const popup = await vi.waitFor(() => query(element, "rp-popup"));
    expect((popup as HTMLElementTagNameMap["rp-popup"]).heading).toBe("Corner");
    const [first] = tiles();
    expect(tiles()).toHaveLength(2);
    await first?.updateComplete;
    if (first) query(first, "button").dispatchEvent(new Event("contextmenu"));
    await vi.waitFor(() => query(element, "rp-light-dialog"));
    popup.dispatchEvent(new CustomEvent("closed"));
    await element.updateComplete;
    expect(tiles()).toHaveLength(0);

    // Shown on the page for a while, it does not come back by itself.
    await pressHeading(element);
    await vi.waitFor(() => query(element, "rp-popup"));
    const { lighting: before } = element as unknown as { lighting: RoomLighting };
    Object.assign(element, { lighting: { ...before, lights_collapsed: false } });
    await element.updateComplete;
    Object.assign(element, { lighting: before });
    await element.updateComplete;
    expect(element.shadowRoot?.querySelector("rp-popup")).toBeNull();
  });
});

describe("lights", () => {
  test("two quick taps are not undone by the answer to the first", async () => {
    const setPower = vi.fn(async () => true);
    const value = session({}, { "light.a": entity("off") }, { setPower });
    const element = await mount("rp-lights", value, oneLight);
    const tile = query(element, "rp-light-tile") as LitElement & HTMLElement;
    await tile.updateComplete;
    const report = async (state: string) => {
      value.entities.apply(new Map([["light.a", entity(state)]]));
      await tile.updateComplete;
    };
    const isOn = () => query(tile, "button").getAttribute("aria-pressed");

    query(tile, "button").click();
    await tile.updateComplete;
    query(tile, "button").click();
    await tile.updateComplete;
    expect(setPower.mock.calls).toEqual([
      [["light.a"], true],
      [["light.a"], false],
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

describe("tapping and holding a light", () => {
  const setup = async (modes: string[]) => {
    const setPower = vi.fn(async () => true);
    const value = session(
      {},
      { "light.a": entity("on", { supported_color_modes: modes, brightness: 100 }) },
      { setPower },
    );
    const element = await mount("rp-lights", value, oneLight);
    const tile = query(element, "rp-light-tile") as LitElement & HTMLElement;
    await tile.updateComplete;
    return { element, setPower, tile, value };
  };

  const point = (tile: HTMLElement, type: string, clientX = 0) =>
    query(tile, "button").dispatchEvent(
      new PointerEvent(type, { isPrimary: true, clientX, clientY: 0 }),
    );

  test("says how bright it is, but not that it is on or off", async () => {
    const status = (tile: HTMLElement) =>
      tile.shadowRoot?.querySelector(".status")?.textContent ?? null;
    const label = (tile: HTMLElement) => query(tile, "button").getAttribute("aria-label");
    const { tile, value } = await setup(["brightness"]);
    expect([status(tile), label(tile)]).toEqual(["39%", "A, 39%"]);
    value.entities.apply(new Map([["light.a", entity("on")]]));
    await tile.updateComplete;
    expect([status(tile), label(tile)]).toEqual([null, "A, On"]);
    value.entities.apply(new Map([["light.a", entity("off")]]));
    await tile.updateComplete;
    expect([status(tile), label(tile)]).toEqual([null, "A, Off"]);
    value.entities.apply(new Map([["light.a", entity("unavailable")]]));
    await tile.updateComplete;
    expect(status(tile)).toBe("Unavailable");
  });

  test("a tap switches it, also if it can be dimmed", async () => {
    const { element, setPower, tile } = await setup(["brightness"]);
    point(tile, "pointerdown");
    point(tile, "pointerup");
    query(tile, "button").click();
    expect(setPower).toHaveBeenCalledExactlyOnceWith(["light.a"], false);
    expect(element.shadowRoot?.querySelector("rp-light-dialog")).toBeNull();
  });

  test("holding opens the popup, and letting go does not switch it", async () => {
    const { element, setPower, tile } = await setup(["brightness"]);
    vi.useFakeTimers();
    // This one becomes a scroll.
    point(tile, "pointerdown");
    point(tile, "pointermove", 30);
    vi.advanceTimersByTime(1_000);
    const selected = vi.fn();
    tile.addEventListener("light-selected", selected);
    expect(selected).not.toHaveBeenCalled();
    point(tile, "pointerdown");
    vi.advanceTimersByTime(500);
    expect(selected).toHaveBeenCalledOnce();
    vi.useRealTimers();
    // Android reports it as well.
    query(tile, "button").dispatchEvent(new Event("contextmenu"));
    expect(selected).toHaveBeenCalledOnce();
    query(tile, "button").click();
    await vi.waitFor(() => query(element, "rp-light-dialog"));
    expect(setPower).not.toHaveBeenCalled();
    query(element, "rp-light-dialog").dispatchEvent(new CustomEvent("closed"));
    await element.updateComplete;
    expect(element.shadowRoot?.querySelector("rp-light-dialog")).toBeNull();
  });

  test("a light without anything to adjust has no popup to hold it for", async () => {
    const { setPower, tile } = await setup(["onoff"]);
    query(tile, "button").dispatchEvent(new Event("contextmenu"));
    query(tile, "button").click();
    expect(setPower).toHaveBeenCalledWith(["light.a"], false);
  });
});

describe("the popup of a light", () => {
  const colorful = (attributes = {}) =>
    entity("on", {
      supported_color_modes: ["color_temp", "hs"],
      color_mode: "color_temp",
      color_temp_kelvin: 3000,
      ...attributes,
    });
  const setup = async (control: string, state: EntityState, answer: Promise<boolean>) => {
    const actions = {
      setLightKelvin: vi.fn(() => answer),
      setLightColor: vi.fn(() => answer),
      setLightBrightness: vi.fn(() => answer),
      setPower: vi.fn(() => answer),
    };
    await import("../src/features/lights/dialog/light-dialog");
    const value = session({}, { "light.a": state }, actions);
    const light = { entity: "light.a", name: "A", icon: null };
    const element = await mount("rp-light-dialog", value, { light });
    query(element, "rp-button-group").dispatchEvent(
      new CustomEvent("choice-pressed", { detail: control }),
    );
    await element.updateComplete;
    return { actions, element, entities: value.entities };
  };

  test.each([
    ["color_temp", "rp-slider", "slider-changed", 3000, 4000],
    ["color", "rp-color-wheel", "color-changed", [10, 20], [30, 40]],
    ["brightness", "rp-slider", "slider-changed", 50, 80],
  ])("a refused %s goes back to what the light has", async (control, tag, type, had, wanted) => {
    let refuse: (isDone: boolean) => void = () => undefined;
    const answer = new Promise<boolean>((resolve) => {
      refuse = resolve;
    });
    const inColor = { color_mode: "hs", hs_color: [10, 20] };
    const state = colorful({ brightness: 128, ...(control === "color" && inColor) });
    const { element } = await setup(control, state, answer);
    const shown = () => (query(element, tag) as HTMLElement & { value: unknown }).value;
    expect(shown()).toEqual(had);
    query(element, tag).dispatchEvent(new CustomEvent(type, { detail: wanted }));
    await element.updateComplete;
    expect(shown()).toEqual(wanted);
    refuse(false);
    await answer;
    await new Promise((resolve) => setTimeout(resolve));
    await element.updateComplete;
    expect(shown()).toEqual(had);
  });

  test("shows the first color of a light that was off", async () => {
    const state = entity("off", { supported_color_modes: ["hs"] });
    const { element } = await setup("color", state, new Promise(() => undefined));
    const wheel = query(element, "rp-color-wheel") as HTMLElementTagNameMap["rp-color-wheel"];
    expect(wheel.value).toBeUndefined();
    wheel.dispatchEvent(new CustomEvent("color-changed", { detail: [30, 40] }));
    await element.updateComplete;
    expect(wheel.value).toEqual([30, 40]);
  });

  test("follows a color once the light has reported about the chosen one", async () => {
    const inColor = (...hs_color: number[]) => colorful({ color_mode: "hs", hs_color });
    const answer = new Promise<boolean>(() => undefined);
    const { element, entities } = await setup("color", inColor(10, 20), answer);
    const wheel = query(element, "rp-color-wheel") as HTMLElementTagNameMap["rp-color-wheel"];
    const report = async (state: EntityState) => {
      entities.apply(new Map([["light.a", state]]));
      await element.updateComplete;
      return wheel.value;
    };
    wheel.dispatchEvent(new CustomEvent("color-changed", { detail: [30, 40] }));
    expect(await report(inColor(10, 20))).toEqual([30, 40]);
    // It rounds in its own way.
    await report(inColor(30.2, 39.8));
    expect(await report(inColor(50, 60))).toEqual([50, 60]);
  });

  test("shows no white while it is switched off", async () => {
    const { element } = await setup("color_temp", colorful(), new Promise(() => undefined));
    const slider = query(element, "rp-slider") as HTMLElementTagNameMap["rp-slider"];
    const toggle = async () => {
      query(element, "rp-button-group").dispatchEvent(new CustomEvent("power-pressed"));
      await element.updateComplete;
      return slider.value;
    };
    slider.dispatchEvent(new CustomEvent("slider-changed", { detail: 4000 }));
    await element.updateComplete;
    expect(slider.value).toBe(4000);
    expect(await toggle()).toBeUndefined();
    expect(await toggle()).toBe(3000);
  });

  test("a control does not keep a value of its own", async () => {
    await import("../src/features/lights/dialog/slider");
    const slider = document.createElement("rp-slider");
    slider.value = 40;
    document.body.append(slider);
    await slider.updateComplete;
    const changes: number[] = [];
    slider.addEventListener("slider-changed", (event) =>
      changes.push((event as CustomEvent<number>).detail),
    );
    query(slider, '[role="slider"]').dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowUp" }),
    );
    expect([changes, slider.value]).toEqual([[41], 40]);
  });
});

describe("a floor plan", () => {
  const plan = (overrides: Partial<RoomPlan> = {}): RoomPlan => ({
    name: null,
    tap: "light",
    shapes: [planShape()],
    lights: [
      planLight({ name: "Ceiling", x: 6 }),
      planLight({ entity: "light.b", name: "Desk", x: 18 }),
    ],
    ...overrides,
  });
  const dimmable = (state: string) => entity(state, { supported_color_modes: ["brightness"] });
  const setup = async (value: RoomPlan, states: Record<string, EntityState>) => {
    const actions = { setPower: vi.fn(async () => true), activate: vi.fn(async () => true) };
    const element = await mount("rp-light-plan", session({ plan: value }, states, actions), {
      plan: value,
    });
    const view = query(element, "rp-plan-view") as Feature;
    const all = async (tag: string) => {
      const found = [...(view.shadowRoot?.querySelectorAll<Feature>(tag) ?? [])];
      await Promise.all(found.map((item) => item.updateComplete));
      return found;
    };
    await view.updateComplete;
    return { ...actions, all, element, view };
  };
  const isPressed = (part: Element) => query(part, "button").getAttribute("aria-pressed");
  const glows = (light: Element) => query(light, ".glow").style.opacity !== "0";

  test("a tap switches one light at once, and holding opens its popup", async () => {
    const states = { "light.a": dimmable("off"), "light.b": dimmable("on") };
    const { all, element, setPower } = await setup(plan(), states);
    const [ceiling, desk] = await all("rp-plan-light");
    if (!ceiling || !desk) throw new Error("Missing lights");
    expect([glows(ceiling), glows(desk)]).toEqual([false, true]);
    query(ceiling, "button").click();
    await ceiling.updateComplete;
    expect(setPower).toHaveBeenCalledExactlyOnceWith(["light.a"], true);
    expect([glows(ceiling), isPressed(ceiling)]).toEqual([true, "true"]);

    query(desk, "button").dispatchEvent(new Event("contextmenu"));
    await vi.waitFor(() => query(element, "rp-light-dialog"));
    const dialog = query(element, "rp-light-dialog") as HTMLElementTagNameMap["rp-light-dialog"];
    expect(dialog.light.entity).toBe("light.b");
  });

  test("a tap switches a whole room, and holding lists its lights", async () => {
    const shapes = [
      planShape({ name: "Living room" }),
      planShape({ name: "Shed", kind: "building", x: 20, width: 4, height: 4 }),
    ];
    const states = { "light.a": dimmable("on"), "light.b": dimmable("off") };
    const { all, element, setPower } = await setup(plan({ tap: "room", shapes }), states);
    const [living, ...others] = await all("rp-plan-room");
    if (!living) throw new Error("Missing room");
    expect(others).toEqual([]);
    expect(query(living, ".count").textContent).toBe("1/2");
    // One is on, so all go off.
    query(living, "button").click();
    expect(setPower).toHaveBeenCalledExactlyOnceWith(["light.a", "light.b"], false);
    expect((await all("rp-plan-light")).map(glows)).toEqual([false, false]);
    await living.updateComplete;
    expect(isPressed(living)).toBe("false");

    query(living, "button").dispatchEvent(new Event("contextmenu"));
    await vi.waitFor(() => query(element, "rp-popup"));
    const popup = query(element, "rp-popup") as HTMLElementTagNameMap["rp-popup"];
    expect(popup.heading).toBe("Living room");
    expect(element.shadowRoot?.querySelectorAll("rp-light-tile")).toHaveLength(2);
  });

  test("the list of a room closes when the plan becomes another one", async () => {
    const value = plan({ tap: "room" });
    const states = { "light.a": dimmable("on"), "light.b": dimmable("off") };
    const { all, element } = await setup(value, states);
    const [living] = await all("rp-plan-room");
    if (living) query(living, "button").dispatchEvent(new Event("contextmenu"));
    await vi.waitFor(() => query(element, "rp-popup"));
    Object.assign(element, { plan: { ...value, lights: [planLight({ entity: "light.c" })] } });
    await element.updateComplete;
    expect(element.shadowRoot?.querySelector("rp-popup")).toBeNull();
  });

  test("a light outside of all rooms is switched by itself", async () => {
    const lights = [planLight({ x: 4 }), planLight({ entity: "light.b", x: 20 })];
    const value = plan({ tap: "room", shapes: [planShape({ width: 10 })], lights });
    const states = { "light.a": entity("off"), "light.b": entity("off") };
    const { all, setPower } = await setup(value, states);
    const [inside, outside] = await all("rp-plan-light");
    expect(inside?.shadowRoot?.querySelector("button")).toBeNull();
    if (outside) query(outside, "button").click();
    expect(setPower).toHaveBeenCalledExactlyOnceWith(["light.b"], true);
  });

  test("a room with a single switch has nothing to open", async () => {
    const value = plan({ tap: "room", lights: [planLight({ entity: "switch.a" })] });
    const { all, element } = await setup(value, { "switch.a": entity("on") });
    const [living] = await all("rp-plan-room");
    if (!living) throw new Error("Missing room");
    expect(query(living, "button").hasAttribute("aria-haspopup")).toBe(false);
    query(living, "button").dispatchEvent(new Event("contextmenu"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(element.shadowRoot?.querySelector("rp-popup, rp-light-dialog")).toBeNull();
  });

  test("a single light of a room opens without a list", async () => {
    const value = plan({ tap: "room", lights: [planLight()] });
    const { all, element } = await setup(value, { "light.a": dimmable("on") });
    const [living] = await all("rp-plan-room");
    if (living) query(living, "button").dispatchEvent(new Event("contextmenu"));
    await vi.waitFor(() => query(element, "rp-light-dialog"));
    expect(element.shadowRoot?.querySelector("rp-light-tile")).toBeNull();
  });

  test("an area can run something instead", async () => {
    const terrace = planShape({ kind: "area", name: "Terrace", action: "scene.evening" });
    const states = { "light.a": entity("on"), "light.b": entity("unavailable") };
    const { activate, view } = await setup(plan({ shapes: [planShape(), terrace] }), states);
    query(view, '[aria-label="Terrace"]').click();
    expect(activate).toHaveBeenCalledExactlyOnceWith("scene.evening");
    const whole = await setup(plan({ tap: "room", shapes: [terrace], lights: [] }), states);
    const [room] = await whole.all("rp-plan-room");
    if (!room) throw new Error("Missing room");
    query(room, "button").click();
    expect(whole.activate).toHaveBeenCalledOnce();
    expect(whole.setPower).not.toHaveBeenCalled();
    // It is not a light, so "all on" does not light it.
    const drawing = whole.view as HTMLElementTagNameMap["rp-plan-view"];
    drawing.expect(true, Promise.resolve(true));
    await room.updateComplete;
    expect([isPressed(room), query(room, "button").className.trim()]).toEqual([null, ""]);
  });

  test("its buttons switch all lights, except for what cannot be reached", async () => {
    const states = { "light.a": entity("off"), "light.b": entity("unavailable") };
    const { all, element, setPower } = await setup(plan(), states);
    (await bar(element)).press("on");
    expect(setPower).toHaveBeenCalledExactlyOnceWith(["light.a", "light.b"], true);
    expect((await all("rp-plan-light")).map(glows)).toEqual([true, false]);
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
      await element.updateComplete;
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
    await element.updateComplete;
    await tile.updateComplete;
    expect(query(tile, ".surface").getAttribute("aria-label")).toBe("Window, Opening");
    const dialog = await open();
    expect(callService).toHaveBeenCalledTimes(1);
    // The popup knows of the command as well.
    expect([state(dialog), hint(dialog)]).toEqual(["Open", "Opening · Currently 30%"]);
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
    const { element, tile, report, commands, callService } = await setup();
    const press = async (command: string) => {
      query(tile, `[data-command="${command}"]`).click();
      await element.updateComplete;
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
    await vi.advanceTimersByTimeAsync(60_000);
    expect(commands()).toEqual(["open", "close"]);
  });

  describe("with only the heading", () => {
    const covers = ["cover.a", "cover.b"].map((id) => ({
      entity: id,
      name: id,
      icon: null,
      positions: null,
    }));
    const action = { entity: "scene.half", name: null, icon: null };
    const states = {
      "cover.a": shutter("open", 30),
      "cover.b": shutter("open", 30),
      "scene.half": entity("unknown", { friendly_name: "Half" }),
    };
    const show = async (count: number, isCollapsed: boolean) => {
      const activate = vi.fn(async () => true);
      const shown = covers.slice(0, count);
      const room = {
        covers: shown,
        cover_targets: shown.map((cover) => cover.entity),
        cover_actions: [action],
        covers_collapsed: isCollapsed,
      };
      const element = await mount("rp-covers", session(room, states, { activate }));
      const { labels, press } = await bar(element);
      const tiles = () => element.shadowRoot?.querySelectorAll("rp-cover-tile").length;
      return { activate, element, labels, press, tiles };
    };

    test("shows all covers in a popup, and one of them in its own", async () => {
      const { activate, element, labels, press, tiles } = await show(2, true);
      expect([tiles(), labels]).toEqual([0, ["Close all", "Open all", "Half"]]);
      press("scene.half");
      expect(activate).toHaveBeenCalledExactlyOnceWith("scene.half");
      await pressHeading(element);
      const popup = await vi.waitFor(() => query(element, "rp-popup"));
      expect(tiles()).toBe(2);
      query(query(element, "rp-cover-tile"), ".surface").click();
      await vi.waitFor(() => query(element, "rp-cover-dialog"));
      popup.dispatchEvent(new CustomEvent("closed"));
      await element.updateComplete;
      expect(tiles()).toBe(0);
    });

    test("opens the popup of a single cover directly", async () => {
      const { element, labels } = await show(1, true);
      expect(labels).toEqual(["Close", "Open", "Half"]);
      await pressHeading(element);
      await vi.waitFor(() => query(element, "rp-cover-dialog"));
      expect(element.shadowRoot?.querySelector("rp-popup")).toBeNull();
    });

    test("a single cover that is shown needs no buttons for all", async () => {
      const { labels, tiles } = await show(1, false);
      expect([tiles(), labels]).toEqual([1, ["Half"]]);
    });

    test("a slower variant of the one that is shown keeps its buttons", async () => {
      const room = { covers: covers.slice(0, 1), cover_targets: ["cover.a_slow"] };
      const element = await mount("rp-covers", session(room, states));
      expect((await bar(element)).labels).toEqual(["Close", "Open"]);
    });
  });

  test("offers no stop for shutters that cannot", async () => {
    const { commands } = await setup(entity("opening", { supported_features: 3 }));
    expect(commands()).toEqual(["open", "close"]);
  });

  /** The slider of the window, 100 px high. */
  const touch = (dialog: Element) => {
    const slider = query(windowOf(dialog), '[role="slider"]');
    const area = query(windowOf(dialog), ".area");
    vi.spyOn(area, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 100, 100));
    Object.defineProperty(area, "offsetHeight", { value: 100 });
    slider.setPointerCapture = vi.fn();
    return async (type: string, height: number) => {
      const init = { pointerId: 1, isPrimary: true, clientX: 50, clientY: height };
      slider.dispatchEvent(new PointerEvent(type, init));
      await (dialog.getRootNode() as ShadowRoot & { host: LitElement }).host.updateComplete;
      await (dialog as LitElement).updateComplete;
      await windowOf(dialog).updateComplete;
    };
  };
  const drawnAt = (dialog: Element) =>
    Math.round(
      100 - 100 * Number(query(windowOf(dialog), ".way").style.getPropertyValue("--covered")),
    );

  test("follows the finger and stays where it lets go", async () => {
    vi.useFakeTimers();
    const { tile, open, callService, report } = await setup();
    const dialog = await open();
    await windowOf(dialog).updateComplete;
    const finger = touch(dialog);
    await finger("pointerdown", 41);
    await finger("pointermove", 31);
    expect(callService).not.toHaveBeenCalled();
    expect([state(dialog), hint(dialog)]).toEqual(["80%", "Currently 30%"]);
    // Reports do not pull it from under the finger.
    await report("open", 31);
    expect([state(dialog), hint(dialog)]).toEqual(["80%", "Currently 31%"]);
    await finger("pointerup", 31);
    expect(callService).toHaveBeenCalledExactlyOnceWith(
      "cover",
      "set_cover_position",
      ["cover.a"],
      { position: 80 },
    );
    expect(drawnAt(dialog)).toBe(80);
    expect([state(dialog), hint(dialog)]).toEqual(["80%", "Opening · Currently 31%"]);
    expect(query(tile, ".status").textContent).toBe("Opening → 80%");
    // Nothing for a long time, and then not exactly what was asked for.
    await vi.advanceTimersByTimeAsync(50_000);
    expect(drawnAt(dialog)).toBe(80);
    await report("open", 79);
    expect([drawnAt(dialog), state(dialog)]).toEqual([79, "Open · 79%"]);
    await vi.advanceTimersByTimeAsync(5_000);
    await report("closing", 65);
    expect([drawnAt(dialog), state(dialog)]).toEqual([65, "Closing · 65%"]);
  });

  test("a canceled touch changes nothing", async () => {
    const { open, callService, report } = await setup();
    const dialog = await open();
    await windowOf(dialog).updateComplete;
    const finger = touch(dialog);
    await finger("pointerdown", 80);
    await finger("pointercancel", 80);
    expect(state(dialog)).toBe("Open · 30%");
    await finger("pointerdown", 80);
    await report("unavailable");
    await report("open", 30);
    await windowOf(dialog).updateComplete;
    expect([drawnAt(dialog), state(dialog)]).toEqual([30, "Open · 30%"]);
    expect(callService).not.toHaveBeenCalled();
  });

  test("shows positions on the left, the favorites if there are any", async () => {
    const labels = (dialog: Element) =>
      [...(dialog.shadowRoot?.querySelectorAll(".positions button") ?? [])].map((button) =>
        button.textContent?.trim(),
      );
    const usual = await setup();
    const dialog = await usual.open();
    expect(labels(dialog)).toEqual(["75%", "50%", "25%"]);
    query(dialog, '[data-position="25"]').click();
    await usual.element.updateComplete;
    await dialog.updateComplete;
    expect(usual.callService).toHaveBeenLastCalledWith("cover", "set_cover_position", ["cover.a"], {
      position: 25,
    });
    expect(query(dialog, '[aria-pressed="true"]').dataset["position"]).toBe("25");
    document.body.replaceChildren();

    const own = await setup(shutter("open", 30), [0, 15, 80, 100]);
    expect(labels(await own.open())).toEqual(["80%", "15%"]);
    document.body.replaceChildren();
    const none = await setup(shutter("open", 30), []);
    expect(labels(await none.open())).toEqual([]);
  });

  test("reverts a refused position", async () => {
    const { element, open, callService } = await setup();
    const dialog = await open();
    const view = windowOf(dialog);
    callService.mockRejectedValueOnce(new Error("Refused"));
    view.dispatchEvent(new CustomEvent("window-changed", { detail: 60 }));
    await element.updateComplete;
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
  const climate = { entity: "climate.a", presets: [] };
  const section = (overrides: Partial<RoomHeating>, states: Record<string, EntityState>) =>
    mount("rp-climate", session({}, states), { heating: heating(overrides) });
  const setup = async () => {
    vi.useFakeTimers();
    const actions = {
      setClimateTarget: vi.fn(async () => true),
      setClimatePreset: vi.fn(async () => true),
    };
    const states = { "climate.a": thermostat(20), "climate.b": thermostat(10) };
    const value = session({}, states, actions);
    await import("../src/features/climate/dialog/climate-dialog");
    const element = await mount("rp-climate-dialog", value, { climate });
    return { ...actions, element, value };
  };
  const target = (element: Element) => query(element, ".target").getAttribute("aria-label");

  test("shows the target next to the temperature, unless switched off", async () => {
    const show = async (state: string, isWanted = true) => {
      const states = {
        "climate.a": entity(state, { current_temperature: 20.3, temperature: 21 }),
      };
      const element = await section({ climate, climate_target: isWanted }, states);
      return element.shadowRoot?.querySelector('[data-reading="target"]')?.textContent?.trim();
    };
    expect(await show("heat")).toBe("→ 21.0 °C");
    expect(await show("heat", false)).toBeUndefined();
    expect(await show("off")).toBeUndefined();
  });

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
    const { element, setClimateTarget } = await setup();
    query(element, '[data-direction="1"]').click();
    Object.assign(element, { climate: { entity: "climate.b", presets: [] } });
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
    const element = await section({ climate }, { "climate.a": thermostat });
    expect(query(element, ".open").textContent).toContain("20.0 °C");
  });

  test("the name is the heading, also of the popup", async () => {
    const states = { "climate.a": thermostat(20) };
    const heading = (element: Element) =>
      (query(element, "rp-section") as HTMLElement & { heading: string }).heading;
    expect(heading(await section({ climate }, states))).toBe("Heating");

    const element = await section({ climate, name: "Floor" }, states);
    expect(heading(element)).toBe("Floor");
    query(element, "rp-section").dispatchEvent(new CustomEvent("heading-pressed"));
    await vi.waitFor(() => query(element, "rp-climate-dialog"));
    const dialog = query(element, "rp-climate-dialog") as Feature;
    await dialog.updateComplete;
    expect((query(dialog, "rp-popup") as HTMLElement & { heading: string }).heading).toBe("Floor");
  });

  test("the popup closes when the section gets another thermostat", async () => {
    const setClimateTarget = vi.fn(async () => true);
    const value = session(
      {},
      { "climate.a": thermostat(20), "climate.b": thermostat(10) },
      { setClimateTarget },
    );
    const element = await mount("rp-climate", value, { heating: heating({ climate }) });
    query(element, "rp-section").dispatchEvent(new CustomEvent("heading-pressed"));
    const dialog = (await vi.waitFor(() => query(element, "rp-climate-dialog"))) as Feature;
    await dialog.updateComplete;
    query(dialog, '[data-direction="1"]').click();
    // Somebody saves another order meanwhile.
    const other = { entity: "climate.b", presets: [] };
    Object.assign(element, { heating: heating({ climate: other }) });
    await element.updateComplete;
    expect(element.shadowRoot?.querySelector("rp-climate-dialog")).toBeNull();
    expect(setClimateTarget).toHaveBeenCalledExactlyOnceWith("climate.a", 20.5);
  });

  test("the popup does not open again by itself", async () => {
    const value = session({}, { "climate.a": thermostat(20) });
    const element = await mount("rp-climate", value, { heating: heating({ climate }) });
    query(element, "rp-section").dispatchEvent(new CustomEvent("heading-pressed"));
    await vi.waitFor(() => query(element, "rp-climate-dialog"));
    for (const state of [entity("unavailable"), thermostat(20)]) {
      value.entities.apply(new Map([["climate.a", state]]));
      await element.updateComplete;
    }
    expect(element.shadowRoot?.querySelector("rp-climate-dialog")).toBeNull();
  });

  test("shows a sensor in its own unit", async () => {
    const element = await section(
      { temperature: "sensor.a" },
      { "sensor.a": entity("68", { unit_of_measurement: "°F" }) },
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
    // An update that was still pending does not wake it up again.
    clock.requestUpdate();
    clock.remove();
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  test("copes with an unknown time zone", async () => {
    const clock = document.createElement("rp-clock");
    clock.timeZone = "Mars/Base";
    document.body.append(clock);
    await clock.updateComplete;
    expect(query(clock, "time").textContent).toMatch(/^\d\d:\d\d$/);
  });
});

test("tabs can show only icons", async () => {
  const element = document.createElement("rp-tabs");
  element.links = [{ slug: "garden", name: "Garden", icon: "M0" }];
  element.localize = session({}).localize;
  document.body.append(element);
  await element.updateComplete;
  const tab = () => query(element, '[data-slug="garden"]');
  expect(tab().textContent?.trim()).toBe("Garden");
  element.hasNames = false;
  await element.updateComplete;
  expect(tab().textContent?.trim()).toBe("");
  expect(tab().getAttribute("aria-label")).toBe("Garden");
});

describe("actions", () => {
  const show = async (
    room: Partial<Room>,
    states: Record<string, EntityState>,
    actions: object,
  ) => {
    const element = await mount("rp-actions", session(room, states, actions));
    const tiles = [...(element.shadowRoot?.querySelectorAll("rp-action-tile") ?? [])];
    await Promise.all(tiles.map((tile) => tile.updateComplete));
    return tiles;
  };
  const action = (id: string) => ({ entity: id, name: null, icon: null, color: null });

  test("a mode shows whether it is on, and is switched", async () => {
    const setPower = vi.fn(async () => true);
    const states = { "input_boolean.guests": entity("off", { friendly_name: "Guest mode" }) };
    const [tile] = await show({ actions: [action("input_boolean.guests")] }, states, { setPower });
    if (!tile) throw new Error("Missing tile");
    expect(query(tile, ".status").textContent).toBe("Off");
    query(tile, "button").click();
    await tile.updateComplete;
    expect(setPower).toHaveBeenCalledExactlyOnceWith(["input_boolean.guests"], true);
    expect(query(tile, "button").getAttribute("aria-pressed")).toBe("true");
  });

  test("something that runs once says when it worked", async () => {
    const activate = vi.fn(async (id: string) => id === "script.good");
    const tiles = await show(
      { actions: [action("script.good"), action("script.bad")] },
      {},
      { activate },
    );
    const icons = () =>
      tiles.map((tile) => (query(tile, "rp-icon") as HTMLElementTagNameMap["rp-icon"]).path);
    const before = icons();
    for (const tile of tiles) query(tile, "button").click();
    await vi.waitFor(() => expect(icons()[0]).not.toBe(before[0]));
    expect(icons()[1]).toBe(before[1]);
  });

  test("actions for the house command what is in the rooms", async () => {
    const setPower = vi.fn(async () => true);
    const commandCovers = vi.fn(async () => true);
    const tiles = await show(
      {
        house_actions: [
          { key: "lights_off", targets: ["light.a", "switch.b"] },
          { key: "covers_open", targets: ["cover.a"] },
        ],
      },
      {},
      { setPower, commandCovers },
    );
    expect(tiles.map((tile) => query(tile, ".name").textContent)).toEqual([
      "All lights off",
      "Open all shutters",
    ]);
    for (const tile of tiles) query(tile, "button").click();
    expect(setPower).toHaveBeenCalledExactlyOnceWith(["light.a", "switch.b"], false);
    expect(commandCovers).toHaveBeenCalledExactlyOnceWith(["cover.a"], "open");
  });
});

test("the status of the house is counted, listed in a popup and followed", async () => {
  const stop = vi.fn();
  let send: (status: HouseStatus) => void = () => undefined;
  const watchStatus = vi.fn((_request: StatusRequest, onStatus: typeof send) => {
    send = onStatus;
    return stop;
  });
  const status: StatusRequest = {
    checks: ["batteries", "openings"],
    battery_below: 20,
    ignored: [],
  };
  const element = await mount("rp-status", session({ status }, {}, {}, { watchStatus }));
  const texts = () =>
    [...(element.shadowRoot?.querySelectorAll(".status") ?? [])].map((node) => node.textContent);
  expect(texts()).toEqual(["…", "…"]);
  query(element, '[data-check="openings"]').click();
  await vi.waitFor(() => query(element, "rp-popup"));
  expect(query(element, "rp-popup").textContent?.trim()).toBe("…");
  const remote = {
    entity: "sensor.a",
    name: "Remote",
    area: "Kitchen",
    value: 7.6,
    unclear: false,
  };
  send({ batteries: [remote], openings: [] });
  await element.updateComplete;
  expect(texts()).toEqual(["1 low", "All closed"]);

  query(element, '[data-check="batteries"]').click();
  await vi.waitFor(() => query(element, "li"));
  expect(query(element, "li").textContent?.replace(/\s+/g, " ").trim()).toBe("Remote Kitchen 8%");
  // It is solved while somebody looks at it.
  send({ batteries: [], openings: [] });
  await element.updateComplete;
  expect(query(element, "rp-popup").textContent?.trim()).toBe("OK");
  // Nobody knows about one that is offline, but it is not low either.
  send({ batteries: [{ ...remote, value: null, unclear: true }], openings: [] });
  await element.updateComplete;
  expect(texts()).toEqual(["1 unavailable", "All closed"]);
  expect(query(element, "li").textContent).toContain("Unavailable");
  expect(watchStatus).toHaveBeenCalledOnce();
  element.remove();
  expect(stop).toHaveBeenCalledOnce();
});

test("a video that ends later goes on with pictures, and with the current token", async () => {
  await import("../src/features/cameras/dialog/camera-dialog");
  let fail: () => void = () => undefined;
  const streamConfig = () =>
    new Promise<never>((_resolve, reject) => {
      fail = () => reject(new Error());
    });
  const camera = (access_token: string) => entity("idle", { access_token });
  const value = session({}, { "camera.a": camera("one") }, {}, { streamConfig });
  const element = await mount("rp-camera-dialog", value, {
    camera: { entity: "camera.a", name: "Door", icon: null },
  });
  const url = () => (query(element, "img") as HTMLImageElement).src;
  value.entities.apply(new Map([["camera.a", camera("two")]]));
  fail();
  await vi.waitFor(() => expect(url()).toContain("camera_proxy_stream/camera.a?token=two"));
  // The stream goes on.
  value.entities.apply(new Map([["camera.a", camera("three")]]));
  await element.updateComplete;
  expect(url()).toContain("token=two");
});

test("a camera shows a new picture now and then, and with the current token", async () => {
  vi.useFakeTimers();
  const cameras = [{ entity: "camera.a", name: "Door", icon: null }];
  const camera = (access_token: string) => entity("idle", { access_token });
  const value = session({ cameras }, { "camera.a": camera("one") });
  const element = await mount("rp-cameras", value);
  const tile = query(element, "rp-camera-tile") as HTMLElementTagNameMap["rp-camera-tile"];
  await tile.updateComplete;
  const image = () => query(tile, "img") as HTMLImageElement;
  const first = image().src;
  expect(first).toContain("/api/camera_proxy/camera.a?token=one");
  value.entities.apply(new Map([["camera.a", camera("two")]]));
  // The first picture is not there yet, so nothing else is asked for.
  await vi.advanceTimersByTimeAsync(10_000);
  expect(image().src).toBe(first);
  image().dispatchEvent(new Event("load"));
  await vi.advanceTimersByTimeAsync(10_000);
  await tile.updateComplete;
  expect(image().src).toContain("token=two");
});

test("buttons share their lines evenly", () => {
  const columns = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((count) => /\/ (\d+)/.exec(evenRows(count))?.[1]);
  expect(columns.join("")).toBe("123433443");
  expect(evenRows(4, 3)).toContain("/ 2");
});

test("a click beside a popup closes it, but not the one that ends the press before", async () => {
  vi.useFakeTimers();
  const popup = document.createElement("rp-popup");
  document.body.append(popup);
  await popup.updateComplete;
  const closed = vi.fn();
  popup.addEventListener("closed", closed);
  const dialog = query(popup, "dialog");
  dialog.click();
  vi.advanceTimersByTime(1_000);
  expect(closed).not.toHaveBeenCalled();
  dialog.dispatchEvent(new PointerEvent("pointerdown", { isPrimary: true }));
  dialog.click();
  vi.advanceTimersByTime(1_000);
  expect(closed).toHaveBeenCalledOnce();
});

test("a camera is not loaded again because something else changed", async () => {
  const camera = () => ({ entity: "camera.a", name: "Door", icon: null });
  const states = { "camera.a": entity("idle", { access_token: "1" }) };
  const value = session({}, states);
  const tile = await mount("rp-camera-tile", value, { camera: camera() });
  const source = () => query(tile, "img").getAttribute("src");
  const before = source();
  await new Promise((resolve) => setTimeout(resolve, 5));
  Object.assign(tile, { camera: camera() });
  await tile.updateComplete;
  expect(source()).toBe(before);
  // Not while it is gone either, and with the token of now when it comes back.
  tile.remove();
  await tile.updateComplete;
  expect(source()).toBe(before);
  value.entities.apply(new Map([["camera.a", entity("idle", { access_token: "2" })]]));
  document.body.append(tile);
  await tile.updateComplete;
  expect(source()).toContain("token=2");
  Object.assign(tile, { camera: { ...camera(), entity: "camera.b" } });
  await tile.updateComplete;
  expect(tile.shadowRoot?.querySelector("img")).toBeNull();
});

test("a camera can be opened again after its card was taken out of the page", async () => {
  const camera = { entity: "camera.a", name: "Door", icon: null };
  const states = { "camera.a": entity("idle", { access_token: "1" }) };
  const house = { streamConfig: async () => Promise.reject() };
  const element = await mount("rp-cameras", session({ cameras: [camera] }, states, {}, house));
  const popup = () => query(element, "rp-camera-popup") as HTMLElementTagNameMap["rp-camera-popup"];
  const tile = () => query(element, "rp-camera-tile") as HTMLElementTagNameMap["rp-camera-tile"];
  const open = async () => {
    tile().dispatchEvent(new CustomEvent("camera-selected"));
    await element.updateComplete;
    await vi.waitFor(() => query(popup(), "rp-camera-dialog"));
  };
  await open();
  element.remove();
  document.body.append(element);
  await element.updateComplete;
  expect(tile().isPaused).toBe(false);
  await open();
});
