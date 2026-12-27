/**
 * Loaded by Home Assistant on each of its pages, for the card. At the same time as its own
 * scripts, which replace how elements are registered: those from before could not be created
 * any more. So this waits for them.
 */
void customElements.whenDefined("home-assistant").then(() => import("./lovelace"));

type MoreInfoHandler = (entityId: string | null) => void;

let loadedHandler: MoreInfoHandler | undefined;
let loading: Promise<MoreInfoHandler> | undefined;
let latestEntityId: string | null | undefined;

function onHassMoreInfo(event: Event): void {
  const raw = (event as CustomEvent<{ readonly entityId?: unknown }>).detail?.entityId;
  const entityId = typeof raw === "string" && raw ? raw : null;
  latestEntityId = entityId;
  if (loadedHandler) {
    loadedHandler(entityId);
    return;
  }
  if (!entityId?.startsWith("climate.")) return;
  if (!loading) {
    loading = import("#features/thermostat-more-info").then((mod) => {
      loadedHandler = mod.handleMoreInfo;
      return mod.handleMoreInfo;
    });
  }
  void loading.then((handle) => {
    if (latestEntityId !== undefined) handle(latestEntityId);
  });
}

declare global {
  interface Window {
    __rpMoreInfoListener?: boolean;
  }
}

if (typeof window !== "undefined" && !window.__rpMoreInfoListener) {
  window.__rpMoreInfoListener = true;
  window.addEventListener("hass-more-info", onHassMoreInfo);
}
