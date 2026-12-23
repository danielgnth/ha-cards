import { LitElement, type PropertyValues } from "lit";
import { property } from "lit/decorators.js";
import type { EntityState } from "#domain";
import type { EntityReader } from "./entity-store";
import type { RoomSession } from "./room-session";

/**
 * Base class for everything that shows entities. A component re-renders only
 * when one of the entities it declares in `entityIds()` changes.
 */
export abstract class RoomElement extends LitElement {
  @property({ attribute: false }) session!: RoomSession;

  private watched?: { entities: EntityReader; key: string; stop: () => void };

  protected abstract entityIds(): readonly string[];

  protected entity(entityId: string | null | undefined): EntityState | undefined {
    return entityId ? this.session.entities.get(entityId) : undefined;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // Also re-subscribes after the element was moved within the page.
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.watched?.stop();
    this.watched = undefined;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    this.watchEntities();
  }

  private watchEntities(): void {
    if (!this.isConnected) return;
    const { entities } = this.session;
    const ids = this.entityIds();
    const key = ids.join();
    if (this.watched?.entities === entities && this.watched.key === key) return;
    this.watched?.stop();
    this.watched = { entities, key, stop: entities.subscribe(ids, () => this.requestUpdate()) };
  }
}
