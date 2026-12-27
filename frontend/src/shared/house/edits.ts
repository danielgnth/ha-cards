import type {
  AreaGroup,
  AreaLight,
  AreaSettings,
  Building,
  BuildingKind,
  House,
  Opening,
  Plan,
  PlanItem,
  PluginKey,
  Tracker,
  Wall,
} from "#shared/domain";
import { roomAt } from "./geometry";

let idCounter = 1;
export const makeId = (prefix: string): string =>
  `${prefix}_${Date.now().toString(36)}_${idCounter++}`;

export function togglePlugin(house: House, key: PluginKey): House {
  const has = house.plugins.includes(key);
  const plugins = has ? house.plugins.filter((item) => item !== key) : [...house.plugins, key];
  if (key === "openings" && has)
    return { ...house, plugins: plugins.filter((p) => p !== "airing") };
  if (key === "airing" && !has && !plugins.includes("openings")) plugins.push("openings");
  return { ...house, plugins };
}

export function setAlarmEntity(house: House, alarm: string | null): House {
  return { ...house, alarm };
}

function mergeDraftAreas(
  current: House["areas"],
  drafted: House["areas"],
): Record<string, AreaSettings | undefined> {
  const areas: Record<string, AreaSettings | undefined> = { ...current };
  for (const [areaId, settings] of Object.entries(drafted)) {
    if (!settings) continue;
    const existing = areas[areaId];
    if (!existing || Object.keys(existing).length === 0) areas[areaId] = settings;
  }
  return areas;
}

function mergeDraftOpenings(
  current: readonly Opening[],
  drafted: readonly Opening[],
): readonly Opening[] {
  const knownIds = new Set(current.map((o) => o.id));
  const knownContacts = new Set(
    current.flatMap((o) => [o.contact, o.second_contact]).filter(Boolean),
  );
  const knownShutters = new Set(current.map((o) => o.shutter).filter(Boolean));
  const added = drafted.filter(
    (c) =>
      !knownIds.has(c.id) &&
      ![c.contact, c.second_contact].some((id) => id && knownContacts.has(id)) &&
      !(c.shutter && knownShutters.has(c.shutter)),
  );
  return [...current, ...added];
}

/** Merges drafted buildings, plans, areas and openings while preserving all existing settings. */
export function applyDraftHouse(current: House, drafted: House): House {
  return {
    ...current,
    areas: mergeDraftAreas(current.areas, drafted.areas),
    openings: mergeDraftOpenings(current.openings, drafted.openings),
    buildings: drafted.buildings.length > 0 ? drafted.buildings : current.buildings,
    plans: drafted.plans.length > 0 ? drafted.plans : current.plans,
  };
}

/** Whether anything is known about what is in the areas. A floor plan alone does not say. */
export const hasAreaSettings = ({ areas }: House): boolean =>
  Object.values(areas).some(
    (area) => area?.lights?.length || area?.heating?.climate || area?.presence?.sensors?.length,
  );

/** Without what somebody has already put into another area, as that is meant to be there. */
function notElsewhere({ areas }: House, area: string, found: AreaSettings): AreaSettings {
  const others = Object.entries(areas).flatMap(([id, other]) => (id !== area && other) || []);
  const lights = new Set(others.flatMap((other) => other.lights ?? []).map((l) => l.entity));
  const { heating, ...rest } = found;
  const isFree = !others.some((other) => other.heating?.climate === heating?.climate);
  return {
    ...rest,
    ...(rest.lights && { lights: rest.lights.filter(({ entity }) => !lights.has(entity)) }),
    ...(heating && isFree && { heating }),
  };
}

/** Adds what Home Assistant knows is in the areas. The plans stay as they are drawn. */
export const fillAreas = (house: House, drafted: House): House => ({
  ...house,
  areas: Object.entries(drafted.areas).reduce(
    (filled, [area, found]) =>
      found ? mergeAreaSuggestion(filled, area, notElsewhere(filled, area, found)) : filled,
    house,
  ).areas,
  openings: mergeDraftOpenings(house.openings, drafted.openings),
});

export function updatePlan(house: House, planId: string, updater: (plan: Plan) => Plan): House {
  return {
    ...house,
    plans: house.plans.map((plan) => (plan.id === planId ? updater(plan) : plan)),
  };
}

