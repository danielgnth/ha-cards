import {
  formatHeatingValue,
  formatProblemText,
  heatingValueColor,
  thermostatTextsFor,
} from "#features/thermostat";
import { type AreasHass, haTemperatureUnit } from "#shared/areas-kit";
import type { House, ScheduleLayer, ScheduleNow, ThermostatProblem } from "#shared/domain";
import { detectClimateProblem, resolveAreaPresetTemperature } from "./heating";
import { formatShortDateTime, valueColor, valueLabel } from "./logic";
import { formatScheduleText, scheduleTextsFor } from "./texts";

interface NowContext {
  readonly house?: House | undefined;
  readonly layers: readonly ScheduleLayer[];
  readonly source?: AreasHass | undefined;
  readonly language: string;
}

/** What applies to an area right now, as somebody would say it. */
export interface NowSummary {
  readonly value: string;
  readonly color: string;
  /** Because of which schedule or change, and until when. */
  readonly reason: string;
  /** Set when an override schedule is responsible right now. */
  readonly override?: {
    readonly name: string;
    readonly color: string;
    readonly until?: string | undefined;
  };
  readonly problem?: { readonly kind: ThermostatProblem; readonly text: string } | undefined;
}

export function summarizeNow(
  item: ScheduleNow,
  context: NowContext,
  now: Date = new Date(),
): NowSummary {
  const { house, source, language } = context;
  const climate = item.kind === "heating" ? house?.areas[item.area]?.heating?.climate : undefined;
  const found = climate ? detectClimateProblem(source?.states[climate]) : null;
  const text =
    found && formatProblemText(found.problem, found.until, thermostatTextsFor(language), now);
  return {
    ...appearanceOf(item, context),
    ...reasonOf(item, context.layers, language, now),
    problem: found && text ? { kind: found.problem, text } : undefined,
  };
}

function appearanceOf(
  item: ScheduleNow,
  { house, source, language }: NowContext,
): { readonly value: string; readonly color: string } {
  const temperature =
    item.temperature ??
    (item.kind === "heating" && item.value && house
      ? resolveAreaPresetTemperature(house, item.area, item.value, source)
      : null);
  const value =
    item.value === null
      ? "—"
      : item.kind === "heating"
        ? formatHeatingValue(item.value, temperature, thermostatTextsFor(language), language)
        : valueLabel(item.kind, item.value, scheduleTextsFor(language), language);
  if (item.reason === "paused") return { value, color: "var(--ba-sub)" };
  if (item.reason === "by_hand") return { value, color: "var(--ba-pri)" };
  if (item.value === null) return { value, color: "" };
  const color =
    item.kind === "heating"
      ? heatingValueColor(item.value, temperature, haTemperatureUnit(source))
      : valueColor(item.kind, item.value);
  return { value, color };
}

function reasonOf(
  item: ScheduleNow,
  layers: readonly ScheduleLayer[],
  language: string,
  now: Date,
): Pick<NowSummary, "reason" | "override"> {
  const texts = scheduleTextsFor(language);
  const until = item.until ? formatUntil(item.until, language, now) : "";
  if (item.reason === "paused") return { reason: texts.sched_now_paused };
  if (item.reason === "by_hand") {
    return {
      reason: until
        ? formatScheduleText(texts.sched_now_by_hand_until, { time: until })
        : texts.sched_now_by_hand,
    };
  }
  const layer = layers.find(({ id }) => id === item.layer);
  const name = layer?.name ?? texts.sched_normal;
  const untilText = until ? formatScheduleText(texts.sched_now_until, { time: until }) : undefined;
  const reason = untilText ? `${name}, ${untilText}` : name;
  if (layer && layer.condition !== null) {
    return {
      reason,
      override: { name: layer.name, color: layer.color ?? "#7fc49a", until: untilText },
    };
  }
  return { reason };
}

export function formatUntil(iso: string, language: string, now: Date): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  if (parsed.toDateString() !== now.toDateString()) return formatShortDateTime(iso, language);
  return `${String(parsed.getHours()).padStart(2, "0")}:${String(parsed.getMinutes()).padStart(2, "0")}`;
}
