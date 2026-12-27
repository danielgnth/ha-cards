import type {
  GlowShape,
  House,
  ItemKind,
  ObjectKind,
  Opening,
  OpeningKind,
  OpeningPlace,
  Plan,
  PlanItem,
  PlanObject,
  PlanPoint,
  PlanRoom,
  Roof,
  RoomKind,
  Wall,
  WallKind,
} from "#shared/domain";
import { ITEM_SIZES, OBJECT_SIZES, OPENING_SIZES } from "./catalog";
import { syncOpeningsForPlan } from "./edit-geometry";
import { dropLight, makeId, updateAreaSettings, updatePlan } from "./edits";
import { syncRooms } from "./faces";
import { roomAt, roundMm } from "./geometry";
import { DEFAULT_LIGHT_ANGLE, DEFAULT_LIGHT_DIRECTION } from "./lighting";
import { isStairs } from "./stairs";
import {
  buildRectangleWalls,
  connectWalls,
  insertWallWithSplits,
  mergeCollinearWalls,
  moveWallConnected,
  moveWallEndpointConnected,
  setWallLength,
  type WallMove,
} from "./walls";

function replacePlanAndOpenings(
  house: House,
  planId: string,
  nextPlan: Plan,
  nextOpenings: readonly Opening[],
): House {
  return syncOpeningsForPlan(
    {
      ...house,
      plans: house.plans.map((p) => (p.id === planId ? nextPlan : p)),
      openings: nextOpenings,
    },
    planId,
  );
}

/** Inserts a straight wall with automatic T-junction / crossing splits and room re-sync. */
export function addWallToPlan(
  house: House,
  planId: string,
  kind: WallKind,
  begin: PlanPoint,
  end: PlanPoint,
): { readonly house: House; readonly wallIds: readonly string[] } {
  const plan = house.plans.find((p) => p.id === planId);
  if (!plan) return { house, wallIds: [] };
  const wall: Wall = { id: makeId("wall"), kind, begin, end };
  const res = insertWallWithSplits(plan, house.openings, wall, () => makeId("wall"));
  return {
    house: replacePlanAndOpenings(house, planId, res.plan, res.openings),
    wallIds: res.addedIds,
  };
}

/** Draws 4 connected walls forming a rectangle, splitting at T-junctions and syncing rooms. */
export function addWallRectToPlan(
  house: House,
  planId: string,
  kind: WallKind,
  a: PlanPoint,
  b: PlanPoint,
): { readonly house: House; readonly wallIds: readonly string[] } {
  const rectWalls = buildRectangleWalls(a, b, kind, () => makeId("wall"));
  if (rectWalls.length === 0) return { house, wallIds: [] };
  let current = house;
  const wallIds: string[] = [];
  for (const wall of rectWalls) {
    const plan = current.plans.find((p) => p.id === planId);
    if (!plan) break;
    const res = insertWallWithSplits(plan, current.openings, wall, () => makeId("wall"));
    current = replacePlanAndOpenings(current, planId, res.plan, res.openings);
    wallIds.push(...res.addedIds);
  }
  return { house: current, wallIds };
}

export function updateWallInPlan(
  house: House,
  planId: string,
  wallId: string,
  patch: Partial<Pick<Wall, "kind" | "height">>,
): House {
  const next = updatePlan(house, planId, (plan) => {
    const walls = (plan.walls ?? []).map((w) => {
      if (w.id !== wallId) return w;
      const merged: Record<string, unknown> = { ...w, ...patch };
      if (merged["height"] === undefined) delete merged["height"];
      return merged as unknown as Wall;
    });
    return syncRooms({ ...plan, walls });
  });
  return syncOpeningsForPlan(next, planId);
}

export function moveWallInPlan(
  house: House,
  planId: string,
  wallId: string,
  dx: number,
  dy: number,
  move: WallMove = {},
): House {
  const plan = house.plans.find((p) => p.id === planId);
  if (!plan) return house;
  const res = moveWallConnected(plan, house.openings, wallId, dx, dy, move);
  return replacePlanAndOpenings(house, planId, res.plan, res.openings);
}

export function moveWallEndInPlan(
  house: House,
  planId: string,
  wallId: string,
  endpoint: "begin" | "end",
  to: PlanPoint,
  free = false,
): House {
  const plan = house.plans.find((p) => p.id === planId);
  if (!plan) return house;
  const res = moveWallEndpointConnected(plan, house.openings, wallId, endpoint, to, free);
  return replacePlanAndOpenings(house, planId, res.plan, res.openings);
}

