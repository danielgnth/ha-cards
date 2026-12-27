import { afterEach, describe, expect, test, vi } from "vitest";
import type { ThermostatSchedule } from "#shared/domain";
import { type Connection, createGateway } from "#shared/gateway";
import { entity, FakeConnection, session } from "./helpers";
import "../src/features/climate/dialog/climate-dialog";

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("Expected value");
  return value;
}

const HELD_SCHEDULE: ThermostatSchedule = {
  entity: "climate.living",
  area: "living",
  week: [
    {
      date: "2026-12-26",
      segments: [
        { begin: 0, end: 390, value: "eco", layer: "normal", row: null },
        { begin: 390, end: 1320, value: "comfort", layer: "normal", row: null },
        { begin: 1320, end: 1440, value: "eco", layer: "normal", row: null },
      ],
    },
  ],
  layers: [
    { id: "normal", name: "Normal", color: null, is_enabled: true, condition: null, rows: {} },
  ],
  now: {
    kind: "heating",
    area: "living",
    value: "22",
    reason: "by_hand",
    layer: null,
    until: new Date(2026, 11, 26, 18, 0, 0).toISOString(),
    temperature: 22,
  },
  planned: {
    kind: "heating",
    area: "living",
    value: "comfort",
    reason: "schedule",
    layer: "normal",
    until: new Date(2026, 11, 26, 22, 0, 0).toISOString(),
    temperature: 20.5,
  },
  next: {
    kind: "heating",
    area: "living",
    value: "eco",
    reason: "schedule",
    layer: "normal",
    until: new Date(2026, 11, 26, 22, 0, 0).toISOString(),
    temperature: 17,
  },
  hold: {
    value: "22",
    since: new Date(2026, 11, 26, 15, 0, 0).toISOString(),
    until: new Date(2026, 11, 26, 18, 0, 0).toISOString(),
  },
  is_paused: false,
  presets: [
    { value: "eco", temperature: 17 },
    { value: "comfort", temperature: 20.5 },
  ],
  minimum: 7,
  maximum: 30,
  step: 0.5,
  problem: null,
  problem_until: null,
};

afterEach(() => {
  document.body.innerHTML = "";
});

describe("wall display climate dialog schedule integration", () => {
  test("subscribes only while open, forwards hold/release, and hides when schedule is null", async () => {
    let emit: ((schedule: ThermostatSchedule | null) => void) | undefined;
    const stop = vi.fn();
    const watchThermostatSchedule = vi.fn(
      (_id: string, cb: (schedule: ThermostatSchedule | null) => void) => {
        emit = cb;
        return stop;
      },
    );
    const holdThermostat = vi.fn(async () => true);
    const releaseThermostat = vi.fn(async () => true);

    const dialog = document.createElement("rp-climate-dialog");
    dialog.session = session(
      {},
      {
        "climate.living": entity("heat", {
          current_temperature: 20.5,
          temperature: 22,
          min_temp: 7,
          max_temp: 30,
          target_temp_step: 0.5,
          hvac_modes: ["off", "heat"],
          preset_modes: ["eco", "comfort"],
          preset_mode: "comfort",
          supported_features: 1 | 16,
        }),
      },
      {},
      { watchThermostatSchedule, holdThermostat, releaseThermostat },
    );
    dialog.climate = {
      entity: "climate.living",
      icon: "",
      presets: ["eco", "comfort"],
    };
    dialog.name = "Living";

    document.body.appendChild(dialog);
    await dialog.updateComplete;

    expect(watchThermostatSchedule).toHaveBeenCalledWith("climate.living", expect.any(Function));
    expect(must(dialog.shadowRoot).querySelector("rp-thermostat-schedule")).toBeNull();

    // Push a schedule with hold -> wall schedule block appears.
    emit?.(HELD_SCHEDULE);
    await dialog.updateComplete;
    const block = must(must(dialog.shadowRoot).querySelector("rp-thermostat-schedule"));
    await block.updateComplete;
    expect(block.variant).toBe("wall");
    const blockRoot = must(block.shadowRoot);
    expect(blockRoot.querySelector("details.week-details")).toBeNull();

    must(blockRoot.querySelector<HTMLButtonElement>('[data-minutes="30"]')).click();
    must(blockRoot.querySelector<HTMLButtonElement>('[data-act="release"]')).click();
    expect(holdThermostat).toHaveBeenCalledWith("climate.living", { minutes: 30 });
    expect(releaseThermostat).toHaveBeenCalledWith("climate.living");

    // Push null -> block disappears.
    emit?.(null);
    await dialog.updateComplete;
    expect(must(dialog.shadowRoot).querySelector("rp-thermostat-schedule")).toBeNull();

    // Closing/removing dialog unsubscribes.
    dialog.remove();
    expect(stop).toHaveBeenCalledOnce();
  });

  test("gateway thermostat commands handle subscription, hold, release, and unknown_command", async () => {
    const conn = new FakeConnection() as FakeConnection & {
      sendMessagePromise: ReturnType<typeof vi.fn>;
    };
    conn.sendMessagePromise = vi.fn(async () => ({}));
    const gw = createGateway(conn as unknown as Connection);

    // Unknown command returns null silently without throwing.
    conn.rejectNext = 1;
    const received: (ThermostatSchedule | null)[] = [];
    const unsub1 = must(gw.watchThermostatSchedule)("climate.living", (s) => received.push(s));
    await Promise.resolve();
    await Promise.resolve();
    expect(received).toEqual([null]);
    unsub1();

    // Normal subscription + hold + release.
    const unsub2 = must(gw.watchThermostatSchedule)("climate.living", (s) => received.push(s));
    await Promise.resolve();
    expect(conn.subscriptions).toHaveLength(1);
    expect(conn.subscriptions[0]?.message).toEqual({
      type: "room_panels/areas/thermostat/subscribe",
      entity_id: "climate.living",
    });
    conn.subscriptions[0]?.emit(HELD_SCHEDULE);
    expect(received[1]).toEqual(HELD_SCHEDULE);
    unsub2();
    await Promise.resolve();
    expect(conn.subscriptions[0]?.active).toBe(false);

    expect(await must(gw.holdThermostat)("climate.living", { minutes: 60 })).toBe(true);
    expect(conn.sendMessagePromise).toHaveBeenCalledWith({
      type: "room_panels/areas/thermostat/hold",
      entity_id: "climate.living",
      minutes: 60,
    });
    expect(await must(gw.releaseThermostat)("climate.living")).toBe(true);
    expect(conn.sendMessagePromise).toHaveBeenCalledWith({
      type: "room_panels/areas/thermostat/release",
      entity_id: "climate.living",
    });
  });
});
