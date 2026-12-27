import { errorCode, type HouseGateway } from "#shared/areas-kit";
import type { AreaSettings, House, HouseSnapshot, Surroundings } from "#shared/domain";
import { mergeAreaSuggestion } from "#shared/house";

const MAX_UNDO = 50;

/** One step back or forth. What is around the house belongs to it, although it is stored apart. */
interface Step {
  readonly house: House;
  /** Nothing if it is what is stored. */
  readonly around: Surroundings | null | undefined;
}

const sessionStores = new WeakMap<object, HouseStore>();
const dirtyStores = new Set<HouseStore>();

function onBeforeUnload(event: BeforeUnloadEvent): void {
  if (dirtyStores.size > 0) event.preventDefault();
}

function updateBeforeUnload(store: HouseStore, dirty: boolean): void {
  const wasEmpty = dirtyStores.size === 0;
  if (dirty) dirtyStores.add(store);
  else dirtyStores.delete(store);
  if (typeof window === "undefined") return;
  if (wasEmpty && dirtyStores.size > 0) {
    window.addEventListener("beforeunload", onBeforeUnload);
  } else if (!wasEmpty && dirtyStores.size === 0) {
    window.removeEventListener("beforeunload", onBeforeUnload);
  }
}

/** Keeps one HouseStore per connection/gateway for the life of the browser tab. */
export function sessionHouseStore(key: object, gateway: HouseGateway): HouseStore {
  const existing = sessionStores.get(key);
  if (existing) return existing;
  const created = new HouseStore(gateway);
  sessionStores.set(key, created);
  return created;
}

/**
 * Holds the server snapshot, unsaved draft, undo/redo history, and conflict state for Better Areas.
 * Unsaved edits survive remote updates from other sessions and raise a conflict notice instead
 * of silently clobbering work.
 */
export class HouseStore {
  private snapshot?: HouseSnapshot;
  private draft?: House;
  private baseRevision?: number;
  private undoStack: Step[] = [];
  private redoStack: Step[] = [];
  private storedAround: Surroundings | null = null;
  /** Not saved yet. Nothing if it is what is stored. */
  private around: Surroundings | null | undefined;
  /** Which version of what is around the house `storedAround` is. */
  private aroundRevision = 0;
  /** Waits for what is around it, as the two only fit together. */
  private pending?: HouseSnapshot | undefined;
  private isFetching = false;
  private transactionBase?: House;
  private transactionRevision?: number;
  private conflict = false;
  private saving = false;
  private unsubscribe?: () => void;
  private connectToken = 0;

  private readonly gateway: HouseGateway;
  private onChange?: () => void;
  private owner?: object;

  constructor(gateway: HouseGateway, onChange?: () => void) {
    this.gateway = gateway;
    this.onChange = onChange;
  }

  /** Hands the draft to a page. It outlives pages, and a new one can come before the old one goes. */
  attach(owner: object, onChange: () => void): void {
    this.owner = owner;
    this.onChange = onChange;
  }

  /** Lets go of it, unless another page has taken over. */
  release(owner: object): void {
    if (this.owner !== owner) return;
    this.owner = undefined;
    this.onChange = undefined;
    this.endTransaction();
    this.disconnect();
  }

  get currentSnapshot(): HouseSnapshot | undefined {
    return this.snapshot;
  }

  /** The active house to render and edit: unsaved draft if present, otherwise server house. */
  get house(): House | undefined {
    return this.draft ?? this.snapshot?.house;
  }

  /** What maps know about the place, as it belongs to `house`. */
  get surroundings(): Surroundings | null {
    return this.around === undefined ? this.storedAround : this.around;
  }

  get hasChanges(): boolean {
    return this.draft !== undefined;
  }

  get hasConflict(): boolean {
    return this.conflict;
  }

  get canUndo(): boolean {
    return !this.saving && this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return !this.saving && this.redoStack.length > 0;
  }

  get hasUndoHistory(): boolean {
    return this.undoStack.length > 0 || this.redoStack.length > 0;
  }

  get isSaving(): boolean {
    return this.saving;
  }

  get isConnected(): boolean {
    return this.unsubscribe !== undefined;
  }

  async connect(): Promise<void> {
    this.disconnect();
    const token = ++this.connectToken;
    const unsubscribe = await this.gateway.subscribe((snapshot) => {
      this.receive(snapshot);
    });
    if (token !== this.connectToken) {
      unsubscribe();
      return;
    }
    this.unsubscribe = unsubscribe;
  }

  disconnect(): void {
    this.connectToken++;
    this.unsubscribe?.();
    this.unsubscribe = undefined;
  }

  /** Accepts a snapshot pushed from the server, once it is known what is around that house. */
  receive(snapshot: HouseSnapshot): void {
    const isNew = (snapshot.surroundings ?? 0) !== this.aroundRevision;
    if (this.saving || (isNew && this.gateway.surroundings)) {
      this.pending = snapshot;
      if (!this.saving) void this.fetchAround();
      return;
    }
    this.pending = undefined;
    this.apply(snapshot);
  }

  /** Whatever is sent after a snapshot is at least as new, so the latest one fits. */
  private async fetchAround(): Promise<void> {
    const { gateway, connectToken } = this;
    if (this.isFetching) return;
    this.isFetching = true;
    const stored = await gateway.surroundings?.().catch(() => undefined);
    this.isFetching = false;
    const { pending } = this;
    if (!pending || this.saving) return;
    if (connectToken !== this.connectToken) {
      void this.fetchAround();
      return;
    }
    this.pending = undefined;
    // If it cannot be had, the house is still worth showing.
    if (stored !== undefined) this.storeAround(stored, pending.surroundings ?? 0);
    this.apply(pending);
  }

