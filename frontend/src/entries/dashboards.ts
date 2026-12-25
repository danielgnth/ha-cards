/**
 * Loaded by Home Assistant on each of its pages, for the card. At the same time as its own
 * scripts, which replace how elements are registered: those from before could not be created
 * any more. So this waits for them.
 */
void customElements.whenDefined("home-assistant").then(() => import("./lovelace"));
