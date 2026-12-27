import type {
  AreaGroup,
  AreaInfo,
  House,
  Moment,
  ScheduleCondition,
  ScheduleDays,
  ScheduleKind,
  ScheduleLayer,
  SchedulePart,
  ScheduleRow,
  SunEvent,
} from "#domain";
import { type AreasHass, entityFriendlyName } from "./hass";
import { type AreasTexts, formatText } from "./texts";

export const DAY_MINUTES = 1440;
export const STEP_MINUTES = 5;
export const MIN_PART_MINUTES = 5;

const APPROX_SUN: Readonly<Record<SunEvent, number>> = {
  sunrise: 7 * 60,
  sunset: 18 * 60,
};

export const LAYER_COLORS: readonly string[] = [
  "#b07fd0",
  "#6fb6dc",
  "#7fc49a",
  "#e69a2e",
  "#e07878",
  "#7c8ce0",
  "#c49a6c",
];

const PRESET_COLORS: Readonly<Record<string, string>> = {
  comfort: "#b9701f",
  eco: "#4c9f50",
  frost: "#3f8fd2",
  boost: "#e0533d",
  home: "#c97a16",
  sleep: "#6a6fc9",
  activity: "#4c9f50",
  away: "#6f7378",
  none: "#6f7378",
};

const KNOWN_PRESETS = new Set(Object.keys(PRESET_COLORS));
const ALL_WEEKDAYS: readonly number[] = [0, 1, 2, 3, 4, 5, 6];

export interface TimelineSpan {
  readonly kind: "part" | "gap";
  readonly partIndex: number | null;
  readonly begin: number;
  readonly end: number;
  readonly part?: SchedulePart;
}

export interface BarHandle {
  readonly spanIndex: number;
  readonly minute: number;
  readonly min: number;
  readonly max: number;
  readonly leftPartIndex: number | null;
  readonly rightPartIndex: number | null;
}

export interface GhostSegment {
  readonly begin: number;
  readonly end: number;
  readonly value: string;
}

export interface ScheduleTarget {
  readonly id: string;
  readonly name: string;
  readonly isGroup: boolean;
}

let scheduleIdCounter = 1;
const makeScheduleId = (): string => `layer_${Date.now().toString(36)}_${scheduleIdCounter++}`;

export function snapMinute(minute: number, step = STEP_MINUTES): number {
  const clamped = Math.max(0, Math.min(DAY_MINUTES, minute));
  return Math.round(clamped / step) * step;
}

