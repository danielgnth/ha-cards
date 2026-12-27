import {
  type AreaGroup,
  type AreaInfo,
  coverView,
  type EntityStates,
  lightView,
  numericState,
  type Opening,
  type PlanHouse,
  type PlanItem,
} from "#shared/domain";

export type LiveHouse = PlanHouse & { readonly groups?: readonly AreaGroup[] };

const ARMED_STATES: ReadonlySet<string> = new Set([
  "armed_home",
  "armed_away",
  "armed_night",
  "armed_vacation",
  "armed_custom_bypass",
  "arming",
  "pending",
  "triggered",
]);

export function isAlarmArmed(house: PlanHouse, states: EntityStates): boolean {
  if (!house.alarm) return false;
  const state = states.get(house.alarm)?.state;
  return state !== undefined && ARMED_STATES.has(state);
}

export function isOpeningOpen(opening: Opening, states: EntityStates): boolean {
  return isContactOpen(opening.contact, states) || isContactOpen(opening.second_contact, states);
}

export function isContactOpen(contact: string | undefined, states: EntityStates): boolean {
  const state = contact && states.get(contact)?.state;
  return state === "on" || state === "open";
}

/** How far the shutter is closed, from 0 (fully open) to 100 (fully closed). */
export function shutterClosedPercent(opening: Opening, states: EntityStates): number {
  if (!opening.shutter) return 0;
  const view = coverView(states.get(opening.shutter));
  if (view.openness === undefined) return 0;
  return Math.max(0, Math.min(100, Math.round(100 - view.openness)));
}

export interface RoomLiveState {
  readonly temperature: string | undefined;
  readonly temperatureUnit: string | undefined;
  readonly target: string | undefined;
  readonly isOccupied: boolean;
}

function isAreaDirectlyOccupied(
  area: AreaInfo | undefined,
  house: PlanHouse,
  states: EntityStates,
): boolean {
  if (area?.occupancy && states.get(area.occupancy)?.state === "on") return true;
  const sensors = area ? house.areas[area.id]?.presence?.sensors : undefined;
  if (!sensors) return false;
  return sensors.some((entity) => states.get(entity)?.state === "on");
}

function isGroupOccupied(
  areaId: string,
  areasById: ReadonlyMap<string, AreaInfo>,
  house: LiveHouse,
  states: EntityStates,
): boolean {
  return (house.groups ?? []).some(
    (group) =>
      group.areas.includes(areaId) &&
      group.areas.some((id) => isAreaDirectlyOccupied(areasById.get(id), house, states)),
  );
}

function numericAttribute(
  attributes: Readonly<Record<string, unknown>> | undefined,
  key: string,
): number | undefined {
  const val = attributes?.[key];
  return typeof val === "number" ? val : undefined;
}

export function roomLiveState(
  areaId: string,
  areasById: ReadonlyMap<string, AreaInfo>,
  house: LiveHouse,
  states: EntityStates,
): RoomLiveState {
  const area = areasById.get(areaId);
  const climateEntity = house.areas[areaId]?.heating?.climate;
  const climate = climateEntity ? states.get(climateEntity) : undefined;

  const tempSensor = area?.temperature ? states.get(area.temperature) : undefined;
  const sensorTemp = numericState(tempSensor);
  const climateTemp = numericAttribute(climate?.attributes, "current_temperature");
  const tempNum = sensorTemp ?? climateTemp;

  const rawUnit =
    sensorTemp !== undefined
      ? tempSensor?.attributes["unit_of_measurement"]
      : climate?.attributes["unit_of_measurement"];
  const temperatureUnit = typeof rawUnit === "string" && rawUnit ? rawUnit : undefined;

  const targetNum =
    climate && climate.state !== "off"
      ? numericAttribute(climate.attributes, "temperature")
      : undefined;

  const isOccupied =
    isAreaDirectlyOccupied(area, house, states) ||
    isGroupOccupied(areaId, areasById, house, states);

  return {
    temperature: tempNum !== undefined ? tempNum.toFixed(1) : undefined,
    temperatureUnit,
    target: targetNum !== undefined ? targetNum.toFixed(1) : undefined,
    isOccupied,
  };
}

export interface LightLiveState {
  readonly isOn: boolean;
  readonly opacity: number;
  readonly color: string;
}

const DEFAULT_WARM_LIGHT = "#ffcf8a";

export function lightLiveState(entity: string, states: Pick<EntityStates, "get">): LightLiveState {
  const view = lightView(states.get(entity));
  const brightness = view.brightness ?? 100;
  return {
    isOn: view.isOn,
    opacity: view.isOn ? 0.52 + (brightness / 100) * 0.48 : 0,
    color: view.color ?? DEFAULT_WARM_LIGHT,
  };
}

/** Whether a non-light item (motion, radar, bluetooth, switch, etc.) is currently active/detecting. */
export function isItemActive(item: PlanItem, states: Pick<EntityStates, "get">): boolean {
  if (!item.entity) return false;
  const state = states.get(item.entity)?.state;
  if (!state) return false;
  if (item.kind === "motion" || item.kind === "presence") {
    return state === "on" || state === "detected" || state === "home";
  }
  if (item.kind === "bluetooth") {
    const num = Number(state);
    return state === "on" || state === "home" || (Number.isFinite(num) && num > 0);
  }
  return state === "on" || state === "heating" || state === "heat" || state === "recording";
}

/** Short 1-2 character initials for a tracker without an icon. */
export function trackerInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0]?.[0] ?? "";
  const second = parts.length > 1 ? (parts[1]?.[0] ?? "") : (parts[0]?.[1] ?? "");
  return (first + second).toUpperCase();
}
