import { cssColor, type HueSaturation, type Rgb, withContrast } from "./color";
import { type EntityState, isAvailable, numberAttribute, stringListAttribute } from "./entity";

const COLOR_MODES: ReadonlySet<string> = new Set(["hs", "xy", "rgb", "rgbw", "rgbww"]);

export interface LightView {
  readonly available: boolean;
  readonly isOn: boolean;
  /** Whether there is anything to set besides on and off. */
  readonly adjustable: boolean;
  /** 1 to 100 while on. */
  readonly brightness: number | undefined;
  /** CSS color of the light, if it has one. */
  readonly color: string | undefined;
  /** `undefined` if the light cannot show colors. */
  readonly hueSaturation: { readonly value: HueSaturation | undefined } | undefined;
  /** `undefined` if the light has no adjustable white. */
  readonly kelvin:
    | { readonly value: number | undefined; readonly min: number; readonly max: number }
    | undefined;
}

function numbers(
  entity: EntityState | undefined,
  key: string,
  length: number,
): number[] | undefined {
  const value = entity?.attributes[key];
  const isValid =
    Array.isArray(value) &&
    value.length === length &&
    value.every((item) => typeof item === "number");
  return isValid ? value : undefined;
}

export function lightView(entity: EntityState | undefined): LightView {
  const brightness = numberAttribute(entity, "brightness");
  const modes = stringListAttribute(entity, "supported_color_modes");
  const isOn = entity?.state === "on";
  const rgb = numbers(entity, "rgb_color", 3) as unknown as Rgb | undefined;
  const isWhite = entity?.attributes["color_mode"] === "color_temp";
  return {
    available: isAvailable(entity),
    isOn,
    adjustable: modes.some((mode) => mode !== "onoff" && mode !== "unknown"),
    brightness:
      brightness === undefined ? undefined : Math.max(1, Math.round((brightness / 255) * 100)),
    color: isOn && rgb ? cssColor(withContrast(rgb)) : undefined,
    hueSaturation: modes.some((mode) => COLOR_MODES.has(mode))
      ? {
          value: isWhite
            ? undefined
            : (numbers(entity, "hs_color", 2) as unknown as HueSaturation | undefined),
        }
      : undefined,
    kelvin: modes.includes("color_temp")
      ? {
          value: isOn && isWhite ? numberAttribute(entity, "color_temp_kelvin") : undefined,
          min: numberAttribute(entity, "min_color_temp_kelvin") ?? 2700,
          max: numberAttribute(entity, "max_color_temp_kelvin") ?? 6500,
        }
      : undefined,
  };
}
