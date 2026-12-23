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

export interface ClimateView {
  readonly available: boolean;
  /** False for thermostats that only take a range. */
  readonly canSetTarget: boolean;
  readonly canSwitch: boolean;
  readonly isOff: boolean;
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
  return {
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
