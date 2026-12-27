/** Generated from `custom_components/room_panels/areas/house/model.py`. Run `pnpm generate`. */

export type PluginKey = "lights" | "heating" | "openings" | "presence" | "schedules" | "alarm" | "airing";

/** A passage is a gap in a wall. It has neither a contact nor a shutter. */
export type OpeningKind = "window" | "door" | "garage" | "passage";

/** Seen from the side of the wall that the area is on. */
export type Hinge = "left" | "right";

/** Seen from the beginning of a wall towards its end. */
export type WallSide = "left" | "right";

/** A divider separates two rooms where there is no wall. Only the editor draws it. */
export type WallKind = "outer" | "inner" | "half" | "railing" | "fence" | "hedge" | "divider";

/** An apartment has no roof of its own. */
export type BuildingKind = "house" | "garage" | "shed" | "apartment";

/** Everything but a room is outdoors, or on the outside of a floor. A hole is where a floor is missing, such as above stairs. */
export type RoomKind = "room" | "balcony" | "terrace" | "lawn" | "path" | "driveway" | "flowerbed" | "gravel" | "pool" | "hole";

export type RoofKind = "flat" | "shed" | "gable" | "hip";

export type RoofColor = "brown" | "red" | "anthracite" | "gray" | "green" | "light";

export type RoofPartKind = "solar" | "chimney" | "skylight";

/** What is around a balcony, wherever there is no wall. */
export type RailingKind = "bars" | "glass" | "solid" | "none";

export type FloorKind = "stone" | "wood" | "tiles";

/** Presence is a radar (mmWave), which also notices somebody who sits still. Bluetooth listens for watches and phones. A device is anything else that can be switched. A panel is a display that shows a room of Room Panels, so it has no entity. */
export type ItemKind = "light" | "motion" | "presence" | "bluetooth" | "thermostat" | "sensor" | "camera" | "device" | "panel";

export type ObjectKind = "sofa" | "armchair" | "table" | "round_table" | "chair" | "desk" | "bed" | "wardrobe" | "shelf" | "tv" | "rug" | "plant" | "fireplace" | "piano" | "counter" | "stove" | "sink" | "fridge" | "bathtub" | "shower" | "toilet" | "washbasin" | "washer" | "stairs" | "quarter_stairs" | "half_stairs" | "curved_stairs" | "spiral_stairs" | "chimney" | "tree" | "conifer" | "bush" | "car" | "bicycle" | "garden_table" | "lounger" | "parasol" | "grill" | "hot_tub" | "trampoline" | "sandpit" | "swing" | "bin" | "charger" | "post";

export type ScheduleKind = "heating" | "shutters";

export type SunEvent = "sunrise" | "sunset";

export type GlowShape = "round" | "beam";

/** When a change by hand ends: after a time, when the schedule changes next, or whichever of both comes first. */
export type HoldEnd = "duration" | "next" | "earlier";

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
  /** Temperatures of presets that differ from the ones for the whole house. */
  readonly presets?: Readonly<Partial<Record<string, number>>>;
}

/** How to know whether somebody is there. */
export interface AreaPresence {
  readonly sensors?: readonly string[];
  /** Minutes without any of them until nobody is there anymore. */
  readonly clear_after?: number;
}

/** What the plugins know about an area. Each has the field of its own name. */
export interface AreaSettings {
  readonly lights?: readonly AreaLight[];
  readonly heating?: AreaHeating;
  readonly presence?: AreaPresence;
}

/** Several areas that count as one, such as a guest room and its bathroom. */
export interface AreaGroup {
  readonly id: string;
  readonly name: string;
  readonly icon: string | null;
  readonly areas: readonly string[];
}

/** Where an opening is on a plan. */
export interface OpeningPlace {
  readonly plan: string;
  /** The id of a `Wall` of that plan. It moves with it. */
  readonly wall: string;
  /** From the beginning of the wall to the middle of the opening. */
  readonly at: number;
  readonly width: number;
  /** The side of the wall that its area is on. */
  readonly side: WallSide;
}

