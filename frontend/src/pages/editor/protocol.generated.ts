/** Generated from `custom_components/room_panels/rooms/drafts.py`. Run `pnpm generate`. */

import type { Column, HouseActionKey, PlanTap, Screen, Section, StatusCheck } from "#shared/domain";

/** What a button for an action can run or switch. */
export const ACTION_DOMAINS = [
  "automation",
  "button",
  "fan",
  "input_boolean",
  "input_button",
  "light",
  "scene",
  "script",
  "switch",
] as const;

/** What only runs, and is not on or off. */
export const TRIGGER_DOMAINS = [
  "automation",
  "button",
  "input_button",
  "scene",
  "script",
] as const;

export const DOORBELL_DOMAINS = [
  "binary_sensor",
  "event",
  "input_button",
] as const;

/** Where windows, doors and garages are. */
export const OPENING_DOMAINS = [
  "binary_sensor",
  "cover",
] as const;

/** `system` is the one Home Assistant is set to. */
export type Language = "system" | "de" | "en";

export const LANGUAGES = [
  "system",
  "de",
  "en",
] as const;

/** Why a room cannot be saved. */
export type RoomErrorCode = "invalid" | "name_missing" | "name_taken" | "room_missing";

/** Why a display cannot be logged in or out. */
export type PairingErrorCode = "code_unknown" | "display_missing" | "not_loaded";

interface _Item {
  readonly entity: string;
}

/** Something from a list, with how it looks if that differs from the entity. */
export interface DraftItem extends _Item {
  readonly name?: string;
  readonly icon?: string;
  readonly color?: readonly [number, number, number];
  /** Foreground of an icon or label. Color is the background of an action. */
  readonly accent?: readonly [number, number, number];
}

/** Something that tells when somebody is at the door. */
export interface DraftDoorbell extends _Item {
  readonly name?: string;
  readonly icon?: string;
  /** Without it, the one of the same device. */
  readonly camera?: string;
}

/** `wide` is where there is space for two columns, which only the display knows. */
export type Visibility = "always" | "wide" | "occupied" | "dark" | "time" | "state";

export const VISIBILITIES = [
  "always",
  "wide",
  "occupied",
  "dark",
  "time",
  "state",
] as const;

interface _Section {
  readonly id: string;
  readonly kind: Section;
  readonly column: Column;
}

/** An ordered selection from areas, followed by any remaining area items. */
export interface DraftSection extends _Section {
  readonly name?: string;
  readonly areas?: readonly string[];
  readonly items?: readonly DraftItem[];
  readonly hidden?: readonly string[];
  readonly lights_buttons?: boolean;
  readonly lights_collapsed?: boolean;
  readonly covers_buttons?: boolean;
  readonly covers_collapsed?: boolean;
  readonly cover_targets?: readonly string[];
  readonly cover_actions?: readonly DraftItem[];
  readonly climate_target?: boolean;
  readonly temperature?: string;
  readonly humidity?: string;
  readonly sensor_area?: string;
  readonly house_actions?: readonly HouseActionKey[];
  readonly status?: readonly StatusCheck[];
  readonly battery_below?: number;
  readonly status_ignored?: readonly string[];
  readonly plan?: string;
  readonly outdoors?: boolean;
  /** Outdoors, look closely at this one. */
  readonly building?: string;
  readonly tap?: PlanTap;
  readonly when?: Visibility;
  readonly inverted?: boolean;
  readonly condition_area?: string;
  readonly entity?: string;
  readonly state?: string;
  readonly start?: string;
  readonly end?: string;
}

interface _SectionSource {
  readonly id: string;
  readonly name: string;
  readonly icon: string | null;
  readonly items: Readonly<Partial<Record<Section, readonly DraftItem[]>>>;
  readonly temperature: string | null;
  readonly humidity: string | null;
}

/** Area or group available to the section picker. */
export interface SectionSource extends _SectionSource {
  /** Member areas when a heating group expands into per-area blocks. */
  readonly members?: readonly string[];
}

/** A building that a section can look at closely. */
export interface PlanBuilding {
  readonly id: string;
  readonly name: string;
}

/** Views available on one plan. */
export interface PlanSource {
  readonly id: string;
  readonly name: string;
  readonly areas: readonly string[];
  readonly outdoors: boolean;
  /** Those on the plot, if this is the plan of the outdoors. */
  readonly buildings: readonly PlanBuilding[];
}

/** Content available to the panel editor. */
export interface Sources {
  readonly areas: readonly SectionSource[];
  readonly plans: readonly PlanSource[];
}

