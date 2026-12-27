import { NEW_PAGE, withSuggestion } from "./draft";
import type { EditorGateway } from "./editor-gateway";
import type { EditorSnapshot, RoomDraft, RoomSuggestion } from "./protocol.generated";
import type { Defaults } from "./shared-config";

/** Keys of what has no slug. Slugs cannot contain a space. */
export const NEW_ROOM_KEY = "new room";
export const NEW_PAGE_KEY = "new page";
/** The settings for all rooms. */
export const GLOBAL_KEY = "all rooms";

const EMPTY: RoomDraft = { slug: null, name: "", config: {} };

/**
 * What is stored, what is changed but not saved, and which of it is open. Several rooms can
 * be changed at a time. Calls `onChange` whenever something here is different.
 *
 * Everything that waits for Home Assistant looks again afterwards: meanwhile somebody may
 * have gone on typing, or opened another room.
 */
export class Workspace {
  sources: EditorSnapshot["sources"] = { areas: [], plans: [] };
  /** Displays that Home Assistant can turn on and off. */
  screens: EditorSnapshot["screens"] = [];
  saved: readonly RoomDraft[] = [];
  isLoaded = false;

  readonly #gateway: EditorGateway;
  readonly #onChange: () => void;
  readonly #drafts = new Map<string, RoomDraft>();
  /** What is being saved or deleted right now. */
  readonly #busy = new Set<string>();
  #suggestion: RoomSuggestion | undefined;
  #selected = NEW_ROOM_KEY;
  #savedDefaults: Defaults | undefined;
  #changedDefaults: Defaults | undefined;

  constructor(gateway: EditorGateway, onChange: () => void) {
    this.#gateway = gateway;
    this.#onChange = onChange;
  }

  get selected(): string {
    return this.#selected;
  }

  get defaults(): Defaults | undefined {
    return this.#changedDefaults ?? this.#savedDefaults;
  }

  /** The room that is open. Not meaningful for the global settings. */
  get draft(): RoomDraft {
    return this.draftOf(this.#selected);
  }

  get hasChanges(): boolean {
    return this.#drafts.size > 0 || this.#changedDefaults !== undefined;
  }

  isChanged(key: string): boolean {
    return key === GLOBAL_KEY ? this.#changedDefaults !== undefined : this.#drafts.has(key);
  }

  isBusy(key: string): boolean {
    return this.#busy.has(key);
  }

  draftOf(key: string): RoomDraft {
    return (
      this.#drafts.get(key) ??
      this.saved.find(({ slug }) => slug === key) ??
      (key === NEW_PAGE_KEY ? NEW_PAGE : EMPTY)
    );
  }

  /** To show the global settings with, which have no room: the one with the most in it. */
  get example(): RoomDraft {
    return this.saved
      .map(({ slug }) => this.draftOf(slug ?? ""))
      .reduce((best, room) => (contentSize(room) > contentSize(best) ? room : best), EMPTY);
  }

  async load(): Promise<void> {
    this.#take(await this.#gateway.load());
    this.isLoaded = true;
    this.select(this.saved[0]?.slug ?? NEW_ROOM_KEY);
  }

  select(key: string): void {
    this.#selected = key;
    this.#onChange();
  }

  async change(draft: RoomDraft): Promise<void> {
    const { area } = this.draft.config;
    this.#keep(this.#selected, draft);
    if (draft.slug === null && draft.config.area && draft.config.area !== area) await this.fill();
  }

  changeDefaults(defaults: Defaults): void {
    this.#changedDefaults = defaults;
    this.#onChange();
  }

  /** Adds what the area of the room contains. */
  async fill(): Promise<void> {
    const key = this.#selected;
    const { area } = this.draft.config;
    if (!area) return;
    const suggestion = await this.#gateway.suggest(area);
    const draft = this.draftOf(key);
    if (draft.config.area !== area) return;
    this.#keep(key, withSuggestion(draft, suggestion, this.#suggestion));
    this.#suggestion = suggestion;
  }

  discard(): void {
    if (this.#selected === GLOBAL_KEY) this.#changedDefaults = undefined;
    else this.#drafts.delete(this.#selected);
    if (this.#selected === NEW_ROOM_KEY) this.#suggestion = undefined;
    this.#onChange();
  }

  /** Resolves to whether what was saved is still open. */
  async save(): Promise<boolean> {
    const key = this.#selected;
    return this.#alone(key, async () => {
      const savedAs =
        key === GLOBAL_KEY ? await this.#saveDefaults() : await this.#saveRoom(key, this.draft);
      const isOpen = this.#selected === key;
      if (isOpen) this.#selected = savedAs;
      return isOpen;
    });
  }

  async remove(slug: string): Promise<void> {
    await this.#alone(slug, async () => {
      this.#take(await this.#gateway.remove(slug));
      this.#drafts.delete(slug);
      if (this.#selected === slug) this.#selected = this.saved[0]?.slug ?? NEW_ROOM_KEY;
      return true;
    });
  }

  /** Does nothing if something else is done to it already, as after a second click. */
  async #alone(key: string, action: () => Promise<boolean>): Promise<boolean> {
    if (this.#busy.has(key)) return false;
    this.#busy.add(key);
    this.#onChange();
    try {
      return await action();
    } finally {
      this.#busy.delete(key);
      this.#onChange();
    }
  }

  async #saveDefaults(): Promise<string> {
    const submitted = this.#changedDefaults;
    if (submitted) this.#take(await this.#gateway.saveDefaults(submitted));
    if (this.#changedDefaults === submitted) this.#changedDefaults = undefined;
    return GLOBAL_KEY;
  }

  async #saveRoom(key: string, submitted: RoomDraft): Promise<string> {
    const { slug, ...stored } = await this.#gateway.save(submitted);
    this.#take(stored);
    const newest = this.#drafts.get(key);
    this.#drafts.delete(key);
    if (key === NEW_ROOM_KEY) this.#suggestion = undefined;
    // What was typed since then belongs to the room, which has a slug now.
    if (newest && newest !== submitted) this.#drafts.set(slug, { ...newest, slug });
    return slug;
  }

  /** Answers come in the order of the questions, so the last one is always the newest. */
  #take({ rooms, defaults, sources, screens }: EditorSnapshot): void {
    this.sources = sources;
    this.screens = screens;
    this.saved = rooms;
    // The integration fills in what is missing.
    this.#savedDefaults = defaults as Defaults;
  }

  #keep(key: string, draft: RoomDraft): void {
    this.#drafts.set(key, draft);
    this.#onChange();
  }
}

const contentSize = ({ slug, config }: RoomDraft): number =>
  (slug ? 1 : 0) +
  (config.sections ?? []).reduce(
    (sum, s) => sum + 1 + (s.items?.length ?? 0) + (s.areas?.length ?? 0),
    0,
  );