export function formatMinute(minute: number): string {
  const clamped = Math.max(0, Math.min(DAY_MINUTES, Math.round(minute)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function parseMinute(text: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h === 24 && m === 0) return DAY_MINUTES;
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

/** Returns the display/fallback minute stored on a Moment. */
export function resolveMomentMinute(moment: Moment): number {
  return Math.max(0, Math.min(DAY_MINUTES, Math.round(moment.at)));
}

/** Estimates a fallback `at` minute for a sun-based Moment using its offset and bounds. */
export function estimateSunMinute(moment: Moment): number {
  if (!moment.sun) return resolveMomentMinute(moment);
  let minute = APPROX_SUN[moment.sun] + (moment.offset ?? 0);
  if (moment.not_after !== undefined) minute = Math.min(minute, moment.not_after);
  if (moment.not_before !== undefined) minute = Math.max(minute, moment.not_before);
  return Math.max(0, Math.min(DAY_MINUTES, Math.round(minute)));
}

export function normalizeMoment(moment: Moment): Moment {
  if (!moment.sun) {
    return { at: resolveMomentMinute(moment) };
  }
  const at = estimateSunMinute(moment);
  return {
    at,
    sun: moment.sun,
    ...(moment.offset !== undefined && moment.offset !== 0
      ? { offset: Math.round(moment.offset) }
      : {}),
    ...(moment.not_before !== undefined ? { not_before: Math.round(moment.not_before) } : {}),
    ...(moment.not_after !== undefined ? { not_after: Math.round(moment.not_after) } : {}),
  };
}

export function presetLabel(preset: string, texts: AreasTexts): string {
  const key = `preset_${preset}` as keyof AreasTexts;
  if (KNOWN_PRESETS.has(preset) && key in texts) return texts[key];
  return preset ? preset.charAt(0).toUpperCase() + preset.slice(1) : preset;
}

export function presetColor(preset: string): string {
  return PRESET_COLORS[preset] ?? "#6f7378";
}

export function shutterColor(value: string): string {
  const pos = Number(value);
  if (Number.isNaN(pos)) return "#5d6670";
  if (pos >= 95) return "#5d6670";
  if (pos <= 5) return "#2f7fae";
  return "#417491";
}

export function valueColor(kind: ScheduleKind, value: string): string {
  if (kind === "heating") return presetColor(value);
  if (kind === "shutters") return shutterColor(value);
  return value === "on" ? "#0086ad" : "#5f5f5f";
}

export function valueLabel(kind: ScheduleKind, value: string, texts: AreasTexts): string {
  if (kind === "heating") return presetLabel(value, texts);
  if (kind === "shutters") {
    const pos = Number(value);
    if (pos === 100) return texts.sched_shutter_open;
    if (pos === 0) return texts.sched_shutter_closed;
    if (!Number.isNaN(pos)) return formatText(texts.sched_shutter_pos, { n: Math.round(pos) });
    return value;
  }
  if (value === "on") return texts.sched_in_use_on;
  if (value === "off") return texts.sched_in_use_off;
  return value;
}

const PREFERRED_PRESET_ORDER = [
  "comfort",
  "eco",
  "frost",
  "boost",
  "home",
  "away",
  "sleep",
  "activity",
  "none",
];

function addClimatePresets(
  found: Set<string>,
  climateId: string | undefined,
  source: AreasHass | undefined,
): void {
  if (!climateId) return;
  const raw = source?.states[climateId]?.attributes["preset_modes"];
  if (!Array.isArray(raw)) return;
  for (const item of raw) {
    if (typeof item === "string" && item) found.add(item);
  }
}

function comparePresets(a: string, b: string): number {
  const ia = PREFERRED_PRESET_ORDER.indexOf(a);
  const ib = PREFERRED_PRESET_ORDER.indexOf(b);
  if (ia !== -1 && ib !== -1) return ia - ib;
  if (ia !== -1) return -1;
  if (ib !== -1) return 1;
  return a.localeCompare(b);
}

/** Collects the union of thermostat presets for a row target, plus any presets already used. */
export function collectTargetPresets(
  house: House,
  target: string | null,
  source: AreasHass | undefined,
  extraUsed: readonly string[] = [],
): string[] {
  const found = new Set<string>();
  for (const areaId of targetAreaIds(house, target)) {
    addClimatePresets(found, house.areas[areaId]?.heating?.climate, source);
  }
  for (const used of extraUsed) {
    if (used) found.add(used);
  }
  if (found.size === 0) return ["comfort", "eco", "frost", "boost"];
  return [...found].sort(comparePresets);
}

function targetAreaIds(house: House, target: string | null): string[] {
  if (target === null) return Object.keys(house.areas);
  const group = house.groups.find((g) => g.id === target);
  if (group) return [...group.areas];
  return [target];
}

function matchingAreaIdsForKind(
  house: House,
  areas: readonly AreaInfo[],
  kind: ScheduleKind,
): Set<string> {
  const ids = new Set<string>();
  if (kind === "heating") {
    for (const [id, settings] of Object.entries(house.areas)) {
      if (settings?.heating?.climate) ids.add(id);
    }
  } else if (kind === "shutters") {
    for (const opening of house.openings) {
      if (opening.shutter) ids.add(opening.area);
    }
  } else {
    for (const area of areas) ids.add(area.id);
  }
  return ids;
}

/** Lists candidate areas and groups for a schedule kind, including any already referenced in rows. */
export function scheduleTargetsForKind(
  house: House,
  areas: readonly AreaInfo[],
  kind: ScheduleKind,
): ScheduleTarget[] {
  const areaMatches = matchingAreaIdsForKind(house, areas, kind);
  const useAll = areaMatches.size === 0;
  const result: ScheduleTarget[] = [];
  const seen = new Set<string>();

  for (const area of areas) {
    if (!useAll && !areaMatches.has(area.id)) continue;
    seen.add(area.id);
    result.push({ id: area.id, name: area.name, isGroup: false });
  }
  for (const group of house.groups) {
    const relevant =
      kind === "in_use" || useAll || group.areas.some((member) => areaMatches.has(member));
    if (relevant && !seen.has(group.id)) {
      seen.add(group.id);
      result.push({ id: group.id, name: group.name, isGroup: true });
    }
  }
  return result;
}

export function targetDisplayName(
  target: string | null,
  areas: readonly AreaInfo[],
  groups: readonly AreaGroup[],
  texts: AreasTexts,
): string {
  if (target === null) return texts.all_areas;
  return (
    groups.find((g) => g.id === target)?.name ?? areas.find((a) => a.id === target)?.name ?? target
  );
}

/** Formats a set of weekday numbers (0=Mon .. 6=Sun) concisely, e.g. "Mon–Fri" or "Sat, Sun". */
export function formatDayGroup(days: readonly number[], texts: AreasTexts): string {
  const sorted = [...new Set(days)].filter((d) => d >= 0 && d <= 6).sort((a, b) => a - b);
  if (sorted.length === 0) return "";
  if (sorted.length === 7) return texts.days_every;
  const label = (d: number): string => texts[`day_${d}` as keyof AreasTexts];
  const runs: [number, number][] = [];
  for (const d of sorted) {
    const last = runs[runs.length - 1];
    if (last && last[1] + 1 === d) {
      last[1] = d;
    } else {
      runs.push([d, d]);
    }
  }
  return runs
    .map(([a, b]) => {
      if (a === b) return label(a);
      if (b === a + 1) return `${label(a)}, ${label(b)}`;
      return `${label(a)}–${label(b)}`;
    })
    .join(", ");
}

function partsSignature(parts: readonly SchedulePart[]): string {
  return JSON.stringify(parts);
}

/** Merges day entries in a week whose parts are identical and sorts groups by first weekday. */
export function joinEqualDays(week: readonly ScheduleDays[]): ScheduleDays[] {
  const groups = new Map<string, { days: number[]; parts: readonly SchedulePart[] }>();
  for (const entry of week) {
    if (entry.days.length === 0) continue;
    const sig = partsSignature(entry.parts);
    const existing = groups.get(sig);
    if (existing) {
      for (const d of entry.days) {
        if (!existing.days.includes(d)) existing.days.push(d);
      }
    } else {
      groups.set(sig, { days: [...new Set(entry.days)], parts: entry.parts });
    }
  }
  return [...groups.values()]
    .map((g) => ({
      days: g.days.sort((a, b) => a - b),
      parts: g.parts,
    }))
    .sort((a, b) => (a.days[0] ?? 0) - (b.days[0] ?? 0));
}

/** Splits a single weekday out of its group into its own ScheduleDays entry (keeping its parts). */
export function splitDayFromGroup(week: readonly ScheduleDays[], day: number): ScheduleDays[] {
  const next: ScheduleDays[] = [];
  for (const entry of week) {
    if (!entry.days.includes(day) || entry.days.length <= 1) {
      next.push(entry);
      continue;
    }
    next.push({
      days: entry.days.filter((d) => d !== day),
      parts: entry.parts,
    });
    next.push({
      days: [day],
      parts: entry.parts.map((p) => ({ begin: { ...p.begin }, end: { ...p.end }, value: p.value })),
    });
  }
  return next.sort((a, b) => (a.days[0] ?? 0) - (b.days[0] ?? 0));
}

/** Toggles a weekday in the group containing `activeDay`: splits it out if present, joins it if not. */
export function toggleDayInGroup(
  week: readonly ScheduleDays[],
  activeDay: number,
  targetDay: number,
): { readonly week: ScheduleDays[]; readonly nextActiveDay: number } {
  const current = week.find((entry) => entry.days.includes(activeDay));
  if (!current) return { week: [...week], nextActiveDay: activeDay };

  if (current.days.includes(targetDay)) {
    if (current.days.length <= 1) return { week: [...week], nextActiveDay: activeDay };
    const split = splitDayFromGroup(week, targetDay);
    return { week: split, nextActiveDay: targetDay };
  }

  const next: ScheduleDays[] = [];
  for (const entry of week) {
    if (entry === current) {
      next.push({
        days: [...entry.days, targetDay].sort((a, b) => a - b),
        parts: entry.parts,
      });
    } else {
      const remaining = entry.days.filter((d) => d !== targetDay);
      if (remaining.length > 0) next.push({ days: remaining, parts: entry.parts });
    }
  }
  return {
    week: next.sort((a, b) => (a.days[0] ?? 0) - (b.days[0] ?? 0)),
    nextActiveDay: activeDay,
  };
}

/** Computes the coarsest day-of-week groups that keep every displayed row uniform within each group. */
export function partitionDaysForRows(rows: readonly ScheduleRow[]): number[][] {
  if (rows.length === 0) return [[...ALL_WEEKDAYS]];
  const sigOfDay = (day: number): string =>
    rows
      .map((row) => {
        const idx = row.week.findIndex((entry) => entry.days.includes(day));
        return String(idx);
      })
      .join("|");

  const bySig = new Map<string, number[]>();
  for (const day of ALL_WEEKDAYS) {
    const sig = sigOfDay(day);
    const list = bySig.get(sig);
    if (list) list.push(day);
    else bySig.set(sig, [day]);
  }
  return [...bySig.values()].sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0));
}

/** Updates parts for the shown `days`, splitting any broader day group first. */
export function setPartsForDays(
  week: readonly ScheduleDays[],
  days: readonly number[],
  parts: readonly SchedulePart[],
  mergeEqual: boolean,
): ScheduleDays[] {
  const shown = new Set(days);
  const next: ScheduleDays[] = [];
  for (const entry of week) {
    const inside = entry.days.filter((d) => shown.has(d));
    const outside = entry.days.filter((d) => !shown.has(d));
    if (inside.length === 0) {
      next.push(entry);
    } else if (outside.length === 0) {
      next.push({ ...entry, parts });
    } else {
      next.push({ days: outside, parts: entry.parts });
      next.push({ days: inside, parts });
    }
  }
  const sorted = next.sort((a, b) => (a.days[0] ?? 0) - (b.days[0] ?? 0));
  return mergeEqual ? joinEqualDays(sorted) : sorted;
}

export function partsForDay(row: ScheduleRow, day: number): readonly SchedulePart[] {
  return row.week.find((entry) => entry.days.includes(day))?.parts ?? [];
}

/** Two moments are equal only when all of their fields match. */
export function sameMoment(a: Moment, b: Moment): boolean {
  return (
    resolveMomentMinute(a) === resolveMomentMinute(b) &&
    a.sun === b.sun &&
    (a.offset ?? 0) === (b.offset ?? 0) &&
    a.not_before === b.not_before &&
    a.not_after === b.not_after
  );
}

function putSpanOnTop(active: readonly TimelineSpan[], top: TimelineSpan): TimelineSpan[] {
  const next: TimelineSpan[] = [top];
  for (const seg of active) {
    if (seg.begin < top.begin) next.push({ ...seg, end: Math.min(seg.end, top.begin) });
    if (seg.end > top.end) next.push({ ...seg, begin: Math.max(seg.begin, top.end) });
  }
  return next.sort((a, b) => a.begin - b.begin);
}

/** Converts a day's parts into contiguous 0..1440 spans (later parts win, gaps fill the rest). */
export function partsToSpans(parts: readonly SchedulePart[]): TimelineSpan[] {
  let active: TimelineSpan[] = [];
  for (let partIndex = 0; partIndex < parts.length; partIndex++) {
    const part = parts[partIndex];
    if (!part) continue;
    const begin = resolveMomentMinute(part.begin);
    const end = resolveMomentMinute(part.end);
    if (end <= begin) continue;
    active = putSpanOnTop(active, { kind: "part", partIndex, begin, end, part });
  }

  const spans: TimelineSpan[] = [];
  let cursor = 0;
  for (const seg of active) {
    if (seg.begin > cursor) {
      spans.push({ kind: "gap", partIndex: null, begin: cursor, end: seg.begin });
    }
    spans.push(seg);
    cursor = seg.end;
  }
  if (cursor < DAY_MINUTES) {
    spans.push({ kind: "gap", partIndex: null, begin: cursor, end: DAY_MINUTES });
  }
  return spans;
}

/** Lists draggable boundary handles between adjacent spans strictly inside (0, 1440). */
export function barHandles(spans: readonly TimelineSpan[]): BarHandle[] {
  const handles: BarHandle[] = [];
  for (let i = 1; i < spans.length; i++) {
    const left = spans[i - 1];
    const right = spans[i];
    if (!left || !right) continue;
    handles.push({
      spanIndex: i,
      minute: right.begin,
      min: left.begin + MIN_PART_MINUTES,
      max: right.end - MIN_PART_MINUTES,
      leftPartIndex: left.partIndex,
      rightPartIndex: right.partIndex,
    });
  }
  return handles;
}

/** Moves a boundary handle in 5-minute steps; moves both adjacent parts when between two parts. */
export function moveHandle(
  parts: readonly SchedulePart[],
  handle: BarHandle,
  rawMinute: number,
): SchedulePart[] {
  const minute = Math.max(handle.min, Math.min(handle.max, snapMinute(rawMinute)));
  return parts.map((part, index) => {
    if (index === handle.leftPartIndex) {
      return { ...part, end: { at: minute } };
    }
    if (index === handle.rightPartIndex) {
      return { ...part, begin: { at: minute } };
    }
    return part;
  });
}

/** Something that follows the sun goes on doing so, only earlier or later. */
function shiftMoment(moment: Moment, delta: number): Moment {
  const shifted = (minute: number): number => Math.max(0, Math.min(DAY_MINUTES, minute + delta));
  const { sun, offset = 0, not_before, not_after } = moment;
  if (!sun) return { at: shifted(moment.at) };
  return {
    at: shifted(moment.at),
    sun,
    offset: offset + delta,
    ...(not_before !== undefined && { not_before: shifted(not_before) }),
    ...(not_after !== undefined && { not_after: shifted(not_after) }),
  };
}

/**
 * How far a whole part can move, in minutes. Neighbors that touch it get shorter or longer.
 * Nothing for a part between the edge of the day and a neighbor, which has only one handle.
 */
export function moveRange(
  parts: readonly SchedulePart[],
  partIndex: number,
): { readonly min: number; readonly max: number } | undefined {
  const spans = partsToSpans(parts);
  const index = spans.findIndex((span) => span.partIndex === partIndex);
  const span = spans[index];
  if (!span?.part) return undefined;
  const [left, right] = [spans[index - 1], spans[index + 1]];
  if ((!left && right?.kind !== "gap") || (!right && left?.kind !== "gap")) return undefined;
  const leftShares = !left?.part || sameMoment(left.part.end, span.part.begin);
  const rightShares = !right?.part || sameMoment(right.part.begin, span.part.end);
  const room = (neighbor: TimelineSpan | undefined, shares: boolean): number => {
    if (!neighbor) return 0;
    if (neighbor.kind === "part" && !shares) return 0;
    return neighbor.end - neighbor.begin - (neighbor.kind === "part" ? MIN_PART_MINUTES : 0);
  };
  return { min: 0 - room(left, leftShares), max: room(right, rightShares) };
}

/** Moves a whole part, in steps of 5 minutes, as far as its neighbors allow. */
export function movePart(
  parts: readonly SchedulePart[],
  partIndex: number,
  rawDelta: number,
): SchedulePart[] {
  const target = parts[partIndex];
  const range = moveRange(parts, partIndex);
  if (!target || !range) return [...parts];
  const stepped = Math.round(rawDelta / STEP_MINUTES) * STEP_MINUTES;
  const delta = Math.max(range.min, Math.min(range.max, stepped));
  if (delta === 0) return [...parts];
  const begin = shiftMoment(target.begin, delta);
  const end = shiftMoment(target.end, delta);
  return parts.map((part) => {
    if (part === target) return { ...part, begin, end };
    if (sameMoment(part.end, target.begin)) return { ...part, end: begin };
    if (sameMoment(part.begin, target.end)) return { ...part, begin: end };
    return part;
  });
}

/** Sets a value over [begin, end], or clears that range (value=null) for "As below". */
export function setRangeValue(
  parts: readonly SchedulePart[],
  begin: number,
  end: number,
  value: string | null,
): SchedulePart[] {
  const exact = parts.find(
    (p) => resolveMomentMinute(p.begin) === begin && resolveMomentMinute(p.end) === end,
  );
  const kept: SchedulePart[] = [];
  for (const part of parts) {
    const pBegin = resolveMomentMinute(part.begin);
    const pEnd = resolveMomentMinute(part.end);
    if (pEnd <= begin || pBegin >= end) {
      kept.push(part);
      continue;
    }
    if (pBegin < begin) {
      kept.push({ ...part, end: { at: begin } });
    }
    if (pEnd > end) {
      kept.push({ ...part, begin: { at: end } });
    }
  }
  if (value !== null) {
    kept.push({
      begin: exact ? exact.begin : { at: begin },
      end: exact ? exact.end : { at: end },
      value,
    });
  }
  return coalesceParts(kept);
}

/** Splits a span [begin, end] cleanly, introducing `alternateValue` for the new sub-range. */
export function splitSpan(
  parts: readonly SchedulePart[],
  begin: number,
  end: number,
  isPart: boolean,
  alternateValue: string,
): { readonly parts: SchedulePart[]; readonly focusMinute: number } {
  const length = end - begin;
  if (length < MIN_PART_MINUTES * 2) return { parts: [...parts], focusMinute: begin };
  if (!isPart) {
    const third = snapMinute(length / 3);
    const a = Math.max(begin, Math.min(end - MIN_PART_MINUTES, begin + third));
    const b = Math.min(end, Math.max(a + MIN_PART_MINUTES, a + Math.max(third, 60)));
    return {
      parts: setRangeValue(parts, a, b, alternateValue),
      focusMinute: a,
    };
  }
  const mid = Math.max(
    begin + MIN_PART_MINUTES,
    Math.min(end - MIN_PART_MINUTES, snapMinute((begin + end) / 2)),
  );
  const next: SchedulePart[] = [];
  for (const part of parts) {
    const pBegin = resolveMomentMinute(part.begin);
    const pEnd = resolveMomentMinute(part.end);
    if (pBegin === begin && pEnd === end) {
      next.push({ begin: part.begin, end: { at: mid }, value: part.value });
      next.push({ begin: { at: mid }, end: part.end, value: alternateValue });
    } else {
      next.push(part);
    }
  }
  return { parts: coalesceParts(next), focusMinute: mid };
}

/** Keeps what is outside of a changed part. A neighbor shares its moment, so both follow the sun. */
function cutAround(part: SchedulePart, changed: SchedulePart): SchedulePart[] {
  const [begin, end] = [resolveMomentMinute(changed.begin), resolveMomentMinute(changed.end)];
  const pieces: SchedulePart[] = [];
  if (resolveMomentMinute(part.begin) < begin) {
    pieces.push(resolveMomentMinute(part.end) > begin ? { ...part, end: changed.begin } : part);
  }
  if (resolveMomentMinute(part.end) > end) {
    pieces.push(resolveMomentMinute(part.begin) < end ? { ...part, begin: changed.end } : part);
  }
  return pieces;
}

/** Changes when a part begins or ends. A neighbor that touches it follows, one below it gives way. */
export function updatePartMoment(
  parts: readonly SchedulePart[],
  partIndex: number,
  edge: "begin" | "end",
  moment: Moment,
): SchedulePart[] {
  const target = parts[partIndex];
  if (!target) return [...parts];
  const normalized = normalizeMoment(moment);
  if (sameMoment(target[edge], normalized)) return [...parts];
  const changed = { ...target, [edge]: normalized };
  if (resolveMomentMinute(changed.begin) >= resolveMomentMinute(changed.end)) return [...parts];

  const opposite = edge === "begin" ? "end" : "begin";
  const others = parts
    .filter((part) => part !== target)
    .map((part) =>
      sameMoment(part[opposite], target[edge]) ? { ...part, [opposite]: normalized } : part,
    )
    .filter((part) => resolveMomentMinute(part.begin) < resolveMomentMinute(part.end));
  return [...others.flatMap((part) => cutAround(part, changed)), changed].sort(
    (a, b) => resolveMomentMinute(a.begin) - resolveMomentMinute(b.begin),
  );
}

function coalesceParts(parts: readonly SchedulePart[]): SchedulePart[] {
  const sorted = [...parts]
    .filter((p) => resolveMomentMinute(p.end) > resolveMomentMinute(p.begin))
    .sort((a, b) => resolveMomentMinute(a.begin) - resolveMomentMinute(b.begin));
  const merged: SchedulePart[] = [];
  for (const part of sorted) {
    const prev = merged[merged.length - 1];
    if (prev && prev.value === part.value && sameMoment(prev.end, part.begin) && !part.begin.sun) {
      merged[merged.length - 1] = { ...prev, end: part.end };
    } else {
      merged.push(part);
    }
  }
  return merged;
}

/**
 * Paints the combined result of enabled layers below `layerId` as a dimmed backdrop while editing
 * an override. Never used for "What happens" (which always comes from preview or ScheduleState).
 */
export function paintBelowLayers(
  schedules: readonly ScheduleLayer[],
  layerId: string,
  kind: ScheduleKind,
  target: string | null,
  groups: readonly AreaGroup[],
  dayOfWeek: number,
): GhostSegment[] {
  const index = schedules.findIndex((l) => l.id === layerId);
  if (index < 0 || index === schedules.length - 1) return [];
  const below = schedules.slice(index + 1).filter((l) => l.is_enabled);
  const targetGroups =
    target === null ? [] : groups.filter((g) => g.areas.includes(target)).map((g) => g.id);

  let segments: GhostSegment[] = [];
  for (let i = below.length - 1; i >= 0; i--) {
    const layer = below[i];
    if (!layer) continue;
    const row = selectRowForBackdrop(layer.rows[kind] ?? [], target, targetGroups);
    if (!row) continue;
    for (const part of partsForDay(row, dayOfWeek)) {
      const begin = resolveMomentMinute(part.begin);
      const end = resolveMomentMinute(part.end);
      if (begin < end) {
        segments = putGhostOnTop(segments, { begin, end, value: part.value });
      }
    }
  }
  return mergeGhostSegments(segments);
}

function selectRowForBackdrop(
  rows: readonly ScheduleRow[],
  target: string | null,
  targetGroups: readonly string[],
): ScheduleRow | undefined {
  if (target !== null) {
    const own = rows.find((r) => r.target === target);
    if (own) return own;
    const grp = rows.find((r) => r.target !== null && targetGroups.includes(r.target));
    if (grp) return grp;
  }
  const excluded = new Set(target ? [target, ...targetGroups] : []);
  return rows.find((r) => r.target === null && !r.except_areas.some((ex) => excluded.has(ex)));
}

function putGhostOnTop(below: readonly GhostSegment[], top: GhostSegment): GhostSegment[] {
  const next: GhostSegment[] = [top];
  for (const seg of below) {
    if (seg.begin < top.begin) next.push({ ...seg, end: Math.min(seg.end, top.begin) });
    if (seg.end > top.end) next.push({ ...seg, begin: Math.max(seg.begin, top.end) });
  }
  return next.sort((a, b) => a.begin - b.begin);
}

function mergeGhostSegments(segments: readonly GhostSegment[]): GhostSegment[] {
  const out: GhostSegment[] = [];
  for (const seg of segments) {
    const prev = out[out.length - 1];
    if (prev && prev.end === seg.begin && prev.value === seg.value) {
      out[out.length - 1] = { ...prev, end: seg.end };
    } else {
      out.push(seg);
    }
  }
  return out;
}

/** Ensures the last layer in `house.schedules` is always the normal schedule (`condition: null`). */
export function ensureNormalLayer(house: House, defaultName = "Normal"): House {
  const last = house.schedules[house.schedules.length - 1];
  if (last && last.condition === null) return house;
  const normal: ScheduleLayer = {
    id: "normal",
    name: defaultName,
    color: null,
    is_enabled: true,
    condition: null,
    rows: {},
  };
  return { ...house, schedules: [...house.schedules, normal] };
}

export function addOverrideLayer(
  house: House,
  name: string,
): { readonly house: House; readonly layer: ScheduleLayer } {
  const base = ensureNormalLayer(house);
  const usedColors = new Set(base.schedules.map((l) => l.color).filter(Boolean));
  const color =
    LAYER_COLORS.find((c) => !usedColors.has(c)) ??
    LAYER_COLORS[base.schedules.length % LAYER_COLORS.length] ??
    "#7fc49a";
  const layer: ScheduleLayer = {
    id: makeScheduleId(),
    name,
    color,
    is_enabled: true,
    condition: { kind: "manual", options: {} },
    rows: {},
  };
  return {
    house: { ...base, schedules: [layer, ...base.schedules] },
    layer,
  };
}

export function updateScheduleLayer(
  house: House,
  layerId: string,
  patch: Partial<ScheduleLayer>,
): House {
  return {
    ...house,
    schedules: house.schedules.map((layer) =>
      layer.id === layerId ? { ...layer, ...patch } : layer,
    ),
  };
}

export function removeScheduleLayer(house: House, layerId: string): House {
  return {
    ...house,
    schedules: house.schedules.filter(
      (layer) => !(layer.id === layerId && layer.condition !== null),
    ),
  };
}

/** Moves an override layer within the override portion (never moving Normal from the end). */
export function moveScheduleLayer(house: House, fromIndex: number, toIndex: number): House {
  const maxOverrideIndex = house.schedules.length - 2;
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex > maxOverrideIndex ||
    toIndex > maxOverrideIndex ||
    fromIndex === toIndex
  ) {
    return house;
  }
  const next = [...house.schedules];
  const [moved] = next.splice(fromIndex, 1);
  if (!moved || moved.condition === null) return house;
  next.splice(toIndex, 0, moved);
  return { ...house, schedules: next };
}

