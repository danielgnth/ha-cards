import type { EntityChanges, EntityState, EntityStates } from "#shared/domain";

interface CompressedState {
  readonly s?: string;
  readonly a?: Record<string, unknown>;
  /** Last change in seconds since 1970. */
  readonly lc?: number;
}

/** Wire format of `subscribe_entities`: added, changed and removed entities. */
export interface EntitiesEvent {
  readonly a?: Readonly<Record<string, CompressedState>>;
  readonly c?: Readonly<
    Record<string, { readonly "+"?: CompressedState; readonly "-"?: { readonly a?: string[] } }>
  >;
  readonly r?: readonly string[];
}

const added = ({ s = "unknown", a = {}, lc = 0 }: CompressedState): EntityState => ({
  state: s,
  attributes: a,
  changedAt: lc,
});

/**
 * Turns an event into the entities that really changed. Updates that only touch
 * the context or timestamps are dropped here, so they never cause a render.
 */
export function decodeEntitiesEvent(event: EntitiesEvent, known: EntityStates): EntityChanges {
  const changes = new Map<string, EntityState | undefined>();
  for (const [id, state] of Object.entries(event.a ?? {})) changes.set(id, added(state));
  for (const [id, diff] of Object.entries(event.c ?? {})) {
    const previous = known.get(id);
    const plus = diff["+"];
    const removed = diff["-"]?.a;
    if (!previous || (plus?.s === undefined && !plus?.a && !removed)) continue;
    const attributes = { ...previous.attributes, ...plus?.a };
    for (const key of removed ?? []) delete attributes[key];
    changes.set(id, {
      state: plus?.s ?? previous.state,
      attributes,
      changedAt: plus?.lc ?? previous.changedAt,
    });
  }
  for (const id of event.r ?? []) changes.set(id, undefined);
  return changes;
}
