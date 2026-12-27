import type { ReactiveController, ReactiveControllerHost } from "lit";
import { type CoverMove, coverView, followMove, startMove } from "#shared/domain";
import type { EntityReader } from "#shared/session";

interface Entry {
  move: CoverMove;
  timer?: ReturnType<typeof setTimeout>;
  stop?: () => void;
}

/**
 * Remembers where covers were sent until they are there. Card and popup of a cover
 * share this, so that they always show the same. Updates the host on every change.
 */
export class CoverMoves implements ReactiveController {
  readonly #host: ReactiveControllerHost;
  readonly #entries = new Map<string, Entry>();
  #entities: EntityReader | undefined;

  constructor(host: ReactiveControllerHost) {
    this.#host = host;
    host.addController(this);
  }

  /** Moves are only valid for the connection they were made on. */
  use(entities: EntityReader): void {
    if (entities === this.#entities) return;
    this.#clear();
    this.#entities = entities;
  }

  get(entityId: string): CoverMove | undefined {
    return this.#entries.get(entityId)?.move;
  }

  /** `target` is `undefined` for a stop. Undone if the `action` fails. */
  send(entityId: string, target: number | undefined, action: Promise<boolean>): void {
    this.#end(entityId);
    const entities = this.#entities;
    const move = startMove(coverView(entities?.get(entityId)), target, Date.now());
    if (!entities || !move) return;
    const entry: Entry = { move };
    this.#entries.set(entityId, entry);
    entry.stop = entities.subscribe([entityId], () => this.#follow(entityId, entry));
    this.#wait(entityId, entry);
    void action.then((isSent) => {
      // A newer command may have replaced this one.
      if (!isSent && this.#entries.get(entityId) === entry) this.#end(entityId);
    });
  }

  hostDisconnected(): void {
    this.#clear();
  }

  #follow(entityId: string, entry: Entry): void {
    const move = followMove(entry.move, coverView(this.#entities?.get(entityId)), Date.now());
    if (move === entry.move) return;
    if (!move) {
      this.#end(entityId);
      return;
    }
    entry.move = move;
    this.#wait(entityId, entry);
    this.#host.requestUpdate();
  }

  #wait(entityId: string, entry: Entry): void {
    clearTimeout(entry.timer);
    entry.timer = setTimeout(() => this.#end(entityId), entry.move.until - Date.now());
  }

  #end(entityId: string): void {
    const entry = this.#entries.get(entityId);
    clearTimeout(entry?.timer);
    entry?.stop?.();
    this.#entries.delete(entityId);
    this.#host.requestUpdate();
  }

  #clear(): void {
    for (const entityId of [...this.#entries.keys()]) this.#end(entityId);
  }
}
