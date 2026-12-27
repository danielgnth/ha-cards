import {
  mdiAccount,
  mdiBed,
  mdiBluetooth,
  mdiCar,
  mdiCat,
  mdiCctv,
  mdiCeilingLight,
  mdiCellphone,
  mdiDesk,
  mdiDeskLamp,
  mdiDevices,
  mdiDog,
  mdiDoorClosed,
  mdiDoorOpen,
  mdiFloorLamp,
  mdiGarage,
  mdiGarageOpen,
  mdiGauge,
  mdiHanger,
  mdiHome,
  mdiKeyVariant,
  mdiLaptop,
  mdiLightbulb,
  mdiLightSwitch,
  mdiMotionSensor,
  mdiOutdoorLamp,
  mdiRadar,
  mdiShieldAlert,
  mdiShieldLock,
  mdiShieldOutline,
  mdiShower,
  mdiSilverwareForkKnife,
  mdiSofa,
  mdiStairs,
  mdiStringLights,
  mdiTabletDashboard,
  mdiThermostat,
  mdiToilet,
  mdiTree,
  mdiWatch,
  mdiWindowClosedVariant,
  mdiWindowOpenVariant,
  mdiWindowShutter,
  mdiWindowShutterOpen,
} from "@mdi/js";
import type { ItemKind, OpeningKind, PlanHouse, PlanItem } from "#shared/domain";
import { type IconPath, namedIcon } from "#shared/ui";

const ICON_MAP: Readonly<Record<string, string>> = {
  "mdi:account": mdiAccount,
  "mdi:bed": mdiBed,
  "mdi:bluetooth": mdiBluetooth,
  "mdi:car": mdiCar,
  "mdi:cat": mdiCat,
  "mdi:cctv": mdiCctv,
  "mdi:ceiling-light": mdiCeilingLight,
  "mdi:cellphone": mdiCellphone,
  "mdi:desk": mdiDesk,
  "mdi:desk-lamp": mdiDeskLamp,
  "mdi:devices": mdiDevices,
  "mdi:dog": mdiDog,
  "mdi:floor-lamp": mdiFloorLamp,
  "mdi:garage": mdiGarage,
  "mdi:gauge": mdiGauge,
  "mdi:hanger": mdiHanger,
  "mdi:home": mdiHome,
  "mdi:key-variant": mdiKeyVariant,
  "mdi:laptop": mdiLaptop,
  "mdi:lightbulb": mdiLightbulb,
  "mdi:light-switch": mdiLightSwitch,
  "mdi:motion-sensor": mdiMotionSensor,
  "mdi:outdoor-lamp": mdiOutdoorLamp,
  "mdi:radar": mdiRadar,
  "mdi:shower": mdiShower,
  "mdi:silverware-fork-knife": mdiSilverwareForkKnife,
  "mdi:sofa": mdiSofa,
  "mdi:stairs": mdiStairs,
  "mdi:string-lights": mdiStringLights,
  "mdi:thermostat": mdiThermostat,
  "mdi:toilet": mdiToilet,
  "mdi:tree": mdiTree,
  "mdi:watch": mdiWatch,
};

/** An icon by its name, or `fallback` without one, or as long as it is not known. */
export function resolveIcon(name: string | null | undefined, fallback = mdiLightbulb): IconPath {
  if (!name) return fallback;
  return ICON_MAP[name] ?? namedIcon(name, fallback);
}

const KIND_ICONS: Readonly<Record<Exclude<ItemKind, "light">, string>> = {
  motion: mdiMotionSensor,
  presence: mdiRadar,
  bluetooth: mdiBluetooth,
  thermostat: mdiThermostat,
  sensor: mdiGauge,
  camera: mdiCctv,
  device: mdiDevices,
  panel: mdiTabletDashboard,
};

function usualIcon({ kind, shape, entity }: IconItem): string {
  if (kind !== "light") return KIND_ICONS[kind];
  if (shape === "beam") return mdiOutdoorLamp;
  return entity?.startsWith("switch.") ? mdiLightSwitch : mdiCeilingLight;
}

/** As much as an icon needs to know about states, wherever they come from. */
interface States {
  get(id: string): { readonly attributes: Readonly<Record<string, unknown>> } | undefined;
}

type IconItem = Pick<PlanItem, "kind" | "entity" | "shape">;

/**
 * The icon of something on a plan: the one chosen in its area, or that of its entity in Home
 * Assistant, or else what is usual for its kind.
 */
export function itemIcon(
  item: IconItem,
  house?: Pick<PlanHouse, "areas">,
  states?: States,
): IconPath {
  const { entity, kind } = item;
  const usual = usualIcon(item);
  if (!entity) return usual;
  const chosen =
    kind === "light"
      ? Object.values(house?.areas ?? {})
          .flatMap((area) => area?.lights ?? [])
          .find((light) => light.entity === entity)?.icon
      : undefined;
  return resolveIcon(chosen ?? entityIconName(entity, states), usual);
}

function entityIconName(entity: string, states: States | undefined): string | undefined {
  const icon = states?.get(entity)?.attributes["icon"];
  return typeof icon === "string" ? icon : undefined;
}

export function contactIconPath(kind: OpeningKind, isOpen: boolean): string {
  if (kind === "door") return isOpen ? mdiDoorOpen : mdiDoorClosed;
  if (kind === "garage") return isOpen ? mdiGarageOpen : mdiGarage;
  return isOpen ? mdiWindowOpenVariant : mdiWindowClosedVariant;
}

export const FLOORPLAN_ICONS = {
  presence: mdiMotionSensor,
  shutterClosed: mdiWindowShutter,
  shutterOpen: mdiWindowShutterOpen,
  shieldOff: mdiShieldOutline,
  shieldArmed: mdiShieldLock,
  shieldAlert: mdiShieldAlert,
} as const;
