import {
  type AreaGroup,
  type AreaLight,
  type AreaSettings,
  type Box,
  DEFAULT_LIGHT_ANGLE,
  DEFAULT_LIGHT_DIRECTION,
  DEFAULT_LIGHT_REACH,
  type House,
  type Opening,
  type OpeningKind,
  type Plan,
  type PlanItem,
  type PlanRoom,
  type PluginKey,
  snapHalf,
} from "#domain";

let idCounter = 1;
const makeId = (prefix: string): string => `${prefix}_${Date.now().toString(36)}_${idCounter++}`;

export function togglePlugin(house: House, key: PluginKey): House {
  const has = house.plugins.includes(key);
  const plugins = has ? house.plugins.filter((item) => item !== key) : [...house.plugins, key];
  return { ...house, plugins };
}

export function setAlarmEntity(house: House, alarm: string | null): House {
  return { ...house, alarm };
}

/** Merges generated geometry and missing areas/openings while preserving all existing settings. */
export function applyDraftHouse(current: House, drafted: House): House {
  const areas: Record<string, AreaSettings | undefined> = { ...current.areas };
  for (const [areaId, settings] of Object.entries(drafted.areas)) {
    if (!settings) continue;
    const existing = areas[areaId];
    if (!existing || Object.keys(existing).length === 0) {
      areas[areaId] = settings;
    }
  }

  const knownIds = new Set(current.openings.map((o) => o.id));
  const knownContacts = new Set(
    current.openings.map((o) => o.contact).filter((c): c is string => Boolean(c)),
  );
  const knownShutters = new Set(
    current.openings.map((o) => o.shutter).filter((s): s is string => Boolean(s)),
  );
  const usedDraftPlaces = new Set<number>();

  const mergedOpenings: Opening[] = current.openings.map((opening) => {
    if (opening.place) return opening;
    const matchIndex = drafted.openings.findIndex(
      (candidate, index) =>
        !usedDraftPlaces.has(index) &&
        candidate.place !== undefined &&
        ((opening.contact !== undefined && candidate.contact === opening.contact) ||
          (opening.shutter !== undefined && candidate.shutter === opening.shutter)),
    );
    if (matchIndex < 0) return opening;
    const match = drafted.openings[matchIndex];
    if (!match?.place) return opening;
    usedDraftPlaces.add(matchIndex);
    return { ...opening, place: match.place };
  });

  for (const candidate of drafted.openings) {
    if (knownIds.has(candidate.id)) continue;
    if (candidate.contact && knownContacts.has(candidate.contact)) continue;
    if (candidate.shutter && knownShutters.has(candidate.shutter)) continue;
    mergedOpenings.push(candidate);
  }

  return {
    ...current,
    areas,
    openings: mergedOpenings,
    plans: drafted.plans,
  };
}

export function addPlan(
  house: House,
  name: string,
  floor: string | null,
): { readonly house: House; readonly plan: Plan } {
  const plan: Plan = {
    id: makeId("plan"),
    name,
    floor,
    rooms: [],
    items: [],
  };
  return {
    house: { ...house, plans: [...house.plans, plan] },
    plan,
  };
}

export function renamePlan(house: House, planId: string, name: string): House {
  return updatePlan(house, planId, (plan) => ({ ...plan, name }));
}

/** Removes a floor plan along with its rooms and items, detaching its openings without deleting them. */
export function removePlan(house: House, planId: string): House {
  const target = house.plans.find(({ id }) => id === planId);
  if (!target) return house;
  const removedRooms = new Set(target.rooms.map(({ id }) => id));
  const openings = house.openings.map((opening) => {
    if (!opening.place || !removedRooms.has(opening.place.room)) return opening;
    const { place: _removed, ...rest } = opening;
    return rest;
  });
  return {
    ...house,
    plans: house.plans.filter(({ id }) => id !== planId),
    openings,
  };
}

export function placeOpeningOnPlan(
  house: House,
  planId: string,
  openingId: string,
  preferredRoomId?: string,
): { readonly house: House; readonly planId: string } | null {
  const opening = house.openings.find(({ id }) => id === openingId);
  if (!opening) return null;
  const activePlan = house.plans.find(({ id }) => id === planId);
  const targetPlan =
    (activePlan?.rooms.some(({ area }) => area === opening.area) ? activePlan : undefined) ??
    house.plans.find((plan) => plan.rooms.some(({ area }) => area === opening.area)) ??
    activePlan;
  if (!targetPlan) return null;
  const room =
    (preferredRoomId ? targetPlan.rooms.find(({ id }) => id === preferredRoomId) : undefined) ??
    targetPlan.rooms.find(({ area }) => area === opening.area) ??
    targetPlan.rooms.find(({ is_outdoors }) => !is_outdoors) ??
    targetPlan.rooms[0];
  if (!room) return null;
  const width = Math.min(opening.kind === "garage" ? 4 : 2, Math.max(1, room.width - 1));
  return {
    planId: targetPlan.id,
    house: updateOpening(house, opening.id, {
      area: room.area,
      place: {
        room: room.id,
        side: "top",
        at: snapHalf(room.width / 2),
        width,
      },
    }),
  };
}

export function updatePlan(house: House, planId: string, updater: (plan: Plan) => Plan): House {
  return {
    ...house,
    plans: house.plans.map((plan) => (plan.id === planId ? updater(plan) : plan)),
  };
}