  /** Earlier steps, and what is not saved yet, still mean what was stored before. */
  private storeAround(next: Surroundings | null, revision: number): void {
    const before = this.storedAround;
    const named = (step: Step): Step =>
      step.around === undefined ? { ...step, around: before } : step;
    this.undoStack = this.undoStack.map(named);
    this.redoStack = this.redoStack.map(named);
    if (this.draft !== undefined && this.around === undefined) this.around = before;
    this.storedAround = next;
    this.aroundRevision = revision;
  }

  private apply(snapshot: HouseSnapshot): void {
    const previous = this.snapshot;
    this.snapshot = snapshot;
    if (this.draft !== undefined) {
      if (this.baseRevision !== undefined && snapshot.revision !== this.baseRevision) {
        this.conflict = true;
      }
    } else if (previous?.revision !== snapshot.revision) {
      this.conflict = false;
    }
    this.notify();
  }

  /** Applies a discrete edit and records the previous house on the undo stack. */
  edit(next: House, around = this.around): void {
    const current = this.house;
    if (!current || next === current) return;
    if (this.draft === undefined) {
      this.baseRevision = this.snapshot?.revision;
    }
    this.pushUndo(current);
    this.redoStack = [];
    this.draft = next;
    this.around = around;
    this.notify();
  }

  /** Starts a continuous gesture (such as dragging); undo records the pre-gesture house once. */
  beginTransaction(): void {
    this.transactionBase = this.house;
    this.transactionRevision = this.snapshot?.revision;
  }

  /** Updates the draft during a continuous gesture without flooding the undo stack. */
  updateTransaction(next: House): void {
    const current = this.house;
    if (!current || next === current) return;
    if (this.transactionBase !== undefined) {
      if (this.draft === undefined) {
        this.baseRevision = this.transactionRevision;
        this.conflict = this.snapshot?.revision !== this.transactionRevision;
      }
      this.pushUndo(this.transactionBase);
      this.redoStack = [];
      this.transactionBase = undefined;
    } else if (this.draft === undefined) {
      this.baseRevision = this.snapshot?.revision;
      this.pushUndo(current);
      this.redoStack = [];
    }
    this.draft = next;
    this.notify();
  }

  endTransaction(): void {
    this.transactionBase = undefined;
    this.transactionRevision = undefined;
  }

  undo(): void {
    if (this.saving) return;
    const current = this.house;
    const previous = this.undoStack.pop();
    if (!previous) return;
    if (current) this.redoStack.push({ house: current, around: this.around });
    this.around = previous.around;
    this.transactionBase = undefined;
    this.transactionRevision = undefined;
    if (
      this.undoStack.length === 0 &&
      !this.conflict &&
      this.snapshot &&
      previous.around === undefined &&
      (previous.house === this.snapshot.house ||
        JSON.stringify(previous.house) === JSON.stringify(this.snapshot.house))
    ) {
      this.draft = undefined;
      this.baseRevision = undefined;
    } else {
      this.draft = previous.house;
    }
    this.notify();
  }

  redo(): void {
    if (this.saving) return;
    const current = this.house;
    const next = this.redoStack.pop();
    if (!next) return;
    if (this.draft === undefined) {
      this.baseRevision = this.snapshot?.revision;
    }
    if (current) this.pushUndo(current);
    this.transactionBase = undefined;
    this.transactionRevision = undefined;
    this.draft = next.house;
    this.around = next.around;
    this.notify();
  }

  discard(): void {
    this.clearDraft();
    this.transactionBase = undefined;
    this.transactionRevision = undefined;
    this.conflict = false;
    this.notify();
  }

  /** Saves the draft using the revision it was based on (or the latest revision if overwriting). */
  async save(overwrite = false): Promise<boolean> {
    if (this.saving || !this.draft || !this.snapshot) return false;
    const { draft: submitted, around } = this;
    const revision = overwrite
      ? this.snapshot.revision
      : (this.baseRevision ?? this.snapshot.revision);
    this.saving = true;
    this.notify();
    try {
      const result = await this.gateway.save(submitted, revision, around);
      const surroundings = result.surroundings ?? this.aroundRevision;
      this.snapshot = {
        ...this.snapshot,
        house: submitted,
        revision: result.revision,
        surroundings,
      };
      this.conflict = false;
      if (around !== undefined) this.storeAround(around, surroundings);
      if (this.draft === submitted) this.clearDraft();
      else {
        // Somebody went on in the meantime, from what is stored now.
        this.baseRevision = result.revision;
        if (this.around === around) this.around = undefined;
      }
      return true;
    } catch (error) {
      if (errorCode(error) === "conflict") {
        this.conflict = true;
      }
      throw error;
    } finally {
      this.saving = false;
      if (this.pending) this.receive(this.pending);
      this.notify();
    }
  }

  private clearDraft(): void {
    this.draft = undefined;
    this.around = undefined;
    this.baseRevision = undefined;
    this.undoStack = [];
    this.redoStack = [];
  }

  /** Requests suggested settings for an area and merges them into the draft. */
  async suggest(areaId: string): Promise<AreaSettings> {
    const suggestion = await this.gateway.suggest(areaId);
    const current = this.house;
    if (current) {
      const merged = mergeAreaSuggestion(current, areaId, suggestion);
      if (merged !== current) this.edit(merged);
    }
    return suggestion;
  }

  private pushUndo(house: House): void {
    this.undoStack.push({ house, around: this.around });
    if (this.undoStack.length > MAX_UNDO) {
      this.undoStack.shift();
    }
  }

  private notify(): void {
    updateBeforeUnload(this, this.draft !== undefined);
    this.onChange?.();
  }
}
