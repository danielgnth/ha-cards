import type { CoverCommand } from "#shared/domain";
import type { RoomActions } from "#shared/session";
import type { HomeAssistantGateway } from "./gateway";

const COVER_SERVICES: Record<CoverCommand, string> = {
  open: "open_cover",
  stop: "stop_cover",
  close: "close_cover",
};

/** Everything else is turned on. */
const ACTIVATE_SERVICES: Readonly<Record<string, string>> = {
  automation: "trigger",
  button: "press",
  input_button: "press",
};

const domainOf = (entityId: string): string => entityId.split(".")[0] ?? "";

export function createRoomActions(
  gateway: Pick<HomeAssistantGateway, "callService">,
  onFailure: () => void,
): RoomActions {
  const call = async (
    ...args: Parameters<HomeAssistantGateway["callService"]>
  ): Promise<boolean> => {
    try {
      await gateway.callService(...args);
      return true;
    } catch {
      onFailure();
      return false;
    }
  };

  return {
    activate: (entityId) => {
      const domain = domainOf(entityId);
      return call(domain, ACTIVATE_SERVICES[domain] ?? "turn_on", [entityId]);
    },
    commandCovers: (entityIds, command) => call("cover", COVER_SERVICES[command], entityIds),
    setCoverPosition: (entityId, position) =>
      call("cover", "set_cover_position", [entityId], { position }),
    setClimatePower: (entityId, on) => call("climate", on ? "turn_on" : "turn_off", [entityId]),
    setClimatePreset: (entityId, preset) =>
      call("climate", "set_preset_mode", [entityId], { preset_mode: preset }),
    setClimateTarget: (entityId, temperature) =>
      call("climate", "set_temperature", [entityId], { temperature }),
    setLightBrightness: (entityId, percent) =>
      call("light", "turn_on", [entityId], { brightness_pct: percent }),
    setLightColor: (entityId, color) => call("light", "turn_on", [entityId], { hs_color: color }),
    setLightKelvin: (entityId, kelvin) =>
      call("light", "turn_on", [entityId], { color_temp_kelvin: kelvin }),
    // Some may be switches, which have a service of their own.
    setPower: async (entityIds, on) => {
      const domains = [...new Set(entityIds.map(domainOf))];
      const results = await Promise.all(
        domains.map((domain) =>
          call(
            domain,
            on ? "turn_on" : "turn_off",
            entityIds.filter((entityId) => domainOf(entityId) === domain),
          ),
        ),
      );
      return results.every(Boolean);
    },
  };
}