export function addBuilding(
  house: House,
  name: string,
  kind: BuildingKind,
  firstFloorName: string,
  floorId: string | null = null,
): { readonly house: House; readonly building: Building; readonly plan: Plan } {
  const building: Building = { id: makeId("bld"), name, kind };
  const plan: Plan = {
    id: makeId("plan"),
    name: firstFloorName,
    building: building.id,
    floor: floorId,
    level: 0,
    height: kind === "garage" ? 2.4 : 2.6,
    walls: [],
    rooms: [],
    items: [],
    objects: [],
    roofs: [],
  };
  return {
    house: {
      ...house,
      buildings: [...(house.buildings ?? []), building],
      plans: [...house.plans, plan],
    },
    building,
    plan,
  };
}

export function updateBuilding(
  house: House,
  buildingId: string,
  patch: Partial<Pick<Building, "name" | "kind" | "roof" | "elevation">>,
): House {
  return {
    ...house,
    buildings: (house.buildings ?? []).map((b) => (b.id === buildingId ? { ...b, ...patch } : b)),
  };
}

/** Removes a building and all its floors, detaching any openings placed on them without deleting them. */
export function removeBuilding(house: House, buildingId: string): House {
  const removedPlanIds = new Set(
    house.plans.filter((p) => p.building === buildingId).map((p) => p.id),
  );
  const openings = house.openings.map((opening) => {
    if (!opening.place || !removedPlanIds.has(opening.place.plan)) return opening;
    const { place: _removed, ...rest } = opening;
    return rest;
  });
  return {
    ...house,
    buildings: (house.buildings ?? []).filter((b) => b.id !== buildingId),
    plans: house.plans.filter((p) => p.building !== buildingId),
    openings,
  };
}

export interface NewFloor {
  readonly name: string;
  /** The id of the floor in Home Assistant. */
  readonly floor?: string | null;
  /** Without it, the first building, which begins with this floor if there is none. */
  readonly building?: string | null;
  /** A basement, below all others. */
  readonly isBelow?: boolean;
  /** Begins with the walls of the floor next to it. */
  readonly hasWalls?: boolean;
}

/** The floor next to a new one. */
export function floorBeside(house: House, building: string | null, isBelow = false) {
  return house.plans
    .filter((p) => p.building === building)
    .sort((a, b) => (isBelow ? a.level - b.level : b.level - a.level))[0];
}

/** Adds a floor on top of a building, or below it. */
export function addPlan(
  house: House,
  { name, floor = null, building, isBelow = false, hasWalls = false }: NewFloor,
): { readonly house: House; readonly plan: Plan } {
  let base = house;
  let target = building ?? house.buildings[0]?.id;
  if (!target) {
    const created: Building = { id: makeId("bld"), name: "House", kind: "house" };
    base = { ...house, buildings: [created] };
    target = created.id;
  }
  const beside = floorBeside(base, target, isBelow);
  const plan: Plan = {
    id: makeId("plan"),
    name,
    building: target,
    floor,
    level: beside ? beside.level + (isBelow ? -1 : 1) : 0,
    height: beside?.height ?? 2.6,
    walls: hasWalls ? copiedWalls(beside) : [],
    rooms: [],
    items: [],
    objects: [],
    roofs: [],
  };
  return { house: { ...base, plans: [...base.plans, plan] }, plan };
}

/** Railings and fences belong to the floor they are on. */
const copiedWalls = (source: Plan | undefined): Wall[] =>
  (source?.walls ?? [])
    .filter(({ kind }) => kind === "outer" || kind === "inner")
    .map((wall) => ({ ...wall, id: makeId("wall") }));

/** Ensures a single Outdoors plan (`building: null`) exists and returns it. */
export function ensureOutdoorsPlan(
  house: House,
  name: string,
): { readonly house: House; readonly plan: Plan } {
  const existing = house.plans.find((p) => p.building === null);
  if (existing) return { house, plan: existing };
  const plan: Plan = {
    id: makeId("outdoors"),
    name,
    building: null,
    floor: null,
    level: 0,
    height: 2.6,
    walls: [],
    rooms: [],
    items: [],
    objects: [],
    roofs: [],
  };
  return {
    house: { ...house, plans: [...house.plans, plan] },
    plan,
  };
}

