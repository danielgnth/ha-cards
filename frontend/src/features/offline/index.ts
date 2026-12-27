import type { ConnectionMonitor } from "#shared/gateway";
import type { OfflineScreen } from "./offline-screen";
import "./offline-screen";
import { textsFor } from "./texts";

/** What the display showed last, as Home Assistant cannot be asked. */
export interface Locale {
  readonly language: string;
  readonly time_zone?: string;
}

/** Covers everything, also open popups, for as long as there is no connection. */
export function showOutages(monitor: ConnectionMonitor, locale: () => Locale): void {
  let screen: OfflineScreen | undefined;
  monitor.watch((outage) => {
    if (!outage) {
      screen?.remove();
      screen = undefined;
      return;
    }
    if (!screen) {
      const { language, time_zone } = locale();
      screen = document.createElement("rp-offline");
      screen.texts = textsFor(language);
      screen.timeZone = time_zone;
      screen.addEventListener("retry-now", () => monitor.retryNow());
    }
    screen.outage = outage;
    if (!screen.isConnected) document.body.append(screen);
  });
}
