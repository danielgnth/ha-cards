import {
  mdiBluetooth,
  mdiCamera,
  mdiCeilingLight,
  mdiDevices,
  mdiGauge,
  mdiMotionSensor,
  mdiSpotlightBeam,
  mdiTabletDashboard,
  mdiThermostat,
  mdiWifiMarker,
} from "@mdi/js";
import { lightLiveState, resolveIcon, roomLiveState, trackerInitials } from "#features/floorplan";
import type {
  AreaInfo,
  EntityStates,
  House,
  ItemKind,
  Plan,
  PlanItem,
  PlanRoom,
  RoomSummary,
} from "#shared/domain";
import {
  type Ground,
  ITEM_SIZES,
  LEVEL,
  resolveTrackerPlacements,
  roomLabelPlacements,
} from "#shared/house";
import { isOutdoors } from "./building";
import type { Vec3 } from "./shapes";

interface Label {
  readonly kind: "label";
  readonly at: Vec3;
  readonly name: string;
  readonly detail: string | undefined;
}

interface Mark {
  readonly kind: "item" | "person";
  readonly at: Vec3;
  readonly name: string;
  readonly icon?: string;
  readonly initials?: string;
  readonly color?: string;
  readonly isOn: boolean;
  /** Only what can be switched or opened. */
  readonly tap?: (event: Event) => void;
}

/** An element of the page on top of the picture. */
export type Badge = Label | Mark;

const ICONS: Readonly<Record<ItemKind, string>> = {
  light: mdiCeilingLight,
  motion: mdiMotionSensor,
  presence: mdiWifiMarker,
  bluetooth: mdiBluetooth,
  thermostat: mdiThermostat,
  sensor: mdiGauge,
  camera: mdiCamera,
  device: mdiDevices,
  panel: mdiTabletDashboard,
};

export function badgesOf(
  house: House,
  areas: readonly AreaInfo[],
  states: EntityStates,
  opened: Plan | undefined,
  unit: string,
  ground: Ground = LEVEL,
  panels: readonly RoomSummary[] = [],
): Badge[] {
  // From outside, one only sees what is outdoors.
  const plans = opened ? [opened] : house.plans.filter(isOutdoors);
  const byId = new Map(areas.map((area) => [area.id, area]));
  return plans.flatMap((plan): Badge[] => {
    // From outside, only outdoors is left, where the ground may rise and fall.
    const floor = opened ? LEVEL : ground;
    const labels = biggest(plan.rooms).map((room): Badge => {
      const [x, y] = middleOf(room);
      const live = room.area ? roomLiveState(room.area, byId, house, states) : undefined;
      return {
        kind: "label",
        at: [x, floor.on(x, y) + 0.05, y],
        name: (room.area && byId.get(room.area)?.name) ?? room.name ?? "",
        detail: live?.temperature && `${live.temperature} ${live.temperatureUnit ?? unit}`,
      };
    });
    const items = plan.items.flatMap((item) => {
      const elevation = floor.on(item.x, item.y);
      return item.kind === "panel"
        ? panelBadge(item, elevation, panels)
        : itemBadge(item, elevation, states);
    });
    const placed = resolveTrackerPlacements(house, plan, roomLabelPlacements(plan), areas, states);
    const people = placed.map(
      ({ tracker, center: [x, y] }): Badge => ({
        kind: "person",
        at: [x, floor.on(x, y) + 0.9, y],
        name: tracker.name,
        ...(tracker.icon
          ? { icon: resolveIcon(tracker.icon) }
          : { initials: trackerInitials(tracker.name) }),
        isOn: true,
      }),
    );
    return [...labels, ...items, ...people];
  });
}

function panelBadge(item: PlanItem, elevation: number, panels: readonly RoomSummary[]): Badge[] {
  const { id, panel, x, y, height = ITEM_SIZES.panel.height } = item;
  if (!panel) return [];
  return [
    {
      kind: "item",
      at: [x, elevation + height, y],
      name: panels.find(({ slug }) => slug === panel)?.name ?? panel,
      icon: ICONS.panel,
      isOn: false,
      tap: ({ currentTarget }) => {
        const detail = { itemId: id };
        currentTarget?.dispatchEvent(
          new CustomEvent("item-select", { detail, bubbles: true, composed: true }),
        );
      },
    },
  ];
}

function itemBadge(item: PlanItem, elevation: number, states: EntityStates): Badge[] {
  const { entity, kind } = item;
  if (!entity) return [];
  const isLight = kind === "light";
  const live = lightLiveState(entity, states);
  const value = states.get(entity);
  const friendly = value?.attributes["friendly_name"];
  return [
    {
      kind: "item",
      at: [item.x, elevation + (item.height ?? ITEM_SIZES[kind].height) * 0.5, item.y],
      name: typeof friendly === "string" ? friendly : entity,
      icon: isLight && item.shape === "beam" ? mdiSpotlightBeam : ICONS[kind],
      color: isLight ? live.color : "#5fc27e",
      isOn: isLight ? live.isOn : value?.state === "on",
      tap: ({ currentTarget }) => {
        const type = isLight ? "light-toggle" : "item-select";
        const detail = { entity };
        currentTarget?.dispatchEvent(
          new CustomEvent(type, { detail, bubbles: true, composed: true }),
        );
      },
    },
  ];
}

/** An area with several rooms only gets one label. */
function biggest(rooms: readonly PlanRoom[]): PlanRoom[] {
  const result = new Map<string, PlanRoom>();
  for (const room of rooms) {
    const key = room.area ?? room.id;
    const other = result.get(key);
    if ((room.area || room.name) && (!other || sizeOf(room) > sizeOf(other))) result.set(key, room);
  }
  return [...result.values()];
}

const sizeOf = ({ outline }: PlanRoom): number =>
  Math.abs(
    outline.reduce((sum, a, i) => {
      const b = outline[(i + 1) % outline.length] ?? a;
      return sum + a.x * b.y - b.x * a.y;
    }, 0),
  ) / 2;

function middleOf({ outline }: PlanRoom): readonly [number, number] {
  const xs = outline.map(({ x }) => x);
  const ys = outline.map(({ y }) => y);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
}