export function renamePlan(house: House, planId: string, name: string): House {
  return updatePlan(house, planId, (plan) => ({ ...plan, name }));
}

export function updatePlanMeta(
  house: House,
  planId: string,
  patch: Partial<Pick<Plan, "name" | "floor" | "level" | "height">>,
): House {
  return updatePlan(house, planId, (plan) => ({ ...plan, ...patch }));
}

/** Takes all openings off a plan. Those that are linked to something stay, without a place. */
export function removePlacesOn(house: House, planId: string): House {
  const openings = house.openings.flatMap((opening) => {
    if (opening.place?.plan !== planId) return [opening];
    const { place: _removed, ...rest } = opening;
    return rest.contact || rest.second_contact || rest.shutter || rest.name ? [rest] : [];
  });
  return { ...house, openings };
}

/** Removes a floor, and its building with the last one. Its openings stay, without a place. */
export function removePlan(house: House, planId: string): House {
  const target = house.plans.find(({ id }) => id === planId);
  if (!target) return house;
  const openings = house.openings.map((opening) => {
    if (opening.place?.plan !== planId) return opening;
    const { place: _removed, ...rest } = opening;
    return rest;
  });
  const plans = house.plans.filter(({ id }) => id !== planId);
  const { building } = target;
  // Nobody could ever open a building without floors again.
  const isGone = building !== null && !plans.some((p) => p.building === building);
  return {
    ...house,
    buildings: isGone ? house.buildings.filter(({ id }) => id !== building) : house.buildings,
    plans: building === null ? plans : closeGaps(plans, building),
    openings,
  };
}

/** Floors count from the ground, so that none hangs in the air once the one below is gone. */
function closeGaps(plans: readonly Plan[], building: string): Plan[] {
  const own = plans.filter((p) => p.building === building).sort((a, b) => a.level - b.level);
  const above = own.filter(({ level }) => level >= 0);
  const below = own.filter(({ level }) => level < 0);
  const levels = new Map([
    ...above.map(({ id }, i) => [id, i] as const),
    ...below.map(({ id }, i) => [id, i - below.length] as const),
  ]);
  return plans.map((p) => {
    const level = levels.get(p.id) ?? p.level;
    return level === p.level ? p : { ...p, level };
  });
}

export function updateAreaSettings(
  house: House,
  areaId: string,
  patch: Partial<AreaSettings>,
): House {
  const prev = house.areas[areaId] ?? {};
  const next: Record<string, unknown> = { ...prev, ...patch };
  for (const [key, value] of Object.entries(next)) {
    if (value === undefined) delete next[key];
  }
  return {
    ...house,
    areas: {
      ...house.areas,
      [areaId]: next as AreaSettings,
    },
  };
}

/** The lamps on the plans that are switched together. */
export const lampsOf = (house: House, entity: string): PlanItem[] =>
  house.plans.flatMap(({ items }) =>
    items.filter((item) => item.kind === "light" && item.entity === entity),
  );

/** The lights of an area, and those whose lamps hang there on a plan. */
export function lightsIn(house: House, areaId: string): readonly AreaLight[] {
  const known = new Map((house.areas[areaId]?.lights ?? []).map((light) => [light.entity, light]));
  for (const plan of house.plans) {
    for (const { kind, entity, x, y } of plan.items) {
      if (kind === "light" && entity && !known.has(entity) && roomAt(plan, [x, y])?.area === areaId)
        known.set(entity, { entity });
    }
  }
  return [...known.values()];
}

/** Takes a light out of an area, unless one of its lamps still hangs there. */
export function dropLight(house: House, areaId: string, entity: string): House {
  const isThere = house.plans.some((plan) =>
    plan.items.some(
      (i) => i.kind === "light" && i.entity === entity && roomAt(plan, [i.x, i.y])?.area === areaId,
    ),
  );
  const { lights } = house.areas[areaId] ?? {};
  if (isThere || !lights?.some((light) => light.entity === entity)) return house;
  return updateAreaSettings(house, areaId, {
    lights: lights.filter((light) => light.entity !== entity),
  });
}

