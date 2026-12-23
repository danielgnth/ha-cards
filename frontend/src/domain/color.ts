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

const channel = (value: number): number => Math.round(Math.min(255, Math.max(0, value)));

/** Approximates the color of a white light, after Tanner Helland. */
export function kelvinToRgb(kelvin: number): Rgb {
  const t = kelvin / 100;
  if (t <= 66) {
    return [
      255,
      channel(99.4708025861 * Math.log(t) - 161.1195681661),
      t <= 19 ? 0 : channel(138.5177312231 * Math.log(t - 10) - 305.0447927307),
    ];
  }
  return [
    channel(329.698727446 * (t - 60) ** -0.1332047592),
    channel(288.1221695283 * (t - 60) ** -0.0755148492),
    255,
  ];
}