/** Once a wall has been let go: connects it with those it touches. */
export function connectWallsInPlan(house: House, planId: string): House {
  const plan = house.plans.find((p) => p.id === planId);
  if (!plan) return house;
  const res = connectWalls(plan, house.openings, () => makeId("wall"));
  return res.plan === plan ? house : replacePlanAndOpenings(house, planId, res.plan, res.openings);
}

export function resizeWallLengthInPlan(
  house: House,
  planId: string,
  wallId: string,
  length: number,
): House {
  const plan = house.plans.find((p) => p.id === planId);
  if (!plan) return house;
  const res = setWallLength(plan, house.openings, wallId, length);
  return replacePlanAndOpenings(house, planId, res.plan, res.openings);
}

/** Removes a wall, merges any collinear neighbors, re-syncs rooms, and detaches orphaned openings. */
export function removeWallFromPlan(house: House, planId: string, wallId: string): House {
  const plan = house.plans.find((p) => p.id === planId);
  if (!plan) return house;
  const filtered: Plan = {
    ...plan,
    walls: (plan.walls ?? []).filter((w) => w.id !== wallId),
  };
  const merged = mergeCollinearWalls(filtered, house.openings);
  const synced = syncRooms(merged.plan);
  return replacePlanAndOpenings(house, planId, synced, merged.openings);
}

/** Assigns an enclosed face to an HA area or a custom name, updating attached openings' areas. */
export function assignFaceToRoom(
  house: House,
  planId: string,
  outline: readonly PlanPoint[],
  assignment: { readonly area: string | null; readonly name?: string },
): { readonly house: House; readonly room: PlanRoom } {
  const room: PlanRoom = {
    id: makeId("room"),
    kind: "room",
    area: assignment.area,
    outline: [...outline],
    ...(assignment.area === null && assignment.name ? { name: assignment.name } : {}),
  };
  const next = updatePlan(house, planId, (plan) =>
    syncRooms({ ...plan, rooms: [...(plan.rooms ?? []), room] }),
  );
  return { house: syncOpeningsForPlan(next, planId), room };
}

export function updateRoomInPlan(
  house: House,
  planId: string,
  roomId: string,
  patch: Partial<PlanRoom>,
): House {
  const next = updatePlan(house, planId, (plan) => ({
    ...plan,
    rooms: (plan.rooms ?? []).map((room) => {
      if (room.id !== roomId) return room;
      const merged: Record<string, unknown> = { ...room, ...patch };
      if (merged["area"] !== null) delete merged["name"];
      for (const key of Object.keys(merged)) if (merged[key] === undefined) delete merged[key];
      return merged as unknown as PlanRoom;
    }),
  }));
  return syncOpeningsForPlan(next, planId);
}

/** Removes a room, a balcony or a part of the garden. The walls around it stay. */
export function removeRoomFromPlan(house: House, planId: string, roomId: string): House {
  const next = updatePlan(house, planId, (p) => ({
    ...p,
    rooms: p.rooms.filter((r) => r.id !== roomId),
  }));
  return syncOpeningsForPlan(next, planId);
}

export function addGroundToPlan(
  house: House,
  planId: string,
  kind: RoomKind,
  outline: readonly PlanPoint[],
  area: string | null = null,
  name?: string,
): { readonly house: House; readonly room: PlanRoom } {
  const room: PlanRoom = {
    id: makeId("ground"),
    kind,
    area,
    outline: [...outline],
    ...(area === null && name ? { name } : {}),
  };
  return {
    house: updatePlan(house, planId, (plan) => ({
      ...plan,
      rooms: [...(plan.rooms ?? []), room],
    })),
    room,
  };
}

export function addBalconyToPlan(
  house: House,
  planId: string,
  outline: readonly PlanPoint[],
): { readonly house: House; readonly room: PlanRoom } {
  const { house: next, room } = addGroundToPlan(house, planId, "balcony", outline);
  return { house: updateRoomInPlan(next, planId, room.id, { railing: "bars" }), room };
}

