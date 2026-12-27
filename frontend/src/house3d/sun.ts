import type { EntityState } from "#domain";
import { normalize, type Vec3 } from "./vector";

const USUAL = normalize([-0.45, 0.85, 0.5]);
/** Below that, shadows would be longer than the garden. */
const LOWEST = 6;

export interface Sun {
  /** Towards it. */
  readonly direction: Vec3;
  /** From 0 at night to 1. */
  readonly day: number;
}

/**
 * Where the sun is right now. `north` is where north is on what is drawn, in degrees, clockwise from
 * the top.
 */
export function sunOf(state: EntityState | undefined, north: number): Sun {
  const { azimuth, elevation } = state?.attributes ?? {};
  if (typeof azimuth !== "number" || typeof elevation !== "number")
    return { direction: USUAL, day: state?.state === "below_horizon" ? 0 : 1 };
  const day = Math.max(0, Math.min(1, (elevation + 4) / 10));
  // At night, some light from above still shows the shapes.
  if (day === 0) return { direction: USUAL, day };
  const bearing = ((north + azimuth) * Math.PI) / 180;
  const height = (Math.max(LOWEST, elevation) * Math.PI) / 180;
  const flat = Math.cos(height);
  return {
    direction: [Math.sin(bearing) * flat, Math.sin(height), -Math.cos(bearing) * flat],
    day,
  };
}