export function addRoomToPlan(
  house: House,
  planId: string,
  areaId: string,
  isOutdoors: boolean,
  bounds: Box,
): { readonly house: House; readonly room: PlanRoom } {
  const width = 6;
  const height = 5;
  const x = snapHalf(bounds.x + bounds.width / 2 - width / 2);
  const y = snapHalf(bounds.y + bounds.height / 2 - height / 2);
  const room: PlanRoom = {
    id: makeId("room"),
    area: areaId,
    x,
    y,
    width,
    height,
    is_outdoors: isOutdoors,
  };
  return {
    house: updatePlan(house, planId, (plan) => ({
      ...plan,
      rooms: [...plan.rooms, room],
    })),
    room,
  };
}

export function updateRoomInPlan(
  house: House,
  planId: string,
  roomId: string,
  patch: Partial<PlanRoom>,
): House {
  const next = updatePlan(house, planId, (plan) => ({
    ...plan,
    rooms: plan.rooms.map((room) => (room.id === roomId ? { ...room, ...patch } : room)),
  }));
  if (patch.area === undefined) return next;
  const nextArea = patch.area;
  return {
    ...next,
    openings: next.openings.map((opening) =>
      opening.place?.room === roomId ? { ...opening, area: nextArea } : opening,
    ),
  };
}

export function removeRoomFromPlan(house: House, planId: string, roomId: string): House {
  const nextHouse = updatePlan(house, planId, (plan) => ({
    ...plan,
    rooms: plan.rooms.filter(({ id }) => id !== roomId),
  }));
  return {
    ...nextHouse,
    openings: nextHouse.openings.map((opening) => {
      if (opening.place?.room !== roomId) return opening;
      const { place: _removed, ...rest } = opening;
      return rest;
    }),
  };
}

export function addOpeningToPlan(
  house: House,
  planId: string,
  kind: OpeningKind,
  roomId: string,
  defaultName: string,
): { readonly house: House; readonly opening: Opening } | null {
  const plan = house.plans.find(({ id }) => id === planId);
  const room = plan?.rooms.find(({ id }) => id === roomId);
  if (!room) return null;
  const width = Math.min(kind === "garage" ? 4 : 2, Math.max(1, room.width - 1));
  const opening: Opening = {
    id: makeId("open"),
    kind,
    area: room.area,
    name: defaultName,
    place: {
      room: room.id,
      side: "top",
      at: snapHalf(room.width / 2),
      width,
    },
  };
  return {
    house: { ...house, openings: [...house.openings, opening] },
    opening,
  };
}

export function updateOpening(house: House, openingId: string, patch: Partial<Opening>): House {
  return {
    ...house,
    openings: house.openings.map((opening) => {
      if (opening.id !== openingId) return opening;
      const merged: Record<string, unknown> = { ...opening, ...patch };
      for (const [key, value] of Object.entries(merged)) {
        if (value === undefined) delete merged[key];
      }
      return merged as unknown as Opening;
    }),
  };
}

export function unplaceOpening(house: House, openingId: string): House {
  return {
    ...house,
    openings: house.openings.map((opening) => {
      if (opening.id !== openingId || !opening.place) return opening;
      const { place: _removed, ...rest } = opening;
      return rest;
    }),
  };
}

export function removeOpening(house: House, openingId: string): House {
  return {
    ...house,
    openings: house.openings.filter(({ id }) => id !== openingId),
  };
}

export function addLightToPlan(
  house: House,
  planId: string,
  entity: string,
  x: number,
  y: number,
  areaId?: string,
): House {
  let next = updatePlan(house, planId, (plan) => {
    const existing = plan.items.find((item) => item.entity === entity);
    if (existing) {
      return {
        ...plan,
        items: plan.items.map((item) =>
          item.entity === entity ? { ...item, x: snapHalf(x), y: snapHalf(y) } : item,
        ),
      };
    }
    const item: PlanItem = {
      entity,
      x: snapHalf(x),
      y: snapHalf(y),
      shape: "round",
      reach: DEFAULT_LIGHT_REACH,
    };
    return { ...plan, items: [...plan.items, item] };
  });

  if (areaId) {
    const settings = next.areas[areaId] ?? {};
    const lights = settings.lights ?? [];
    if (!lights.some((light) => light.entity === entity)) {
      next = updateAreaSettings(next, areaId, { lights: [...lights, { entity }] });
    }
  }
  return next;
}

export function updatePlanItem(
  house: House,
  planId: string,
  entity: string,
  patch: Partial<PlanItem>,
): House {
  return updatePlan(house, planId, (plan) => ({
    ...plan,
    items: plan.items.map((item) => {
      if (item.entity !== entity) return item;
      const merged: PlanItem = { ...item, ...patch };
      if (merged.shape === "beam") {
        return {
          ...merged,
          angle: merged.angle ?? DEFAULT_LIGHT_ANGLE,
          direction: merged.direction ?? DEFAULT_LIGHT_DIRECTION,
        };
      }
      return merged;
    }),
  }));
}

export function removeLightFromPlan(house: House, planId: string, entity: string): House {
  return updatePlan(house, planId, (plan) => ({
    ...plan,
    items: plan.items.filter((item) => item.entity !== entity),
  }));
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

/** Moves a light's membership in `house.areas` from any old area to `toAreaId`. */
export function moveLightArea(house: House, entity: string, toAreaId: string): House {
  let keptMeta: AreaLight = { entity };
  const nextAreas: Record<string, AreaSettings | undefined> = { ...house.areas };
  for (const [areaId, settings] of Object.entries(house.areas)) {
    if (!settings?.lights) continue;
    const found = settings.lights.find((l) => l.entity === entity);
    if (found) keptMeta = found;
    if (areaId !== toAreaId && found) {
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
      ? { heating: suggestion.heating }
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
