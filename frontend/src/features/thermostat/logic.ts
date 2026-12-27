import type {
  ScheduleSegment,
  ThermostatDay,
  ThermostatHold,
  ThermostatPreset,
  ThermostatProblem,
  ThermostatSchedule,
} from "#shared/domain";
import { formatThermostatText, type ThermostatTexts } from "./texts";

export const DAY_MINUTES = 1440;
export const HOLD_STEP_MINUTES = 15;
export const OFF_COLOR = "#696e75";

export type HeatingValueKind = "preset" | "temperature" | "off";

export interface HoldSpan {
  readonly begin: number;
  readonly end: number;
  readonly endsOnDay: boolean;
  readonly startsBeforeDay: boolean;
}

export interface WeekRow {
  readonly label: string;
  readonly isToday: boolean;
  readonly date: string;
  readonly segments: readonly ScheduleSegment[];
}

export interface ThermostatStatus {
  readonly primary: string;
  readonly layerName: string | null;
  readonly secondary: string | null;
}

/** Calm, high-contrast color stops from cool blue (frost) through sage (eco) to warm coral (boost). */
const TEMP_STOPS: readonly (readonly [celsius: number, rgb: readonly [number, number, number]])[] =
  [
    [8, [70, 120, 156]], // #46789c calm steel blue
    [14, [63, 125, 110]], // #3f7d6e calm pine teal
    [17, [74, 133, 83]], // #4a8553 calm sage green
    [19.5, [168, 118, 44]], // #a8762c warm ochre
    [21, [186, 107, 40]], // #ba6b28 calm amber
    [22.5, [189, 82, 52]], // #bd5234 calm coral
    [25, [178, 62, 56]], // #b23e38 deep terracotta
  ];

const FALLBACK_PRESET_TEMPS: Readonly<Record<string, number>> = {
  frost: 7,
  away: 15,
  sleep: 17,
  eco: 17,
  activity: 19,
  comfort: 20.5,
  home: 20.5,
  boost: 22.5,
};