/** Builds a sensible starter Normal row for an empty schedule of `kind`. */
export function starterNormalRow(
  kind: ScheduleKind,
  availablePresets: readonly string[],
): ScheduleRow {
  if (kind === "heating") {
    const hasComfort = availablePresets.includes("comfort");
    const hasEco = availablePresets.includes("eco");
    const dayVal = hasComfort ? "comfort" : (availablePresets[0] ?? "comfort");
    const nightVal = hasEco ? "eco" : (availablePresets[1] ?? dayVal);
    const parts: SchedulePart[] =
      dayVal === nightVal
        ? [{ begin: { at: 0 }, end: { at: DAY_MINUTES }, value: dayVal }]
        : [
            { begin: { at: 0 }, end: { at: 6 * 60 + 30 }, value: nightVal },
            { begin: { at: 6 * 60 + 30 }, end: { at: 22 * 60 }, value: dayVal },
            { begin: { at: 22 * 60 }, end: { at: DAY_MINUTES }, value: nightVal },
          ];
    return { target: null, except_areas: [], week: [{ days: [...ALL_WEEKDAYS], parts }] };
  }
  if (kind === "shutters") {
    const sunrise: Moment = { at: 7 * 60, sun: "sunrise", not_before: 7 * 60 };
    const sunset: Moment = { at: 18 * 60, sun: "sunset" };
    return {
      target: null,
      except_areas: [],
      week: [
        {
          days: [...ALL_WEEKDAYS],
          parts: [
            { begin: { at: 0 }, end: sunrise, value: "0" },
            { begin: sunrise, end: sunset, value: "100" },
            { begin: sunset, end: { at: DAY_MINUTES }, value: "0" },
          ],
        },
      ],
    };
  }
  return {
    target: null,
    except_areas: [],
    week: [
      {
        days: [...ALL_WEEKDAYS],
        parts: [{ begin: { at: 0 }, end: { at: DAY_MINUTES }, value: "on" }],
      },
    ],
  };
}