/** Changes the outline of a balcony or a part of the garden. */
export function setOutline(
  house: House,
  planId: string,
  roomId: string,
  change: (outline: readonly PlanPoint[]) => readonly PlanPoint[],
): House {
  return updatePlan(house, planId, (plan) => ({
    ...plan,
    rooms: plan.rooms.map((room) =>
      room.id === roomId ? { ...room, outline: change(room.outline) } : room,
    ),
  }));
}

export function insertGroundVertex(
  house: House,
  planId: string,
  roomId: string,
  afterIndex: number,
  pt: PlanPoint,
): House {
  return updatePlan(house, planId, (plan) => ({
    ...plan,
    rooms: (plan.rooms ?? []).map((room) => {
      if (room.id !== roomId) return room;
      const outline = [...room.outline];
      outline.splice(afterIndex + 1, 0, { x: roundMm(pt.x), y: roundMm(pt.y) });
      return { ...room, outline };
    }),
  }));
}

export function placeNewOpeningOnPlan(
  house: House,
  kind: OpeningKind,
  place: OpeningPlace,
  area: string | null,
  options: { readonly is_double?: boolean; readonly name?: string } = {},
): { readonly house: House; readonly opening: Opening } {
  const defaults = OPENING_SIZES[kind];
  const opening: Opening = {
    id: makeId("open"),
    kind,
    area,
    place,
    sill: defaults.sill,
    height: defaults.height,
    ...(options.is_double && { is_double: true }),
    ...(options.name && { name: options.name }),
  };
  return {
    house: { ...house, openings: [...house.openings, opening] },
    opening,
  };
}

export function attachExistingOpeningToPlan(
  house: House,
  openingId: string,
  place: OpeningPlace,
  area: string | null,
): House {
  return updateOpening(house, openingId, {
    place,
    ...(area !== null && { area }),
  });
}

