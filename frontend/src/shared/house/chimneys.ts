import type { House, Plan, PlanHouse, PlanPoint, RoofPart } from "#shared/domain";
import { makeId, updateBuilding } from "./edits";
import { roundMm } from "./geometry";
import { roofOf } from "./roof";
import { chimneySize } from "./roof-parts";

/** Where one goes through a floor. */
export interface Chimney extends PlanPoint {
  readonly id: string;
  readonly width: number;
  readonly depth: number;
  readonly angle: number;
}

/** Closer together, they are the same one, found on the drawings of several floors. */
const SAME = 0.75;

const partsOf = (house: PlanHouse, building: string | null): readonly RoofPart[] =>
  (house.buildings.find(({ id }) => id === building)?.roof?.parts ?? []).filter(
    ({ kind }) => kind === "chimney",
  );

/** A chimney belongs to its building, and goes from its lowest floor through all others. */
export const chimneysOn = (
  house: PlanHouse,
  { building, level }: Pick<Plan, "building" | "level">,
): Chimney[] =>
  partsOf(house, building)
    .filter((part) => part.level === undefined || part.level <= level)
    .map((part) => ({
      id: part.id,
      x: part.x,
      y: part.y,
      angle: part.angle ?? 0,
      ...chimneySize(part),
    }));

/** Adds one, unless it is there already. Returns that one then. */
export function addChimney(
  house: House,
  building: string,
  { x, y, ...rest }: PlanPoint & Partial<Pick<RoofPart, "width" | "depth" | "angle">>,
): { readonly house: House; readonly id: string } {
  const known = partsOf(house, building).find((part) => Math.hypot(part.x - x, part.y - y) < SAME);
  if (known) return { house, id: known.id };
  const part: RoofPart = {
    ...{ id: makeId("roofpart"), kind: "chimney" },
    ...{ x: roundMm(x), y: roundMm(y) },
    ...rest,
  };
  return { house: withParts(house, building, (parts) => [...parts, part]), id: part.id };
}

export const updateChimney = (
  house: House,
  building: string,
  id: string,
  patch: Partial<RoofPart>,
): House =>
  withParts(house, building, (parts) =>
    parts.map((part) => (part.id === id ? without({ ...part, ...patch }) : part)),
  );

/** A missing value takes a field away. */
const without = (part: RoofPart): RoofPart =>
  Object.fromEntries(
    Object.entries(part).filter(([, value]) => value !== undefined),
  ) as unknown as RoofPart;

/** On any floor that it goes through. */
export function removeChimneyAt(house: House, planId: string, id: string): House {
  const building = house.plans.find((plan) => plan.id === planId)?.building;
  return building
    ? withParts(house, building, (parts) => parts.filter((part) => part.id !== id))
    : house;
}

function withParts(
  house: House,
  id: string,
  change: (parts: readonly RoofPart[]) => readonly RoofPart[],
): House {
  const building = house.buildings.find((b) => b.id === id);
  if (!building) return house;
  // Nobody sees the roof of an apartment, but a chimney goes through it all the same.
  const roof = building.roof ?? roofOf(building) ?? { kind: "flat", pitch: 30, turns: 0 };
  return updateBuilding(house, id, { roof: { ...roof, parts: change(roof.parts ?? []) } });
}
