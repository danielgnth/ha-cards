import {
  mdiAccountArrowRight,
  mdiCircleMedium,
  mdiHome,
  mdiKnob,
  mdiLeaf,
  mdiMotionSensor,
  mdiRocketLaunch,
  mdiSleep,
  mdiSnowflake,
  mdiSofa,
} from "@mdi/js";
import type { CLIMATE_PRESETS } from "#shared/domain";

interface PresetStyle {
  readonly icon: string;
  readonly color: string;
}

const NEUTRAL = "#6f7378";

/** Complete, as the editor offers all of them. */
const PRESETS: Readonly<Record<(typeof CLIMATE_PRESETS)[number], PresetStyle>> = {
  none: { icon: mdiKnob, color: NEUTRAL },
  frost: { icon: mdiSnowflake, color: "#3f8fd2" },
  eco: { icon: mdiLeaf, color: "#4c9f50" },
  comfort: { icon: mdiSofa, color: "#f2a137" },
  boost: { icon: mdiRocketLaunch, color: "#e0533d" },
  away: { icon: mdiAccountArrowRight, color: NEUTRAL },
  home: { icon: mdiHome, color: "#f2a137" },
  sleep: { icon: mdiSleep, color: "#6a6fc9" },
  activity: { icon: mdiMotionSensor, color: "#4c9f50" },
};
const STYLES: ReadonlyMap<string, PresetStyle> = new Map(Object.entries(PRESETS));

const UNKNOWN_PRESET: PresetStyle = { icon: mdiCircleMedium, color: NEUTRAL };

export const presetStyle = (preset: string): PresetStyle => STYLES.get(preset) ?? UNKNOWN_PRESET;
