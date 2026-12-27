import { afterEach, expect, test, vi } from "vitest";
import { type Connection, createGateway } from "#shared/gateway";
import "#pages/room";
import { FakeConnection, heating, lighting, room } from "./helpers";

afterEach(() => {
  document.body.replaceChildren();
});

const active = (connection: FakeConnection, type: string) =>
  connection.subscriptions.filter(({ message, active }) => active && message["type"] === type);

async function open() {
  const connection = new FakeConnection();
  const element = document.createElement("rp-room");
  element.gateway = createGateway(connection as unknown as Connection);
  element.slug = "living_room";
  document.body.append(element);
  await element.updateComplete;
  const sendRoom = async (value: unknown) => {
    const subscriptions = active(connection, "room_panels/subscribe_room");
    const { slug } = (value ?? {}) as { slug?: string };
    const own = subscriptions.find(({ message }) => message["slug"] === slug);
    (own ?? subscriptions[0])?.emit({ room: value });
    // Subscribing and unsubscribing take a few microtasks.
    await settle();
  };
  /** Home Assistant answers a subscription with all states. */
  const sendStates = async () => {
    active(connection, "subscribe_entities")[0]?.emit({ a: {} });
    await settle();
  };
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    await element.updateComplete;
  };
  const content = () => element.shadowRoot?.querySelector("rp-room-content")?.shadowRoot;
  const tabs = () => element.shadowRoot?.querySelector("rp-tabs")?.shadowRoot;
  return { connection, content, element, sendRoom, sendStates, tabs };
}

const withLight = (name: string) => ({
  lighting: [lighting({ lights: [{ entity: `light.${name.toLowerCase()}`, name, icon: null }] })],
});
const lights = withLight("A");

test("a removed room stops receiving states and can come back", async () => {
  const { connection, content, sendRoom, sendStates } = await open();
  await sendRoom(room({ ...lights }));
  await sendStates();
  expect(active(connection, "subscribe_entities")).toHaveLength(1);

  await sendRoom(null);
  expect(active(connection, "subscribe_entities")).toHaveLength(0);
  expect(content()?.querySelector("rp-lights")).toBeNull();

  await sendRoom(room({ ...lights }));
  await sendStates();
  expect(active(connection, "subscribe_entities")).toHaveLength(1);
  expect(content()?.querySelector("rp-lights")).not.toBeNull();
});

test("a deleted room takes its tabs and notifications with it", async () => {
  const { connection, element, sendRoom, sendStates, tabs } = await open();
  const links = [{ slug: "garden", name: "Garden", icon: null }];
  await sendRoom(room({ ...lights, links }));
  await sendStates();
  await element.updateComplete;
  expect(tabs()).toBeTruthy();
  expect(active(connection, "room_panels/subscribe_notifications")).toHaveLength(1);
  await sendRoom(null);
  await element.updateComplete;
  expect(tabs()).toBeFalsy();
  expect(active(connection, "room_panels/subscribe_notifications")).toHaveLength(0);
  expect(active(connection, "room_panels/subscribe_room")).toHaveLength(1);
});

test("the home decides about the tabs also while another one is open", async () => {
  const { connection, element, sendRoom, sendStates, tabs } = await open();
  const garden = { slug: "garden", name: "Garden", icon: null };
  await sendRoom(room({ ...lights, links: [garden] }));
  await sendStates();
  await element.updateComplete;
  const subscribed = () =>
    active(connection, "room_panels/subscribe_room").map(({ message }) => message["slug"]);
  // The page and its display share one.
  expect(subscribed()).toEqual(["living_room"]);
  tabs()?.querySelector<HTMLElement>('[data-slug="garden"]')?.click();
  await vi.waitFor(() => expect(subscribed()).toEqual(["living_room", "garden"]));

  await sendRoom(room({ ...lights, links: [] }));
  await vi.waitFor(() => expect(subscribed()).toEqual(["living_room"]));
  expect(tabs()).toBeFalsy();
});

test("the room behind a tab can become the home", async () => {
  const { connection, content, element, sendRoom, sendStates, tabs } = await open();
  const garden = { slug: "garden", name: "Garden", icon: null };
  await sendRoom(room({ ...lights, links: [garden] }));
  await sendStates();
  await element.updateComplete;
  tabs()?.querySelector<HTMLElement>('[data-slug="garden"]')?.click();
  await element.updateComplete;
  const pond = { slug: "pond", name: "Pond", icon: null };
  await sendRoom(room({ slug: "garden", ...withLight("B"), links: [pond] }));
  await sendStates();

  // Somebody chooses it in the sidebar of Home Assistant, which keeps the element.
  element.slug = "garden";
  await element.updateComplete;
  await element.updateComplete;
  expect(tabs()?.querySelector('[data-slug="pond"]')).not.toBeNull();
  expect(active(connection, "room_panels/subscribe_room")).toHaveLength(1);

  Object.assign(element, { slug: undefined });
  await vi.waitFor(() => expect(tabs()).toBeFalsy());
  await vi.waitFor(() => expect(content()?.querySelector("rp-lights")).toBeNull());
  expect(active(connection, "room_panels/subscribe_room")).toHaveLength(0);
  expect(active(connection, "subscribe_entities")).toHaveLength(0);
});

