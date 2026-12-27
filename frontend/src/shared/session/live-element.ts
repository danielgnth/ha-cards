import { LitElement } from "lit";

/**
 * Only draws while it is on the page. Lit alone goes on after an element was removed, which
 * would start again what `disconnectedCallback()` has just ended: timers, subscriptions and
 * pictures. Home Assistant removes cards and puts them back, so it catches up then.
 *
 * What changed in between is not in `changed`. Compare with what was used last instead.
 */
export abstract class LiveElement extends LitElement {
  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  protected override shouldUpdate(): boolean {
    return this.isConnected;
  }
}
