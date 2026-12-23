import { afterEach, expect, test } from "vitest";
import { type Connection, createGateway } from "#gateway";
import "#room";
import { FakeConnection, room } from "./helpers";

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
    active(connection, "room_panels/subscribe_room")[0]?.emit({ room: value });
    // Subscribing and unsubscribing take a few microtasks.
    await new Promise((resolve) => setTimeout(resolve));
    await element.updateComplete;
  };
  const content = () => element.shadowRoot?.querySelector("rp-room-content")?.shadowRoot;
  const tabs = () => element.shadowRoot?.querySelector("rp-tabs")?.shadowRoot;
  return { connection, content, element, sendRoom, tabs };
}

const lights = [{ entity: "light.a", name: "A", icon: null }];

test("a removed room stops receiving states and can come back", async () => {
  const { connection, content, sendRoom } = await open();
  await sendRoom(room({ lights }));
  expect(active(connection, "subscribe_entities")).toHaveLength(1);

  await sendRoom(null);
  expect(active(connection, "subscribe_entities")).toHaveLength(0);
  expect(content()?.querySelector("rp-lights")).toBeNull();

  await sendRoom(room({ lights }));
  expect(active(connection, "subscribe_entities")).toHaveLength(1);
  expect(content()?.querySelector("rp-lights")).not.toBeNull();
});

test("everything stops when the page is left", async () => {
  const { connection, element, sendRoom } = await open();
  await sendRoom(room({ lights }));
  element.remove();
  await new Promise((resolve) => setTimeout(resolve));
  expect(connection.subscriptions.filter((subscription) => subscription.active)).toEqual([]);
});

test("tabs open other rooms, and only the open one receives states", async () => {
  const { connection, content, element, sendRoom, tabs } = await open();
  const links = [{ slug: "garden", name: "Garden", icon: null }];
  const click = async (selector: string) => {
    tabs()?.querySelector<HTMLElement>(selector)?.click();
    await element.updateComplete;
    await new Promise((resolve) => setTimeout(resolve));
  };
  const watched = () =>
    active(connection, "subscribe_entities").map(({ message }) => message["entity_ids"]);
  await sendRoom(room({ lights, links }));
  expect(tabs()?.querySelector(".back")).toBeNull();
  expect(watched()).toEqual([["light.a"]]);

  await click('[data-slug="garden"]');
  await sendRoom(room({ slug: "garden", lights: [{ entity: "light.b", name: "B", icon: null }] }));
  expect(watched()).toEqual([["light.b"]]);
  // The tabs still are those of the room the display belongs to.
  expect(tabs()?.querySelector('[data-slug="garden"]')?.getAttribute("aria-current")).toBe("page");

  await click(".back");
  await sendRoom(room({ lights, links }));
  expect(watched()).toEqual([["light.a"]]);
  expect(tabs()?.querySelector(".back")).toBeNull();
  expect(content()?.querySelector("rp-lights")).not.toBeNull();
});
