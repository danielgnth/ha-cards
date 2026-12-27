import { afterEach, describe, expect, test, vi } from "vitest";
import type { ThermostatSchedule } from "#shared/domain";
import { ThermostatMoreInfoController } from "../src/features/thermostat-more-info/more-info";

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("Expected value");
  return value;
}

function makeSchedule(entity: string): ThermostatSchedule {
  return {
    entity,
    area: "living",
    week: [
      {
        date: "2026-12-26",
        segments: [{ begin: 0, end: 1440, value: "comfort", layer: "normal", row: null }],
      },
    ],
    layers: [
      { id: "normal", name: "Normal", color: null, is_enabled: true, condition: null, rows: {} },
    ],
    now: {
      kind: "heating",
      area: "living",
      value: "comfort",
      reason: "schedule",
      layer: "normal",
      until: null,
      temperature: 20.5,
    },
    planned: {
      kind: "heating",
      area: "living",
      value: "comfort",
      reason: "schedule",
      layer: "normal",
      until: null,
      temperature: 20.5,
    },
    next: null,
    hold: null,
    is_paused: false,
    presets: [{ value: "comfort", temperature: 20.5 }],
    minimum: 7,
    maximum: 30,
    step: 0.5,
    problem: null,
    problem_until: null,
  };
}

interface FakeHaEnv {
  readonly dialog: HTMLElement & {
    _entityId: string | null;
    open: boolean;
    closeDialog: ReturnType<typeof vi.fn>;
  };
  readonly infoRoot: ShadowRoot;
  readonly sendMessagePromise: ReturnType<typeof vi.fn>;
  readonly subscriptions: {
    readonly entityId: string;
    readonly emit: (value: ThermostatSchedule | null) => void;
    active: boolean;
  }[];
  readonly rejectSubscribe: (shouldReject: boolean) => void;
}

function mountFakeHaDialog(entityId: string | null, isAdmin = true): FakeHaEnv {
  let shouldReject = false;
  const subscriptions: FakeHaEnv["subscriptions"] = [];
  const sendMessagePromise = vi.fn(async () => ({}));

  const ha = document.createElement("home-assistant") as HTMLElement & { hass: unknown };
  const haRoot = ha.attachShadow({ mode: "open" });

  const dialog = document.createElement("ha-more-info-dialog") as FakeHaEnv["dialog"];
  dialog._entityId = entityId;
  dialog.open = true;
  dialog.closeDialog = vi.fn(() => {
    dialog.open = false;
    dialog.dispatchEvent(new CustomEvent("dialog-closed"));
  });
  const dialogRoot = dialog.attachShadow({ mode: "open" });

  const info = document.createElement("ha-more-info-info");
  const infoRoot = info.attachShadow({ mode: "open" });
  const container = document.createElement("div");
  container.className = "container";
  const contentWrap = document.createElement("div");
  contentWrap.className = "content";
  const content = document.createElement("more-info-content");
  contentWrap.appendChild(content);
  container.appendChild(contentWrap);
  infoRoot.appendChild(container);
  dialogRoot.appendChild(info);
  haRoot.appendChild(dialog);

  ha.hass = {
    locale: { language: "en" },
    config: { unit_system: { temperature: "°C" } },
    user: { is_admin: isAdmin },
    connection: {
      sendMessagePromise,
      subscribeMessage: vi.fn(
        async (cb: (value: ThermostatSchedule | null) => void, msg: Record<string, unknown>) => {
          if (shouldReject) throw { code: "unknown_command" };
          const sub = { entityId: String(msg["entity_id"]), emit: cb, active: true };
          subscriptions.push(sub);
          return () => {
            sub.active = false;
          };
        },
      ),
    },
  };
  document.body.appendChild(ha);

  return {
    dialog,
    infoRoot,
    sendMessagePromise,
    subscriptions,
    rejectSubscribe: (v: boolean) => {
      shouldReject = v;
    },
  };
}

let activeController: ThermostatMoreInfoController | undefined;

afterEach(() => {
  activeController?.teardown();
  activeController = undefined;
  document.body.innerHTML = "";
});

