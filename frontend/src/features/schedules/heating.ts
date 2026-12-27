import {
  classifyHeatingValue,
  formatDegreeRange,
  formatDegrees,
  heatingValueColor,
} from "#features/thermostat";
import type { AreasHass, RawEntityState } from "#shared/areas-kit";
import type { ByHand, House, ScheduleSegment, ThermostatProblem } from "#shared/domain";
import type { ScheduleTexts } from "./texts";

export const STANDARD_PRESETS: readonly string[] = ["frost", "eco", "comfort", "boost"];

const PREFERRED_PRESET_ORDER: readonly string[] = [
  "comfort",
  "eco",
  "frost",
  "boost",
  "home",
  "away",
  "sleep",
  "activity",
];

const VTHERM_ATTR_MARKERS: readonly string[] = [
  "preset_temperatures",
  "window_manager",
  "timed_preset_manager",
  "specific_states",
  "vtherm_overclimate",
  "eco_temp",
  "comfort_temp",
  "frost_temp",
  "boost_temp",
];

const KNOWN_TEXT_PRESETS = new Set([
  "none",
  "frost",
  "eco",
  "comfort",
  "boost",
  "away",
  "home",
  "sleep",
  "activity",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Detects whether a climate entity is managed by Versatile Thermostat. */
export function isVersatileThermostat(
  entityId: string | undefined,
  source: AreasHass | undefined,
): boolean {
  if (!entityId || !source) return false;
  const entry = source.entities?.[entityId] as { readonly platform?: string } | undefined;
  if (entry?.platform === "versatile_thermostat") return true;
  const attrs = source.states[entityId]?.attributes;
  if (!attrs) return false;
  return VTHERM_ATTR_MARKERS.some((key) => key in attrs);
}

function extractTemperatureMap(obj: Record<string, unknown>, target: Record<string, number>): void {
  for (const [key, raw] of Object.entries(obj)) {
    const temp = finiteNumber(raw);
    if (temp === null || key.endsWith("_away_temp")) continue;
    if (key.endsWith("_temp")) {
      const preset = key.slice(0, -"_temp".length);
      if (preset) target[preset] = temp;
    } else if (key !== "temperature" && key !== "current_temperature") {
      target[key] = temp;
    }
  }
}

/** Extracts preset temperatures published by Versatile Thermostat (attributes `eco_temp`, etc.). */
export function readVthermPresetTemperatures(
  state: RawEntityState | undefined,
): Record<string, number> {
  const result: Record<string, number> = {};
  if (!state) return result;
  const attrs = state.attributes;

  for (const preset of PREFERRED_PRESET_ORDER) {
    const direct = finiteNumber(attrs[`${preset}_temp`]);
    if (direct !== null) result[preset] = direct;
  }
  const nested = attrs["preset_temperatures"];
  if (isRecord(nested)) extractTemperatureMap(nested, result);
  const specific = attrs["specific_states"];
  if (isRecord(specific) && isRecord(specific["preset_temperatures"])) {
    extractTemperatureMap(specific["preset_temperatures"], result);
  }
  return result;
}

/**
 * Resolves the heating temperature of a preset for one area:
 * 1. `AreaHeating.presets`, which `pricedHouse()` fills in completely
 * 2. Versatile Thermostat's own `preset_temperatures` (`eco_temp` …)
 * 3. `House.presets`
 */
export function resolveAreaPresetTemperature(
  house: House,
  areaId: string,
  preset: string,
  source: AreasHass | undefined,
): number | null {
  const heating = house.areas[areaId]?.heating;
  const areaTemp = heating?.presets?.[preset];
  if (areaTemp !== undefined && Number.isFinite(areaTemp)) return areaTemp;
  const climateId = heating?.climate;
  if (climateId && isVersatileThermostat(climateId, source)) {
    const vtherm = readVthermPresetTemperatures(source?.states[climateId]);
    if (vtherm[preset] !== undefined) return vtherm[preset];
  }
  const houseTemp = house.presets?.[preset];
  if (houseTemp !== undefined && Number.isFinite(houseTemp)) return houseTemp;
  return null;
}

/** Lists all heating areas covered by a row (`target === null` excludes `exceptAreas` and excluded groups). */
export function coveredHeatingAreaIds(
  house: House,
  target: string | null,
  exceptAreas: readonly string[] = [],
): string[] {
  if (target !== null) {
    const group = house.groups.find((g) => g.id === target);
    return group ? [...group.areas] : [target];
  }
  const excluded = new Set(exceptAreas);
  for (const group of house.groups) {
    if (excluded.has(group.id)) {
      for (const member of group.areas) excluded.add(member);
    }
  }
  const heated = Object.entries(house.areas)
    .filter(([id, settings]) => Boolean(settings?.heating?.climate) && !excluded.has(id))
    .map(([id]) => id);
  return heated;
}

/** Collects resolved preset temperatures across all areas covered by a row. */
export function resolveTargetPresetTemperatures(
  house: House,
  target: string | null,
  exceptAreas: readonly string[],
  preset: string,
  source: AreasHass | undefined,
): number[] {
  const areaIds = coveredHeatingAreaIds(house, target, exceptAreas);
  if (areaIds.length === 0) {
    const fallback = house.presets?.[preset];
    return fallback !== undefined && Number.isFinite(fallback) ? [fallback] : [];
  }
  const temps: number[] = [];
  for (const areaId of areaIds) {
    const temp = resolveAreaPresetTemperature(house, areaId, preset, source);
    if (temp !== null) temps.push(temp);
  }
  return temps;
}

/** Representative temperature (average if range) used for the calm bar color scale. */
export function resolveHeatingValueTemperature(
  house: House,
  target: string | null,
  exceptAreas: readonly string[],
  value: string,
  source: AreasHass | undefined,
): number | null {
  const kind = classifyHeatingValue(value);
  if (kind === "off") return null;
  if (kind === "temperature") return Number(value);
  const temps = resolveTargetPresetTemperatures(house, target, exceptAreas, value, source);
  if (temps.length === 0) return null;
  const sum = temps.reduce((acc, n) => acc + n, 0);
  return sum / temps.length;
}

/** Resolves the calm color for a heating value in the context of a row target. */
export function resolveHeatingBarColor(
  house: House,
  target: string | null,
  exceptAreas: readonly string[],
  value: string,
  source: AreasHass | undefined,
  unit?: string,
): string {
  const temp = resolveHeatingValueTemperature(house, target, exceptAreas, value, source);
  return heatingValueColor(value, temp, unit);
}

export function schedulePresetLabel(preset: string, texts: ScheduleTexts): string {
  if (preset === "off") return texts.val_off;
  if (KNOWN_TEXT_PRESETS.has(preset)) {
    return texts[`preset_${preset}` as keyof ScheduleTexts];
  }
  return preset ? preset.charAt(0).toUpperCase() + preset.slice(1) : preset;
}

/** Formats a preset chip label with its resolved temperature or multi-area range ("Comfort 20–21°"). */
export function formatPresetWithTemperature(
  house: House,
  target: string | null,
  exceptAreas: readonly string[],
  preset: string,
  source: AreasHass | undefined,
  texts: ScheduleTexts,
  language: string,
): string {
  const label = schedulePresetLabel(preset, texts);
  const temps = resolveTargetPresetTemperatures(house, target, exceptAreas, preset, source);
  const deg = formatDegreeRange(temps, language);
  return deg ? `${label} ${deg}` : label;
}

/** Formats a heating value for a bar segment ("Comfort", "21.5°", "Off"). */
export function formatHeatingBarLabel(
  value: string,
  texts: ScheduleTexts,
  language: string,
): string {
  const kind = classifyHeatingValue(value);
  if (kind === "off") return texts.val_off;
  if (kind === "temperature") return formatDegrees(Number(value), language);
  return schedulePresetLabel(value, texts);
}

function comparePresets(a: string, b: string): number {
  const ia = PREFERRED_PRESET_ORDER.indexOf(a);
  const ib = PREFERRED_PRESET_ORDER.indexOf(b);
  if (ia !== -1 && ib !== -1) return ia - ib;
  if (ia !== -1) return -1;
  if (ib !== -1) return 1;
  return a.localeCompare(b);
}

function addPresetKeys(found: Set<string>, keys: Iterable<unknown>): void {
  for (const item of keys) {
    if (typeof item === "string" && item && item !== "none" && item !== "off") {
      found.add(item);
    }
  }
}

function addClimateModes(
  found: Set<string>,
  climateId: string | undefined,
  source: AreasHass | undefined,
): void {
  const raw = climateId ? source?.states[climateId]?.attributes["preset_modes"] : undefined;
  if (Array.isArray(raw)) addPresetKeys(found, raw);
}

/** Collects presets available for a target row (from climates, house presets, and extra used values). */
export function collectTargetPresets(
  house: House,
  target: string | null,
  source: AreasHass | undefined,
  extraUsed: readonly string[] = [],
): string[] {
  const found = new Set<string>();
  const areaIds =
    target === null
      ? Object.keys(house.areas)
      : (house.groups.find((g) => g.id === target)?.areas ?? [target]);

  for (const areaId of areaIds) {
    const heating = house.areas[areaId]?.heating;
    addClimateModes(found, heating?.climate, source);
    addPresetKeys(found, Object.keys(heating?.presets ?? {}));
  }
  addPresetKeys(found, Object.keys(house.presets ?? {}));
  for (const used of extraUsed) {
    if (used && classifyHeatingValue(used) === "preset" && used !== "none") found.add(used);
  }
  if (found.size === 0) return ["comfort", "eco", "frost", "boost"];
  return [...found].sort(comparePresets);
}

/** Collects all preset keys relevant for the house-wide settings table. */
export function collectHousePresets(house: House, source: AreasHass | undefined): string[] {
  const found = new Set<string>(STANDARD_PRESETS);
  addPresetKeys(found, Object.keys(house.presets ?? {}));
  for (const settings of Object.values(house.areas)) {
    addPresetKeys(found, Object.keys(settings?.heating?.presets ?? {}));
    addClimateModes(found, settings?.heating?.climate, source);
  }
  return [...found].sort(comparePresets);
}

/** Detects plain-word thermostat problems from a live Home Assistant climate entity state. */
export function detectClimateProblem(
  state: RawEntityState | undefined,
): { readonly problem: ThermostatProblem; readonly until: string | null } | null {
  if (!state) return null;
  if (state.state === "unavailable" || state.state === "unknown") {
    return { problem: "unavailable", until: null };
  }
  const attrs = state.attributes;
  const specific = isRecord(attrs["specific_states"]) ? attrs["specific_states"] : undefined;

  if (isWindowOpen(attrs, specific)) {
    return { problem: "window_open", until: null };
  }
  if (isAutoStopped(attrs, specific, state.state)) {
    return { problem: "stopped", until: null };
  }
  if (isCentralFrost(attrs, specific)) {
    return { problem: "central_mode", until: null };
  }
  const timedUntil = readTimedPresetUntil(attrs, specific);
  if (timedUntil !== undefined) {
    return { problem: "timed_preset", until: timedUntil };
  }
  return null;
}

function isWindowOpen(
  attrs: Readonly<Record<string, unknown>>,
  specific: Record<string, unknown> | undefined,
): boolean {
  const wm =
    (specific && isRecord(specific["window_manager"]) ? specific["window_manager"] : undefined) ??
    (isRecord(attrs["window_manager"]) ? attrs["window_manager"] : undefined);
  if (wm) {
    if (wm["window_state"] === "on" || wm["window_auto_state"] === "on") return true;
  }
  return attrs["window_state"] === "on" || attrs["window_auto_state"] === "on";
}

function isAutoStopped(
  attrs: Readonly<Record<string, unknown>>,
  specific: Record<string, unknown> | undefined,
  stateVal: string,
): boolean {
  const auto =
    (specific && isRecord(specific["auto_start_stop_manager"])
      ? specific["auto_start_stop_manager"]
      : undefined) ??
    (isRecord(attrs["auto_start_stop_manager"]) ? attrs["auto_start_stop_manager"] : undefined);
  if (auto?.["auto_start_stop_state"] === "on") return true;
  if (attrs["safety_state"] === "on" && stateVal === "off") return true;
  return false;
}

function isCentralFrost(
  attrs: Readonly<Record<string, unknown>>,
  specific: Record<string, unknown> | undefined,
): boolean {
  const mode = specific?.["central_mode"] ?? attrs["central_mode"];
  if (typeof mode === "string" && mode.toLowerCase().includes("frost")) return true;
  return false;
}

function readTimedPresetUntil(
  attrs: Readonly<Record<string, unknown>>,
  specific: Record<string, unknown> | undefined,
): string | null | undefined {
  const tm =
    (specific && isRecord(specific["timed_preset_manager"])
      ? specific["timed_preset_manager"]
      : undefined) ??
    (isRecord(attrs["timed_preset_manager"]) ? attrs["timed_preset_manager"] : undefined);
  if (tm?.["is_active"] !== true) return undefined;
  const end = tm["end_time"];
  return typeof end === "string" && end ? end : null;
}

/** Updates `house.by_hand` immutably. */
export function updateByHand(house: House, patch: Partial<ByHand>): House {
  const current = house.by_hand ?? { minutes: 120, end: "duration" as const };
  const minutes =
    patch.minutes !== undefined
      ? Math.max(5, Math.min(1440, Math.round(patch.minutes)))
      : current.minutes;
  return {
    ...house,
    by_hand: {
      minutes,
      end: patch.end ?? current.end,
    },
  };
}

/** Sets or clears a house-wide preset temperature. */
export function setHousePresetTemperature(
  house: House,
  preset: string,
  temperature: number | undefined,
): House {
  const next: Record<string, number> = {};
  for (const [k, v] of Object.entries(house.presets ?? {})) {
    if (v !== undefined && k !== preset) next[k] = v;
  }
  if (temperature !== undefined && Number.isFinite(temperature)) {
    next[preset] = Math.round(temperature * 10) / 10;
  }
  return { ...house, presets: next };
}

/** Sets or clears a per-area preset temperature deviation. */
export function setAreaPresetTemperature(
  house: House,
  areaId: string,
  preset: string,
  temperature: number | undefined,
): House {
  const area = house.areas[areaId] ?? {};
  const heating = area.heating ?? {};
  const nextPresets: Record<string, number> = {};
  for (const [k, v] of Object.entries(heating.presets ?? {})) {
    if (v !== undefined && k !== preset) nextPresets[k] = v;
  }
  if (temperature !== undefined && Number.isFinite(temperature)) {
    nextPresets[preset] = Math.round(temperature * 10) / 10;
  }
  const hasPresets = Object.keys(nextPresets).length > 0;
  const nextHeating = {
    ...(heating.climate !== undefined ? { climate: heating.climate } : {}),
    ...(hasPresets ? { presets: nextPresets } : {}),
  };
  return {
    ...house,
    areas: {
      ...house.areas,
      [areaId]: { ...area, heating: nextHeating },
    },
  };
}

/** Finds the next scheduled change minute on today's segments after `now`. */
export function findNextChangeTime(
  segments: readonly ScheduleSegment[] | undefined,
  now: Date,
): { readonly minute: number; readonly label: string } | null {
  if (!segments || segments.length === 0) return null;
  const currentMinute = now.getHours() * 60 + now.getMinutes();
  const currentIdx = segments.findIndex((s) => s.begin <= currentMinute && currentMinute < s.end);
  if (currentIdx < 0) return null;
  const current = segments[currentIdx];
  if (!current) return null;
  for (let i = currentIdx + 1; i < segments.length; i++) {
    const seg = segments[i];
    if (seg && seg.value !== current.value) {
      const h = Math.floor(seg.begin / 60);
      const m = seg.begin % 60;
      return {
        minute: seg.begin,
        label: `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`,
      };
    }
  }
  return null;
}
