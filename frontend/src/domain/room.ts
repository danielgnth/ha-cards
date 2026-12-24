import type { StatusRequest } from "./status";

/**
 * The room as sent by the `room_panels/subscribe_room` command.
 * Keep in sync with `custom_components/room_panels/payload.py`.
 */
export interface RoomEntity {
  readonly entity: string;
  /** Configured name. `null` falls back to the entity's friendly name. */
  readonly name: string | null;
  /** SVG path, resolved by the integration so no icon set ships to the display. */
  readonly icon: string | null;
}

export interface RoomScene extends RoomEntity {
  /** Any CSS color. */
  readonly color: string | null;
}

export interface RoomCover extends RoomEntity {
  /** Favorite positions from Home Assistant, from closed to open. `null` if nobody chose any. */
  readonly positions: readonly number[] | null;
}

export interface RoomClimate {
  readonly entity: string;
  /** Presets to offer, in order. Empty means everything the thermostat supports. */
  readonly presets: readonly string[];
}

/** Does something with the lights or covers of all rooms. */
export interface HouseAction {
  readonly key: "lights_off" | "covers_close" | "covers_open";
  /** Only commanded, never shown. */
  readonly targets: readonly string[];
}

/** The parts of a room, by name of their feature. */
export const SECTIONS = [
  "scenes",
  "lights",
  "covers",
  "climate",
  "actions",
  "status",
  "cameras",
] as const;
export type Section = (typeof SECTIONS)[number];

/** On narrow displays, the right column follows below the left one. */
export interface RoomLayout {
  readonly left: readonly Section[];
  readonly right: readonly Section[];
}

/** Another room that can be opened from this one. */
export interface RoomLink {
  readonly slug: string;
  readonly name: string;
  readonly icon: string | null;
}

export interface Room {
  readonly slug: string;
  readonly name: string;
  readonly language: string;
  readonly temperature_unit: string;
  /** IANA name, as displays may be set to another one. */
  readonly time_zone: string;
  /** Changes whenever the served frontend changes. */
  readonly build: string;
  readonly clock: boolean;
  /** `null` until someone arranges the sections. */
  readonly layout: RoomLayout | null;
  /** Between two sections, in pixels. */
  readonly section_spacing: number;
  /** Above everything else. */
  readonly top_spacing: number;
  /** Above a popup that fills the display. */
  readonly popup_spacing: number;
  readonly scenes: readonly RoomScene[];
  readonly lights: readonly RoomEntity[];
  /** Whether there are buttons that switch all lights. */
  readonly lights_buttons: boolean;
  /** Shows the lights only after a tap on the heading. */
  readonly lights_collapsed: boolean;
  readonly covers: readonly RoomCover[];
  /** Covers driven by "open all" / "close all". */
  readonly cover_targets: readonly string[];
  /** Scenes, scripts, automations or buttons that move all covers in some other way. */
  readonly cover_actions: readonly RoomEntity[];
  /** Shows the covers only after a tap on the heading. */
  readonly covers_collapsed: boolean;
  readonly climate: RoomClimate | null;
  /** Whether the target is shown next to the temperature. */
  readonly climate_target: boolean;
  readonly temperature: string | null;
  readonly humidity: string | null;
  /** Things to run, or to switch on and off. */
  readonly actions: readonly RoomScene[];
  readonly house_actions: readonly HouseAction[];
  readonly status: StatusRequest;
  readonly cameras: readonly RoomEntity[];
  /** Shown as tabs. */
  readonly links: readonly RoomLink[];
  /** Whether the tabs show names, or only icons. */
  readonly tab_names: boolean;
}

/**
 * Every entity whose state the room renders, and nothing else.
 * This list *is* the server-side filter, so `cover_targets` are left out: they
 * are only ever commanded, never displayed.
 */
export function watchedEntityIds(room: Room): string[] {
  const ids = [
    ...room.scenes.map((scene) => scene.entity),
    ...room.lights.map((light) => light.entity),
    ...room.covers.map((cover) => cover.entity),
    ...room.cover_actions.map((action) => action.entity),
    ...room.actions.map((action) => action.entity),
    ...room.cameras.map((camera) => camera.entity),
    room.climate?.entity,
    room.temperature,
    room.humidity,
  ];
  return [...new Set(ids.filter((id): id is string => Boolean(id)))].sort();
}

const DEFAULT_LAYOUT: RoomLayout = {
  left: ["scenes", "lights", "actions"],
  right: ["covers", "climate", "status", "cameras"],
};

/** Every section exactly once, also those that did not exist when the layout was saved. */
export function completeLayout(layout: RoomLayout | null | undefined): RoomLayout {
  if (!layout) return DEFAULT_LAYOUT;
  const placed = new Set<Section>();
  const place = (sections: readonly Section[]): Section[] =>
    sections.filter((section) => {
      const isNew = SECTIONS.includes(section) && !placed.has(section);
      placed.add(section);
      return isNew;
    });
  const left = place(layout.left);
  const right = place(layout.right);
  const missing = (column: readonly Section[]): Section[] =>
    column.filter((section) => !placed.has(section));
  return {
    left: [...left, ...missing(DEFAULT_LAYOUT.left)],
    right: [...right, ...missing(DEFAULT_LAYOUT.right)],
  };
}
