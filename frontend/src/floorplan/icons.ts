import {
  mdiBed,
  mdiCar,
  mdiCeilingLight,
  mdiDesk,
  mdiDeskLamp,
  mdiDoorClosed,
  mdiDoorOpen,
  mdiFloorLamp,
  mdiGarage,
  mdiGarageOpen,
  mdiHanger,
  mdiHome,
  mdiLightbulb,
  mdiLightSwitch,
  mdiMotionSensor,
  mdiOutdoorLamp,
  mdiShieldAlert,
  mdiShieldLock,
  mdiShieldOutline,
  mdiShower,
  mdiSilverwareForkKnife,
  mdiSofa,
  mdiStairs,
  mdiStringLights,
  mdiToilet,
  mdiTree,
  mdiWindowClosedVariant,
  mdiWindowOpenVariant,
  mdiWindowShutter,
  mdiWindowShutterOpen,
} from "@mdi/js";
import type { OpeningKind } from "#domain";

const ICON_MAP: Readonly<Record<string, string>> = {
  "mdi:bed": mdiBed,
  "mdi:car": mdiCar,
  "mdi:ceiling-light": mdiCeilingLight,
  "mdi:desk": mdiDesk,
  "mdi:desk-lamp": mdiDeskLamp,
  "mdi:floor-lamp": mdiFloorLamp,
  "mdi:garage": mdiGarage,
  "mdi:hanger": mdiHanger,
  "mdi:home": mdiHome,
  "mdi:lightbulb": mdiLightbulb,
  "mdi:light-switch": mdiLightSwitch,
  "mdi:outdoor-lamp": mdiOutdoorLamp,
  "mdi:shower": mdiShower,
  "mdi:silverware-fork-knife": mdiSilverwareForkKnife,
  "mdi:sofa": mdiSofa,
  "mdi:stairs": mdiStairs,
  "mdi:string-lights": mdiStringLights,
  "mdi:toilet": mdiToilet,
  "mdi:tree": mdiTree,
};

export function resolveIcon(name: string | null | undefined, fallback = mdiLightbulb): string {
  if (!name) return fallback;
  return ICON_MAP[name] ?? fallback;
}

export function lightIconPath(icon: string | undefined, entity: string, shape?: string): string {
  if (icon && ICON_MAP[icon]) return ICON_MAP[icon];
  if (shape === "beam") return mdiOutdoorLamp;
  if (entity.startsWith("switch.")) return mdiLightSwitch;
  return mdiCeilingLight;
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