interface _Opening {
  readonly id: string;
  readonly kind: OpeningKind;
  readonly area: string | null;
}

/** A window, a door or a gate. */
export interface Opening extends _Opening {
  readonly name?: string;
  /** Is on while it is open. */
  readonly contact?: string;
  /** The sash opposite the selected hinge. */
  readonly second_contact?: string;
  /** Exclude this opening from airing. */
  readonly stays_shut?: boolean;
  readonly shutter?: string;
  readonly place?: OpeningPlace;
  /** Has two sashes. The first contact belongs to the selected hinge. */
  readonly is_double?: boolean;
  readonly opens_outwards?: boolean;
  readonly hinge?: Hinge;
  readonly is_alarmed?: boolean;
  /** How high above the floor it begins. */
  readonly sill?: number;
  readonly height?: number;
}

/** In metres, to the right and down. All plans share the same origin. */
export interface PlanPoint {
  readonly x: number;
  readonly y: number;
}

interface _RoofPart {
  readonly id: string;
  readonly kind: RoofPartKind;
  readonly x: number;
  /** The middle, on the plans of the building. */
  readonly y: number;
}

/** Solar panels, a chimney or a window on the roof. It lies on whatever is there. */
export interface RoofPart extends _RoofPart {
  readonly columns?: number;
  /** How many panels there are next to and above each other. */
  readonly rows?: number;
  readonly is_landscape?: boolean;
  /** In degrees. Only on a flat roof, as anything else follows the slope. */
  readonly angle?: number;
  /** How far a chimney reaches over the roof. */
  readonly height?: number;
  readonly width?: number;
  /** Of a chimney. It goes through the whole building, so all floors show it. */
  readonly depth?: number;
  /** The lowest floor that a chimney goes through. Without it, it goes through all. */
  readonly level?: number;
}

interface _BuildingRoof {
  readonly kind: RoofKind;
  /** In degrees. A flat one ignores it. */
  readonly pitch: number;
  /** How often it is turned by a quarter, from its usual direction. */
  readonly turns: number;
}

/** What the roof looks like. Where it is follows from the walls below it. */
export interface BuildingRoof extends _BuildingRoof {
  readonly color?: RoofColor;
  /** How far it reaches over the walls, in metres. */
  readonly overhang?: number;
  readonly parts?: readonly RoofPart[];
}

interface _Building {
  readonly id: string;
  readonly name: string;
  readonly kind: BuildingKind;
}

/** The house, a garage or a shed. Each has floors of its own. */
export interface Building extends _Building {
  /** How far it is turned on the plot, in degrees, clockwise. Its floors are drawn as if it was not. */
  readonly angle?: number;
  /** The place that stays where it is when it is turned. */
  readonly pivot?: PlanPoint;
  /** Without it, the usual one of its kind. */
  readonly roof?: BuildingRoof;
  /** How high its ground floor is, in metres. 0 is where the plot has its zero. */
  readonly elevation?: number;
}

interface _Wall {
  readonly id: string;
  readonly kind: WallKind;
  readonly begin: PlanPoint;
  readonly end: PlanPoint;
}

/** A straight wall, or a fence. */
export interface Wall extends _Wall {
  /** In metres. What is missing depends on the kind and on the floor. */
  readonly height?: number;
}

interface _PlanRoom {
  readonly id: string;
  readonly kind: RoomKind;
  readonly area: string | null;
  /** Its corners, along the middle of the walls. The editor keeps them in step. */
  readonly outline: readonly PlanPoint[];
}

/** A room, or a part of the garden. An area may have several. */
export interface PlanRoom extends _PlanRoom {
  /** Only without an area, which has a name of its own. */
  readonly name?: string;
  /** Of a balcony. */
  readonly railing?: RailingKind;
  /** Of a balcony or a terrace. */
  readonly floor?: FloorKind;
  /** Outdoors, how high it is. A terrace without it is at 0, all others follow the ground. */
  readonly elevation?: number;
  /** How far around it the ground takes to get there, in metres. */
  readonly slope?: number;
}

