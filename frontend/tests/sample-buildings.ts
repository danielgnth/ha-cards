import type { Building, House } from "#shared/domain";

export const EMPTY_PLAN_HOUSE: House = {
  plugins: [],
  areas: {},
  groups: [],
  openings: [],
  buildings: [],
  plans: [],
  trackers: [],
  presets: {},
  by_hand: { minutes: 120, end: "duration" },
  north: 0,
  schedules: [],
  alarm: null,
};

/** Another floor with walls along these corners. All floors belong to one building. */
export function addPlan(
  house: House,
  corners: readonly (readonly [number, number])[],
  kind: Building["kind"],
  level = 0,
): House {
  const walls = corners.map(([x, y], i) => {
    const [toX, toY] = corners[(i + 1) % corners.length] ?? [x, y];
    return {
      id: `wall${level}-${i}`,
      kind: "outer" as const,
      begin: { x, y },
      end: { x: toX, y: toY },
    };
  });
  const parts = { rooms: [], items: [], objects: [], roofs: [] };
  const plan = { id: `floor${level}`, name: "", building: "building", floor: null, height: 2.6 };
  return {
    ...house,
    buildings: [{ id: "building", name: "House", kind }],
    plans: [...house.plans, { ...plan, ...parts, level, walls }],
  };
}
