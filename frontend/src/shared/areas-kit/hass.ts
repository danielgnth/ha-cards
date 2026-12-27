import type {
  AreaInfo,
  EntityState,
  EntityStates,
  House,
  HouseHint,
  ItemKind,
  Opening,
} from "#shared/domain";

export interface HassConnection {
  sendMessagePromise<T>(message: Record<string, unknown>): Promise<T>;
  subscribeMessage<T>(
    callback: (message: T) => void,
    subscribeMessage: Record<string, unknown>,
  ): Promise<() => Promise<void> | void>;
}

export interface RawEntityState {
  readonly state: string;
  readonly attributes: Readonly<Record<string, unknown>>;
  readonly last_changed?: string;
}

export interface HassDeviceEntry {
  readonly id: string;
  readonly name?: string | null;
  readonly name_by_user?: string | null;
  readonly area_id?: string | null;
  readonly identifiers?: readonly (readonly [string, string])[];
}

export interface HassEntityRegistryEntry {
  readonly entity_id: string;
  readonly device_id?: string | null;
  readonly area_id?: string | null;
  readonly translation_key?: string | null;
  readonly platform?: string;
  readonly name?: string | null;
  readonly original_name?: string | null;
}

export interface AreasHass {
  /** Requests with the login of whoever looks at the page. */
  readonly fetchWithAuth?: (path: string, init?: RequestInit) => Promise<Response>;
  readonly connection: HassConnection;
  readonly locale: { readonly language: string };
  readonly config?: {
    readonly unit_system?: { readonly temperature?: string };
    readonly latitude?: number;
    readonly longitude?: number;
    readonly time_zone?: string;
  };
  readonly themes?: { readonly darkMode?: boolean };
  readonly states: Readonly<Record<string, RawEntityState | undefined>>;
  readonly devices?: Readonly<Record<string, HassDeviceEntry | undefined>>;
  readonly entities?: Readonly<Record<string, HassEntityRegistryEntry | undefined>>;
}

export function haTemperatureUnit(source: AreasHass | undefined): string {
  return source?.config?.unit_system?.temperature || "°C";
}

export type DeviceMetric = (typeof GROUP_METRICS)[number];

export interface AreaDeviceEntity {
  readonly metric: DeviceMetric;
  readonly entityId: string;
}

export interface AreaDeviceInfo {
  readonly id: string;
  readonly name: string;
  readonly href: string;
  readonly entities: readonly AreaDeviceEntity[];
}

export interface EntityOption {
  readonly id: string;
  readonly name: string;
}

const addIfPresent = (ids: Set<string>, id: string | null | undefined): void => {
  if (id) ids.add(id);
};

function addDeviceEntityIds(
  ids: Set<string>,
  house: House,
  areas: readonly AreaInfo[],
  source: AreasHass | undefined,
): void {
  if (!source?.devices || !source.entities) return;
  for (const area of areas) {
    for (const item of findAreaDevice(source, area.id, false)?.entities ?? []) {
      ids.add(item.entityId);
    }
  }
  for (const group of house.groups) {
    for (const item of findAreaDevice(source, group.id, true)?.entities ?? []) {
      ids.add(item.entityId);
    }
  }
}

function addPlanItemIds(ids: Set<string>, house: House): void {
  for (const plan of house.plans) {
    for (const item of plan.items ?? []) {
      addIfPresent(ids, item.entity);
      for (const target of item.targets ?? []) {
        addIfPresent(ids, target.x);
        addIfPresent(ids, target.y);
      }
    }
  }
}

/** Collects every entity id referenced by a house, its areas, trackers, hints, and area devices. */
export function collectHouseEntityIds(
  house: House,
  areas: readonly AreaInfo[],
  hints: readonly HouseHint[],
  source?: AreasHass,
): Set<string> {
  const ids = new Set<string>();
  addIfPresent(ids, house.alarm);
  // Where the light comes from in 3D.
  ids.add("sun.sun");
  for (const tracker of house.trackers ?? []) addIfPresent(ids, tracker.entity);
  for (const area of areas) {
    addIfPresent(ids, area.temperature);
    addIfPresent(ids, area.humidity);
    addIfPresent(ids, area.occupancy);
  }
  for (const settings of Object.values(house.areas)) {
    for (const light of settings?.lights ?? []) ids.add(light.entity);
    addIfPresent(ids, settings?.heating?.climate);
    for (const sensor of settings?.presence?.sensors ?? []) ids.add(sensor);
  }
  for (const opening of house.openings) {
    addIfPresent(ids, opening.contact);
    addIfPresent(ids, opening.second_contact);
    addIfPresent(ids, opening.shutter);
  }
  addPlanItemIds(ids, house);
  for (const hint of hints) {
    if (hint.subject.includes(".")) ids.add(hint.subject);
  }
  addDeviceEntityIds(ids, house, areas, source);
  return ids;
}

