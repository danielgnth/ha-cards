import type { Plan, PlanHouse, PlanPoint } from "#shared/domain";

type Move = (point: PlanPoint) => PlanPoint;

export const turner = (degrees: number, pivot: PlanPoint): Move => {
  const cos = Math.cos((degrees * Math.PI) / 180);
  const sin = Math.sin((degrees * Math.PI) / 180);
  return ({ x, y }) => ({
    x: pivot.x + (x - pivot.x) * cos - (y - pivot.y) * sin,
    y: pivot.y + (x - pivot.x) * sin + (y - pivot.y) * cos,
  });
};

const lots = new WeakMap<object, PlanHouse>();

/**
 * All buildings as they stand on the plot. Their own plans are drawn as if they were not turned, so
 * that their walls stay straight on the screen. Outdoors and in 3D, this is what counts.
 */
export function onLot<T extends PlanHouse>(house: T): T {
  const turned = new Map(house.buildings.filter((b) => b.angle).map((b) => [b.id, b]));
  if (turned.size === 0) return house;
  const known = lots.get(house);
  if (known) return known as T;
  const plans = house.plans.map((plan) => {
    const building = plan.building ? turned.get(plan.building) : undefined;
    if (!building?.angle || !building.pivot) return plan;
    return turnPlan(plan, building.angle, turner(building.angle, building.pivot));
  });
  const buildings = house.buildings.map((building) => {
    const { angle, pivot, roof } = building;
    if (!angle || !pivot || !roof?.parts) return building;
    const move = turner(angle, pivot);
    const parts = roof.parts.map((part) => ({
      ...part,
      ...move(part),
      angle: ((part.angle ?? 90) + angle) % 360,
    }));
    return { ...building, roof: { ...roof, parts } };
  });
  const lot = { ...house, plans, buildings };
  lots.set(house, lot);
  return lot;
}

/** From -180 to 179 degrees, as one can set it. */
const signed = (degrees: number): number => ((((degrees + 180) % 360) + 360) % 360) - 180;

/** Everything on a plan, turned clockwise. `move` does it for a point. */
export function turnPlan(plan: Plan, degrees: number, move: Move): Plan {
  const box = <T extends PlanPoint & { readonly angle: number }>(part: T): T => ({
    ...part,
    ...move(part),
    angle: (((part.angle + degrees) % 360) + 360) % 360,
  });
  return {
    ...plan,
    walls: plan.walls.map((w) => ({ ...w, begin: move(w.begin), end: move(w.end) })),
    rooms: plan.rooms.map((r) => ({ ...r, outline: r.outline.map(move) })),
    items: plan.items.map((i) => ({
      ...i,
      ...move(i),
      ...(i.direction !== undefined && { direction: signed(i.direction + degrees) }),
    })),
    objects: plan.objects.map(box),
    roofs: plan.roofs.map(box),
  };
}
