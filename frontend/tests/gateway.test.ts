import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { type Connection, createGateway, createRoomActions } from "#shared/gateway";
import { FakeConnection } from "./helpers";

let connection: FakeConnection;
const gateway = () => createGateway(connection as unknown as Connection);
const watcher = () => ({ onSnapshot: vi.fn(), onChanges: vi.fn() });

beforeEach(() => {
  vi.useFakeTimers();
  connection = new FakeConnection();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("watchEntities", () => {
  test("asks for the given entities only", async () => {
    gateway().watchEntities(["light.a"], watcher());
    expect(connection.subscriptions[0]?.message).toEqual({
      type: "subscribe_entities",
      entity_ids: ["light.a"],
    });
  });

  test("never subscribes without entities, which would mean all of them", () => {
    const { onSnapshot, onChanges } = watcher();
    gateway().watchEntities([], { onSnapshot, onChanges });
    expect(connection.subscriptions).toHaveLength(0);
    expect(onSnapshot).toHaveBeenCalledWith(new Map());
  });

  test("applies differences to the snapshot", () => {
    const { onSnapshot, onChanges } = watcher();
    gateway().watchEntities(["light.a"], { onSnapshot, onChanges });
    const emit = connection.subscriptions[0]?.emit;
    emit?.({ a: { "light.a": { s: "off", a: { name: "A", effect: "x" }, lc: 10 } } });
    emit?.({
      c: { "light.a": { "+": { s: "on", a: { brightness: 5 }, lc: 20 }, "-": { a: ["effect"] } } },
    });
    expect(onSnapshot).toHaveBeenCalledTimes(1);
    expect(onChanges.mock.calls[0]?.[0].get("light.a")).toEqual({
      state: "on",
      attributes: { name: "A", brightness: 5 },
      changedAt: 20,
    });
  });

  test("ignores updates without a visible change", () => {
    const { onSnapshot, onChanges } = watcher();
    gateway().watchEntities(["light.a"], { onSnapshot, onChanges });
    const emit = connection.subscriptions[0]?.emit;
    emit?.({ a: { "light.a": { s: "off", a: {} } } });
    emit?.({ c: { "light.a": { "+": { lu: 1_800_000_000, c: "context" } } } });
    expect(onChanges).not.toHaveBeenCalled();
  });

  test("starts over with a snapshot after a reconnect", async () => {
    const { onSnapshot, onChanges } = watcher();
    gateway().watchEntities(["light.a", "light.b"], { onSnapshot, onChanges });
    connection.subscriptions[0]?.emit({
      a: { "light.a": { s: "on", a: {} }, "light.b": { s: "on", a: {} } },
    });
    connection.fire("ready");
    connection.subscriptions[1]?.emit({ a: { "light.a": { s: "off", a: {} } } });
    expect(onSnapshot).toHaveBeenLastCalledWith(
      new Map([["light.a", { state: "off", attributes: {}, changedAt: 0 }]]),
    );
  });
});

test("activates each kind of entity in its own way", async () => {
  const callService = vi.fn(async () => undefined);
  const { activate } = createRoomActions({ callService }, vi.fn());
  for (const id of ["scene.a", "script.a", "automation.a", "input_button.a"]) await activate(id);
  expect(callService.mock.calls).toEqual([
    ["scene", "turn_on", ["scene.a"]],
    ["script", "turn_on", ["script.a"]],
    ["automation", "trigger", ["automation.a"]],
    ["input_button", "press", ["input_button.a"]],
  ]);
});

test("switches lights, and switches that stand for one", async () => {
  const callService = vi.fn(async () => undefined);
  const { setPower } = createRoomActions({ callService }, vi.fn());
  expect(await setPower(["light.a"], true)).toBe(true);
  expect(await setPower(["light.a", "switch.a", "light.b"], false)).toBe(true);
  expect(callService.mock.calls).toEqual([
    ["light", "turn_on", ["light.a"]],
    ["light", "turn_off", ["light.a", "light.b"]],
    ["switch", "turn_off", ["switch.a"]],
  ]);
});

describe("watchRoom", () => {
  test("fills in what an integration from before an update does not send", () => {
    const onRoom = vi.fn();
    gateway().watchRoom("living_room", onRoom);
    connection.subscriptions[0]?.emit({ room: { slug: "living_room" } });
    connection.subscriptions[0]?.emit({ room: null });
    expect(onRoom.mock.calls).toEqual([
      [
        expect.objectContaining({
          slug: "living_room",
          sections: [],
        }),
      ],
      [null],
    ]);
  });

  test("takes the lights from before there could be several sections", () => {
    const onRoom = vi.fn();
    gateway().watchRoom("living_room", onRoom);
    const lights = [{ entity: "light.a", name: null, icon: null }];
    connection.subscriptions[0]?.emit({ room: { lights, lights_collapsed: true } });
    expect(onRoom.mock.lastCall?.[0].sections).toEqual([
      {
        kind: "lights",
        column: "left",
        id: "lights0",
        name: null,
        lights,
        lights_buttons: true,
        lights_collapsed: true,
      },
    ]);
    connection.subscriptions[0]?.emit({ room: { lights: [] } });
    expect(onRoom.mock.lastCall?.[0].sections).toEqual([]);
  });

  test("takes the heating from before there could be several sections", () => {
    const onRoom = vi.fn();
    gateway().watchRoom("living_room", onRoom);
    const send = (room: object) => {
      connection.subscriptions[0]?.emit({ room });
      return onRoom.mock.lastCall?.[0].sections;
    };
    const climate = { entity: "climate.a", presets: [] };
    const sensors = { temperature: "sensor.a", humidity: null };
    const section = { climate, climate_target: false, ...sensors };
    expect(send(section)).toEqual([expect.objectContaining({ name: null, ...section })]);
    expect(send({ climate: null, temperature: null, humidity: null })).toEqual([]);
    expect(send({ heating: [{ name: "Floor" }] })).toEqual([
      expect.objectContaining({ name: "Floor" }),
    ]);
  });

  test("keeps trying while Home Assistant has not loaded the integration", async () => {
    connection.rejectNext = 3;
    const onRoom = vi.fn();
    gateway().watchRoom("living_room", onRoom);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(connection.subscriptions).toHaveLength(1);
    connection.subscriptions[0]?.emit({ room: null });
    expect(onRoom).toHaveBeenCalledWith(null);
  });

  test("stops for good, even while the subscription is still pending", async () => {
    const onRoom = vi.fn();
    const stop = gateway().watchRoom("living_room", onRoom);
    stop();
    await vi.advanceTimersByTimeAsync(0);
    connection.fire("ready");
    connection.subscriptions[0]?.emit({ room: null });
    expect(connection.subscriptions).toHaveLength(1);
    expect(connection.subscriptions[0]?.active).toBe(false);
    expect(onRoom).not.toHaveBeenCalled();
  });
});
