import { isOpeningOpen, lightLiveState, roomLiveState } from "#features/floorplan";
import { type NowSummary, summarizeNow } from "#features/schedules";
import { type AreasHass, findAreaDevice } from "#shared/areas-kit";
import {
  type AreaInfo,
  type EntityStates,
  type FloorInfo,
  type House,
  numericState,
  type Opening,
  type Plan,
  type ScheduleState,
} from "#shared/domain";
import { isOutdoorsPlan, lightsIn } from "#shared/house";

/** All that rooms need to say how they are. */
export interface Home {
  readonly house: House;
  readonly areas: readonly AreaInfo[];
  readonly states: EntityStates;
  readonly source?: AreasHass | undefined;
  readonly scheduleState?: ScheduleState | undefined;
}

export interface RoomStatus {
  readonly temperature: string | undefined;
  readonly target: string | undefined;
  readonly unit: string | undefined;
  readonly humidity: number | undefined;
  readonly isOccupied: boolean;
  /** Whether anything could tell that somebody is there. */
  readonly hasPresence: boolean;
  /** Whether anything at all is known about the room. */
  readonly isSetUp: boolean;
  readonly lightsOn: number;
  readonly open: readonly Opening[];
  /** What heats the room now, and why. */
  readonly heating: NowSummary | undefined;
}

export function roomStatus(area: AreaInfo, home: Home): RoomStatus {
  const { house, areas, states, source, scheduleState } = home;
  const has = (plugin: House["plugins"][number]): boolean => house.plugins.includes(plugin);
  const byId = new Map(areas.map((entry) => [entry.id, entry]));
  const live = roomLiveState(area.id, byId, house, states);
  const now = scheduleState?.now.find((item) => item.area === area.id && item.kind === "heating");
  // It also knows about phones and watches.
  const summary = findAreaDevice(source, area.id, false)?.entities.find(
    ({ metric }) => metric === "occupied",
  )?.entityId;
  const context = {
    ...{ house, source, layers: house.schedules },
    language: source?.locale.language ?? "en",
  };
  return {
    temperature: live.temperature,
    target: has("heating") ? live.target : undefined,
    unit: live.temperatureUnit,
    humidity: area.humidity ? numericState(states.get(area.humidity)) : undefined,
    isOccupied: live.isOccupied || states.get(summary ?? "")?.state === "on",
    hasPresence: Boolean(
      summary || area.occupancy || house.areas[area.id]?.presence?.sensors?.length,
    ),
    isSetUp:
      Boolean(area.temperature || area.humidity || area.occupancy) ||
      Object.values(house.areas[area.id] ?? {}).length > 0 ||
      lightsIn(house, area.id).length > 0 ||
      house.openings.some((one) => one.area === area.id),
    lightsOn: has("lights")
      ? lightsIn(house, area.id).filter(({ entity }) => lightLiveState(entity, states).isOn).length
      : 0,
    open: has("openings")
      ? house.openings.filter((one) => one.area === area.id && isOpeningOpen(one, states))
      : [],
    heating: now && has("heating") ? summarizeNow(now, context) : undefined,
  };
}

export interface FloorOfRooms {
  readonly id: string;
  /** Nothing for areas that belong nowhere. */
  readonly name: string | undefined;
  readonly areas: readonly AreaInfo[];
}

export const planOf = (house: House, areaId: string): Plan | undefined =>
  house.plans.find(({ rooms }) => rooms.some(({ area }) => area === areaId));

/**
 * All areas by their floor in Home Assistant, in its order. One without a floor belongs to the
 * plan it is drawn on.
 */
export function roomsByFloor(
  areas: readonly AreaInfo[],
  floors: readonly FloorInfo[],
  house: House,
): FloorOfRooms[] {
  const known = new Set(floors.map(({ id }) => id));
  const floorOf = (area: AreaInfo): string => {
    if (area.floor && known.has(area.floor)) return area.floor;
    const plan = planOf(house, area.id);
    if (!plan) return "";
    return plan.floor && known.has(plan.floor) ? plan.floor : `plan:${plan.id}`;
  };
  const placed = areas.map((area) => ({ area, floor: floorOf(area) }));
  const drawn = [...house.plans]
    .sort((a, b) => Number(isOutdoorsPlan(a)) - Number(isOutdoorsPlan(b)))
    .map(({ id, name }) => ({ id: `plan:${id}`, name }));
  return [...floors, ...drawn, { id: "", name: undefined }]
    .map(({ id, name }) => ({
      id,
      name,
      areas: placed.filter(({ floor }) => floor === id).map(({ area }) => area),
    }))
    .filter((floor) => floor.areas.length > 0);
}
