/** Generated from `custom_components/room_panels/drafts.py`. Run `pnpm generate`. */

import type { HouseActionKey, LightShape, PlanTap, RoomLayout, ShapeKind, StatusCheck } from "#domain";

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
}

/** Something that tells when somebody is at the door. */
export interface DraftDoorbell extends _Item {
  readonly name?: string;
  readonly icon?: string;
  /** Without it, the one of the same device. */
  readonly camera?: string;
}

/** One section for lights. */
export interface DraftLighting {
  readonly name?: string;
  readonly lights?: readonly DraftItem[];
  readonly lights_buttons?: boolean;
  readonly lights_collapsed?: boolean;
}

interface _Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A rectangle on a floor plan, in cells of its grid. */
export interface DraftShape extends _Box {
  readonly kind?: ShapeKind;
  readonly name?: string;
  readonly icon?: string;
  readonly action?: string;
}

interface _Point {
  readonly x: number;
  readonly y: number;
}

/** A light where it is on a floor plan. */
export interface DraftPlanLight extends _Item, _Point {
  readonly name?: string;
  readonly icon?: string;
  readonly shape?: LightShape;
  readonly reach?: number;
  readonly angle?: number;
  readonly direction?: number;
}

/** A garden, a room or a floor from above. */
export interface DraftPlan {
  readonly name?: string;
  readonly tap?: PlanTap;
  readonly shapes?: readonly DraftShape[];
  readonly lights?: readonly DraftPlanLight[];
}

/** One section for heating. */
export interface DraftHeating {
  readonly name?: string;
  readonly climate?: string;
  readonly climate_target?: boolean;
  readonly temperature?: string;
  readonly humidity?: string;
}

/** What can be set for all rooms. A room without one of these follows that. */
export interface SharedConfig {
  readonly language?: Language;
  readonly clock?: boolean;
  readonly layout?: RoomLayout;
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
  /** In percent of what the display is set to. Other players have their own. */
  readonly announce_volume?: number;
  /** Without it, the integration chooses one. */
  readonly tts_engine?: string;
}

/** A room follows the global settings group by group, or has all of one itself. */
export const SHARED_GROUPS = {
  language: ["language"],
  clock: ["clock"],
  layout: ["layout"],
  spacing: ["section_spacing", "top_spacing", "popup_spacing"],
  sizes: ["button_size", "tab_size"],
  climate_presets: ["climate_presets"],
  tabs: ["links", "tab_names"],
  notifications: ["openings_after", "openings_ignored", "doorbells", "announce", "announce_volume", "tts_engine"],
} as const;

/** A room before the integration resolves it into what displays receive. */
export interface RoomConfig extends SharedConfig {
  /** A page belongs to the house, so it has no area. Only matters to the editor. */
  readonly is_page?: boolean;
  readonly area?: string;
  readonly icon?: string;
  readonly tab_name?: string;
  readonly show_in_sidebar?: boolean;
  readonly scenes?: readonly DraftItem[];
  readonly plan?: DraftPlan;
  readonly lighting?: readonly DraftLighting[];
  readonly covers?: readonly DraftItem[];
  /** Removed by someone, so filling in the area does not bring them back. */
  readonly ignored?: readonly string[];
  readonly cover_targets?: readonly string[];
  readonly cover_actions?: readonly DraftItem[];
  readonly covers_collapsed?: boolean;
  readonly heating?: readonly DraftHeating[];
  readonly actions?: readonly DraftItem[];
  readonly house_actions?: readonly HouseActionKey[];
  readonly status?: readonly StatusCheck[];
  readonly battery_below?: number;
  readonly status_ignored?: readonly string[];
  readonly cameras?: readonly DraftItem[];
  /** Speaks notifications instead of the display itself. */
  readonly media_player?: string;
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
  readonly rooms: readonly RoomDraft[];
  readonly defaults: SharedConfig;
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
    links: [],
    tab_names: true,
  },
  RoomConfig: {
    icon: "mdi:sofa",
    show_in_sidebar: true,
    scenes: [],
    lighting: [],
    covers: [],
    cover_targets: [],
    cover_actions: [],
    covers_collapsed: false,
    heating: [],
    actions: [],
    house_actions: [],
    status: [],
    battery_below: 20,
    status_ignored: [],
    cameras: [],
  },
  DraftLighting: {
    lights: [],
    lights_buttons: true,
    lights_collapsed: false,
  },
  DraftHeating: {
    climate_target: true,
  },
  DraftPlan: {
    tap: "light",
    shapes: [],
    lights: [],
  },
  DraftShape: {
    kind: "room",
  },
  DraftPlanLight: {
    shape: "around",
    reach: 8,
    angle: 70,
    direction: 0,
  },
} as const satisfies { SharedConfig: Partial<SharedConfig>; RoomConfig: Partial<RoomConfig>; DraftLighting: Partial<DraftLighting>; DraftHeating: Partial<DraftHeating>; DraftPlan: Partial<DraftPlan>; DraftShape: Partial<DraftShape>; DraftPlanLight: Partial<DraftPlanLight> };
