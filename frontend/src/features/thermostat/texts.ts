export interface ThermostatTexts {
  readonly schedule: string;
  readonly today: string;
  readonly tomorrow: string;
  readonly week: string;
  readonly off: string;
  readonly by_hand: string;
  readonly until_then: string;
  readonly until_only: string;
  readonly by_hand_until_then: string;
  readonly by_hand_until: string;
  readonly by_hand_only: string;
  readonly paused: string;
  readonly paused_planned: string;
  readonly change_for_a_while: string;
  readonly back_to_schedule: string;
  readonly until_next_change: string;
  readonly until_time: string;
  readonly end_now: string;
  readonly drag_end_label: string;
  readonly temperature_label: string;
  readonly set_temperature: string;
  readonly decrease: string;
  readonly increase: string;
  readonly pause_schedule: string;
  readonly resume_schedule: string;
  readonly edit_schedules: string;
  readonly problem_window_open: string;
  readonly problem_stopped: string;
  readonly problem_central_mode: string;
  readonly problem_timed_preset: string;
  readonly problem_timed_preset_until: string;
  readonly problem_unavailable: string;
  readonly problem_different: string;
  readonly preset_none: string;
  readonly preset_frost: string;
  readonly preset_eco: string;
  readonly preset_comfort: string;
  readonly preset_boost: string;
  readonly preset_away: string;
  readonly preset_home: string;
  readonly preset_sleep: string;
  readonly preset_activity: string;
  readonly day_0: string;
  readonly day_1: string;
  readonly day_2: string;
  readonly day_3: string;
  readonly day_4: string;
  readonly day_5: string;
  readonly day_6: string;
}

const en: ThermostatTexts = {
  schedule: "Schedule",
  today: "Today",
  tomorrow: "tomorrow",
  week: "This week",
  off: "Off",
  by_hand: "By hand",
  until_then: "{value} until {time}, then {next}",
  until_only: "{value} until {time}",
  by_hand_until_then: "By hand: {value} until {time}, then {next}",
  by_hand_until: "By hand: {value} until {time}",
  by_hand_only: "By hand: {value}",
  paused: "Schedule paused",
  paused_planned: "Schedule: {value}",
  change_for_a_while: "Change for a while…",
  back_to_schedule: "Back to schedule",
  until_next_change: "Until {time} (next change)",
  until_time: "Until {time}",
  end_now: "End",
  drag_end_label: "Drag to change when this ends",
  temperature_label: "Temperature",
  set_temperature: "Set",
  decrease: "Lower temperature",
  increase: "Raise temperature",
  pause_schedule: "Pause schedule",
  resume_schedule: "Resume schedule",
  edit_schedules: "Edit schedules",
  problem_window_open: "Window is open",
  problem_stopped: "Heating stopped by thermostat",
  problem_central_mode: "Central frost protection is active",
  problem_timed_preset: "Boost is active",
  problem_timed_preset_until: "Boost until {time}",
  problem_unavailable: "Thermostat is unavailable",
  problem_different: "Thermostat shows a different setting",
  preset_none: "No preset",
  preset_frost: "Frost protection",
  preset_eco: "Eco",
  preset_comfort: "Comfort",
  preset_boost: "Boost",
  preset_away: "Away",
  preset_home: "Home",
  preset_sleep: "Sleep",
  preset_activity: "Activity",
  day_0: "Mon",
  day_1: "Tue",
  day_2: "Wed",
  day_3: "Thu",
  day_4: "Fri",
  day_5: "Sat",
  day_6: "Sun",
};

const de: ThermostatTexts = {
  schedule: "Zeitplan",
  today: "Heute",
  tomorrow: "morgen",
  week: "Diese Woche",
  off: "Aus",
  by_hand: "Von Hand",
  until_then: "{value} bis {time}, danach {next}",
  until_only: "{value} bis {time}",
  by_hand_until_then: "Von Hand: {value} bis {time}, danach {next}",
  by_hand_until: "Von Hand: {value} bis {time}",
  by_hand_only: "Von Hand: {value}",
  paused: "Zeitplan pausiert",
  paused_planned: "Zeitplan: {value}",
  change_for_a_while: "Vorübergehend ändern…",
  back_to_schedule: "Zurück zum Zeitplan",
  until_next_change: "Bis {time} (nächster Wechsel)",
  until_time: "Bis {time}",
  end_now: "Beenden",
  drag_end_label: "Ziehen, um das Ende zu ändern",
  temperature_label: "Temperatur",
  set_temperature: "Übernehmen",
  decrease: "Temperatur senken",
  increase: "Temperatur erhöhen",
  pause_schedule: "Zeitplan pausieren",
  resume_schedule: "Zeitplan fortsetzen",
  edit_schedules: "Zeitpläne bearbeiten",
  problem_window_open: "Fenster ist offen",
  problem_stopped: "Heizung vom Thermostat gestoppt",
  problem_central_mode: "Zentraler Frostschutz ist aktiv",
  problem_timed_preset: "Boost ist aktiv",
  problem_timed_preset_until: "Boost bis {time}",
  problem_unavailable: "Thermostat ist nicht erreichbar",
  problem_different: "Thermostat weicht vom Zeitplan ab",
  preset_none: "Kein Preset",
  preset_frost: "Frostschutz",
  preset_eco: "Eco",
  preset_comfort: "Komfort",
  preset_boost: "Boost",
  preset_away: "Abwesend",
  preset_home: "Zuhause",
  preset_sleep: "Schlafen",
  preset_activity: "Aktivität",
  day_0: "Mo",
  day_1: "Di",
  day_2: "Mi",
  day_3: "Do",
  day_4: "Fr",
  day_5: "Sa",
  day_6: "So",
};

export function thermostatTextsFor(language: string): ThermostatTexts {
  return language.toLowerCase().startsWith("de") ? de : en;
}

export function formatThermostatText(
  template: string,
  values: Readonly<Record<string, string | number>>,
): string {
  let result = template;
  for (const [key, value] of Object.entries(values)) {
    result = result.replaceAll(`{${key}}`, String(value));
  }
  return result;
}
