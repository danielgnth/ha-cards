/** Standalone page for wall displays: this room, this connection, nothing else. */

import type { Locale } from "#features/offline";
import { Speaker } from "#pages/room";
import { ConnectionMonitor, connectStandalone, createGateway } from "#shared/gateway";

const RELOADED_FOR_KEY = "room-panels-build";

const monitor = new ConnectionMonitor();
const view = document.querySelector("rp-room");
const servedBuild = document.querySelector<HTMLMetaElement>('meta[name="room-panels-build"]');

/** Displays are never reloaded by hand, so pick up new versions automatically. */
function reloadWhenOutdated(build: string): void {
  if (!servedBuild || build === servedBuild.content) return;
  // One attempt per build, or a caching proxy could cause an endless loop.
  if (sessionStorage.getItem(RELOADED_FOR_KEY) === build) return;
  sessionStorage.setItem(RELOADED_FOR_KEY, build);
  location.reload();
}

/** Only needed once per display, so it is loaded separately. */
async function signIn(): Promise<void> {
  if (!view) return;
  const { showPairing } = await import("#features/pairing");
  await showPairing(view, view.slug ?? "");
}

/** Loaded with the page, because it cannot be loaded when it is needed. */
async function prepareForOutages(): Promise<void> {
  let locale: Locale = { language: navigator.language };
  view?.addEventListener("room-loaded", ({ detail }) => {
    if (detail.slug === view.slug) locale = detail;
  });
  const { showOutages } = await import("#features/offline");
  showOutages(monitor, () => locale);
}

async function start(): Promise<void> {
  if (!view) return;
  for (;;) {
    monitor.attemptStarted();
    try {
      const connection = await connectStandalone(signIn, monitor);
      view.gateway = createGateway(connection);
      return;
    } catch (error) {
      console.error("Room Panels could not connect, retrying", error);
      await monitor.wait(monitor.attemptFailed());
    }
  }
}

if (view) {
  view.slug = decodeURIComponent(location.pathname.split("/").filter(Boolean).pop() ?? "");
  view.addEventListener("room-loaded", (event) => reloadWhenOutdated(event.detail.build));
  const speaker = new Speaker();
  view.addEventListener("announcement", ({ detail }) => speaker.play(detail));
  void start();
  void prepareForOutages();
}
