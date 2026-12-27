import { MathUtils, Vector3 } from "three";
import type { EntityState } from "#shared/domain";
import type { Vec3 } from "./shapes";

const USUAL: Vec3 = new Vector3(-0.45, 0.85, 0.5).normalize().toArray();
/** Below that, shadows would be longer than the garden. */
const LOWEST = 6;

/** Where the sun is in the sky, in degrees. The azimuth goes clockwise from north. */
export interface SunPlace {
  readonly azimuth: number;
  readonly elevation: number;
}

export interface Sun {
  /** Towards where light comes from. */
  readonly direction: Vec3;
  /** Towards the sun itself, even at night. */
  readonly seen: Vec3;
  /** From 0 at night to 1. */
  readonly day: number;
  /** From 0 at sunrise and sunset to 1, for the color of its light. */
  readonly high: number;
}

/** Where the sun is right now, or nothing if Home Assistant does not know. */
export function sunNow(state: EntityState | undefined): SunPlace | undefined {
  const { azimuth, elevation } = state?.attributes ?? {};
  if (typeof azimuth !== "number" || typeof elevation !== "number") return undefined;
  return { azimuth, elevation };
}

/** `north` is where north is on what is drawn, in degrees, clockwise from the top. */
export function sunOf(place: SunPlace | undefined, north: number, isNight = false): Sun {
  if (!place) {
    const day = isNight ? 0 : 1;
    return { direction: USUAL, seen: isNight ? [0, -1, 0] : USUAL, day, high: 1 };
  }
  const { azimuth, elevation } = place;
  // three.js counts from behind the plot and down from the top.
  const around = MathUtils.degToRad(180 - north - azimuth);
  const towards = (height: number): Vec3 =>
    new Vector3().setFromSphericalCoords(1, MathUtils.degToRad(90 - height), around).toArray();
  const day = MathUtils.clamp((elevation + 4) / 10, 0, 1);
  return {
    // At night, some light from above still shows the shapes.
    direction: day === 0 ? USUAL : towards(Math.max(LOWEST, elevation)),
    seen: towards(elevation),
    day,
    high: MathUtils.clamp(elevation / 25, 0, 1),
  };
}

const DAY = 86_400_000;
const sine = (degrees: number): number => Math.sin((degrees * Math.PI) / 180);
const cosine = (degrees: number): number => Math.cos((degrees * Math.PI) / 180);
const degrees = (radians: number): number => (radians * 180) / Math.PI;

/** Where the sun is at any time, to about a tenth of a degree, after the Astronomical Almanac. */
export function sunAt(time: number, latitude: number, longitude: number): SunPlace {
  // Days since the first of January 2000 at noon.
  const days = time / DAY - 10957.5;
  const mean = 357.528 + 0.9856003 * days;
  const long = 280.46 + 0.9856474 * days + 1.915 * sine(mean) + 0.02 * sine(2 * mean);
  const tilt = 23.439 - 0.0000004 * days;
  const rises = degrees(Math.atan2(cosine(tilt) * sine(long), cosine(long)));
  const declination = degrees(Math.asin(sine(tilt) * sine(long)));
  const turned = 280.46062 + 360.98564737 * days + longitude - rises;
  const elevation = degrees(
    Math.asin(
      sine(latitude) * sine(declination) + cosine(latitude) * cosine(declination) * cosine(turned),
    ),
  );
  const azimuth = degrees(
    Math.atan2(
      -sine(turned) * cosine(declination),
      sine(declination) * cosine(latitude) - cosine(declination) * sine(latitude) * cosine(turned),
    ),
  );
  return { azimuth: (azimuth + 360) % 360, elevation };
}

const STEPS_PER_HOUR = 6;

/** Where the sun is throughout a day, from one midnight to the next. */
export function dayOfSun(
  from: number,
  to: number,
  latitude: number,
  longitude: number,
): SunPlace[] {
  const steps = Math.max(1, Math.round(((to - from) / 3_600_000) * STEPS_PER_HOUR));
  return Array.from({ length: steps + 1 }, (_, i) =>
    sunAt(from + ((to - from) * i) / steps, latitude, longitude),
  );
}

const NIGHT = { above: [0.015, 0.025, 0.06], haze: [0.05, 0.07, 0.12] } as const;
const DUSK = { above: [0.16, 0.22, 0.42], haze: [0.6, 0.5, 0.47] } as const;
const NOON = { above: [0.24, 0.45, 0.78], haze: [0.74, 0.83, 0.9] } as const;

/** The color of the sky, straight above and at the horizon. */
export function skyOf({ day, high }: Sun): { readonly above: Vec3; readonly haze: Vec3 } {
  const mix = (part: "above" | "haze"): Vec3 => {
    const at = (i: 0 | 1 | 2): number => {
      const dusk = NIGHT[part][i] + (DUSK[part][i] - NIGHT[part][i]) * day;
      return dusk + (NOON[part][i] - DUSK[part][i]) * high;
    };
    return [at(0), at(1), at(2)];
  };
  return { above: mix("above"), haze: mix("haze") };
}
