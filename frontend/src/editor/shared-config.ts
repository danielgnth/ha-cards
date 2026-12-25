import { completeLayout, type RoomLayout } from "#domain";
import type { DraftDoorbell } from "./draft-items";

/** `system` is the one Home Assistant is set to. */
export type Language = "system" | "de" | "en";

/** What can be set for all rooms. A room without one of these follows the global setting. */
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
  /** Without it, the integration chooses one. */
  readonly tts_engine?: string;
}

/** The global settings. The integration fills in most of them. */
export type Defaults = SharedConfig & Required<Omit<SharedConfig, "layout" | "tts_engine">>;

/** Fields that follow the global settings together, or not at all. */
export const GROUPS = {
  language: ["language"],
  clock: ["clock"],
  layout: ["layout"],
  spacing: ["section_spacing", "top_spacing", "popup_spacing"],
  sizes: ["button_size", "tab_size"],
  climate_presets: ["climate_presets"],
  tabs: ["links", "tab_names"],
  notifications: ["openings_after", "openings_ignored", "doorbells", "announce", "tts_engine"],
} as const satisfies Record<string, readonly (keyof SharedConfig)[]>;

export type Group = keyof typeof GROUPS;

export const isFollowing = (config: SharedConfig, group: Group): boolean =>
  GROUPS[group].every((key) => config[key] === undefined);

export function follow<T extends SharedConfig>(config: T, group: Group): T {
  const keys: readonly string[] = GROUPS[group];
  return Object.fromEntries(Object.entries(config).filter(([key]) => !keys.includes(key))) as T;
}

/** Starts with what the room looked like before, so nothing changes yet. */
export function detach<T extends SharedConfig>(config: T, defaults: Defaults, group: Group): T {
  const all: Defaults = { ...defaults, layout: completeLayout(defaults.layout) };
  return { ...config, ...Object.fromEntries(GROUPS[group].map((key) => [key, all[key]])) };
}
