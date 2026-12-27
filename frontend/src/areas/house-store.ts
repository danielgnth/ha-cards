import type { AreaSettings, House, HouseSnapshot } from "#domain";
import { errorCode, type HouseGateway } from "./gateway";
import { mergeAreaSuggestion } from "./house-edits";

const MAX_UNDO = 50;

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
  private undoStack: House[] = [];
  private redoStack: House[] = [];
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

  /** Accepts a snapshot pushed from the server. */
  receive(snapshot: HouseSnapshot): void {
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
  edit(next: House): void {
    const current = this.house;
    if (!current || next === current) return;
    if (this.draft === undefined) {
      this.baseRevision = this.snapshot?.revision;
    }
    this.pushUndo(current);
    this.redoStack = [];
    this.draft = next;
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
    if (current) this.redoStack.push(current);
    this.transactionBase = undefined;
    this.transactionRevision = undefined;
    if (
      this.undoStack.length === 0 &&
      !this.conflict &&
      this.snapshot &&
      (previous === this.snapshot.house ||
        JSON.stringify(previous) === JSON.stringify(this.snapshot.house))
    ) {
      this.draft = undefined;
      this.baseRevision = undefined;
    } else {
      this.draft = previous;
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
    this.draft = next;
    this.notify();
  }

  discard(): void {
    this.draft = undefined;
    this.baseRevision = undefined;
    this.undoStack = [];
    this.redoStack = [];
    this.transactionBase = undefined;
    this.transactionRevision = undefined;
    this.conflict = false;
    this.notify();
  }

  /** Saves the draft using the revision it was based on (or the latest revision if overwriting). */
  async save(overwrite = false): Promise<boolean> {
    if (this.saving || !this.draft || !this.snapshot) return false;
    const submitted = this.draft;
    const revision = overwrite
      ? this.snapshot.revision
      : (this.baseRevision ?? this.snapshot.revision);
    this.saving = true;
    this.notify();
    try {
      const result = await this.gateway.save(submitted, revision);
      this.snapshot = {
        ...this.snapshot,
        house: submitted,
        revision: result.revision,
      };
      if (this.draft === submitted) {
        this.draft = undefined;
        this.baseRevision = undefined;
        this.undoStack = [];
        this.redoStack = [];
        this.conflict = false;
      } else {
        this.baseRevision = result.revision;
        this.conflict = false;
      }
      return true;
    } catch (error) {
      if (errorCode(error) === "conflict") {
        this.conflict = true;
      }
      throw error;
    } finally {
      this.saving = false;
      this.notify();
    }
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
    this.undoStack.push(house);
    if (this.undoStack.length > MAX_UNDO) {
      this.undoStack.shift();
    }
  }

  private notify(): void {
    updateBeforeUnload(this, this.draft !== undefined);
    this.onChange?.();
  }
}