export function updateOpening(house: House, openingId: string, patch: Partial<Opening>): House {
  return {
    ...house,
    openings: house.openings.map((opening) => {
      if (opening.id !== openingId) return opening;
      const merged: Record<string, unknown> = { ...opening, ...patch };
      if (!merged["is_double"] || merged["kind"] === "passage") delete merged["second_contact"];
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

/** Places a new device (`PlanItem`) on `planId` (unbound by default until user picks its entity). */
export function addItemToPlan(
  house: House,
  planId: string,
  kind: ItemKind,
  x: number,
  y: number,
  options: { readonly shape?: GlowShape; readonly entity?: string | null } = {},
): { readonly house: House; readonly item: PlanItem } {
  const defaults = ITEM_SIZES[kind];
  const shape = kind === "light" ? (options.shape ?? "round") : undefined;
  const needsDirection =
    shape === "beam" || kind === "motion" || kind === "presence" || kind === "camera";
  const item: PlanItem = {
    id: makeId("item"),
    kind,
    entity: options.entity ?? null,
    x: roundMm(x),
    y: roundMm(y),
    ...(shape && { shape }),
    ...(defaults.reach !== undefined && { reach: defaults.reach }),
    ...(shape === "beam"
      ? { angle: DEFAULT_LIGHT_ANGLE, direction: DEFAULT_LIGHT_DIRECTION }
      : defaults.angle !== undefined
        ? { angle: defaults.angle }
        : {}),
    ...(needsDirection && { direction: DEFAULT_LIGHT_DIRECTION }),
    height: defaults.height,
  };
  return {
    house: updatePlan(house, planId, (plan) => ({
      ...plan,
      items: [...(plan.items ?? []), item],
    })),
    item,
  };
}

export type AutoLinkKind = "lights" | "presence" | "heating" | null;

function linkItemEntityToArea(
  house: House,
  areaId: string,
  kind: ItemKind,
  entity: string,
): { readonly house: House; readonly autoLinked: AutoLinkKind } {
  const existing = house.areas[areaId] ?? {};
  if (kind === "light") {
    const lights = existing.lights ?? [];
    if (lights.some((l) => l.entity === entity)) return { house, autoLinked: null };
    return {
      house: updateAreaSettings(house, areaId, { lights: [...lights, { entity }] }),
      autoLinked: "lights",
    };
  }
  if (kind === "motion" || kind === "presence") {
    const sensors = existing.presence?.sensors ?? [];
    if (sensors.includes(entity)) return { house, autoLinked: null };
    return {
      house: updateAreaSettings(house, areaId, {
        presence: { ...existing.presence, sensors: [...sensors, entity] },
      }),
      autoLinked: "presence",
    };
  }
  if (kind === "thermostat") {
    if (existing.heating?.climate === entity) return { house, autoLinked: null };
    return {
      house: updateAreaSettings(house, areaId, {
        heating: { ...existing.heating, climate: entity },
      }),
      autoLinked: "heating",
    };
  }
  return { house, autoLinked: null };
}

/**
 * Sets a placed device's entity and automatically links it into its host area's lights,
 * presence sensors, or heating thermostat as appropriate.
 */
export function assignItemEntity(
  house: House,
  planId: string,
  itemId: string,
  entity: string | null,
): { readonly house: House; readonly autoLinked: AutoLinkKind; readonly areaId: string | null } {
  const plan = house.plans.find((p) => p.id === planId);
  const item = plan?.items.find((i) => i.id === itemId);
  if (!plan || !item) return { house, autoLinked: null, areaId: null };

  const updated = updatePlanItem(house, planId, itemId, { entity });
  if (!entity) return { house: updated, autoLinked: null, areaId: null };

  const hostAreaId = roomAt(plan, [item.x, item.y])?.area ?? null;
  if (!hostAreaId) return { house: updated, autoLinked: null, areaId: null };

  const linked = linkItemEntityToArea(updated, hostAreaId, item.kind, entity);
  return { house: linked.house, autoLinked: linked.autoLinked, areaId: hostAreaId };
}

/** Whole degrees and whole millimetres, as they are stored. A missing value takes a field away. */
function patched<T extends object>(before: T, patch: Partial<T>): T {
  const entries = Object.entries({ ...before, ...patch }).flatMap(([key, value]) => {
    if (value === undefined) return [];
    if (typeof value !== "number") return [[key, value]];
    return [[key, key === "angle" || key === "direction" ? Math.round(value) : roundMm(value)]];
  });
  return Object.fromEntries(entries) as T;
}

export function updatePlanItem(
  house: House,
  planId: string,
  itemId: string,
  patch: Partial<PlanItem>,
): House {
  const next = updatePlan(house, planId, (plan) => ({
    ...plan,
    items: (plan.items ?? []).map((item) => {
      if (item.id !== itemId) return item;
      const next = patched(item, patch);
      if (next.shape === "beam") {
        return {
          ...next,
          angle: next.angle ?? DEFAULT_LIGHT_ANGLE,
          direction: next.direction ?? DEFAULT_LIGHT_DIRECTION,
        };
      }
      return next;
    }),
  }));
  const isMoved = patch.x !== undefined || patch.y !== undefined;
  return isMoved ? followLamp(house, next, planId, itemId) : next;
}

/** A light belongs to the area its lamps are in, so it changes with a lamp that is moved. */
function followLamp(before: House, after: House, planId: string, itemId: string): House {
  const places = [before, after].map((house) => {
    const plan = house.plans.find(({ id }) => id === planId);
    const item = plan?.items.find(({ id }) => id === itemId);
    return plan && item ? { item, area: roomAt(plan, [item.x, item.y])?.area } : undefined;
  });
  const [from, to] = places;
  if (to?.item.kind !== "light" || !to.item.entity || !to.area || from?.area === to.area)
    return after;
  const { entity } = to.item;
  const { house } = linkItemEntityToArea(after, to.area, "light", entity);
  return from?.area ? dropLight(house, from.area, entity) : house;
}

/** Says which display this is, or that it is none that Home Assistant knows. */
export const linkScreen = (
  house: House,
  planId: string,
  itemId: string,
  screen: string | undefined,
): House =>
  updatePlan(house, planId, (plan) => ({
    ...plan,
    items: plan.items.map((item) => {
      if (item.id !== itemId) return item;
      const { screen: _, ...rest } = item;
      return screen ? { ...rest, screen } : rest;
    }),
  }));

export function duplicatePlanItem(
  house: House,
  planId: string,
  itemId: string,
): { readonly house: House; readonly item: PlanItem } | null {
  const plan = house.plans.find((p) => p.id === planId);
  const src = plan?.items.find((i) => i.id === itemId);
  if (!plan || !src) return null;
  const { panel: _, screen: _screen, ...rest } = src;
  const copy: PlanItem = {
    ...rest,
    id: makeId("item"),
    // Several lamps are often on the same switch. Of everything else, there is only one.
    entity: src.kind === "light" ? src.entity : null,
    x: roundMm(src.x + 0.5),
    y: roundMm(src.y + 0.5),
  };
  const next = updatePlan(house, planId, (p) => ({ ...p, items: [...(p.items ?? []), copy] }));
  // It may already be in the next room.
  const area = copy.entity ? roomAt(plan, [copy.x, copy.y])?.area : undefined;
  return {
    house:
      area && copy.entity ? linkItemEntityToArea(next, area, "light", copy.entity).house : next,
    item: copy,
  };
}

/** Removes a device from the plan ONLY (does not remove it from its area's settings). */
export function removeItemFromPlan(house: House, planId: string, itemId: string): House {
  return updatePlan(house, planId, (plan) => ({
    ...plan,
    items: (plan.items ?? []).filter((item) => item.id !== itemId),
  }));
}

export function addObjectToPlan(
  house: House,
  planId: string,
  kind: ObjectKind,
  x: number,
  y: number,
  angle = 0,
): { readonly house: House; readonly object: PlanObject } {
  const size = OBJECT_SIZES[kind];
  const obj: PlanObject = {
    id: makeId("obj"),
    kind,
    x: roundMm(x),
    y: roundMm(y),
    width: size.width,
    depth: size.depth,
    angle: Math.round(((angle % 360) + 360) % 360),
    // Without a height, stairs lead up to the next floor.
    ...(!isStairs(kind) && { height: size.height }),
  };
  return {
    house: updatePlan(house, planId, (plan) => ({
      ...plan,
      objects: [...(plan.objects ?? []), obj],
    })),
    object: obj,
  };
}

export function updateObjectInPlan(
  house: House,
  planId: string,
  objectId: string,
  patch: Partial<PlanObject>,
): House {
  return updatePlan(house, planId, (plan) => ({
    ...plan,
    objects: (plan.objects ?? []).map((o) => (o.id === objectId ? patched(o, patch) : o)),
  }));
}

export function duplicateObjectInPlan(
  house: House,
  planId: string,
  objectId: string,
): { readonly house: House; readonly object: PlanObject } | null {
  const plan = house.plans.find((p) => p.id === planId);
  const src = plan?.objects.find((o) => o.id === objectId);
  if (!src) return null;
  const copy: PlanObject = {
    ...src,
    id: makeId("obj"),
    x: roundMm(src.x + 0.5),
    y: roundMm(src.y + 0.5),
  };
  return {
    house: updatePlan(house, planId, (p) => ({ ...p, objects: [...(p.objects ?? []), copy] })),
    object: copy,
  };
}

export function removeObjectFromPlan(house: House, planId: string, objectId: string): House {
  return updatePlan(house, planId, (plan) => ({
    ...plan,
    objects: (plan.objects ?? []).filter((o) => o.id !== objectId),
  }));
}

export function addRoofToPlan(
  house: House,
  planId: string,
  roof: Omit<Roof, "id">,
): { readonly house: House; readonly roof: Roof } {
  const created: Roof = { ...roof, id: makeId("roof") };
  return {
    house: updatePlan(house, planId, (plan) => ({
      ...plan,
      roofs: [...(plan.roofs ?? []), created],
    })),
    roof: created,
  };
}

export function updateRoofInPlan(
  house: House,
  planId: string,
  roofId: string,
  patch: Partial<Roof>,
): House {
  return updatePlan(house, planId, (plan) => ({
    ...plan,
    roofs: (plan.roofs ?? []).map((r) => (r.id === roofId ? patched(r, patch) : r)),
  }));
}

export function duplicateRoofInPlan(
  house: House,
  planId: string,
  roofId: string,
): { readonly house: House; readonly roof: Roof } | null {
  const plan = house.plans.find((p) => p.id === planId);
  const src = plan?.roofs.find((r) => r.id === roofId);
  if (!src) return null;
  const copy: Roof = {
    ...src,
    id: makeId("roof"),
    x: roundMm(src.x + 0.5),
    y: roundMm(src.y + 0.5),
  };
  return {
    house: updatePlan(house, planId, (p) => ({ ...p, roofs: [...(p.roofs ?? []), copy] })),
    roof: copy,
  };
}

export function removeRoofFromPlan(house: House, planId: string, roofId: string): House {
  return updatePlan(house, planId, (plan) => ({
    ...plan,
    roofs: (plan.roofs ?? []).filter((r) => r.id !== roofId),
  }));
}