describe("ThermostatMoreInfoController", () => {
  test("injects into ha-more-info-info, coexists with Chauffage, and forwards WS commands", async () => {
    const env = mountFakeHaDialog("climate.living");
    // Chauffage's own block is already present.
    const chauffage = document.createElement("chauffage-moreinfo");
    env.infoRoot.appendChild(chauffage);

    const controller = new ThermostatMoreInfoController();
    activeController = controller;
    controller.handle("climate.living");

    const block = must(env.infoRoot.querySelector("rp-thermostat-schedule"));
    expect(env.infoRoot.querySelector("chauffage-moreinfo")).toBe(chauffage);
    expect(env.subscriptions).toHaveLength(1);
    expect(env.subscriptions[0]?.entityId).toBe("climate.living");

    env.subscriptions[0]?.emit(makeSchedule("climate.living"));
    await block.updateComplete;
    expect(block.canOpenSchedules).toBe(true);
    expect(must(block.shadowRoot).querySelector(".status")?.textContent).toContain("Comfort 20.5°");

    // Forward hold, release, pause, and open-schedules.
    block.dispatchEvent(new CustomEvent("hold", { detail: { minutes: 60 } }));
    block.dispatchEvent(new CustomEvent("release"));
    block.dispatchEvent(new CustomEvent("pause", { detail: { is_paused: true } }));

    expect(env.sendMessagePromise).toHaveBeenCalledWith({
      type: "room_panels/areas/thermostat/hold",
      entity_id: "climate.living",
      minutes: 60,
    });
    expect(env.sendMessagePromise).toHaveBeenCalledWith({
      type: "room_panels/areas/thermostat/release",
      entity_id: "climate.living",
    });
    expect(env.sendMessagePromise).toHaveBeenCalledWith({
      type: "room_panels/areas/thermostat/pause",
      entity_id: "climate.living",
      is_paused: true,
    });

    block.dispatchEvent(new CustomEvent("open-schedules", { detail: { area: "living" } }));
    expect(env.dialog.closeDialog).toHaveBeenCalledOnce();
    expect(window.location.pathname).toBe("/better-areas");
  });

  test("follows entity switches, removes on non-climate, handles tab switch and close", async () => {
    const env = mountFakeHaDialog("climate.living");
    const controller = new ThermostatMoreInfoController();
    activeController = controller;

    controller.handle("climate.living");
    await Promise.resolve();
    expect(env.subscriptions).toHaveLength(1);
    expect(env.subscriptions[0]?.active).toBe(true);

    // Switch to another climate entity and simulate HA replacing more-info-content after our block.
    env.dialog._entityId = "climate.office";
    const contentWrap = must(env.infoRoot.querySelector(".content"));
    must(contentWrap.querySelector("more-info-content")).remove();
    const nextContent = document.createElement("more-info-content");
    contentWrap.appendChild(nextContent);
    controller.handle("climate.office");
    await Promise.resolve();
    expect(env.subscriptions[0]?.active).toBe(false);
    expect(env.subscriptions).toHaveLength(2);
    expect(env.subscriptions[1]?.entityId).toBe("climate.office");
    const mountedBlock = must(contentWrap.querySelector("rp-thermostat-schedule"));
    expect(
      nextContent.compareDocumentPosition(mountedBlock) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Switch to History tab (ha-more-info-info removed from dialog shadowRoot) and back.
    const dialogRoot = must(env.dialog.shadowRoot);
    const info = must(dialogRoot.querySelector("ha-more-info-info"));
    info.remove();
    await Promise.resolve();
    expect(env.infoRoot.querySelector("rp-thermostat-schedule")).toBeNull();
    // Re-add info tab: observer re-mounts our block.
    dialogRoot.appendChild(info);
    await Promise.resolve();
    expect(env.infoRoot.querySelector("rp-thermostat-schedule")).not.toBeNull();

    // Switch to a non-climate entity -> removed and unsubscribed.
    env.dialog._entityId = "light.kitchen";
    controller.handle("light.kitchen");
    await Promise.resolve();
    expect(env.infoRoot.querySelector("rp-thermostat-schedule")).toBeNull();
    expect(env.subscriptions[1]?.active).toBe(false);
  });

  test("cleans up on dialog close and never throws on missing DOM or unknown_command", async () => {
    const controller = new ThermostatMoreInfoController();
    activeController = controller;
    // Missing <home-assistant>: must not throw.
    expect(() => controller.handle("climate.missing")).not.toThrow();

    const env = mountFakeHaDialog("climate.living");
    env.rejectSubscribe(true);
    controller.handle("climate.living");
    await Promise.resolve();
    const block = must(env.infoRoot.querySelector("rp-thermostat-schedule"));
    await block.updateComplete;
    expect(block.schedule).toBeNull();
    expect(must(block.shadowRoot).querySelector(".wrap")).toBeNull();

    env.dialog.dispatchEvent(new CustomEvent("dialog-closed"));
    expect(env.infoRoot.querySelector("rp-thermostat-schedule")).toBeNull();
  });
});
