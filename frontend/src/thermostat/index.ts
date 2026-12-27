import "./thermostat-schedule";

export type { ThermostatSchedule } from "#domain";
export {
  buildWeekRows,
  clampStepTemperature,
  classifyHeatingValue,
  DAY_MINUTES,
  formatBarHeatingValue,
  formatClockDate,
  formatClockMinute,
  formatDegreeRange,
  formatDegrees,
  formatHeatingValue,
  formatProblemText,
  formatTemperatureValue,
  formatUntilTime,
  type HeatingValueKind,
  HOLD_STEP_MINUTES,
  type HoldSpan,
  heatingPresetLabel,
  heatingValueColor,
  holdSpanForDay,
  localIsoDate,
  minuteOnDayToIso,
  OFF_COLOR,
  parseTemperatureString,
  resolveNextChangeTarget,
  resolveStatus,
  segmentAtTime,
  segmentTemperature,
  type ThermostatStatus,
  temperatureColor,
  type WeekRow,
} from "./logic";
export {
  formatThermostatText,
  type ThermostatTexts,
  thermostatTextsFor,
} from "./texts";
export {
  type ThermostatHoldDetail,
  type ThermostatOpenSchedulesDetail,
  type ThermostatPauseDetail,
  ThermostatScheduleBlock,
} from "./thermostat-schedule";