export function addScheduleRow(
  house: House,
  layerId: string,
  kind: ScheduleKind,
  target: string | null,
  defaultValue: string,
): House {
  const base = ensureNormalLayer(house);
  const layer = base.schedules.find((l) => l.id === layerId);
  if (!layer) return base;
  const existing = layer.rows[kind] ?? [];
  if (existing.some((r) => r.target === target)) return base;

  const isNormal = layer.condition === null;
  const normalAll = base.schedules[base.schedules.length - 1]?.rows[kind]?.find(
    (r) => r.target === null,
  );
  const week: ScheduleDays[] =
    isNormal && target !== null && normalAll
      ? normalAll.week.map((d) => ({
          days: [...d.days],
          parts: d.parts.map((p) => ({
            begin: { ...p.begin },
            end: { ...p.end },
            value: p.value,
          })),
        }))
      : isNormal
        ? [
            {
              days: [...ALL_WEEKDAYS],
              parts: [{ begin: { at: 0 }, end: { at: DAY_MINUTES }, value: defaultValue }],
            },
          ]
        : [
            {
              days: [...ALL_WEEKDAYS],
              parts: [{ begin: { at: 9 * 60 }, end: { at: 12 * 60 }, value: defaultValue }],
            },
          ];

  const newRow: ScheduleRow = { target, except_areas: [], week };
  const nextRows = target === null ? [newRow, ...existing] : [...existing, newRow];
  return updateScheduleLayer(base, layerId, {
    rows: { ...layer.rows, [kind]: nextRows },
  });
}