test("nothing starts while it is not on the page, and what changed counts afterwards", async () => {
  const { connection, element, sendRoom, sendStates, tabs } = await open();
  const garden = { slug: "garden", name: "Garden", icon: null };
  await sendRoom(room({ ...lights, links: [garden] }));
  await sendStates();
  await element.updateComplete;
  const subscribed = () => connection.subscriptions.filter((subscription) => subscription.active);

  element.remove();
  element.slug = "garden";
  await element.updateComplete;
  await new Promise((resolve) => setTimeout(resolve));
  expect(subscribed()).toHaveLength(0);

  Object.assign(element, { slug: undefined });
  document.body.append(element);
  await element.updateComplete;
  await new Promise((resolve) => setTimeout(resolve));
  // Neither the room from before nor what it was told.
  expect(tabs()).toBeFalsy();
  expect(active(connection, "room_panels/subscribe_notifications")).toHaveLength(0);

  element.slug = "garden";
  await vi.waitFor(() =>
    expect(active(connection, "room_panels/subscribe_room")[0]?.message["slug"]).toBe("garden"),
  );
});

test("what comes of an action stays with the room it belongs to", async () => {
  const { connection, content, element, sendRoom, sendStates, tabs } = await open();
  const answers: { resolve: () => void; reject: () => void }[] = [];
  Object.assign(connection, {
    sendMessagePromise: () =>
      new Promise<void>((resolve, reject) => {
        answers.push({ resolve, reject });
      }),
  });
  const garden = { slug: "garden", name: "Garden", icon: null };
  const script = (name: string) => ({ entity: `script.${name}`, name, icon: null, color: null });
  const icon = async () => {
    const actions = content()?.querySelector("rp-actions");
    await actions?.updateComplete;
    const tile = actions?.shadowRoot?.querySelector("rp-action-tile");
    await tile?.updateComplete;
    return tile?.shadowRoot?.querySelector("rp-icon")?.path;
  };
  await sendRoom(room({ actions: [script("a"), script("b")], links: [garden] }));
  await sendStates();
  await element.updateComplete;
  const usual = await icon();
  const actions = content()?.querySelector("rp-actions");
  for (const tile of actions?.shadowRoot?.querySelectorAll("rp-action-tile") ?? []) {
    tile.shadowRoot?.querySelector("button")?.click();
  }
  await vi.waitFor(() => expect(answers).toHaveLength(2));

  tabs()?.querySelector<HTMLElement>('[data-slug="garden"]')?.click();
  await element.updateComplete;
  await sendRoom(room({ slug: "garden", actions: [script("c")] }));
  await sendStates();
  answers[0]?.resolve();
  answers[1]?.reject();
  await new Promise((resolve) => setTimeout(resolve));
  expect(await icon()).toBe(usual);
  expect(content()?.querySelector('[role="alert"]')).toBeNull();
});

test("everything stops when the page is left", async () => {
  const { connection, element, sendRoom } = await open();
  await sendRoom(room({ ...lights }));
  element.remove();
  await new Promise((resolve) => setTimeout(resolve));
  expect(connection.subscriptions.filter((subscription) => subscription.active)).toEqual([]);
});

test("tabs open other rooms, and only the open one receives states", async () => {
  const { connection, content, element, sendRoom, sendStates, tabs } = await open();
  const links = [{ slug: "garden", name: "Garden", icon: null }];
  const click = async (selector: string) => {
    tabs()?.querySelector<HTMLElement>(selector)?.click();
    await element.updateComplete;
    await new Promise((resolve) => setTimeout(resolve));
  };
  const watched = () =>
    active(connection, "subscribe_entities").map(({ message }) => message["entity_ids"]);
  const current = () => tabs()?.querySelector('[aria-current="page"]');
  await sendRoom(room({ ...lights, links }));
  await sendStates();
  expect(tabs()?.querySelectorAll("button")).toHaveLength(2);
  expect(current()?.getAttribute("aria-label")).toBe("Living room");
  expect(watched()).toEqual([["light.a"]]);

  await click('[data-slug="garden"]');
  await sendRoom(room({ slug: "garden", ...withLight("B") }));
  expect(watched()).toEqual([["light.b"]]);
  // The room before stays until the states are there, so that nothing jumps.
  const shown = () =>
    content()?.querySelector("rp-lights")?.shadowRoot?.querySelector("rp-light-tile")?.light.name;
  expect(shown()).toBe("A");
  await sendStates();
  expect(shown()).toBe("B");
  // The tabs still are those of the room the display belongs to.
  expect(tabs()?.querySelectorAll("button")).toHaveLength(2);
  expect(current()?.getAttribute("data-slug")).toBe("garden");

  await click(".home");
  await sendRoom(room({ ...lights, links }));
  await sendStates();
  expect(watched()).toEqual([["light.a"]]);
  expect(current()?.getAttribute("aria-label")).toBe("Living room");
  expect(content()?.querySelector("rp-lights")).not.toBeNull();
});

