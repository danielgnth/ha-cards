import type { Opening, Plan, PlanHouse, PlanItem, PlanPoint } from "#shared/domain";
import {
  type Box,
  DEFAULT_LIGHT_ANGLE,
  DEFAULT_LIGHT_DIRECTION,
  DEFAULT_LIGHT_REACH,
  houseLightOutline,
  type Point,
} from "#shared/house";

const FADE_AROUND = [0.56, 0.34, 0.16, 0.05, 0] as const;
const FADE_BEAM = [0.68, 0.44, 0.22, 0.08, 0] as const;
const BEAM_SIDES = [0, 0.35, 0.8, 1, 0.8, 0.35, 0] as const;

const stops = (shares: readonly number[], unit: (share: number) => string): string =>
  shares.map((share, index) => `rgba(0,0,0,${share}) ${unit(index / (shares.length - 1))}`).join();

export const percent = (value: number): string => `${Number((value * 100).toFixed(2))}%`;

export const across = (x: number, bounds: Box): string => percent((x - bounds.x) / bounds.width);
export const down = (y: number, bounds: Box): string => percent((y - bounds.y) / bounds.height);

export const placeBox = ({ x, y, width, height }: Box, bounds: Box): string =>
  `left:${across(x, bounds)};top:${down(y, bounds)};` +
  `width:${percent(width / bounds.width)};height:${percent(height / bounds.height)}`;

export const polygon = (points: readonly Point[], bounds: Box): string =>
  `polygon(${points.map(([x, y]) => `${across(x, bounds)} ${down(y, bounds)}`).join()})`;

/** CSS clip-path polygon relative to a room's own bounding box. */
export const localClipPolygon = (outline: readonly PlanPoint[], box: Box): string => {
  const w = box.width || 1;
  const h = box.height || 1;
  return `polygon(${outline.map((p) => `${percent((p.x - box.x) / w)} ${percent((p.y - box.y) / h)}`).join()})`;
};

export const radius = (metres: number, bounds: Box): string =>
  `${percent(metres / bounds.width)} ${percent(metres / bounds.height)}`;

export interface LightGlow {
  readonly reach: string;
  readonly sides: string;
}

/**
 * Precomputes CSS clip-path and radial/conic masks for a light on a house plan.
 * Neither depends on entity state, so live toggles only change opacity and color.
 */
export function houseGlowOf(
  item: PlanItem,
  plan: Plan,
  openings: readonly Opening[],
  bounds: Box,
  house?: PlanHouse,
): LightGlow {
  const reach = item.reach ?? DEFAULT_LIGHT_REACH;
  const angle = item.angle ?? DEFAULT_LIGHT_ANGLE;
  const direction = item.direction ?? DEFAULT_LIGHT_DIRECTION;
  const isBeam = item.shape === "beam";
  const at = `at ${across(item.x, bounds)} ${down(item.y, bounds)}`;
  const fade = stops(isBeam ? FADE_BEAM : FADE_AROUND, (share) => `${share * 100}%`);
  const sides = stops(BEAM_SIDES, (share) => `${share * angle}deg`);
  // CSS conic-gradient starts at 12 o'clock; PlanItem.direction is clockwise from 3 o'clock.
  const cssDirection = direction + 90;
  return {
    reach:
      `clip-path:${polygon(houseLightOutline(item, plan, openings, bounds, house), bounds)};` +
      `-webkit-mask-image:radial-gradient(ellipse ${radius(reach, bounds)} ${at},${fade})`,
    sides: isBeam
      ? `-webkit-mask-image:conic-gradient(from ${cssDirection - angle / 2}deg ${at},${sides},transparent ${angle}deg)`
      : "",
  };
}
