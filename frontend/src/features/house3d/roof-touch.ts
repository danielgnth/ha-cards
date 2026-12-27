import type { Building, House, PlanPoint } from "#shared/domain";
import { buildingRoofs, fromLot, onLot, roofAt, roofPartAt } from "#shared/house";
import { elevationOf } from "./building";
import type { Vec3 } from "./shapes";

/** Where one touches a roof, on the plans of its building, and what is there. */
export interface RoofTouch extends PlanPoint {
  readonly part: string | undefined;
}

export interface Ray {
  readonly from: Vec3;
  readonly direction: Vec3;
}

const STEP = 0.04;
/** The highest chimney there can be. */
const CHIMNEY = 5;
/** How thick a roof is at its edge. */
const BELOW_EDGE = 0.35;

/** Follows a ray down to the roof of a building. Nothing if it ends anywhere else. */
export function touchRoof(
  house: House,
  { id, roof }: Building,
  { from, direction }: Ray,
  highest: number,
): RoofTouch | undefined {
  if (direction[1] >= -0.01) return undefined;
  const lot = onLot(house);
  const building = lot.buildings.find((b) => b.id === id);
  const plans = lot.plans.filter((plan) => plan.building === id);
  const roofs = buildingRoofs(house, true);
  const parts = roof?.parts?.length ? (building?.roof?.parts ?? []) : [];
  /** Nothing above the roof, the touch on it, or `null` if there is only a wall. */
  const at = (x: number, y: number, z: number): RoofTouch | null | undefined => {
    const point = { x, y: z };
    const spot = roofAt(roofs, plans, point);
    const plan = plans.find((p) => p.id === spot?.planId);
    if (!spot || !plan || !building) return undefined;
    const above = y - elevationOf(lot, plan) - spot.height;
    if (above > CHIMNEY) return undefined;
    const part = roofPartAt(parts, roofs, plans, point);
    // One sees a chimney from the side.
    const isChimney = part?.kind === "chimney" && above < (part.height ?? 0.9);
    if (above > 0 && !isChimney) return undefined;
    // Below the roof, where one looks in from the side, there are only walls.
    if (above < -BELOW_EDGE) return null;
    return { ...fromLot(building, point), part: part?.id };
  };
  // A building may stand lower than the plot.
  const last = (from[1] + 30) / -direction[1];
  for (let away = Math.max(0, (highest - from[1]) / direction[1]); away < last; away += STEP) {
    const touch = at(
      from[0] + direction[0] * away,
      from[1] + direction[1] * away,
      from[2] + direction[2] * away,
    );
    if (touch !== undefined) return touch ?? undefined;
  }
  return undefined;
}
