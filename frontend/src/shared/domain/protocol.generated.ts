/** Generated from `custom_components/room_panels/rooms/protocol.py`. Run `pnpm generate`. */

import type { AreaInfo, AreaSettings, Building, Opening, Plan, PluginKey, Tracker } from "./house.generated";

/** The parts of a room, by name of their feature. */
export type Section = "scenes" | "plan" | "lights" | "covers" | "climate" | "actions" | "status" | "cameras";

export const SECTIONS = [
  "scenes",
  "plan",
  "lights",
  "covers",
  "climate",
  "actions",
  "status",
  "cameras",
] as const;

/** What can be checked in the whole house. */
export type StatusCheck = "batteries" | "openings" | "locks" | "alarms" | "lights" | "updates";

export const STATUS_CHECKS = [
  "batteries",
  "openings",
  "locks",
  "alarms",
  "lights",
  "updates",
] as const;

/** For the lights and covers of all rooms. */
export type HouseActionKey = "lights_off" | "covers_close" | "covers_open";

export const HOUSE_ACTIONS = [
  "lights_off",
  "covers_close",
  "covers_open",
] as const;

/** What a tap on a floor plan switches: one light, or all of a room. */
export type PlanTap = "light" | "room";

export const PLAN_TAPS = [
  "light",
  "room",
] as const;

export type Column = "left" | "right" | "full";

/** An entity on the panel. */
export interface RoomEntity {
  readonly entity: string;
  /** Configured name. `null` falls back to the entity's friendly name. */
  readonly name: string | null;
  /** SVG path, resolved by the integration so no icon set ships to the display. */
  readonly icon: string | null;
  readonly accent?: string;
}

/** Something to run or to switch, in a color of its own. */
export interface RoomScene extends RoomEntity {
  /** Any CSS color. */
  readonly color: string | null;
}

/** A shutter, blind, awning or garage door. */
export interface RoomCover extends RoomEntity {
  /** Favorites from Home Assistant, from closed to open. `null` if there are none. */
  readonly positions: readonly number[] | null;
}

/** A thermostat. */
export interface RoomClimate {
  readonly entity: string;
  readonly icon?: string;
  readonly accent?: string;
  /** In order. Empty means everything the thermostat supports. */
  readonly presets: readonly string[];
}

interface _Named {
  readonly name: string | null;
}

/** One section for lights. A room can have several, such as one for a corner. */
export interface RoomLighting extends _Named {
  readonly lights: readonly RoomEntity[];
  /** Whether there are buttons that switch all of them. */
  readonly lights_buttons: boolean;
  /** Shows them only after a tap on the heading. */
  readonly lights_collapsed: boolean;
}

/** One section for heating. A room can have several, such as for each radiator. */
export interface RoomHeating extends _Named {
  readonly climate: RoomClimate | null;
  /** Whether the target is shown next to the temperature. */
  readonly climate_target: boolean;
  /** A sensor, which may measure somewhere else than the thermostat. */
  readonly temperature: string | null;
  readonly humidity: string | null;
}

/** Does something with the lights or covers of all rooms. */
export interface HouseAction {
  readonly key: HouseActionKey;
  /** Only commanded, never shown. */
  readonly targets: readonly string[];
}

/** Another room that can be opened from this one. */
export interface RoomLink {
  readonly slug: string;
  readonly name: string;
  readonly icon: string | null;
}

/** What to check in the house. */
export interface StatusRequest {
  readonly checks: readonly StatusCheck[];
  /** In percent. */
  readonly battery_below: number;
  /** Entities nobody wants to hear about. */
  readonly ignored: readonly string[];
}

/** Whether a display has space for two columns. */
export type Width = "wide" | "narrow";

interface _Block {
  readonly id: string;
  readonly column: Column;
  /** Displays of another width leave it out. */
  readonly only?: Width;
}

/** Scene buttons. */
export interface SceneBlock extends _Block, _Named {
  readonly kind: "scenes";
  readonly scenes: readonly RoomScene[];
}

/** Lights with their own heading and controls. */
export interface LightBlock extends _Block, RoomLighting {
  readonly kind: "lights";
}

/** Shutters and their collective controls. */
export interface CoverBlock extends _Block, _Named {
  readonly kind: "covers";
  readonly covers: readonly RoomCover[];
  readonly cover_targets: readonly string[];
  readonly cover_actions: readonly RoomEntity[];
  readonly covers_collapsed: boolean;
}

/** One thermostat or sensor group. */
export interface HeatingBlock extends _Block, RoomHeating {
  readonly kind: "climate";
}

