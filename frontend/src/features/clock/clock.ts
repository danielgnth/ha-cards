import { css, html, LitElement, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";

const MINUTE_MS = 60_000;

/** The time, in the time zone of the home. */
@customElement("rp-clock")
export class Clock extends LitElement {
  static override styles = css`
    time {
      display: block;
      font-size: 24px;
      font-weight: 500;
      line-height: 1;
      white-space: nowrap;
    }
  `;

  @property({ attribute: false }) timeZone = "";

  private timer = 0;

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearTimeout(this.timer);
  }

  protected override render(): TemplateResult {
    return html`<time>${formatTime(new Date(), this.timeZone)}</time>`;
  }

  protected override updated(): void {
    // Wakes up right when the minute changes, not somewhere within it.
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(
      () => this.requestUpdate(),
      MINUTE_MS - (Date.now() % MINUTE_MS) + 50,
    );
  }
}

function formatTime(date: Date, timeZone: string): string {
  const options = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } as const;
  try {
    return new Intl.DateTimeFormat("en", { ...options, timeZone }).format(date);
  } catch {
    // An old browser may not know the zone. Its own is most likely right.
    return new Intl.DateTimeFormat("en", options).format(date);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-clock": Clock;
  }
}
