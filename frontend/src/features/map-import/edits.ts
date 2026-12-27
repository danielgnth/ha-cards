import type {
  Building,
  FloorInfo,
  House,
  PlanPoint,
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
  turnOfBuilding,
  turnPlot,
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
  // Without a house, all that is known about the garden is where north is.
  const garden = { house, surroundings: null };
  const { house: straight } = before
    ? alignPlot(garden, before.id)
    : turnPlot(garden, -house.north, ORIGIN);
  const target = before && buildingCenter(straight, before.id);
  // Which side of the house the garden is on. The grid alone looks the same after a quarter turn.
  const north = before && placedAround(straight, before.id, main.surveyed)?.north;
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
  const own = choices.map(({ surveyed }) => surveyed);
  return settled(next, { target, north, hasGarden: !before, names }, (place) =>
    surroundingsFrom(survey, own, zero, place),
  );
}

const ORIGIN: PlanPoint = { x: 0, y: 0 };

interface Settling {
  /** Where the middle of the house has been. */
  readonly target: PlanPoint | undefined;
  /** Where north has been, if there was a house. */
  readonly north: number | undefined;
  /** Whether the garden turns with the house, because it has not been around one yet. */
  readonly hasGarden: boolean;
  readonly names: MapNames;
}

/** Brings what was drawn to where the house has been, and turns it as it was, or along the grid. */
function settled(
  drawn: House,
  { target = ORIGIN, north, hasGarden, names }: Settling,
  surroundingsAt: (place: PlanPoint) => Surroundings,
): MapResult {
  const id = drawn.buildings[0]?.id ?? "";
  const center = buildingCenter(drawn, id) ?? ORIGIN;
  const place = {
    x: Math.round((target.x - center.x) * 10) / 10,
    y: Math.round((target.y - center.y) * 10) / 10,
  };
  let house = drawn;
  for (const building of drawn.buildings)
    house = moveBuildingPlans(house, building.id, place.x, place.y);
  house = ensureOutdoorsPlan(house, names.outdoors).house;
  const surroundings = surroundingsAt(place);
  const degrees = north ?? -(turnOfBuilding(house, id) ?? 0);
  const middle = buildingCenter(house, id) ?? place;
  const plot = turnPlot({ house, surroundings }, degrees, middle, hasGarden);
  return { house: plot.house, surroundings: plot.surroundings ?? surroundings };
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