export function setNormalStarter(
  house: House,
  kind: ScheduleKind,
  availablePresets: readonly string[],
): House {
  const base = ensureNormalLayer(house);
  const normal = base.schedules[base.schedules.length - 1];
  if (!normal) return base;
  const starter = starterNormalRow(kind, availablePresets);
  return updateScheduleLayer(base, normal.id, {
    rows: { ...normal.rows, [kind]: [starter] },
  });
}

export function removeScheduleRow(
  house: House,
  layerId: string,
  kind: ScheduleKind,
  target: string | null,
  excludeFromAll = false,
): House {
  const layer = house.schedules.find((l) => l.id === layerId);
  if (!layer) return house;
  let nextRows = (layer.rows[kind] ?? []).filter((r) => r.target !== target);
  if (excludeFromAll && target !== null) {
    nextRows = nextRows.map((row) =>
      row.target === null && !row.except_areas.includes(target)
        ? { ...row, except_areas: [...row.except_areas, target] }
        : row,
    );
  }
  const nextRowsMap = { ...layer.rows, [kind]: nextRows };
  if (nextRows.length === 0) delete nextRowsMap[kind];
  return updateScheduleLayer(house, layerId, { rows: nextRowsMap });
}

export function toggleExceptArea(
  house: House,
  layerId: string,
  kind: ScheduleKind,
  areaId: string,
): House {
  const layer = house.schedules.find((l) => l.id === layerId);
  if (!layer) return house;
  const rows = layer.rows[kind] ?? [];
  const nextRows = rows.map((row) => {
    if (row.target !== null) return row;
    const has = row.except_areas.includes(areaId);
    const except_areas = has
      ? row.except_areas.filter((id) => id !== areaId)
      : [...row.except_areas, areaId];
    return { ...row, except_areas };
  });
  return updateScheduleLayer(house, layerId, { rows: { ...layer.rows, [kind]: nextRows } });
}