/** Individual and whole-house buttons. */
export interface ActionBlock extends _Block, _Named {
  readonly kind: "actions";
  readonly actions: readonly RoomScene[];
  readonly house_actions: readonly HouseAction[];
}

/** A selection of checks for the house. */
export interface StatusBlock extends _Block, _Named {
  readonly kind: "status";
  readonly status: StatusRequest;
}

/** Cameras to show together. */
export interface CameraBlock extends _Block, _Named {
  readonly kind: "cameras";
  readonly cameras: readonly RoomEntity[];
}

/** Geometry and references needed for one display. */
export interface PlanHouse {
  readonly plugins: readonly PluginKey[];
  readonly buildings: readonly Building[];
  readonly areas: Readonly<Partial<Record<string, AreaSettings>>>;
  readonly plans: readonly Plan[];
  readonly openings: readonly Opening[];
  readonly trackers: readonly Tracker[];
  readonly alarm: string | null;
}

/** One building and what is around it on the plot, in metres. */
export interface PlanCloseUp {
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Only the part of one floor that the panel shows. */
export interface PlanContent {
  readonly house: PlanHouse;
  readonly areas: readonly AreaInfo[];
  readonly outdoors: boolean;
  /** Or only some of its areas, which are looked at closely then. */
  readonly is_whole: boolean;
  /** The building that is looked at closely outdoors. */
  readonly close_up: PlanCloseUp | null;
}

/** A floor, outdoors or one area. */
export interface PlanBlock extends _Block, _Named {
  readonly kind: "plan";
  readonly tap: PlanTap;
  readonly content: PlanContent;
  /** SVG paths by entity, of all that have an icon of their own. */
  readonly icons: Readonly<Partial<Record<string, string>>>;
  readonly lights: readonly RoomEntity[];
  readonly covers: readonly RoomCover[];
}

export type RoomSection = SceneBlock | LightBlock | CoverBlock | HeatingBlock | ActionBlock | StatusBlock | CameraBlock | PlanBlock;

/** The whole setup of a room, except for the states of its entities. */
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
  /** Between two sections, in pixels. */
  readonly section_spacing: number;
  /** Above everything else. */
  readonly top_spacing: number;
  /** Above a popup that fills the display. */
  readonly popup_spacing: number;
  /** Height of the buttons next to headings, in pixels. The rest grows with it. */
  readonly button_size: number;
  readonly tab_size: number;
  readonly sections: readonly RoomSection[];
  /** Shown as tabs. */
  readonly links: readonly RoomLink[];
  /** Whether the tabs show names, or only icons. */
  readonly tab_names: boolean;
}

/** A room to choose. */
export interface RoomSummary {
  readonly slug: string;
  readonly name: string;
}

/** A display that Home Assistant can control. Only administrators get them. */
export interface Screen {
  /** Of its device. */
  readonly id: string;
  readonly name: string;
  /** Where it is. Many people give all of them the same name. */
  readonly area: string | null;
  readonly turn_on: string;
  readonly turn_off: string;
  /** The room that it shows, as far as somebody has said so. */
  readonly panel: string | null;
  /** Whether that is said on a floor plan, and not for the room. */
  readonly is_placed: boolean;
}

/** Something that needs attention. */
export interface StatusItem {
  readonly entity: string;
  readonly name: string;
  readonly area: string | null;
  /** The level of a battery, or the version of an update. */
  readonly value: number | string | null;
  /** Nobody can tell, for example because a lock is offline. */
  readonly unclear: boolean;
}

/** What needs attention. Sent again whenever it changes. */
export type HouseStatus = Readonly<Partial<Record<StatusCheck, readonly StatusItem[]>>>;

/** Something to tell the people in a room, on top of whatever is shown. */
export interface PanelNotification {
  /** Of what it is about. Another one can take its place. */
  readonly id: string;
  /** Of this very one, to tell whether it is new. */
  readonly occurrence: string;
  readonly title: string | null;
  readonly message: string;
  /** SVG path. */
  readonly icon: string | null;
  /** Any CSS color. */
  readonly color: string | null;
  /** Shown as a picture, and as a video after a tap. */
  readonly camera: RoomEntity | null;
  /** Speech for the display to play. Only sent while the notification is new. */
  readonly audio: string | null;
  /** Of the speech, in percent. */
  readonly volume: number;
}

/** What a display without a login gets. */
export interface PairingRequest {
  /** Shown on the display and entered in the editor. */
  readonly code: string;
  /** Only this display knows it. Needed to pick up the login. */
  readonly secret: string;
  readonly language: string;
}

/** Whether somebody entered the code. */
export interface PairingClaim {
  readonly state: "waiting" | "expired" | "paired";
  /** The login, once it is paired. */
  readonly refresh_token?: string;
}
