export interface EntityState {
  readonly state: string;
  readonly attributes: Readonly<Record<string, unknown>>;
  /** When `state` last changed, in seconds since 1970. */
  readonly changedAt: number;
}

export type EntityStates = ReadonlyMap<string, EntityState>;

/** `undefined` marks an entity that was removed. */
export type EntityChanges = ReadonlyMap<string, EntityState | undefined>;

const UNAVAILABLE_STATES = new Set(["unavailable", "unknown"]);

export function isAvailable(entity: EntityState | undefined): entity is EntityState {
  return entity !== undefined && !UNAVAILABLE_STATES.has(entity.state);
}

/** The state as a number, as for a sensor. */
export function numericState(entity: EntityState | undefined): number | undefined {
  if (!isAvailable(entity) || entity.state.trim() === "") return undefined;
  const value = Number(entity.state);
  return Number.isFinite(value) ? value : undefined;
}

export function numberAttribute(entity: EntityState | undefined, key: string): number | undefined {
  const value = entity?.attributes[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function stringAttribute(entity: EntityState | undefined, key: string): string | undefined {
  const value = entity?.attributes[key];
  return typeof value === "string" ? value : undefined;
}

export function stringListAttribute(entity: EntityState | undefined, key: string): string[] {
  const value = entity?.attributes[key];
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

export function supportsFeature(entity: EntityState | undefined, feature: number): boolean {
  return ((numberAttribute(entity, "supported_features") ?? 0) & feature) !== 0;
}

export function displayName(
  item: { readonly entity: string; readonly name: string | null },
  entity: EntityState | undefined,
): string {
  return item.name ?? stringAttribute(entity, "friendly_name") ?? item.entity;
}
