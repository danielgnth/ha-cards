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

interface PresetStyle {
  readonly icon: string;
  readonly color: string;
}

const NEUTRAL = "#6f7378";

const PRESETS: ReadonlyMap<string, PresetStyle> = new Map([
  ["none", { icon: mdiKnob, color: NEUTRAL }],
  ["frost", { icon: mdiSnowflake, color: "#3f8fd2" }],
  ["eco", { icon: mdiLeaf, color: "#4c9f50" }],
  ["comfort", { icon: mdiSofa, color: "#f2a137" }],
  ["boost", { icon: mdiRocketLaunch, color: "#e0533d" }],
  ["away", { icon: mdiAccountArrowRight, color: NEUTRAL }],
  ["home", { icon: mdiHome, color: "#f2a137" }],
  ["sleep", { icon: mdiSleep, color: "#6a6fc9" }],
  ["activity", { icon: mdiMotionSensor, color: "#4c9f50" }],
]);

const UNKNOWN_PRESET: PresetStyle = { icon: mdiCircleMedium, color: NEUTRAL };

export const presetStyle = (preset: string): PresetStyle => PRESETS.get(preset) ?? UNKNOWN_PRESET;