/** Two sensors with the place of somebody, as a radar sees it. */
export interface ItemTarget {
  readonly x: string;
  readonly y: string;
}

interface _PlanItem {
  readonly id: string;
  readonly kind: ItemKind;
  /** Nothing until somebody has chosen what it is. */
  readonly entity: string | null;
  readonly x: number;
  readonly y: number;
}

/** A light, a sensor or another device on a plan. */
export interface PlanItem extends _PlanItem {
  readonly shape?: GlowShape;
  /** How far it shines or sees, in metres. */
  readonly reach?: number;
  /** How wide a beam is, in degrees. */
  readonly angle?: number;
  /** In degrees, clockwise from the right. */
  readonly direction?: number;
  /** In metres above the floor. */
  readonly height?: number;
  readonly targets?: readonly ItemTarget[];
  /** What a panel shows. It can be gone by now. */
  readonly panel?: string;
  /** The device of the display, so that Home Assistant can switch its screen. */
  readonly screen?: string;
}

interface _PlanObject {
  readonly id: string;
  readonly kind: ObjectKind;
  readonly x: number;
  /** The middle, as `x`. */
  readonly y: number;
  readonly width: number;
  readonly depth: number;
  /** In degrees, clockwise. */
  readonly angle: number;
}

/** Furniture, stairs, a tree or a car. It does nothing. */
export interface PlanObject extends _PlanObject {
  readonly height?: number;
  /** Of stairs, which turn to the right without it. */
  readonly is_mirrored?: boolean;
}

interface _Roof {
  readonly id: string;
  readonly kind: RoofKind;
  readonly x: number;
  /** The middle, as `x`. */
  readonly y: number;
  readonly width: number;
  readonly depth: number;
  /** In degrees, clockwise. The ridge follows the width. A shed is high behind. */
  readonly angle: number;
  /** How high its eaves are above the floor of the plan. */
  readonly base: number;
  /** From the eaves to the ridge, or how thick a flat one is. */
  readonly rise: number;
}

/** A small one, such as above a door or for a car. See also `BuildingRoof`. */
export interface Roof extends _Roof {
  readonly has_posts?: boolean;
  readonly color?: RoofColor;
}

/** How high the ground is at a place outdoors. */
export interface GroundPoint {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  /** In metres. 0 is the ground floor of a building that is not raised. */
  readonly height: number;
  /** How far it changes the ground around it, in metres. */
  readonly reach: number;
}

