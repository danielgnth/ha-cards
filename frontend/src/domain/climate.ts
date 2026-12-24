import {
  type EntityState,
  isAvailable,
  numberAttribute,
  stringAttribute,
  stringListAttribute,
  supportsFeature,
} from "./entity";
import type { RoomClimate } from "./room";

/** Home Assistant's `ClimateEntityFeature`. */
const Feature = { targetTemperature: 1, turnOff: 128, turnOn: 256 } as const;

/** CSS colors, those of the Home Assistant theme if there is one. */
const COLORS: ReadonlyMap<string, string> = new Map([
  ["heat", "var(--state-climate-heat-color, #ff6f22)"],
  ["heating", "var(--state-climate-heat-color, #ff6f22)"],
  ["preheating", "var(--state-climate-heat-color, #ff6f22)"],
  ["cool", "var(--state-climate-cool-color, #2b9af9)"],
  ["cooling", "var(--state-climate-cool-color, #2b9af9)"],
  ["heat_cool", "var(--state-climate-heat-cool-color, #ffc107)"],
  ["auto", "var(--state-climate-auto-color, #4caf50)"],
  ["dry", "var(--state-climate-dry-color, #ff9800)"],
  ["drying", "var(--state-climate-dry-color, #ff9800)"],
  ["fan_only", "var(--state-climate-fan_only-color, #00bcd4)"],
  ["fan", "var(--state-climate-fan_only-color, #00bcd4)"],
]);

export interface ClimateView {
  readonly available: boolean;
  /** False for thermostats that only take a range. */
  readonly canSetTarget: boolean;
  readonly canSwitch: boolean;
  readonly isOff: boolean;
  /** What it is doing right now, such as "heating" or "idle". */
  readonly action: string | undefined;
  /** Color of the mode it is in. */
  readonly color: string | undefined;
  /** Color of what it is doing, while it does something. */
  readonly actionColor: string | undefined;
  readonly preset: string | undefined;
  readonly presets: readonly string[];
  readonly current: number | undefined;
  readonly target: number | undefined;
  readonly step: number;
  readonly min: number;
  readonly max: number;
}

export function climateView(climate: RoomClimate, entity: EntityState | undefined): ClimateView {
  const supported = stringListAttribute(entity, "preset_modes");
  const isOff = entity?.state === "off";
  const action = isOff ? undefined : stringAttribute(entity, "hvac_action");
  return {
    action,
    color: COLORS.get(entity?.state ?? ""),
    actionColor: COLORS.get(action ?? ""),
    available: isAvailable(entity),
    canSetTarget: supportsFeature(entity, Feature.targetTemperature),
    canSwitch: supportsFeature(entity, isOff ? Feature.turnOn : Feature.turnOff),
    isOff,
    preset: isOff ? undefined : stringAttribute(entity, "preset_mode"),
    presets:
      climate.presets.length > 0
        ? climate.presets.filter((preset) => supported.includes(preset))
        : supported,
    current: numberAttribute(entity, "current_temperature"),
    target: numberAttribute(entity, "temperature"),
    step: numberAttribute(entity, "target_temp_step") ?? 0.5,
    min: numberAttribute(entity, "min_temp") ?? 7,
    max: numberAttribute(entity, "max_temp") ?? 35,
  };
}

/** Next target after one press of plus (1) or minus (-1), or `undefined` at the limit. */
export function steppedTarget(
  view: Pick<ClimateView, "target" | "current" | "step" | "min" | "max">,
  direction: 1 | -1,
): number | undefined {
  const from = view.target ?? view.current;
  if (from === undefined || view.step <= 0) return undefined;
  const next = Math.min(view.max, Math.max(view.min, from + direction * view.step));
  const rounded = Number(next.toFixed(2));
  return rounded === from ? undefined : rounded;
}
