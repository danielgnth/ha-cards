/** Generated from `custom_components/room_panels/areas/house.py`. Run `pnpm generate`. */

export type PluginKey = "lights" | "heating" | "openings" | "presence" | "in_use" | "schedules" | "alarm";

/** A passage is a gap in a wall. It has neither a contact nor a shutter. */
export type OpeningKind = "window" | "door" | "garage" | "passage";

export type Side = "top" | "right" | "bottom" | "left";

/** Seen from inside the room. */
export type Hinge = "left" | "right";

export type ScheduleKind = "heating" | "shutters" | "in_use";

export type SunEvent = "sunrise" | "sunset";

export type GlowShape = "round" | "beam";

interface _AreaLight {
  readonly entity: string;
}

/** A light of an area, or a switch that counts as one. */
export interface AreaLight extends _AreaLight {
  readonly name?: string;
  readonly icon?: string;
}

/** What heats an area. */
export interface AreaHeating {
  readonly climate?: string;
}

/** How to know whether somebody is there. */
export interface AreaPresence {
  readonly sensors?: readonly string[];
  /** Minutes without any of them until nobody is there anymore. */
  readonly clear_after?: number;
}

/** What changes while an area is not in use. */
export interface AreaUse {
  /** The preset. */
  readonly heating?: string;
  /** The position, from 0 for closed to 100. */
  readonly shutters?: number;
}

/** What the plugins know about an area. Each has the field of its own name. */
export interface AreaSettings {
  readonly lights?: readonly AreaLight[];
  readonly heating?: AreaHeating;
  readonly presence?: AreaPresence;
  readonly in_use?: AreaUse;
}

/** Several areas that count as one, such as a guest room and its bathroom. */
export interface AreaGroup {
  readonly id: string;
  readonly name: string;
  readonly icon: string | null;
  readonly areas: readonly string[];
}

/** Where an opening is on the plan. */
export interface OpeningPlace {
  /** The id of a `PlanRoom`. */
  readonly room: string;
  readonly side: Side;
  /** From the left or upper end of that side to the middle of the opening. */
  readonly at: number;
  readonly width: number;
}

interface _Opening {
  readonly id: string;
  readonly kind: OpeningKind;
  readonly area: string;
}

/** A window, a door or a gate. */
export interface Opening extends _Opening {
  readonly name?: string;
  /** Is on while it is open. */
  readonly contact?: string;
  readonly shutter?: string;
  readonly place?: OpeningPlace;
  /** Has two sashes. Only the one with the hinge is ever drawn open. */
  readonly is_double?: boolean;
  readonly opens_outwards?: boolean;
  readonly hinge?: Hinge;
  readonly is_alarmed?: boolean;
}

/** A rectangle on a plan, in cells of half a metre. An area may have several. */
export interface PlanRoom {
  readonly id: string;
  readonly area: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly is_outdoors: boolean;
}

interface _PlanItem {
  readonly entity: string;
  readonly x: number;
  readonly y: number;
}

/** A light or sensor on a plan. */
export interface PlanItem extends _PlanItem {
  readonly shape?: GlowShape;
  readonly reach?: number;
  /** How wide a beam is, in degrees. */
  readonly angle?: number;
  /** In degrees, clockwise from the right. */
  readonly direction?: number;
}

/** One floor from above. Outdoors is part of the ground floor. */
export interface Plan {
  readonly id: string;
  readonly name: string;
  /** The id of the floor in Home Assistant. */
  readonly floor: string | null;
  readonly rooms: readonly PlanRoom[];
  readonly items: readonly PlanItem[];
}

interface _Moment {
  /** In minutes since midnight. With the sun, only shown and to fall back to. */
  readonly at: number;
}

/** When a part of a schedule begins or ends. */
export interface Moment extends _Moment {
  readonly sun?: SunEvent;
  /** Minutes after the sun event, or before it if negative. */
  readonly offset?: number;
  readonly not_before?: number;
  readonly not_after?: number;
}

/** A time of the day with one value. Between parts, the layers below apply. */
export interface SchedulePart {
  readonly begin: Moment;
  readonly end: Moment;
  /** A preset for heating, a position for shutters, `on` or `off` for in use. */
  readonly value: string;
}

/** The same day for some days of the week, of which 0 is Monday. */
export interface ScheduleDays {
  readonly days: readonly number[];
  readonly parts: readonly SchedulePart[];
}

