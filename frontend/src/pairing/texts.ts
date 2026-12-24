/** Loaded with this screen, so that the page does not wait for them. */
const en = {
  help: "In Home Assistant, open Room Panels in the sidebar, choose Displays and enter this code.",
  password: "Log in with a user name",
  title: "Connect this display",
};

export type PairingTexts = Readonly<Record<keyof typeof en, string>>;

const de: PairingTexts = {
  help: "Öffne in Home Assistant in der Seitenleiste Room Panels, wähle Displays und gib diesen Code ein.",
  password: "Mit Benutzername anmelden",
  title: "Dieses Display verbinden",
};

export const textsFor = (language: string): PairingTexts =>
  language.toLowerCase().startsWith("de") ? de : en;
