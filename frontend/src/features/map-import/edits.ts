import type {
  Building,
  FloorInfo,
  House,
  Surroundings,
  Survey,
  SurveyedBuilding,
} from "#shared/domain";
import {
  alignPlot,
  buildingCenter,
  ensureOutdoorsPlan,
  makeId,
  moveBuildingPlans,
  removeBuilding,
} from "#shared/house";
import { drawnFrom, groundAt, placedAround, surroundingsFrom } from "./survey";

/** One's own building on the map, and what cannot be seen from above. */
export interface MapChoice {
  readonly surveyed: SurveyedBuilding;
  readonly name: string;
  readonly kind: Building["kind"];
  readonly floors: number;
  readonly hasCellar: boolean;
}

export interface MapResult {
  readonly house: House;
  readonly surroundings: Surroundings;
}

export interface MapNames {
  readonly cellar: string;
  readonly ground: string;
  /** With `{n}` for its number. */
  readonly upper: string;
  readonly outdoors: string;
}

/** The first building that somebody has drawn. */
export const drawnBuilding = (house: House): Building | undefined =>
  house.buildings.find(({ id }) =>
    house.plans.some(({ building, walls }) => building === id && walls.length > 0),
  );

/**
 * Draws the chosen buildings in place of those that are there. The first one is at height 0, and
 * stands along the grid. North is turned instead.
 */
export function drawFromMap(
  house: House,
  survey: Survey,
  choices: readonly MapChoice[],
  names: MapNames,
  floors: readonly FloorInfo[],
): MapResult | undefined {
  const [main] = choices;
  if (!main) return undefined;
  const before = drawnBuilding(house);
  // The garden stays where it is around the house, and that will stand along the grid.
  const straight = before ? alignPlot({ house, surroundings: null }, before.id).house : house;
  const target = before && buildingCenter(straight, before.id);
  let next = straight.buildings.reduce((rest, { id }) => removeBuilding(rest, id), straight);
  next = { ...next, plans: next.plans.filter(({ building }) => building === null), north: 0 };
  const zero = groundAt(main.surveyed, survey.grids);
  for (const choice of choices) {
    const { building, plans } = drawnFrom(
      choice.surveyed,
      {
        ...choice,
        floorNames: (level) => nameOf(level, names),
        makeId,
      },
      zero,
      groundAt(choice.surveyed, survey.grids),
    );
    const named = plans.map((plan) => {
      const floor = choice === main && floors.find(({ level }) => level === plan.level);
      return floor ? { ...plan, floor: floor.id, name: floor.name } : plan;
    });
    next = {
      ...next,
      buildings: [...next.buildings, building],
      plans: [
        ...next.plans.filter((p) => p.building),
        ...named,
        ...next.plans.filter((p) => !p.building),
      ],
    };
  }
  const first = next.buildings[0];
  const center = first && buildingCenter(next, first.id);
  const place = {
    x: Math.round(((target?.x ?? 0) - (center?.x ?? 0)) * 10) / 10,
    y: Math.round(((target?.y ?? 0) - (center?.y ?? 0)) * 10) / 10,
  };
  for (const { id } of next.buildings) next = moveBuildingPlans(next, id, place.x, place.y);
  next = ensureOutdoorsPlan(next, names.outdoors).house;
  const own = choices.map(({ surveyed }) => surveyed);
  const surroundings = surroundingsFrom(survey, own, zero, place);
  const plot = first ? alignPlot({ house: next, surroundings }, first.id, false) : undefined;
  return { house: plot?.house ?? next, surroundings: plot?.surroundings ?? surroundings };
}

/** Leaves everything as it is drawn, and puts the ground and the neighbours around it. */
export function surroundFromMap(
  house: House,
  survey: Survey,
  chosen: readonly SurveyedBuilding[],
  names: MapNames,
): MapResult | undefined {
  const building = drawnBuilding(house);
  const [main] = chosen;
  const placed = building && main && placedAround(house, building.id, main);
  if (!placed) return undefined;
  const zero = groundAt(main, survey.grids) - (building.elevation ?? 0);
  return {
    house: { ...ensureOutdoorsPlan(house, names.outdoors).house, north: placed.north },
    surroundings: surroundingsFrom(survey, chosen, zero, placed.place),
  };
}

function nameOf(level: number, { cellar, ground, upper }: MapNames): string {
  if (level < 0) return cellar;
  return level === 0 ? ground : upper.replace("{n}", String(level));
}