test("a room slides in from the side of its tab", async () => {
  const { element, sendRoom, sendStates, tabs } = await open();
  const animate = vi.spyOn(Element.prototype, "animate");
  const start = () => {
    const keyframes = animate.mock.lastCall?.[0] as { transform: string[] } | undefined;
    return keyframes?.transform[0];
  };
  const links = ["garden", "bath"].map((slug) => ({ slug, name: slug, icon: null }));
  const show = async (selector: string, slug: string) => {
    tabs()?.querySelector<HTMLElement>(selector)?.click();
    await element.updateComplete;
    await sendRoom(room({ slug, ...lights }));
    await sendStates();
  };
  await sendRoom(room({ links, ...lights }));
  await sendStates();
  expect(start()).toBe("translateX(0px)");
  await show('[data-slug="bath"]', "bath");
  expect(start()).toBe("translateX(32px)");
  await show('[data-slug="garden"]', "garden");
  expect(start()).toBe("translateX(-32px)");
  // Changes to the open room do not move it.
  const { length } = animate.mock.calls;
  await sendRoom(room({ slug: "garden", lighting: [] }));
  expect(animate).toHaveBeenCalledTimes(length);
  animate.mockRestore();
});

test("nothing can be switched in a room that is about to go", async () => {
  const { content, element, sendRoom, sendStates, tabs } = await open();
  const isInert = () => content()?.querySelector(".stage")?.hasAttribute("inert");
  await sendRoom(room({ ...lights, links: [{ slug: "garden", name: "Garden", icon: null }] }));
  await sendStates();
  expect(isInert()).toBe(false);
  tabs()?.querySelector<HTMLElement>('[data-slug="garden"]')?.click();
  await element.updateComplete;
  await sendRoom(room({ slug: "garden", ...withLight("B") }));
  expect(isInert()).toBe(true);
  await sendStates();
  expect(isInert()).toBe(false);
});

test("a slow room does not keep the page waiting forever", async () => {
  const { content, element, sendRoom, sendStates, tabs } = await open();
  await sendRoom(room({ ...lights, links: [{ slug: "garden", name: "Garden", icon: null }] }));
  await sendStates();
  vi.useFakeTimers();
  try {
    tabs()?.querySelector<HTMLElement>('[data-slug="garden"]')?.click();
    await vi.advanceTimersByTimeAsync(900);
    expect(content()?.querySelector("rp-lights")).not.toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    await element.updateComplete;
    expect(content()?.querySelector("rp-lights")).toBeNull();
    expect(content()?.textContent).toContain("Loading");
  } finally {
    vi.useRealTimers();
  }
  // Without states, it is shown after a while as well.
  await sendRoom(room({ slug: "garden", ...lights }));
  await vi.waitFor(() => expect(content()?.querySelector("rp-lights")).not.toBeNull(), 2_000);
});

test("applies the spacing of the room", async () => {
  const { element, sendRoom } = await open();
  await sendRoom(room({ section_spacing: 7, top_spacing: 0, popup_spacing: 50 }));
  const style = element.shadowRoot?.querySelector<HTMLElement>(".page")?.style;
  expect(style?.getPropertyValue("--rp-section-space")).toBe("7px");
  expect(style?.getPropertyValue("--rp-top-space")).toBe("0px");
  expect(style?.getPropertyValue("--rp-popup-space")).toBe("50px");
  // From an integration that does not know them yet.
  const { section_spacing: _, ...old } = room();
  await sendRoom(old);
  expect(style?.getPropertyValue("--rp-section-space")).toBe("");
  expect(style?.getPropertyValue("--rp-top-space")).toBe("4px");
});