/** The week of an area, of a group, or of all areas. */
export interface ScheduleRow {
  /** The id of an area or a group, or nothing for all areas. */
  readonly target: string | null;
  /** Areas and groups that are left out. Only matters to a row for all areas. */
  readonly except_areas: readonly string[];
  readonly week: readonly ScheduleDays[];
}

/** When an override applies. Plugins provide the kinds and know their options. */
export interface ScheduleCondition {
  readonly kind: string;
  readonly options: Readonly<Partial<Record<string, string>>>;
}

/** A schedule that only says what differs from the ones below it. */
export interface ScheduleLayer {
  readonly id: string;
  readonly name: string;
  readonly color: string | null;
  readonly is_enabled: boolean;
  /** The normal schedule has none. */
  readonly condition: ScheduleCondition | null;
  readonly rows: Readonly<Partial<Record<ScheduleKind, readonly ScheduleRow[]>>>;
}

/** Everything that is stored. */
export interface House {
  /** Those that are switched on. */
  readonly plugins: readonly PluginKey[];
  /** By the id of an area or a group. */
  readonly areas: Readonly<Partial<Record<string, AreaSettings>>>;
  readonly groups: readonly AreaGroup[];
  readonly openings: readonly Opening[];
  readonly plans: readonly Plan[];
  /** The upper ones win. The last one is the normal schedule. */
  readonly schedules: readonly ScheduleLayer[];
  /** The control panel whose state openings show. */
  readonly alarm: string | null;
}

/** An area as Home Assistant knows it. */
export interface AreaInfo {
  readonly id: string;
  readonly name: string;
  readonly icon: string | null;
  readonly floor: string | null;
  readonly temperature: string | null;
  readonly humidity: string | null;
  /** Only since Home Assistant stores that. */
  readonly occupancy: string | null;
}

/** A floor as Home Assistant knows it. */
export interface FloorInfo {
  readonly id: string;
  readonly name: string;
  readonly level: number | null;
}

export type HintKind = "contact_missing" | "light_not_placed" | "without_area" | "entity_missing" | "preset_missing";

/** Something that should be sorted out. */
export interface HouseHint {
  readonly kind: HintKind;
  /** The id of an opening, or an entity. */
  readonly subject: string;
  readonly area: string | null;
}

/** What the page of Better Areas gets, again after each change. */
export interface HouseSnapshot {
  readonly house: House;
  readonly areas: readonly AreaInfo[];
  readonly floors: readonly FloorInfo[];
  readonly hints: readonly HouseHint[];
  /** Whether this version of Home Assistant stores the occupancy of an area. */
  readonly has_occupancy: boolean;
  /** Saving needs the one that was changed, so nobody overwrites somebody else. It depends on the content alone, so it also means something after a restart. */
  readonly revision: number;
}

/** A time of a day with what applies then. */
export interface ScheduleSegment {
  readonly begin: number;
  readonly end: number;
  readonly value: string;
  /** The layer it comes from, or nothing if the area is not in use then. */
  readonly layer: string | null;
  /** The target of the row in that layer, or nothing for the one of all areas. */
  readonly row: string | null;
}

/** What applies to an area on a day, from all layers together. */
export interface ScheduleDay {
  readonly kind: ScheduleKind;
  readonly area: string;
  readonly segments: readonly ScheduleSegment[];
}

export type ScheduleReason = "schedule" | "not_in_use" | "by_hand";

/** What applies to an area right now, and why. */
export interface ScheduleNow {
  readonly kind: ScheduleKind;
  readonly area: string;
  readonly value: string | null;
  readonly reason: ScheduleReason;
  readonly layer: string | null;
  /** An ISO time, or nothing if it does not end within a day. */
  readonly until: string | null;
}

/** What the page shows about schedules, again after each change. */
export interface ScheduleState {
  readonly day: string;
  /** The ids of those that apply right now. */
  readonly layers: readonly string[];
  readonly today: readonly ScheduleDay[];
  readonly now: readonly ScheduleNow[];
}

/** The schedules of another integration, to look at before saving them. */
export interface ScheduleImport {
  readonly schedules: readonly ScheduleLayer[];
  /** Those that got a week. */
  readonly areas: readonly string[];
  /** Thermostats that belong to no area. */
  readonly missing: readonly string[];
  /** It switched schedules by itself, which has to be set up again. */
  readonly has_rules: boolean;
}
