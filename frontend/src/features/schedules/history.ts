import type { TemperatureHistoryRaw } from "#shared/areas-kit";

export const HISTORY_MAX_DAYS = 7;
const DAY_MINUTES = 1440;
const DAY_MS = 86_400_000;

export interface TemperaturePoint {
  readonly minute: number;
  readonly value: number;
}

export interface DayTemperatureTrace {
  readonly points: readonly TemperaturePoint[];
  readonly min: number;
  readonly max: number;
}

interface RawPoint {
  readonly t: number;
  readonly value: number | null;
}

/** Builds a bounded `[startIso, endIso]` window of at most 7 days ending at `now`. */
export function buildHistoryWindow(
  now: Date = new Date(),
  days: number = HISTORY_MAX_DAYS,
): { readonly startIso: string; readonly endIso: string } {
  const clampedDays = Math.max(1, Math.min(HISTORY_MAX_DAYS, Math.round(days)));
  const start = new Date(now.getTime() - clampedDays * DAY_MS);
  return { startIso: start.toISOString(), endIso: now.toISOString() };
}

function parseTempValue(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string" && raw.trim() !== "") {
    const num = Number(raw);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

function readCurrentTemperature(state: string, attrs: unknown): number | null {
  if (state === "unavailable" || state === "unknown") return null;
  if (typeof attrs !== "object" || attrs === null) return null;
  return parseTempValue((attrs as Record<string, unknown>)["current_temperature"]);
}

function extractCompressedPoint(item: Record<string, unknown>): RawPoint | null {
  const seconds = typeof item["lu"] === "number" ? item["lu"] : item["lc"];
  if (typeof seconds !== "number" || !Number.isFinite(seconds)) return null;
  const state = typeof item["s"] === "string" ? item["s"] : "";
  return { t: seconds * 1000, value: readCurrentTemperature(state, item["a"]) };
}

function extractFullPoint(item: Record<string, unknown>): RawPoint | null {
  const timeRaw = item["last_updated"] ?? item["last_changed"];
  const ms = typeof timeRaw === "string" ? Date.parse(timeRaw) : Number.NaN;
  if (!Number.isFinite(ms)) return null;
  const state = typeof item["state"] === "string" ? item["state"] : "";
  return { t: ms, value: readCurrentTemperature(state, item["attributes"]) };
}

function extractRawPoint(entry: unknown): RawPoint | null {
  if (typeof entry !== "object" || entry === null) return null;
  const item = entry as Record<string, unknown>;
  if ("lu" in item || "lc" in item || "s" in item) return extractCompressedPoint(item);
  return extractFullPoint(item);
}

function appendTracePoint(out: TemperaturePoint[], minute: number, value: number): void {
  const prev = out[out.length - 1];
  if (prev && prev.minute === minute) {
    out[out.length - 1] = { minute, value };
  } else if (!prev || prev.value !== value) {
    out.push({ minute, value });
  }
}

function traceBounds(points: readonly TemperaturePoint[]): {
  readonly min: number;
  readonly max: number;
} {
  let min = points[0]?.value ?? 0;
  let max = min;
  for (const p of points) {
    if (p.value < min) min = p.value;
    if (p.value > max) max = p.value;
  }
  return { min, max };
}

function buildDayTrace(
  points: readonly RawPoint[],
  dayStartMs: number,
  dayEndMs: number,
  endMinute: number,
): DayTemperatureTrace | null {
  const out: TemperaturePoint[] = [];
  const before = points.filter((p) => p.t <= dayStartMs).pop();
  if (before && before.value !== null) out.push({ minute: 0, value: before.value });

  for (const p of points) {
    if (p.t <= dayStartMs || p.t > dayEndMs || p.value === null) continue;
    const date = new Date(p.t);
    const minute = Math.max(0, Math.min(endMinute, date.getHours() * 60 + date.getMinutes()));
    appendTracePoint(out, minute, p.value);
  }
  const last = out[out.length - 1];
  if (!last) return null;
  if (last.minute < endMinute) out.push({ minute: endMinute, value: last.value });
  return { points: out, ...traceBounds(out) };
}

/**
 * Converts Home Assistant `history/history_during_period` output into per-entity,
 * per-weekday (0=Mon..6=Sun) temperature traces for the last 7 days.
 */
export function parseTemperatureHistory(
  raw: TemperatureHistoryRaw,
  now: Date = new Date(),
): Map<string, readonly (DayTemperatureTrace | null)[]> {
  const result = new Map<string, readonly (DayTemperatureTrace | null)[]>();
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const todayWeekday = (now.getDay() + 6) % 7;
  const nowMinute = now.getHours() * 60 + now.getMinutes();

  for (const [entityId, entries] of Object.entries(raw)) {
    if (!Array.isArray(entries)) continue;
    const points = entries
      .map(extractRawPoint)
      .filter((p): p is RawPoint => p !== null)
      .sort((a, b) => a.t - b.t);

    const byWeekday: (DayTemperatureTrace | null)[] = [];
    for (let weekday = 0; weekday < 7; weekday++) {
      const daysAgo = (todayWeekday - weekday + 7) % 7;
      const start = new Date(
        midnight.getFullYear(),
        midnight.getMonth(),
        midnight.getDate() - daysAgo,
      );
      const nextDay = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
      const isToday = daysAgo === 0;
      const stopMs = isToday ? now.getTime() : nextDay.getTime();
      const endMin = isToday ? nowMinute : DAY_MINUTES;
      byWeekday.push(buildDayTrace(points, start.getTime(), stopMs, endMin));
    }
    result.set(entityId, byWeekday);
  }
  return result;
}

/** Picks the most recent day with history readings among `days` (preferring today or latest past day). */
export function traceForDayGroup(
  byWeekday: readonly (DayTemperatureTrace | null)[] | undefined,
  days: readonly number[],
  todayWeekday: number,
): DayTemperatureTrace | null {
  if (!byWeekday || days.length === 0) return null;
  const ordered = [...days].sort(
    (a, b) => ((todayWeekday - a + 7) % 7) - ((todayWeekday - b + 7) % 7),
  );
  for (const d of ordered) {
    const trace = byWeekday[d];
    if (trace && trace.points.length > 0) return trace;
  }
  return null;
}

/** Builds a clean SVG polyline path (`M ... L ...`) for a measured temperature trace. */
export function traceToSvgPath(
  trace: DayTemperatureTrace,
  width = DAY_MINUTES,
  height = 18,
  padY = 2.5,
): string {
  if (trace.points.length === 0) return "";
  const span = Math.max(1, trace.max - trace.min);
  const usable = Math.max(2, height - padY * 2);
  const yOf = (temp: number): string => {
    const ratio = trace.max === trace.min ? 0.5 : (temp - trace.min) / span;
    return (height - padY - ratio * usable).toFixed(1);
  };
  const xOf = (minute: number): string => ((minute / DAY_MINUTES) * width).toFixed(1);
  return trace.points
    .map((p, idx) => `${idx === 0 ? "M" : "L"}${xOf(p.minute)} ${yOf(p.value)}`)
    .join(" ");
}