/** A drawing to trace, which only the editor shows below a plan. */
export interface PlanPicture {
  /** The id of an image that has been uploaded to Home Assistant. */
  readonly image: string;
  readonly x: number;
  /** Its upper left corner. */
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface _Plan {
  readonly id: string;
  readonly name: string;
  /** Nothing for outdoors, of which there is only one. */
  readonly building: string | null;
  /** The id of the floor in Home Assistant. */
  readonly floor: string | null;
  /** 0 for the ground floor, -1 for the basement. */
  readonly level: number;
  /** From this floor to the next, in metres. */
  readonly height: number;
  readonly walls: readonly Wall[];
  readonly rooms: readonly PlanRoom[];
  readonly items: readonly PlanItem[];
  readonly objects: readonly PlanObject[];
  readonly roofs: readonly Roof[];
}

/** One floor of a building from above, or everything outdoors. */
export interface Plan extends _Plan {
  readonly picture?: PlanPicture;
  /** Only outdoors. Without any, the ground is level, or as in `Surroundings`. */
  readonly ground?: readonly GroundPoint[];
}

/** A person, a watch or a phone whose place in the house is known. */
export interface Tracker {
  readonly id: string;
  readonly name: string;
  readonly icon: string | null;
  /** Its state is the name of an area, as Bermuda and ESPresense report it. */
  readonly entity: string;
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
  /** A position for shutters. For heating, a preset, a temperature such as `21.5`, or `off`. */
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

/** What presets mean while an override applies. */
export interface PresetChange {
  /** The id of an area or a group, or nothing for all areas. */
  readonly target: string | null;
  readonly temperatures: Readonly<Partial<Record<string, number>>>;
}

interface _ScheduleLayer {
  readonly id: string;
  readonly name: string;
  readonly color: string | null;
  readonly is_enabled: boolean;
  /** The normal schedule has none. */
  readonly condition: ScheduleCondition | null;
  readonly rows: Readonly<Partial<Record<ScheduleKind, readonly ScheduleRow[]>>>;
}

/** A schedule that only says what differs from the ones below it. */
export interface ScheduleLayer extends _ScheduleLayer {
  /** Only an override has any. The usual temperatures are those of the house. */
  readonly presets?: readonly PresetChange[];
}

/** How long a thermostat keeps what somebody has set by hand. */
export interface ByHand {
  readonly minutes: number;
  readonly end: HoldEnd;
}

/** Everything that is stored. */
export interface House {
  /** Those that are switched on. */
  readonly plugins: readonly PluginKey[];
  /** By the id of an area or a group. */
  readonly areas: Readonly<Partial<Record<string, AreaSettings>>>;
  readonly groups: readonly AreaGroup[];
  readonly openings: readonly Opening[];
  readonly buildings: readonly Building[];
  readonly plans: readonly Plan[];
  readonly trackers: readonly Tracker[];
  /** What a preset means to thermostats that do not have one of that name. */
  readonly presets: Readonly<Partial<Record<string, number>>>;
  readonly by_hand: ByHand;
  /** The upper ones win. The last one is the normal schedule. */
  readonly schedules: readonly ScheduleLayer[];
  /** The control panel whose state openings show. */
  readonly alarm: string | null;
  /** Where north is on the plot, in degrees, clockwise from the top. */
  readonly north: number;
}

/** Heights of the ground, row by row from the north-western corner. */
export interface GroundGrid {
  readonly x: number;
  /** Where it begins, from the middle of the surroundings. */
  readonly y: number;
  readonly step: number;
  readonly columns: number;
  readonly heights: readonly number[];
}

/** Another building nearby. Nobody can edit it. */
export interface Neighbour {
  /** Where its walls begin. They go straight up to the edge of its roof. */
  readonly base: number;
  /** The corners of its triangles, one coordinate after the other: x, y and height. */
  readonly roof: readonly number[];
}

/** A building as maps know it, to choose one's own from. */
export interface SurveyedBuilding extends Neighbour {
  readonly outlines: readonly (readonly PlanPoint[])[];
  /** Otherwise only its height is known, and `roof` is flat. */
  readonly has_roof: boolean;
}

/** What maps know about a place, which is in the middle of it. Not stored. */
export interface Survey {
  /** The finest one first. Heights are above sea level. */
  readonly grids: readonly GroundGrid[];
  readonly buildings: readonly SurveyedBuilding[];
  readonly sources: readonly string[];
}

/** What maps know about the place. It is stored apart from the house. All places are in metres from its middle, with north at the top. `House.north` turns it on the plot. */
export interface Surroundings {
  readonly x: number;
  /** Where its middle is on the plot. */
  readonly y: number;
  /** Of the place that was asked about, for the way of the sun. */
  readonly latitude?: number;
  readonly longitude?: number;
  /** The finest one first. */
  readonly grids: readonly GroundGrid[];
  readonly neighbours: readonly Neighbour[];
  /** Whom to name for the data. */
  readonly sources: readonly string[];
}

/** A room whose name is written on a floor plan. */
export interface ReadRoom {
  readonly name: string;
  readonly area: string | null;
  readonly x: number;
  /** Shares of the width and of the height of the picture, from 0 to 1. */
  readonly y: number;
}

/** What an AI has read on the picture of a floor plan. */
export interface PlanReading {
  readonly rooms: readonly ReadRoom[];
  /** Of the whole picture in reality, in metres. */
  readonly width: number | null;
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
  /** Saving needs the one that was changed, so nobody overwrites somebody else. It depends on the content alone, so it also means something after a restart. What is around the house counts as well. */
  readonly revision: number;
  /** The revision of what is around the house, which is asked for on its own. */
  readonly surroundings: number;
}

/** A time of a day with what applies then. */
export interface ScheduleSegment {
  readonly begin: number;
  readonly end: number;
  readonly value: string;
  /** The layer it comes from, or nothing if it was set by hand. */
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

export type ScheduleReason = "schedule" | "by_hand" | "paused";

/** What applies to an area right now, and why. */
export interface ScheduleNow {
  readonly kind: ScheduleKind;
  readonly area: string;
  readonly value: string | null;
  readonly reason: ScheduleReason;
  readonly layer: string | null;
  /** An ISO time, or nothing if it does not end within a day. */
  readonly until: string | null;
  /** What the value means to this thermostat, as far as it is known. */
  readonly temperature: number | null;
}

/** Who holds the temperatures of presets: we do, for the house or for an area, or the Versatile Thermostat itself, or its central configuration. */
export type PresetSource = "house" | "area" | "versatile" | "central";

/** What presets mean to the thermostat of an area. */
export interface PresetTemperatures {
  /** Nothing for what applies to all areas without temperatures of their own. */
  readonly area: string | null;
  readonly source: PresetSource;
  /** Without any override. */
  readonly usual: Readonly<Partial<Record<string, number>>>;
  readonly now: Readonly<Partial<Record<string, number>>>;
}

/** What the page shows about schedules, again after each change. */
export interface ScheduleState {
  readonly day: string;
  /** The ids of those that apply right now. */
  readonly layers: readonly string[];
  readonly today: readonly ScheduleDay[];
  readonly now: readonly ScheduleNow[];
  readonly presets: readonly PresetTemperatures[];
}

/** Why a thermostat does not do what applies. The first four are what a Versatile Thermostat says about itself. */
export type ThermostatProblem = "window_open" | "stopped" | "central_mode" | "timed_preset" | "unavailable" | "different";

/** Something a thermostat can be set to. */
export interface ThermostatPreset {
  readonly value: string;
  readonly temperature: number | null;
}

/** What applies on one of the next seven days. */
export interface ThermostatDay {
  readonly date: string;
  readonly segments: readonly ScheduleSegment[];
}

/** What somebody has set by hand. */
export interface ThermostatHold {
  readonly value: string;
  readonly since: string;
  readonly until: string;
}

/** What the dialog of a thermostat shows, again after each change. */
export interface ThermostatSchedule {
  readonly entity: string;
  readonly area: string;
  /** The first one is today. */
  readonly week: readonly ThermostatDay[];
  /** Those that the week refers to, without their rows. */
  readonly layers: readonly ScheduleLayer[];
  readonly now: ScheduleNow;
  /** What the schedule says now, whatever is set by hand. */
  readonly planned: ScheduleNow;
  /** What comes next in the schedule, `until` when it does. */
  readonly next: ScheduleNow | null;
  readonly hold: ThermostatHold | null;
  readonly is_paused: boolean;
  readonly presets: readonly ThermostatPreset[];
  readonly minimum: number;
  readonly maximum: number;
  readonly step: number;
  readonly problem: ThermostatProblem | null;
  readonly problem_until: string | null;
}

/** The schedules of another integration, to look at before saving them. */
export interface ScheduleImport {
  readonly schedules: readonly ScheduleLayer[];
  /** Those that got a week. */
  readonly areas: readonly string[];
  /** The thermostats of areas that had none until now. */
  readonly heating: Readonly<Partial<Record<string, string>>>;
  /** Thermostats that belong to no area, or to one that has another. */
  readonly missing: readonly string[];
  /** It switched schedules by itself, which has to be set up again. */
  readonly has_rules: boolean;
  readonly presets: Readonly<Partial<Record<string, number>>>;
  /** Temperatures by area id. */
  readonly area_presets: Readonly<Partial<Record<string, Readonly<Partial<Record<string, number>>>>>>;
  readonly by_hand: ByHand;
}