const KNOWN_PRESET_KEYS = new Set([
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

/** Classifies a heating schedule value as off, numeric temperature, or preset name. */
export function classifyHeatingValue(value: string): HeatingValueKind {
  const trimmed = value.trim();
  if (trimmed === "off") return "off";
  if (/^-?\d+(?:\.\d+)?$/.test(trimmed) && Number.isFinite(Number(trimmed))) {
    return "temperature";
  }
  return "preset";
}

/** Parses a user-entered temperature with either dot or comma decimal separator. */
export function parseTemperatureString(raw: string): number | null {
  const normalized = raw.trim().replace(",", ".");
  if (!/^-?\d+(?:\.\d+)?$/.test(normalized)) return null;
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

/** Formats a numeric temperature for storage as a schedule value (e.g. "21.5", "20"). */
export function formatTemperatureValue(temp: number): string {
  const rounded = Math.round(temp * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** Formats a temperature for display with degree sign and locale decimal separator. */
export function formatDegrees(temp: number, language: string): string {
  const rounded = Math.round(temp * 10) / 10;
  const raw = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  const localized = language.toLowerCase().startsWith("de") ? raw.replace(".", ",") : raw;
  return `${localized}°`;
}

/** Formats one or more temperatures cleanly as a single value ("20.5°") or range ("20–21°"). */
export function formatDegreeRange(temps: readonly number[], language: string): string {
  if (temps.length === 0) return "";
  let min = temps[0] as number;
  let max = min;
  for (const t of temps) {
    if (t < min) min = t;
    if (t > max) max = t;
  }
  const minR = Math.round(min * 10) / 10;
  const maxR = Math.round(max * 10) / 10;
  if (minR === maxR) return formatDegrees(minR, language);
  const fmt = (n: number): string => {
    const s = Number.isInteger(n) ? String(n) : n.toFixed(1);
    return language.toLowerCase().startsWith("de") ? s.replace(".", ",") : s;
  };
  return `${fmt(minR)}–${fmt(maxR)}°`;
}

export function heatingPresetLabel(preset: string, texts: ThermostatTexts): string {
  if (preset === "off") return texts.off;
  if (KNOWN_PRESET_KEYS.has(preset)) {
    const key = `preset_${preset}` as keyof ThermostatTexts;
    return texts[key];
  }
  return preset ? preset.charAt(0).toUpperCase() + preset.slice(1) : preset;
}

/** Formats a heating value for status/chips (preset with optional temperature, temperature, or Off). */
export function formatHeatingValue(
  value: string,
  temperature: number | null,
  texts: ThermostatTexts,
  language: string,
): string {
  const kind = classifyHeatingValue(value);
  if (kind === "off") return texts.off;
  if (kind === "temperature") return formatDegrees(Number(value), language);
  const label = heatingPresetLabel(value, texts);
  return temperature !== null ? `${label} ${formatDegrees(temperature, language)}` : label;
}

/** Formats a heating value concisely for a schedule bar ("Comfort", "21.5°", "Off"). */
export function formatBarHeatingValue(
  value: string,
  texts: ThermostatTexts,
  language: string,
): string {
  const kind = classifyHeatingValue(value);
  if (kind === "off") return texts.off;
  if (kind === "temperature") return formatDegrees(Number(value), language);
  return heatingPresetLabel(value, texts);
}

function toCelsius(temp: number, unit?: string): number {
  if (unit === "°F" || temp > 40) return ((temp - 32) * 5) / 9;
  return temp;
}

function rgbToHex(r: number, g: number, b: number): string {
  const hex = (n: number): string => Math.round(n).toString(16).padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

/** Maps a Celsius temperature onto the calm color scale. */
export function temperatureColor(celsius: number): string {
  const first = TEMP_STOPS[0];
  const last = TEMP_STOPS[TEMP_STOPS.length - 1];
  if (!first || !last) return OFF_COLOR;
  if (celsius <= first[0]) return rgbToHex(...first[1]);
  if (celsius >= last[0]) return rgbToHex(...last[1]);
  for (let i = 1; i < TEMP_STOPS.length; i++) {
    const prev = TEMP_STOPS[i - 1];
    const curr = TEMP_STOPS[i];
    if (!prev || !curr) continue;
    if (celsius <= curr[0]) {
      const t = (celsius - prev[0]) / (curr[0] - prev[0]);
      return rgbToHex(
        prev[1][0] + (curr[1][0] - prev[1][0]) * t,
        prev[1][1] + (curr[1][1] - prev[1][1]) * t,
        prev[1][2] + (curr[1][2] - prev[1][2]) * t,
      );
    }
  }
  return rgbToHex(...last[1]);
}

/** Returns the bar/dot color for any heating value, using temperature when known. */
export function heatingValueColor(
  value: string,
  temperature?: number | null,
  unit?: string,
): string {
  const kind = classifyHeatingValue(value);
  if (kind === "off") return OFF_COLOR;
  if (kind === "temperature") return temperatureColor(toCelsius(Number(value), unit));
  if (temperature !== null && temperature !== undefined && Number.isFinite(temperature)) {
    return temperatureColor(toCelsius(temperature, unit));
  }
  const fallback = FALLBACK_PRESET_TEMPS[value.toLowerCase()];
  return fallback !== undefined ? temperatureColor(fallback) : OFF_COLOR;
}

export function formatClockMinute(minute: number): string {
  const clamped = Math.max(0, Math.min(DAY_MINUTES, Math.round(minute)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function formatClockDate(date: Date): string {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

export function localIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function dayStart(isoDate: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 0, 0, 0, 0);
  return Number.isNaN(date.getTime()) ? null : date;
}

function isSameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/** Formats an ISO timestamp concisely relative to `now` ("21:30", "tomorrow 07:00", "Mon 07:00"). */
export function formatUntilTime(iso: string, texts: ThermostatTexts, now: Date): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  const time = formatClockDate(parsed);
  if (isSameLocalDay(parsed, now)) return time;
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  if (isSameLocalDay(parsed, tomorrow)) return `${texts.tomorrow} ${time}`;
  const weekday = (parsed.getDay() + 6) % 7;
  const dayLabel = texts[`day_${weekday}` as keyof ThermostatTexts];
  return `${dayLabel} ${time}`;
}

/** Translates a ThermostatProblem into calm plain words. */
export function formatProblemText(
  problem: ThermostatProblem | null,
  until: string | null,
  texts: ThermostatTexts,
  now: Date,
): string | null {
  if (!problem) return null;
  switch (problem) {
    case "window_open":
      return texts.problem_window_open;
    case "stopped":
      return texts.problem_stopped;
    case "central_mode":
      return texts.problem_central_mode;
    case "timed_preset":
      return until
        ? formatThermostatText(texts.problem_timed_preset_until, {
            time: formatUntilTime(until, texts, now),
          })
        : texts.problem_timed_preset;
    case "unavailable":
      return texts.problem_unavailable;
    case "different":
      return texts.problem_different;
  }
}

export function segmentTemperature(
  value: string,
  presets: readonly ThermostatPreset[],
): number | null {
  if (classifyHeatingValue(value) === "temperature") return Number(value);
  return presets.find((p) => p.value === value)?.temperature ?? null;
}

/** Computes the portion of a hold that falls on `dayIso` in minutes [0..1440]. */
export function holdSpanForDay(hold: ThermostatHold | null, dayIso: string): HoldSpan | null {
  if (!hold) return null;
  const startOfDay = dayStart(dayIso);
  if (!startOfDay) return null;
  const endOfDay = new Date(
    startOfDay.getFullYear(),
    startOfDay.getMonth(),
    startOfDay.getDate() + 1,
  );
  const since = new Date(hold.since);
  const until = new Date(hold.until);
  if (Number.isNaN(since.getTime()) || Number.isNaN(until.getTime())) return null;
  if (until.getTime() <= startOfDay.getTime() || since.getTime() >= endOfDay.getTime()) {
    return null;
  }
  const dayMs = endOfDay.getTime() - startOfDay.getTime();
  const clampedStart = Math.max(since.getTime(), startOfDay.getTime());
  const clampedEnd = Math.min(until.getTime(), endOfDay.getTime());
  const begin = Math.round(((clampedStart - startOfDay.getTime()) / dayMs) * DAY_MINUTES);
  const end = Math.round(((clampedEnd - startOfDay.getTime()) / dayMs) * DAY_MINUTES);
  if (end <= begin) return null;
  return {
    begin,
    end,
    endsOnDay: until.getTime() <= endOfDay.getTime(),
    startsBeforeDay: since.getTime() < startOfDay.getTime(),
  };
}

/** Looks up what scheduled segment applies at a future instant `at`. */
export function segmentAtTime(
  week: readonly ThermostatDay[],
  at: Date,
): ScheduleSegment | undefined {
  const iso = localIsoDate(at);
  const day = week.find((d) => d.date === iso);
  if (!day) return undefined;
  const minute = at.getHours() * 60 + at.getMinutes();
  return day.segments.find((s) => s.begin <= minute && minute < s.end) ?? day.segments[0];
}

/** Returns the "Until HH:MM (next change)" target if distinct from the current hold end. */
export function resolveNextChangeTarget(
  schedule: ThermostatSchedule,
  texts: ThermostatTexts,
  now: Date,
): { readonly iso: string; readonly label: string; readonly short: string } | null {
  const iso = schedule.next?.until;
  if (!iso) return null;
  const nextDate = new Date(iso);
  if (Number.isNaN(nextDate.getTime()) || nextDate.getTime() <= now.getTime()) return null;
  if (schedule.hold) {
    const holdEnd = new Date(schedule.hold.until);
    if (
      !Number.isNaN(holdEnd.getTime()) &&
      Math.floor(holdEnd.getTime() / 60_000) === Math.floor(nextDate.getTime() / 60_000)
    ) {
      return null;
    }
  }
  const time = formatUntilTime(iso, texts, now);
  return {
    iso,
    label: formatThermostatText(texts.until_next_change, { time }),
    short: formatThermostatText(texts.until_time, { time }),
  };
}

/** Builds the primary calm status line and optional layer/secondary info for `<rp-thermostat-schedule>`. */
export function resolveStatus(
  schedule: ThermostatSchedule,
  texts: ThermostatTexts,
  language: string,
  now: Date,
): ThermostatStatus {
  if (schedule.is_paused || schedule.now.reason === "paused") {
    return resolvePausedStatus(schedule, texts, language);
  }
  if (schedule.hold || schedule.now.reason === "by_hand") {
    return resolveHoldStatus(schedule, texts, language, now);
  }
  return resolveScheduledStatus(schedule, texts, language, now);
}

function resolvePausedStatus(
  schedule: ThermostatSchedule,
  texts: ThermostatTexts,
  language: string,
): ThermostatStatus {
  const planned =
    schedule.planned.value !== null
      ? formatHeatingValue(schedule.planned.value, schedule.planned.temperature, texts, language)
      : null;
  return {
    primary: texts.paused,
    layerName: null,
    secondary: planned ? formatThermostatText(texts.paused_planned, { value: planned }) : null,
  };
}

function resolveHoldStatus(
  schedule: ThermostatSchedule,
  texts: ThermostatTexts,
  language: string,
  now: Date,
): ThermostatStatus {
  const rawVal = schedule.hold?.value ?? schedule.now.value ?? "";
  const temp = schedule.now.temperature ?? segmentTemperature(rawVal, schedule.presets);
  const valueText = formatHeatingValue(rawVal, temp, texts, language);
  const untilIso = schedule.hold?.until ?? schedule.now.until;
  if (!untilIso) {
    return {
      primary: formatThermostatText(texts.by_hand_only, { value: valueText }),
      layerName: null,
      secondary: null,
    };
  }
  const time = formatUntilTime(untilIso, texts, now);
  const endDate = new Date(untilIso);
  const segAfter = Number.isNaN(endDate.getTime())
    ? undefined
    : segmentAtTime(schedule.week, endDate);
  const nextVal = segAfter?.value ?? schedule.next?.value ?? schedule.planned.value;
  const nextText = nextVal ? formatBarHeatingValue(nextVal, texts, language) : null;
  const primary = nextText
    ? formatThermostatText(texts.by_hand_until_then, { value: valueText, time, next: nextText })
    : formatThermostatText(texts.by_hand_until, { value: valueText, time });
  return { primary, layerName: null, secondary: null };
}

function resolveScheduledStatus(
  schedule: ThermostatSchedule,
  texts: ThermostatTexts,
  language: string,
  now: Date,
): ThermostatStatus {
  const layerName = resolveActiveLayerName(schedule);
  const currentVal = schedule.now.value ?? schedule.planned.value;
  if (!currentVal) {
    return { primary: texts.schedule, layerName, secondary: null };
  }
  const currentTemp = schedule.now.temperature ?? segmentTemperature(currentVal, schedule.presets);
  const currentText = formatHeatingValue(currentVal, currentTemp, texts, language);
  const untilIso = schedule.next?.until ?? schedule.now.until;
  if (!untilIso) {
    return { primary: currentText, layerName, secondary: null };
  }
  const time = formatUntilTime(untilIso, texts, now);
  const nextText = schedule.next?.value
    ? formatBarHeatingValue(schedule.next.value, texts, language)
    : null;
  const primary = nextText
    ? formatThermostatText(texts.until_then, { value: currentText, time, next: nextText })
    : formatThermostatText(texts.until_only, { value: currentText, time });
  return { primary, layerName, secondary: null };
}

function resolveActiveLayerName(schedule: ThermostatSchedule): string | null {
  const id = schedule.now.layer;
  if (!id) return null;
  const layer = schedule.layers.find((l) => l.id === id);
  if (!layer || layer.condition === null) return null;
  return layer.name;
}

/** Turns a dragged minute on `dayIso` into an ISO timestamp clamped at least one step ahead of `now`. */
export function minuteOnDayToIso(dayIso: string, minute: number, now: Date): string | null {
  const base = dayStart(dayIso);
  if (!base) return null;
  const clamped = Math.max(0, Math.min(DAY_MINUTES, Math.round(minute)));
  const target = new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate(),
    Math.floor(clamped / 60),
    clamped % 60,
    0,
    0,
  );
  const minTime = now.getTime() + HOLD_STEP_MINUTES * 60_000;
  if (target.getTime() < minTime) {
    return new Date(minTime).toISOString();
  }
  return target.toISOString();
}

/** Builds clean rows for the folded week view (today first, consecutive identical days grouped). */
export function buildWeekRows(week: readonly ThermostatDay[], texts: ThermostatTexts): WeekRow[] {
  const rows: WeekRow[] = [];
  for (let i = 0; i < week.length; i++) {
    const day = week[i];
    if (!day) continue;
    const dateObj = dayStart(day.date);
    const weekday = dateObj ? (dateObj.getDay() + 6) % 7 : i % 7;
    const label = i === 0 ? texts.today : texts[`day_${weekday}` as keyof ThermostatTexts];
    rows.push({
      label,
      isToday: i === 0,
      date: day.date,
      segments: day.segments,
    });
  }
  return rows;
}

/** Clamps and snaps a temperature to thermostat limits and step. */
export function clampStepTemperature(
  value: number,
  minimum: number,
  maximum: number,
  step: number,
): number {
  const safeStep = step > 0 ? step : 0.5;
  const clamped = Math.max(minimum, Math.min(maximum, value));
  const snapped = Math.round(clamped / safeStep) * safeStep;
  return Math.round(Math.max(minimum, Math.min(maximum, snapped)) * 10) / 10;
}