/** What can be set for all rooms. A room without one of these follows that. */
export interface SharedConfig {
  readonly language?: Language;
  readonly clock?: boolean;
  readonly section_spacing?: number;
  readonly top_spacing?: number;
  readonly popup_spacing?: number;
  readonly button_size?: number;
  readonly tab_size?: number;
  readonly climate_presets?: readonly string[];
  readonly links?: readonly string[];
  readonly tab_names?: boolean;
  /** Minutes until a display tells about an open window elsewhere, or 0 for never. */
  readonly openings_after?: number;
  readonly openings_ignored?: readonly string[];
  readonly doorbells?: readonly DraftDoorbell[];
  /** Also speaks notifications. */
  readonly announce?: boolean;
  /** In percent of what the display is set to, or of all it can do if it is linked. Other players have their own. */
  readonly announce_volume?: number;
  /** Without it, the integration chooses one. */
  readonly tts_engine?: string;
  /** Notifications turn on the screen of a linked display. */
  readonly screen_notifications?: boolean;
  readonly screen_approach?: boolean;
  /** Off while nobody is at home. */
  readonly screen_away?: boolean;
  readonly screen_night?: boolean;
  readonly screen_night_from?: string;
  readonly screen_night_until?: string;
}

/** A room follows the global settings group by group, or has all of one itself. */
export const SHARED_GROUPS = {
  language: ["language"],
  clock: ["clock"],
  spacing: ["section_spacing", "top_spacing", "popup_spacing"],
  sizes: ["button_size", "tab_size"],
  climate_presets: ["climate_presets"],
  tabs: ["links", "tab_names"],
  notifications: ["openings_after", "openings_ignored", "doorbells", "announce", "announce_volume", "tts_engine"],
  screen: ["screen_notifications", "screen_approach", "screen_away", "screen_night", "screen_night_from", "screen_night_until"],
} as const;

/** A room before the integration resolves it into what displays receive. */
export interface RoomConfig extends SharedConfig {
  /** A page belongs to the house, so it has no area. Only matters to the editor. */
  readonly is_page?: boolean;
  readonly area?: string;
  readonly icon?: string;
  readonly tab_name?: string;
  readonly show_in_sidebar?: boolean;
  readonly sections?: readonly DraftSection[];
  /** Exclusions remembered when adopting an area from a migrated room. */
  readonly ignored?: readonly string[];
  /** Speaks notifications instead of the display itself. */
  readonly media_player?: string;
  /** The devices of displays that show this room, so that Home Assistant can turn their screen on and off. */
  readonly screens?: readonly string[];
}

/** A room in the editor. */
export interface RoomDraft {
  /** `null` until the room is saved for the first time. */
  readonly slug: string | null;
  readonly name: string;
  readonly config: RoomConfig;
}

/** Everything that is stored. The answer to each change, so nobody has to ask. */
export interface EditorSnapshot {
  readonly sources: Sources;
  readonly rooms: readonly RoomDraft[];
  readonly defaults: SharedConfig;
  readonly screens: readonly Screen[];
}

/** The answer to saving a room. */
export interface SavedRoom extends EditorSnapshot {
  /** Part of the address of the room, and new if the room is. */
  readonly slug: string;
}

/** What an area contains. */
export interface RoomSuggestion {
  readonly name: string;
  readonly config: RoomConfig;
}

/** A display that logged in with a code. */
export interface Display {
  readonly id: string;
  /** The room it showed when it was paired. */
  readonly name: string;
  readonly address: string | null;
  readonly last_used: string | null;
}

/** What a missing setting means. Only to show it, never to store it. */
export const DEFAULTS = {
  SharedConfig: {
    language: "system",
    clock: false,
    section_spacing: 12,
    top_spacing: 4,
    popup_spacing: 24,
    button_size: 32,
    tab_size: 36,
    climate_presets: [],
    openings_after: 0,
    openings_ignored: [],
    doorbells: [],
    announce: false,
    announce_volume: 100,
    screen_notifications: true,
    screen_approach: true,
    screen_away: false,
    screen_night: false,
    screen_night_from: "22:00",
    screen_night_until: "06:00",
    links: [],
    tab_names: true,
  },
  RoomConfig: {
    icon: "mdi:sofa",
    show_in_sidebar: true,
    sections: [],
    screens: [],
  },
  DraftSection: {
    areas: [],
    items: [],
    hidden: [],
    lights_buttons: true,
    lights_collapsed: false,
    covers_buttons: true,
    covers_collapsed: false,
    cover_targets: [],
    cover_actions: [],
    climate_target: true,
    house_actions: [],
    status: [],
    battery_below: 20,
    status_ignored: [],
    outdoors: false,
    tap: "light",
    when: "always",
    inverted: false,
  },
} as const satisfies { SharedConfig: Partial<SharedConfig>; RoomConfig: Partial<RoomConfig>; DraftSection: Partial<DraftSection> };
