import type { Rgb } from "./color";

// Only popups need this. In a file of its own, it does not load with the page.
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
