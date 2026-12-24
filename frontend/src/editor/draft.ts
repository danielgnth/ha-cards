import type { HouseAction, RoomLayout, Section, StatusCheck } from "#domain";
import type { SharedConfig } from "./shared-config";

export type Side = keyof RoomLayout;

export interface DraftItem {
  readonly entity: string;
  readonly name?: string;
  readonly icon?: string;
  readonly color?: readonly [red: number, green: number, blue: number];
}

/**
 * A room as it is edited and stored, before the integration resolves it into a
 * `Room`. Keep in sync with `custom_components/room_panels/store.py`.
 */
export interface RoomConfig extends SharedConfig {
  /** A page belongs to the house, so it has no area and no heating. */
  readonly is_page?: boolean;
  readonly area?: string;
  readonly icon?: string;
  readonly tab_name?: string;
  readonly show_in_sidebar?: boolean;
  readonly scenes?: readonly DraftItem[];
  readonly lights?: readonly DraftItem[];
  readonly lights_buttons?: boolean;
  readonly lights_collapsed?: boolean;
  readonly covers?: readonly DraftItem[];
  /** Removed by someone, so filling in the area does not bring them back. */
  readonly ignored?: readonly string[];
  readonly cover_targets?: readonly string[];
  readonly cover_actions?: readonly DraftItem[];
  readonly covers_collapsed?: boolean;
  readonly climate?: string;
  readonly climate_target?: boolean;
  readonly temperature?: string;
  readonly humidity?: string;
  readonly actions?: readonly DraftItem[];
  readonly house_actions?: readonly HouseAction["key"][];
  readonly status?: readonly StatusCheck[];
  readonly battery_below?: number;
  readonly status_ignored?: readonly string[];
  readonly cameras?: readonly DraftItem[];
}

export interface RoomDraft {
  /** `null` until the room is saved for the first time. */
  readonly slug: string | null;
  readonly name: string;
  readonly config: RoomConfig;
}

/** Something to start with, as an empty page does not explain itself. */
export const NEW_PAGE: RoomDraft = {
  slug: null,
  name: "",
  config: {
    is_page: true,
    icon: "mdi:home",
    house_actions: ["lights_off", "covers_close", "covers_open"],
    status: ["batteries", "openings", "updates"],
  },
};

export interface RoomSuggestion {
  readonly name: string;
  readonly config: RoomConfig;
}

const LISTS = ["scenes", "lights", "covers"] as const;
export type AreaList = (typeof LISTS)[number];

/** Changes a list, and remembers what was removed from it until it is added again. */
export function withItems(
  config: RoomConfig,
  key: AreaList,
  items: readonly DraftItem[],
): RoomConfig {
  const present = new Set(items.map((item) => item.entity));
  const before = [...(config.ignored ?? []), ...(config[key] ?? []).map((item) => item.entity)];
  const ignored = [...new Set(before)].filter((entity) => !present.has(entity));
  return { ...config, [key]: items, ignored };
}

/** Adds what an area contains, and never changes or removes what is there already. */
export function withSuggestion(draft: RoomDraft, suggestion: RoomSuggestion): RoomDraft {
  const config: RoomConfig = { ...suggestion.config, ...withoutEmpty(draft.config) };
  const lists = LISTS.map((key) => {
    const present = draft.config[key] ?? [];
    const known = new Set([
      ...(draft.config.ignored ?? []),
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