const AREA_METRICS = [
  "occupied",
  "lights_on",
  "openings_open",
  "window_open",
  "heating_now",
  "shutters_now",
] as const;
const GROUP_METRICS = [...AREA_METRICS, "temperature", "humidity"] as const;

function metricOfEntity(entry: HassEntityRegistryEntry): DeviceMetric | undefined {
  return (
    GROUP_METRICS.find((metric) => metric === entry.translation_key) ??
    GROUP_METRICS.find((metric) => entry.entity_id.endsWith(`_${metric}`))
  );
}

/** Finds the Room Panels summary device and its entities for an area or group. */
export function findAreaDevice(
  source: AreasHass | undefined,
  targetId: string,
  isGroup: boolean,
): AreaDeviceInfo | undefined {
  const devices = source?.devices;
  const entities = source?.entities;
  if (!devices || !entities) return undefined;
  const expected = `area_${targetId}`;
  const device = Object.values(devices).find((entry) =>
    entry?.identifiers?.some(([domain, ident]) => domain === "room_panels" && ident === expected),
  );
  if (!device) return undefined;

  const allowed: readonly DeviceMetric[] = isGroup ? GROUP_METRICS : AREA_METRICS;
  const byMetric = new Map<DeviceMetric, string>();
  for (const entry of Object.values(entities)) {
    if (!entry || entry.device_id !== device.id) continue;
    const metric = metricOfEntity(entry);
    if (metric && allowed.includes(metric) && !byMetric.has(metric)) {
      byMetric.set(metric, entry.entity_id);
    }
  }
  const ordered: AreaDeviceEntity[] = [];
  for (const metric of allowed) {
    const entityId = byMetric.get(metric);
    if (entityId) ordered.push({ metric, entityId });
  }
  return {
    id: device.id,
    name: device.name_by_user || device.name || targetId,
    href: `/config/devices/device/${device.id}`,
    entities: ordered,
  };
}

/** Resolves the Home Assistant area id of `entityId` via the entity or its parent device. */
export function entityHaAreaId(source: AreasHass | undefined, entityId: string): string | null {
  const entry = source?.entities?.[entityId];
  if (!entry) return null;
  if (entry.area_id) return entry.area_id;
  if (entry.device_id) return source?.devices?.[entry.device_id]?.area_id ?? null;
  return null;
}

function hasAnyChange(
  entityIds: ReadonlySet<string>,
  all: Readonly<Record<string, RawEntityState | undefined>>,
  previousRaw: ReadonlyMap<string, RawEntityState | undefined>,
): boolean {
  if (previousRaw.size !== entityIds.size) return true;
  for (const id of entityIds) {
    if (!previousRaw.has(id) || previousRaw.get(id) !== all[id]) return true;
  }
  return false;
}

/**
 * Extracts only the entity states needed for `entityIds`, returning the previous map unchanged
 * when none of the relevant entities changed (so unrelated HA updates never re-render the plan).
 */
export function extractRelevantStates(
  source: AreasHass | undefined,
  entityIds: ReadonlySet<string>,
  previousRaw: ReadonlyMap<string, RawEntityState | undefined>,
  previousStates: EntityStates,
): {
  readonly states: EntityStates;
  readonly raw: ReadonlyMap<string, RawEntityState | undefined>;
  readonly changed: boolean;
} {
  if (!source || !hasAnyChange(entityIds, source.states, previousRaw)) {
    return { states: previousStates, raw: previousRaw, changed: false };
  }

  const all = source.states;
  const nextRaw = new Map<string, RawEntityState | undefined>();
  const nextStates = new Map<string, EntityState>();
  for (const id of entityIds) {
    const raw = all[id];
    nextRaw.set(id, raw);
    if (!raw) continue;
    const changedAt = raw.last_changed ? Date.parse(raw.last_changed) / 1000 : 0;
    nextStates.set(id, {
      state: raw.state,
      attributes: raw.attributes,
      changedAt: Number.isFinite(changedAt) ? changedAt : 0,
    });
  }
  return { states: nextStates, raw: nextRaw, changed: true };
}