export function updateRowWeek(
  house: House,
  layerId: string,
  kind: ScheduleKind,
  target: string | null,
  week: readonly ScheduleDays[],
): House {
  const layer = house.schedules.find((l) => l.id === layerId);
  if (!layer) return house;
  const rows = layer.rows[kind] ?? [];
  const nextRows = rows.map((row) => (row.target === target ? { ...row, week } : row));
  return updateScheduleLayer(house, layerId, { rows: { ...layer.rows, [kind]: nextRows } });
}

/** Formats a ScheduleCondition in short plain words for the layers list. */
export function formatCondition(
  condition: ScheduleCondition | null,
  areas: readonly AreaInfo[],
  groups: readonly AreaGroup[],
  source: AreasHass | undefined,
  texts: AreasTexts,
  language: string,
): string {
  if (!condition) return texts.sched_normal_when;
  const opts = condition.options;
  const areaName = (id: string | undefined): string =>
    id ? targetDisplayName(id, areas, groups, texts) : "…";
  switch (condition.kind) {
    case "dates":
      return formatText(texts.sched_when_dates, {
        from: formatShortDateTime(opts["from"], language),
        to: formatShortDateTime(opts["to"], language),
      });
    case "season":
      return formatText(texts.sched_when_season, {
        from: formatMonthDay(opts["from"], language),
        to: formatMonthDay(opts["to"], language),
      });
    case "calendar": {
      const calName = opts["entity"] ? entityFriendlyName(source, opts["entity"]) : "…";
      return opts["contains"]
        ? formatText(texts.sched_when_calendar_contains, { text: opts["contains"], name: calName })
        : formatText(texts.sched_when_calendar, { name: calName });
    }
    case "manual":
      return texts.sched_cond_manual;
    case "state":
      return formatText(texts.sched_when_state, {
        entity: opts["entity"] ? entityFriendlyName(source, opts["entity"]) : "…",
        state: opts["state"] ?? "…",
      });
    case "occupied":
      return formatText(texts.sched_when_occupied, { area: areaName(opts["area"]) });
    case "unoccupied":
      return formatText(texts.sched_when_unoccupied, { area: areaName(opts["area"]) });
    case "in_use":
      return formatText(texts.sched_when_in_use, { area: areaName(opts["area"]) });
    case "nobody_home":
      return texts.sched_when_nobody_home;
    default:
      return formatText(texts.sched_cond_unknown, { kind: condition.kind });
  }
}

