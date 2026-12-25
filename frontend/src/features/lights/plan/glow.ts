import { type Box, lightOutline, type PlanLight, type PlanShape } from "#domain";
import { across, down, polygon, radius } from "./place";

/** How much of its color a light gives, from where it is to as far as it reaches. */
const FADE_AROUND = [0.46, 0.3, 0.17, 0.06, 0] as const;
const FADE_BEAM = [0.72, 0.52, 0.28, 0.1, 0] as const;
/** From one side of a beam to the other. */
const SIDES = [0, 0.35, 0.8, 1, 0.8, 0.35, 0] as const;

const stops = (shares: readonly number[], unit: (share: number) => string): string =>
  shares.map((share, index) => `rgba(0,0,0,${share}) ${unit(index / (shares.length - 1))}`).join();

/**
 * The CSS of the light of a lamp: one soft shape that ends at walls. None of it depends on
 * the state, so a change of brightness or color draws nothing new but the color.
 */
export interface Glow {
  /** Where it gets to, and how it fades with the distance. */
  readonly reach: string;
  /** How a beam fades towards its sides. */
  readonly sides: string;
}

export function glowOf(light: PlanLight, shapes: readonly PlanShape[], bounds: Box): Glow {
  const { x, y, angle, direction, reach } = light;
  const isBeam = light.shape === "beam";
  const at = `at ${across(x, bounds)} ${down(y, bounds)}`;
  const fade = stops(isBeam ? FADE_BEAM : FADE_AROUND, (share) => `${share * 100}%`);
  const sides = stops(SIDES, (share) => `${share * angle}deg`);
  return {
    reach:
      `clip-path:${polygon(lightOutline(light, shapes, bounds), bounds)};` +
      `-webkit-mask-image:radial-gradient(ellipse ${radius(reach, bounds)} ${at},${fade})`,
    sides: isBeam
      ? `-webkit-mask-image:conic-gradient(from ${direction - angle / 2}deg ${at},${sides},transparent ${angle}deg)`
      : "",
  };
}