function matchesFilter(
  id: string,
  raw: RawEntityState | undefined,
  domainSet: ReadonlySet<string>,
  classSet: ReadonlySet<string> | undefined,
): raw is RawEntityState {
  if (!raw) return false;
  if (!domainSet.has(id.slice(0, id.indexOf(".")))) return false;
  if (!classSet) return true;
  const dc = raw.attributes["device_class"];
  return typeof dc === "string" && classSet.has(dc);
}

/** Whether an entity only sums up what others know, such as those of an area. */
const isOwn = (source: AreasHass, id: string): boolean =>
  source.entities?.[id]?.platform === "room_panels";

/** Lists entities matching `domains` (and optional `deviceClasses`). */
export function listDomainEntities(
  source: AreasHass | undefined,
  domains: readonly string[],
  deviceClasses?: readonly string[],
): EntityOption[] {
  if (!source) return [];
  const domainSet = new Set(domains);
  const classSet = deviceClasses ? new Set(deviceClasses) : undefined;
  const options: EntityOption[] = [];
  for (const [id, raw] of Object.entries(source.states)) {
    if (!matchesFilter(id, raw, domainSet, classSet) || isOwn(source, id)) continue;
    const friendly = raw.attributes["friendly_name"];
    options.push({ id, name: typeof friendly === "string" && friendly ? friendly : id });
  }
  return options.sort((a, b) => a.name.localeCompare(b.name));
}

/** Lists candidate entities appropriate for a placed `PlanItem` kind. */
export function listItemEntities(source: AreasHass | undefined, kind: ItemKind): EntityOption[] {
  switch (kind) {
    case "light":
      // Most switches are not lamps, so they come after all lights.
      return [...listDomainEntities(source, ["light"]), ...listDomainEntities(source, ["switch"])];
    case "motion":
      return uniqueOrdered([
        ...listDomainEntities(source, ["binary_sensor"], ["motion", "occupancy", "presence"]),
        ...listDomainEntities(source, ["binary_sensor"]),
      ]);
    case "presence":
      return uniqueOrdered([
        ...listDomainEntities(source, ["binary_sensor"], ["occupancy", "presence", "motion"]),
        ...listDomainEntities(source, ["binary_sensor"]),
      ]);
    case "bluetooth":
      return listDomainEntities(source, ["sensor", "binary_sensor", "device_tracker"]);
    case "thermostat":
      return listDomainEntities(source, ["climate"]);
    case "sensor":
      return listDomainEntities(source, ["sensor", "binary_sensor"]);
    case "camera":
      return listDomainEntities(source, ["camera"]);
    case "device":
      return listDomainEntities(source, [
        "switch",
        "fan",
        "media_player",
        "lock",
        "vacuum",
        "humidifier",
        "water_heater",
        "cover",
        "button",
        "light",
      ]);
    case "panel":
      return [];
  }
}

function uniqueOrdered(items: readonly EntityOption[]): EntityOption[] {
  const seen = new Set<string>();
  const out: EntityOption[] = [];
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

/** Lists presence sensor candidates: motion/occupancy/presence first, then media players and device trackers. */
export function listPresenceEntities(source: AreasHass | undefined): EntityOption[] {
  const primary = listDomainEntities(
    source,
    ["binary_sensor"],
    ["motion", "occupancy", "presence"],
  );
  const secondary = listDomainEntities(source, ["media_player", "device_tracker"]);
  return [...primary, ...secondary];
}

/** What the other openings have in the same place already. */
export const usedBy = (
  house: House,
  opening: Opening,
  field: "contact" | "second_contact" | "shutter",
): ReadonlySet<string> =>
  new Set(
    house.openings.flatMap((other) => {
      const fields =
        field === "shutter" ? (["shutter"] as const) : (["contact", "second_contact"] as const);
      return fields.flatMap((key) =>
        other.id === opening.id && key === field ? [] : (other[key] ?? []),
      );
    }),
  );

export function entityFriendlyName(source: AreasHass | undefined, entityId: string): string {
  const friendly = source?.states[entityId]?.attributes["friendly_name"];
  return typeof friendly === "string" && friendly ? friendly : entityId;
}
