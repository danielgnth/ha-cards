import { heatingValueColor } from "#features/thermostat";
import { type AreasHass, entityFriendlyName } from "#shared/areas-kit";
import type {
  AreaGroup,
  AreaInfo,
  AreaSettings,
  House,
  Moment,
  ScheduleCondition,
  ScheduleDays,
  ScheduleImport,
  ScheduleKind,
  ScheduleLayer,
  SchedulePart,
  ScheduleRow,
  SunEvent,
} from "#shared/domain";
import { formatHeatingBarLabel } from "./heating";
import { formatScheduleText, type ScheduleTexts } from "./texts";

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

export const ALL_WEEKDAYS: readonly number[] = [0, 1, 2, 3, 4, 5, 6];

/** What every week begins with. */
const WORKDAYS_AND_WEEKEND: readonly (readonly number[])[] = [
  [0, 1, 2, 3, 4],
  [5, 6],
];

const usualWeek = (parts: readonly SchedulePart[]): ScheduleDays[] =>
  WORKDAYS_AND_WEEKEND.map((days) => ({ days: [...days], parts: cloneParts(parts) }));

export type DayQuickChoice = "every_day" | "weekdays_weekend" | "each_day";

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

function cloneParts(parts: readonly SchedulePart[]): SchedulePart[] {
  return parts.map((p) => ({
    begin: { ...p.begin },
    end: { ...p.end },
    value: p.value,
  }));
}

function cloneWeek(week: readonly ScheduleDays[]): ScheduleDays[] {
  return week.map((entry) => ({
    days: [...entry.days],
    parts: cloneParts(entry.parts),
  }));
}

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

export function shutterColor(value: string): string {
  const pos = Number(value);
  if (Number.isNaN(pos)) return "#5d6670";
  if (pos >= 95) return "#5d6670";
  if (pos <= 5) return "#2f7fae";
  return "#417491";
}

export function valueColor(
  kind: ScheduleKind,
  value: string,
  temperature?: number | null,
  unit?: string,
): string {
  if (kind === "heating") return heatingValueColor(value, temperature, unit);
  return shutterColor(value);
}

export function valueLabel(
  kind: ScheduleKind,
  value: string,
  texts: ScheduleTexts,
  language = "en",
): string {
  if (kind === "heating") return formatHeatingBarLabel(value, texts, language);
  const pos = Number(value);
  if (pos === 100) return texts.sched_shutter_open;
  if (pos === 0) return texts.sched_shutter_closed;
  if (!Number.isNaN(pos))
    return formatScheduleText(texts.sched_shutter_pos, { n: Math.round(pos) });
  return value;
}

function matchingAreaIdsForKind(house: House, kind: ScheduleKind): Set<string> {
  const ids = new Set<string>();
  if (kind === "heating") {
    for (const [id, settings] of Object.entries(house.areas)) {
      if (settings?.heating?.climate) ids.add(id);
    }
  } else {
    for (const opening of house.openings) {
      if (opening.shutter && opening.area) ids.add(opening.area);
    }
  }
  return ids;
}

