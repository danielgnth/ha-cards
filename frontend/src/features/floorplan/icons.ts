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
import type { ItemKind, OpeningKind } from "#shared/domain";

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

export function resolveIcon(name: string | null | undefined, fallback = mdiLightbulb): string {
  if (!name) return fallback;
  return ICON_MAP[name] ?? fallback;
}

export function lightIconPath(
  icon: string | undefined,
  entity: string | null,
  shape?: string,
): string {
  if (icon && ICON_MAP[icon]) return ICON_MAP[icon];
  if (shape === "beam") return mdiOutdoorLamp;
  if (entity?.startsWith("switch.")) return mdiLightSwitch;
  return mdiCeilingLight;
}

export function itemIconPath(
  kind: ItemKind,
  icon?: string,
  entity?: string | null,
  shape?: string,
): string {
  if (kind === "light") return lightIconPath(icon, entity ?? null, shape);
  switch (kind) {
    case "motion":
      return mdiMotionSensor;
    case "presence":
      return mdiRadar;
    case "bluetooth":
      return mdiBluetooth;
    case "thermostat":
      return mdiThermostat;
    case "sensor":
      return mdiGauge;
    case "camera":
      return mdiCctv;
    case "device":
      return mdiDevices;
    case "panel":
      return mdiTabletDashboard;
  }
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
