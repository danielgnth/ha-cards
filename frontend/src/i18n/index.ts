import { de, en, type MessageKey } from "./messages";

export type { MessageKey } from "./messages";

export interface Localizer {
  readonly text: (key: MessageKey) => string;
  /** What a thermostat is doing, or `undefined` for actions we do not know. */
  readonly climateAction: (action: string) => string | undefined;
  /** Known presets are translated, custom ones are shown as the thermostat names them. */
  readonly preset: (preset: string) => string;
  readonly number: (value: number, fractionDigits: number) => string;
  readonly percent: (value: number) => string;
  /** How long ago something was, such as "3 minutes ago". */
  readonly ago: (seconds: number) => string;
}

const messageKeys: ReadonlySet<string> = new Set(Object.keys(en));
const hasMessage = (key: string): key is MessageKey => messageKeys.has(key);

const AGE_UNITS: readonly (readonly [seconds: number, unit: Intl.RelativeTimeFormatUnit])[] = [
  [604_800, "week"],
  [86_400, "day"],
  [3_600, "hour"],
  [60, "minute"],
];

export function createLocalizer(language: string): Localizer {
  const messages = language.toLowerCase().startsWith("de") ? de : en;
  const locale = messages === de ? "de" : "en";
  const formats = new Map<number, Intl.NumberFormat>();
  const ages = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  return {
    text: (key) => messages[key],
    climateAction: (action) => {
      const key = `climate.action_${action}`;
      return hasMessage(key) ? messages[key] : undefined;
    },
    preset: (preset) => {
      const key = `preset.${preset}`;
      return hasMessage(key) ? messages[key] : preset;
    },
    number: (value, fractionDigits) => {
      let format = formats.get(fractionDigits);
      if (!format) {
        format = new Intl.NumberFormat(locale, {
          minimumFractionDigits: fractionDigits,
          maximumFractionDigits: fractionDigits,
        });
        formats.set(fractionDigits, format);
      }
      return format.format(value);
    },
    // English has no space here, German does.
    percent: (value) => (locale === "de" ? `${value}\u00a0%` : `${value}%`),
    ago: (seconds) => {
      const [size, unit] = AGE_UNITS.find(([size]) => seconds >= size) ?? [1, "second"];
      const text = ages.format(-Math.floor(seconds / size), unit);
      return text.charAt(0).toUpperCase() + text.slice(1);
    },
  };
}
