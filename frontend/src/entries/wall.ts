/** Standalone page for wall displays: this room, this connection, nothing else. */
import { connectStandalone, createGateway, pairingGateway } from "#gateway";
import "#room";

const RETRY_MS = 5_000;
const RELOADED_FOR_KEY = "room-panels-build";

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
  const { showPairing } = await import("#pairing");
  await showPairing(view, view.slug ?? "", pairingGateway);
}

async function start(): Promise<void> {
  if (!view) return;
  try {
    const connection = await connectStandalone(signIn);
    view.gateway = createGateway(connection);
  } catch (error) {
    console.error("Room Panels could not connect, retrying", error);
    setTimeout(start, RETRY_MS);
  }
}

if (view) {
  view.slug = decodeURIComponent(location.pathname.split("/").filter(Boolean).pop() ?? "");
  view.addEventListener("room-loaded", (event) => reloadWhenOutdated(event.detail.build));
  void start();
}
