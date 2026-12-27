/** Loaded with this screen, so that the page does not wait for them. */
const en = {
  failed_attempts: "Failed attempts",
  last_attempt: "Last attempt at",
  network: "This display has no network connection.",
  next_attempt: "Next attempt in",
  retry_now: "Try again now",
  server: "Home Assistant does not answer. It may be restarting.",
  since: "Offline since",
  title: "Currently offline",
  trying: "Connecting…",
};

export type OfflineTexts = Readonly<Record<keyof typeof en, string>>;

const de: OfflineTexts = {
  failed_attempts: "Fehlversuche",
  last_attempt: "Letzter Versuch um",
  network: "Dieses Display hat keine Netzwerkverbindung.",
  next_attempt: "Nächster Versuch in",
  retry_now: "Jetzt erneut versuchen",
  server: "Home Assistant antwortet nicht. Vielleicht startet es gerade neu.",
  since: "Offline seit",
  title: "Derzeit offline",
  trying: "Verbindet…",
};

export const textsFor = (language: string): OfflineTexts =>
  language.toLowerCase().startsWith("de") ? de : en;
