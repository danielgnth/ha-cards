export type Rgb = readonly [red: number, green: number, blue: number];
/** Hue in degrees, saturation in percent. */
export type HueSaturation = readonly [hue: number, saturation: number];

export const cssColor = ([red, green, blue]: Rgb): string => `rgb(${red}, ${green}, ${blue})`;

/**
 * Makes pale light colors distinguishable from white controls, by the same rules
 * as Home Assistant: at least 40 % saturation, and near-white becomes light gray.
 */
export function withContrast(color: Rgb): Rgb {
  const max = Math.max(...color);
  const saturation = max === 0 ? 0 : 1 - Math.min(...color) / max;
  if (saturation >= 0.4) return color;
  if (saturation < 0.1) return scaleTo(color, max, 225);
  const strength = 0.4 / saturation;
  const [red, green, blue] = color.map((channel) => Math.round(max - (max - channel) * strength));
  return [red ?? 0, green ?? 0, blue ?? 0];
}

function scaleTo([red, green, blue]: Rgb, from: number, to: number): Rgb {
  const scale = (channel: number): number => Math.round(from === 0 ? to : (channel * to) / from);
  return [scale(red), scale(green), scale(blue)];
}