export function formatShortDateTime(iso: string | undefined, language: string): string {
  if (!iso) return "…";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(language, {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(parsed);
  } catch {
    return iso;
  }
}

export function formatMonthDay(mmdd: string | undefined, language: string): string {
  if (!mmdd || !/^\d{2}-\d{2}$/.test(mmdd)) return mmdd || "…";
  const [m, d] = mmdd.split("-").map(Number);
  if (!m || !d) return mmdd;
  try {
    return new Intl.DateTimeFormat(language, { day: "numeric", month: "short" }).format(
      new Date(2000, m - 1, d),
    );
  } catch {
    return mmdd;
  }
}

/** Returns an ISO YYYY-MM-DD date matching `weekday` (0=Mon..6=Sun) relative to `todayIso`. */
export function isoDateForWeekday(todayIso: string, weekday: number): string {
  const base = new Date(`${todayIso}T12:00:00`);
  if (Number.isNaN(base.getTime())) return todayIso;
  const currentWeekday = (base.getDay() + 6) % 7;
  const diff = (weekday - currentWeekday + 7) % 7;
  base.setDate(base.getDate() + diff);
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, "0");
  const d = String(base.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Returns weekday (0=Mon..6=Sun) for an ISO YYYY-MM-DD date string. */
export function weekdayOfIsoDate(iso: string | undefined): number | undefined {
  if (!iso) return undefined;
  const parsed = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return undefined;
  return (parsed.getDay() + 6) % 7;
}

export function currentWeekday(): number {
  return (new Date().getDay() + 6) % 7;
}