/**
 * Moves a light in `house.areas` to `toAreaId`. It stays in areas where another lamp than `itemId`
 * hangs on the same switch.
 */
export function moveLightArea(
  house: House,
  entity: string,
  toAreaId: string,
  itemId?: string,
): House {
  const kept = new Set(
    house.plans.flatMap((plan) =>
      plan.items
        .filter((i) => i.kind === "light" && i.entity === entity && i.id !== itemId)
        .map(({ x, y }) => roomAt(plan, [x, y])?.area),
    ),
  );
  let keptMeta: AreaLight = { entity };
  const nextAreas: Record<string, AreaSettings | undefined> = { ...house.areas };
  for (const [areaId, settings] of Object.entries(house.areas)) {
    if (!settings?.lights) continue;
    const found = settings.lights.find((l) => l.entity === entity);
    if (found) keptMeta = found;
    if (areaId !== toAreaId && found && !(itemId && kept.has(areaId))) {
      nextAreas[areaId] = {
        ...settings,
        lights: settings.lights.filter((l) => l.entity !== entity),
      };
    }
  }
  const dest = nextAreas[toAreaId] ?? {};
  const destLights = dest.lights ?? [];
  if (!destLights.some((l) => l.entity === entity)) {
    nextAreas[toAreaId] = { ...dest, lights: [...destLights, keptMeta] };
  }
  return { ...house, areas: nextAreas };
}

export function addAreaGroup(
  house: House,
  name: string,
  areaIds: readonly string[],
): { readonly house: House; readonly group: AreaGroup } {
  const group: AreaGroup = {
    id: makeId("group"),
    name,
    icon: "mdi:home",
    areas: [...areaIds],
  };
  return {
    house: { ...house, groups: [...house.groups, group] },
    group,
  };
}

export function updateAreaGroup(house: House, groupId: string, patch: Partial<AreaGroup>): House {
  return {
    ...house,
    groups: house.groups.map((group) => (group.id === groupId ? { ...group, ...patch } : group)),
  };
}

export function removeAreaGroup(house: House, groupId: string): House {
  return {
    ...house,
    groups: house.groups.filter(({ id }) => id !== groupId),
  };
}

export function mergeAreaSuggestion(house: House, areaId: string, suggestion: AreaSettings): House {
  const existing = house.areas[areaId] ?? {};
  const existingLights = existing.lights ?? [];
  const seenLights = new Set(existingLights.map((l) => l.entity));
  const addedLights = (suggestion.lights ?? []).filter((l) => !seenLights.has(l.entity));

  const existingSensors = existing.presence?.sensors ?? [];
  const seenSensors = new Set(existingSensors);
  const addedSensors = (suggestion.presence?.sensors ?? []).filter((s) => !seenSensors.has(s));

  const nextSettings: AreaSettings = {
    ...existing,
    ...(addedLights.length > 0 && { lights: [...existingLights, ...addedLights] }),
    ...(!existing.heating?.climate && suggestion.heating?.climate
      ? { heating: { ...existing.heating, ...suggestion.heating } }
      : {}),
    ...(addedSensors.length > 0
      ? {
          presence: {
            ...existing.presence,
            sensors: [...existingSensors, ...addedSensors],
          },
        }
      : {}),
  };

  if (JSON.stringify(nextSettings) === JSON.stringify(existing)) return house;
  return updateAreaSettings(house, areaId, nextSettings);
}

export function addTracker(
  house: House,
  name: string,
  entity: string,
  icon: string | null = null,
): { readonly house: House; readonly tracker: Tracker } {
  const tracker: Tracker = { id: makeId("trk"), name, icon, entity };
  return {
    house: { ...house, trackers: [...(house.trackers ?? []), tracker] },
    tracker,
  };
}

export function updateTracker(
  house: House,
  trackerId: string,
  patch: Partial<Omit<Tracker, "id">>,
): House {
  return {
    ...house,
    trackers: (house.trackers ?? []).map((t) => (t.id === trackerId ? { ...t, ...patch } : t)),
  };
}

export function removeTracker(house: House, trackerId: string): House {
  return {
    ...house,
    trackers: (house.trackers ?? []).filter((t) => t.id !== trackerId),
  };
}