test("rooms behind tabs use the language of the display", async () => {
  const { content, element, sendRoom, sendStates, tabs } = await open();
  const links = [{ slug: "garden", name: "Garden", icon: null }];
  const heading = async () => {
    const lightsElement = content()?.querySelector("rp-lights");
    await lightsElement?.updateComplete;
    return lightsElement?.shadowRoot?.querySelector("rp-section")?.heading;
  };
  await sendRoom(room({ links, ...lights, language: "de" }));
  await sendStates();
  expect(await heading()).toBe("Lichter");
  tabs()?.querySelector<HTMLElement>('[data-slug="garden"]')?.click();
  await element.updateComplete;
  await sendRoom(room({ slug: "garden", ...lights, language: "en" }));
  await sendStates();
  expect(await heading()).toBe("Lichter");
});

test("a room that waits for its states is translated as well", async () => {
  const { content, element, sendRoom, sendStates, tabs } = await open();
  const links = [{ slug: "garden", name: "Garden", icon: null }];
  await sendRoom(room({ links, ...lights, language: "de" }));
  await sendStates();
  tabs()?.querySelector<HTMLElement>('[data-slug="garden"]')?.click();
  await element.updateComplete;
  await sendRoom(room({ slug: "garden", ...lights, language: "en" }));
  // It is the room of the display from now on, in its own language.
  element.slug = "garden";
  await element.updateComplete;
  await sendStates();
  expect(content()?.querySelector("rp-lights")?.session.localize.language).toBe("en");
});

test("shows every light section, in order", async () => {
  const { content, sendRoom, sendStates } = await open();
  const [first] = withLight("A").lighting;
  if (!first) throw new Error("Missing section");
  await sendRoom(room({ lighting: ["Ceiling", "Corner"].map((name) => ({ ...first, name })) }));
  await sendStates();
  const shown = [...(content()?.querySelectorAll("rp-lights") ?? [])];
  await Promise.all(shown.map((element) => element.updateComplete));
  const headings = shown.map((element) => element.shadowRoot?.querySelector("rp-section")?.heading);
  expect(headings).toEqual(["Ceiling", "Corner"]);
});

test("shows every heating section, in order and below each other", async () => {
  const { content, sendRoom, sendStates } = await open();
  const sections = ["Radiator", "Floor"].map((name) => heating({ name, temperature: "sensor.a" }));
  await sendRoom(room({ heating: sections }));
  await sendStates();
  const shown = [...(content()?.querySelectorAll(".column rp-climate") ?? [])];
  expect(shown.map((element) => (element as HTMLElementTagNameMap["rp-climate"]).heating)).toEqual(
    room({ heating: sections }).sections,
  );
});

test("removing the last left-hand section preserves the right-hand section element", async () => {
  const { content, sendRoom, sendStates } = await open();
  const base = room({
    ...lights,
    heating: [heating({ name: "Radiator", temperature: "sensor.a" })],
  });
  await sendRoom(base);
  await sendStates();
  const rightBefore = content()?.querySelector("rp-climate");
  expect(rightBefore).not.toBeNull();

  // Remove the left-hand lights section; the right-hand climate element must stay the same DOM node.
  const withoutLeft = {
    ...base,
    sections: base.sections.filter((s) => s.column === "right"),
  };
  await sendRoom(withoutLeft);
  await sendStates();
  const rightAfter = content()?.querySelector("rp-climate");
  expect(rightAfter).toBe(rightBefore);
});

test("a section for wide displays is neither shown nor followed on a narrow one", async () => {
  const { connection, content, element, sendRoom, sendStates } = await open();
  const host = element.shadowRoot?.querySelector("rp-room-content");
  if (!host) throw new Error("Missing content");
  let width = 480;
  Object.defineProperty(host, "clientWidth", { get: () => width });
  const resize = async (to: number) => {
    width = to;
    host.measure();
    await new Promise((resolve) => setTimeout(resolve));
  };
  const watched = () =>
    active(connection, "subscribe_entities").flatMap(({ message }) => message["entity_ids"]);
  const lamps = (name: string, only?: "wide" | "narrow") => ({
    ...{ id: name, kind: "lights", column: "left", ...(only && { only }) },
    ...lighting({ lights: [{ entity: `light.${name}`, name, icon: null }] }),
  });
  await resize(480);
  const sections = [lamps("always"), lamps("big", "wide"), lamps("small", "narrow")];
  await sendRoom({ ...room({}), sections });
  await sendStates();
  expect(watched()).toEqual(["light.always", "light.small"]);
  expect(content()?.querySelectorAll("rp-lights")).toHaveLength(2);

  await resize(900);
  await sendStates();
  expect(watched()).toEqual(["light.always", "light.big"]);
  // A scroll bar that appears because of it does not hide it again.
  await resize(845);
  expect(watched()).toEqual(["light.always", "light.big"]);
  // What is hidden for a moment has no width.
  await resize(0);
  expect(watched()).toEqual(["light.always", "light.big"]);
  await resize(700);
  expect(watched()).toEqual(["light.always", "light.small"]);
});
