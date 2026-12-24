import type { RoomLayout, Section } from "#domain";

/**
 * A room as it is edited and stored, before the integration resolves it into a
 * `Room`. Keep in sync with `custom_components/room_panels/store.py`.
 */
export type Side = keyof RoomLayout;

export interface DraftItem {
  readonly entity: string;
  readonly name?: string;
  readonly icon?: string;
  readonly color?: readonly [red: number, green: number, blue: number];
}

export interface RoomConfig {
  readonly area?: string;
  readonly icon?: string;
  readonly show_in_sidebar?: boolean;
  readonly clock?: boolean;
  readonly layout?: RoomLayout;
  readonly scenes?: readonly DraftItem[];
  readonly lights?: readonly DraftItem[];
  readonly covers?: readonly DraftItem[];
  readonly cover_targets?: readonly string[];
  readonly climate?: string;
  readonly climate_presets?: readonly string[];
  readonly temperature?: string;
  readonly humidity?: string;
  readonly links?: readonly string[];
}

export interface RoomDraft {
  /** `null` until the room is saved for the first time. */
  readonly slug: string | null;
  readonly name: string;
  readonly config: RoomConfig;
}

export interface RoomSuggestion {
  readonly name: string;
  readonly config: RoomConfig;
}

const LISTS = ["scenes", "lights", "covers"] as const;

/** Adds what an area contains, and never changes or removes what is there already. */
export function withSuggestion(draft: RoomDraft, suggestion: RoomSuggestion): RoomDraft {
  const config: RoomConfig = { ...suggestion.config, ...withoutEmpty(draft.config) };
  const lists = LISTS.map((key) => {
    const present = draft.config[key] ?? [];
    const known = new Set([
      ...present.map((item) => item.entity),
      // Slower variants for "open all" are not meant to be shown.
      ...(key === "covers" ? (draft.config.cover_targets ?? []) : []),
    ]);
    const missing = (suggestion.config[key] ?? []).filter((item) => !known.has(item.entity));
    return [key, [...present, ...missing]];
  });
  return {
    ...draft,
    name: draft.name.trim() || suggestion.name,
    config: { ...config, ...Object.fromEntries(lists) },
  };
}

function withoutEmpty(config: RoomConfig): RoomConfig {
  return Object.fromEntries(
    Object.entries(config).filter(([, value]) => value !== undefined && value !== ""),
  );
}

/** Moves a section to a position, counted without the section itself. */
export function moveSection(
  layout: RoomLayout,
  section: Section,
  side: Side,
  index: number,
): RoomLayout {
  const without = (column: readonly Section[]): Section[] =>
    column.filter((other) => other !== section);
  const moved = { left: without(layout.left), right: without(layout.right) };
  moved[side].splice(index, 0, section);
  return moved;
}
