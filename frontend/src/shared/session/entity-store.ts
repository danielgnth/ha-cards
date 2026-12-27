import type { EntityChanges, EntityState } from "#shared/domain";

export interface EntityReader {
  get(entityId: string): EntityState | undefined;
  /** Calls `listener` once per batch that touches one of `entityIds`. */
  subscribe(entityIds: readonly string[], listener: () => void): () => void;
}

/** Holds the room's entity states and wakes only the components that show them. */
export class EntityStore implements EntityReader {
  readonly #states = new Map<string, EntityState>();
  readonly #listeners = new Map<string, Set<() => void>>();

  get(entityId: string): EntityState | undefined {
    return this.#states.get(entityId);
  }

  subscribe(entityIds: readonly string[], listener: () => void): () => void {
    for (const id of entityIds) {
      const listeners = this.#listeners.get(id);
      if (listeners) listeners.add(listener);
      else this.#listeners.set(id, new Set([listener]));
    }
    return () => {
      for (const id of entityIds) {
        const listeners = this.#listeners.get(id);
        listeners?.delete(listener);
        if (listeners?.size === 0) this.#listeners.delete(id);
      }
    };
  }

  apply(changes: EntityChanges): void {
    const affected = new Set<() => void>();
    for (const [id, state] of changes) {
      if (state) this.#states.set(id, state);
      else this.#states.delete(id);
      for (const listener of this.#listeners.get(id) ?? []) affected.add(listener);
    }
    for (const listener of affected) listener();
  }

  /** Replaces everything, as after a reconnect. */
  replace(states: ReadonlyMap<string, EntityState>): void {
    const changes = new Map<string, EntityState | undefined>(states);
    for (const id of this.#states.keys()) if (!states.has(id)) changes.set(id, undefined);
    this.apply(changes);
  }
}
