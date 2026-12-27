import type { GroundPoint, House } from "#shared/domain";
import { makeId, updatePlan } from "./edits";
import { roundMm } from "./geometry";
import { USUAL_REACH } from "./ground";

/** Says how high the ground is at a place outdoors. */
export function addGroundPoint(
  house: House,
  planId: string,
  { x, y, height }: Pick<GroundPoint, "x" | "y" | "height">,
): { readonly house: House; readonly point: GroundPoint } {
  const point: GroundPoint = {
    id: makeId("ground"),
    x: roundMm(x),
    y: roundMm(y),
    height: Math.round(height * 20) / 20,
    reach: USUAL_REACH,
  };
  return { house: withPoints(house, planId, (points) => [...points, point]), point };
}

export function updateGroundPoint(
  house: House,
  planId: string,
  id: string,
  patch: Partial<Omit<GroundPoint, "id">>,
): House {
  return withPoints(house, planId, (points) =>
    points.map((point) => (point.id === id ? { ...point, ...patch } : point)),
  );
}

export function duplicateGroundPoint(
  house: House,
  planId: string,
  id: string,
): { readonly house: House; readonly point: GroundPoint } | undefined {
  const plan = house.plans.find((p) => p.id === planId);
  const source = plan?.ground?.find((point) => point.id === id);
  if (!source) return undefined;
  const point = { ...source, id: makeId("ground"), x: roundMm(source.x + 1.5) };
  return { house: withPoints(house, planId, (points) => [...points, point]), point };
}

export const removeGroundPoint = (house: House, planId: string, id: string): House =>
  withPoints(house, planId, (points) => points.filter((point) => point.id !== id));

const withPoints = (
  house: House,
  planId: string,
  change: (points: readonly GroundPoint[]) => readonly GroundPoint[],
): House =>
  updatePlan(house, planId, (plan) => ({ ...plan, ground: [...change(plan.ground ?? [])] }));
