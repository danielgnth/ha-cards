import type { Language } from "#shared/i18n";

interface DialogTexts {
  readonly current: string;
  readonly decrease: string;
  readonly increase: string;
  readonly turn_off: string;
  readonly turn_on: string;
  /** What a thermostat is doing. Actions we do not know are not shown. */
  readonly actions: ReadonlyMap<string, string>;
}

const en: DialogTexts = {
  current: "Current temperature",
  decrease: "Lower temperature",
  increase: "Raise temperature",
  turn_off: "Turn heating off",
  turn_on: "Turn heating on",
  actions: new Map([
    ["cooling", "Cooling"],
    ["drying", "Drying"],
    ["fan", "Fan"],
    ["heating", "Heating"],
    ["idle", "Idle"],
    ["preheating", "Preheating"],
  ]),
};

const de: DialogTexts = {
  current: "Aktuelle Temperatur",
  decrease: "Temperatur senken",
  increase: "Temperatur erhöhen",
  turn_off: "Heizung ausschalten",
  turn_on: "Heizung einschalten",
  actions: new Map([
    ["cooling", "Kühlt"],
    ["drying", "Entfeuchtet"],
    ["fan", "Lüftet"],
    ["heating", "Heizt"],
    ["idle", "Inaktiv"],
    ["preheating", "Heizt vor"],
  ]),
};

/** Only needed here, so the page does not load them. */
export const TEXTS: Readonly<Record<Language, DialogTexts>> = { de, en };