/** Lists candidate areas and groups for a schedule kind. */
export function scheduleTargetsForKind(
  house: House,
  areas: readonly AreaInfo[],
  kind: ScheduleKind,
): ScheduleTarget[] {
  const areaMatches = matchingAreaIdsForKind(house, kind);
  const useAll = areaMatches.size === 0;
  const result: ScheduleTarget[] = [];
  const seen = new Set<string>();

  for (const area of areas) {
    if (!useAll && !areaMatches.has(area.id)) continue;
    seen.add(area.id);
    result.push({ id: area.id, name: area.name, isGroup: false });
  }
  for (const group of house.groups) {
    const relevant = useAll || group.areas.some((member) => areaMatches.has(member));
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
  texts: ScheduleTexts,
): string {
  if (target === null) return texts.all_areas;
  return (
    groups.find((g) => g.id === target)?.name ?? areas.find((a) => a.id === target)?.name ?? target
  );
}

/** Formats a set of weekday numbers (0=Mon .. 6=Sun) concisely, e.g. "Mon", "Tue–Fri", "Sat, Sun". */
export function formatDayGroup(days: readonly number[], texts: ScheduleTexts): string {
  const sorted = [...new Set(days)].filter((d) => d >= 0 && d <= 6).sort((a, b) => a - b);
  if (sorted.length === 0) return "";
  if (sorted.length === 7) return texts.days_every;
  const label = (d: number): string => texts[`day_${d}` as keyof ScheduleTexts];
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

/** Ensures every day belongs to at most one group, drops empty groups, and orders by first day. */
export function normalizeWeek(week: readonly ScheduleDays[]): ScheduleDays[] {
  const seen = new Set<number>();
  const out: ScheduleDays[] = [];
  for (const entry of week) {
    const days = [...new Set(entry.days)]
      .filter((d) => d >= 0 && d <= 6 && !seen.has(d))
      .sort((a, b) => a - b);
    if (days.length === 0) continue;
    for (const d of days) seen.add(d);
    out.push({ days, parts: entry.parts });
  }
  return out.sort((a, b) => (a.days[0] ?? 0) - (b.days[0] ?? 0));
}

/** Returns weekdays (0=Mon..6=Sun) not belonging to any group in `week`. */
export function unassignedDays(week: readonly ScheduleDays[]): number[] {
  const covered = new Set<number>();
  for (const entry of week) {
    for (const d of entry.days) covered.add(d);
  }
  return ALL_WEEKDAYS.filter((d) => !covered.has(d));
}

/** Merges day entries in a week whose parts are identical and sorts groups by first weekday. */
export function joinEqualDays(week: readonly ScheduleDays[]): ScheduleDays[] {
  const groups = new Map<string, { days: number[]; parts: readonly SchedulePart[] }>();
  for (const entry of normalizeWeek(week)) {
    const sig = partsSignature(entry.parts);
    const existing = groups.get(sig);
    if (existing) {
      for (const d of entry.days) {
        if (!existing.days.includes(d)) existing.days.push(d);
      }
    } else {
      groups.set(sig, { days: [...entry.days], parts: entry.parts });
    }
  }
  return [...groups.values()]
    .map((g) => ({
      days: g.days.sort((a, b) => a - b),
      parts: g.parts,
    }))
    .sort((a, b) => (a.days[0] ?? 0) - (b.days[0] ?? 0));
}

/** Finds indices of other groups in `week` that currently have identical parts to `groupIndex`. */
export function findEqualDayGroups(week: readonly ScheduleDays[], groupIndex: number): number[] {
  const source = week[groupIndex];
  if (!source) return [];
  const sig = partsSignature(source.parts);
  const matches: number[] = [];
  for (let i = 0; i < week.length; i++) {
    if (i === groupIndex) continue;
    const other = week[i];
    if (other && partsSignature(other.parts) === sig) matches.push(i);
  }
  return matches;
}

/** Joins `sourceIndex` into `targetIndex`, keeping `targetIndex`'s parts. */
export function mergeDayGroups(
  week: readonly ScheduleDays[],
  targetIndex: number,
  sourceIndex: number,
): ScheduleDays[] {
  const target = week[targetIndex];
  const source = week[sourceIndex];
  if (!target || !source || targetIndex === sourceIndex) return [...week];
  const next: ScheduleDays[] = [];
  for (let i = 0; i < week.length; i++) {
    if (i === sourceIndex) continue;
    const entry = week[i];
    if (!entry) continue;
    if (i === targetIndex) {
      next.push({
        days: [...new Set([...target.days, ...source.days])].sort((a, b) => a - b),
        parts: target.parts,
      });
    } else {
      next.push(entry);
    }
  }
  return normalizeWeek(next);
}

function removeDayFromGroup(
  week: readonly ScheduleDays[],
  groupIndex: number,
  day: number,
  allowUnassigned: boolean,
): ScheduleDays[] {
  const target = week[groupIndex];
  if (!target) return [...week];
  if (allowUnassigned) {
    return normalizeWeek(
      week
        .map((entry, idx) =>
          idx === groupIndex ? { ...entry, days: entry.days.filter((d) => d !== day) } : entry,
        )
        .filter((entry) => entry.days.length > 0),
    );
  }
  if (target.days.length <= 1) return [...week];
  return splitDaysOff(week, groupIndex, [day]);
}

function moveDayIntoGroup(
  week: readonly ScheduleDays[],
  groupIndex: number,
  day: number,
): ScheduleDays[] {
  const next: ScheduleDays[] = [];
  for (let i = 0; i < week.length; i++) {
    const entry = week[i];
    if (!entry) continue;
    if (i === groupIndex) {
      next.push({ days: [...entry.days, day].sort((a, b) => a - b), parts: entry.parts });
    } else {
      const remaining = entry.days.filter((d) => d !== day);
      if (remaining.length > 0) next.push({ days: remaining, parts: entry.parts });
    }
  }
  return normalizeWeek(next);
}

/**
 * Toggles `day` inside group `groupIndex`:
 * - If not in the group: moves `day` into this group and out of whichever other group had it.
 * - If already in the group:
 *   - When `allowUnassigned` (override): removes `day` from the group (leaving it unassigned).
 *   - Otherwise (normal): splits `day` out into its own group (copying parts) if group has > 1 day.
 */
export function assignDayToGroup(
  week: readonly ScheduleDays[],
  groupIndex: number,
  day: number,
  allowUnassigned: boolean,
): ScheduleDays[] {
  const target = week[groupIndex];
  if (!target || day < 0 || day > 6) return [...week];
  return target.days.includes(day)
    ? removeDayFromGroup(week, groupIndex, day, allowUnassigned)
    : moveDayIntoGroup(week, groupIndex, day);
}

/**
 * Splits `chosenDays` off into a new independent day group copied from `sourceGroupIndex`
 * (or with `fallbackParts` when adding unassigned days in an override).
 */
export function splitDaysOff(
  week: readonly ScheduleDays[],
  sourceGroupIndex: number,
  chosenDays: readonly number[],
  fallbackParts: readonly SchedulePart[] = [],
): ScheduleDays[] {
  const picked = [...new Set(chosenDays)].filter((d) => d >= 0 && d <= 6).sort((a, b) => a - b);
  if (picked.length === 0) return [...week];
  const pickedSet = new Set(picked);
  const source = week[sourceGroupIndex];
  const templateParts = source ? cloneParts(source.parts) : cloneParts(fallbackParts);

  const next: ScheduleDays[] = [];
  for (const entry of week) {
    const remaining = entry.days.filter((d) => !pickedSet.has(d));
    if (remaining.length > 0) {
      next.push({ days: remaining, parts: entry.parts });
    }
  }
  next.push({ days: picked, parts: templateParts });
  return normalizeWeek(next);
}

/** Applies a quick day-group choice: every day, weekdays + weekend, or each day. */
export function applyDayQuickChoice(
  week: readonly ScheduleDays[],
  choice: DayQuickChoice,
  allowUnassigned: boolean,
): ScheduleDays[] {
  const partsOf = (day: number): SchedulePart[] => {
    const own = week.find((entry) => entry.days.includes(day));
    const fallback = week[0];
    return cloneParts(own?.parts ?? fallback?.parts ?? []);
  };
  if (choice === "every_day") {
    const base = partsOf(0);
    if (allowUnassigned && week.length === 0) return [];
    return [{ days: [...ALL_WEEKDAYS], parts: base }];
  }
  if (choice === "weekdays_weekend") {
    const weekdayParts = partsOf(0);
    const weekendSource =
      week.find((entry) => entry.days.includes(5)) ??
      week.find((entry) => entry.days.includes(6)) ??
      week[0];
    const weekendParts = cloneParts(weekendSource?.parts ?? weekdayParts);
    return [
      { days: [0, 1, 2, 3, 4], parts: weekdayParts },
      { days: [5, 6], parts: weekendParts },
    ];
  }
  const days =
    allowUnassigned && week.length > 0
      ? ALL_WEEKDAYS.filter((d) => week.some((e) => e.days.includes(d)))
      : ALL_WEEKDAYS;
  return days.map((d) => ({ days: [d], parts: partsOf(d) }));
}

/** Updates only group `groupIndex` in `week`, never modifying any other day group. */
export function updateGroupParts(
  week: readonly ScheduleDays[],
  groupIndex: number,
  parts: readonly SchedulePart[],
): ScheduleDays[] {
  if (groupIndex < 0 || groupIndex >= week.length) return [...week];
  return week.map((entry, idx) => (idx === groupIndex ? { ...entry, parts } : entry));
}

/** Copies the parts of `sourceGroupIndex` onto `targetDays` as an independent group. */
export function copyDayGroupToDays(
  week: readonly ScheduleDays[],
  sourceGroupIndex: number,
  targetDays: readonly number[],
): ScheduleDays[] {
  const source = week[sourceGroupIndex];
  if (!source) return [...week];
  const validTargets = [...new Set(targetDays)]
    .filter((d) => d >= 0 && d <= 6 && !source.days.includes(d))
    .sort((a, b) => a - b);
  if (validTargets.length === 0) return [...week];
  return splitDaysOff(week, sourceGroupIndex, validTargets);
}

/** Copies a whole row's week to one or more other targets in the same layer. */
export function copyScheduleRow(
  house: House,
  layerId: string,
  kind: ScheduleKind,
  sourceTarget: string | null,
  destinationTargets: readonly (string | null)[],
): House {
  const layer = house.schedules.find((l) => l.id === layerId);
  const existing = layer?.rows[kind] ?? [];
  const source = existing.find((r) => r.target === sourceTarget);
  if (!layer || !source) return house;

  const uniqueDests = [...new Set(destinationTargets)].filter((t) => t !== sourceTarget);
  if (uniqueDests.length === 0) return house;

  let nextRows = [...existing];
  for (const dest of uniqueDests) {
    const cloned = cloneWeek(source.week);
    const idx = nextRows.findIndex((r) => r.target === dest);
    if (idx >= 0) {
      const current = nextRows[idx];
      if (current) nextRows[idx] = { ...current, week: cloned };
    } else {
      const added: ScheduleRow = { target: dest, except_areas: [], week: cloned };
      nextRows = dest === null ? [added, ...nextRows] : [...nextRows, added];
    }
  }
  return updateScheduleLayer(house, layerId, { rows: { ...layer.rows, [kind]: nextRows } });
}

/** Splits a single weekday out of its group into its own ScheduleDays entry (keeping its parts). */
export function splitDayFromGroup(week: readonly ScheduleDays[], day: number): ScheduleDays[] {
  const idx = week.findIndex((entry) => entry.days.includes(day));
  if (idx < 0) return [...week];
  const entry = week[idx];
  if (!entry || entry.days.length <= 1) return [...week];
  return splitDaysOff(week, idx, [day]);
}

/** Toggles a weekday in the group containing `activeDay`: splits it out if present, joins it if not. */
export function toggleDayInGroup(
  week: readonly ScheduleDays[],
  activeDay: number,
  targetDay: number,
): { readonly week: ScheduleDays[]; readonly nextActiveDay: number } {
  const idx = week.findIndex((entry) => entry.days.includes(activeDay));
  if (idx < 0) return { week: [...week], nextActiveDay: activeDay };
  const current = week[idx];
  if (!current) return { week: [...week], nextActiveDay: activeDay };
  const removing = current.days.includes(targetDay);
  const next = assignDayToGroup(week, idx, targetDay, false);
  return {
    week: next,
    nextActiveDay: removing && current.days.length > 1 ? targetDay : activeDay,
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

/** Divides all weeks in the same places, so that rows can be shown day by day. */
export function alignedRows(rows: readonly ScheduleRow[]): ScheduleRow[] {
  const groups = partitionDaysForRows(rows);
  return rows.map((row) => ({
    ...row,
    week: groups.flatMap((days) => {
      const entry = row.week.find((e) => e.days.includes(days[0] ?? 0));
      return entry ? [{ days, parts: entry.parts }] : [];
    }),
  }));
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

/** How far a whole part can move, in minutes. Neighbors that touch it get shorter or longer. */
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

  let segments: GhostSegment[] = [];
  for (let i = below.length - 1; i >= 0; i--) {
    const layer = below[i];
    if (!layer) continue;
    const row = rowFor(layer.rows[kind] ?? [], target, groups);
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

/** The row of a schedule that counts for an area: its own, that of a group, or that of all. */
export function rowFor(
  rows: readonly ScheduleRow[],
  target: string | null,
  groups: readonly AreaGroup[],
): ScheduleRow | undefined {
  const targetGroups =
    target === null ? [] : groups.filter((g) => g.areas.includes(target)).map((g) => g.id);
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
    return { target: null, except_areas: [], week: usualWeek(parts) };
  }
  const sunrise: Moment = { at: 7 * 60, sun: "sunrise", not_before: 7 * 60 };
  const sunset: Moment = { at: 18 * 60, sun: "sunset" };
  return {
    target: null,
    except_areas: [],
    week: usualWeek([
      { begin: { at: 0 }, end: sunrise, value: "0" },
      { begin: sunrise, end: sunset, value: "100" },
      { begin: sunset, end: { at: DAY_MINUTES }, value: "0" },
    ]),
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
      ? cloneWeek(normalAll.week)
      : usualWeek([
          isNormal
            ? { begin: { at: 0 }, end: { at: DAY_MINUTES }, value: defaultValue }
            : { begin: { at: 9 * 60 }, end: { at: 12 * 60 }, value: defaultValue },
        ]);

  const newRow: ScheduleRow = { target, except_areas: [], week };
  const nextRows = target === null ? [newRow, ...existing] : [...existing, newRow];
  return updateScheduleLayer(base, layerId, {
    rows: { ...layer.rows, [kind]: nextRows },
  });
}

/**
 * Gives an area times of its own in a schedule. They begin as what counts for it so far, so that
 * nothing changes yet.
 */
export function withOwnRow(
  house: House,
  layerId: string,
  kind: ScheduleKind,
  area: string,
  availablePresets: readonly string[],
): House {
  const base = ensureNormalLayer(house);
  const layer = base.schedules.find(({ id }) => id === layerId);
  const current = rowFor(layer?.rows[kind] ?? [], area, base.groups);
  if (!layer || current?.target === area) return base;
  if (current) return copyScheduleRow(base, layerId, kind, current.target, [area]);
  if (layer.condition !== null)
    return addScheduleRow(base, layerId, kind, area, availablePresets[0] ?? "0");
  const row: ScheduleRow = { ...starterNormalRow(kind, availablePresets), target: area };
  const rows = { ...layer.rows, [kind]: [...(layer.rows[kind] ?? []), row] };
  return updateScheduleLayer(base, layerId, { rows });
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

function definedNumbers(
  source: Readonly<Partial<Record<string, number>>> | undefined,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(source ?? {})) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

/** Thermostats that only Home Assistant knew the area of. Whatever else an area has stays. */
function withThermostats(
  areas: House["areas"],
  heating: ScheduleImport["heating"],
): House["areas"] {
  const next = { ...areas };
  for (const [area, climate] of Object.entries(heating)) {
    if (climate) next[area] = { ...next[area], heating: { ...next[area]?.heating, climate } };
  }
  return next;
}

function mergeImportedAreaPresets(
  areas: House["areas"],
  areaPresets: ScheduleImport["area_presets"] | undefined,
): Record<string, AreaSettings> {
  const next: Record<string, AreaSettings> = {};
  for (const [id, settings] of Object.entries(areas)) {
    if (settings !== undefined) next[id] = settings;
  }
  for (const [areaId, imported] of Object.entries(areaPresets ?? {})) {
    const cleaned = definedNumbers(imported);
    if (Object.keys(cleaned).length === 0) continue;
    const prev = next[areaId] ?? {};
    const prevHeating = prev.heating ?? {};
    next[areaId] = {
      ...prev,
      heating: { ...prevHeating, presets: { ...(prevHeating.presets ?? {}), ...cleaned } },
    };
  }
  return next;
}

/** Applies an imported Chauffage schedule, taking over schedules, presets, area presets, and by_hand. */
export function applyScheduleImport(house: House, data: ScheduleImport): House {
  return {
    ...house,
    schedules: data.schedules,
    presets: { ...definedNumbers(house.presets), ...definedNumbers(data.presets) },
    areas: mergeImportedAreaPresets(withThermostats(house.areas, data.heating), data.area_presets),
    by_hand: data.by_hand ?? house.by_hand,
  };
}

/** Formats a ScheduleCondition in short plain words for the layers list. */
export function formatCondition(
  condition: ScheduleCondition | null,
  areas: readonly AreaInfo[],
  groups: readonly AreaGroup[],
  source: AreasHass | undefined,
  texts: ScheduleTexts,
  language: string,
): string {
  if (!condition) return texts.sched_normal_when;
  const opts = condition.options;
  const areaName = (id: string | undefined): string =>
    id ? targetDisplayName(id, areas, groups, texts) : "…";
  switch (condition.kind) {
    case "dates":
      return formatScheduleText(texts.sched_when_dates, {
        from: formatShortDateTime(opts["from"], language),
        to: formatShortDateTime(opts["to"], language),
      });
    case "season":
      return formatScheduleText(texts.sched_when_season, {
        from: formatMonthDay(opts["from"], language),
        to: formatMonthDay(opts["to"], language),
      });
    case "calendar": {
      const calName = opts["entity"] ? entityFriendlyName(source, opts["entity"]) : "…";
      return opts["contains"]
        ? formatScheduleText(texts.sched_when_calendar_contains, {
            text: opts["contains"],
            name: calName,
          })
        : formatScheduleText(texts.sched_when_calendar, { name: calName });
    }
    case "manual":
      return texts.sched_cond_manual;
    case "state":
      return formatScheduleText(texts.sched_when_state, {
        entity: opts["entity"] ? entityFriendlyName(source, opts["entity"]) : "…",
        state: opts["state"] ?? "…",
      });
    case "occupied":
      return formatScheduleText(texts.sched_when_occupied, { area: areaName(opts["area"]) });
    case "unoccupied":
      return formatScheduleText(texts.sched_when_unoccupied, { area: areaName(opts["area"]) });
    case "nobody_home":
      return texts.sched_when_nobody_home;
    default:
      return formatScheduleText(texts.sched_cond_unknown, { kind: condition.kind });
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
