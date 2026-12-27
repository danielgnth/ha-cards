import { LitElement } from "lit";
import { customElement, property } from "lit/decorators.js";

const MINUTE = 60;
const HOUR = 60 * MINUTE;

/** How long ago something was. Renders by itself, and only when the text changes. */
@customElement("rp-ago")
export class Ago extends LitElement {
  /** In seconds since 1970. */
  @property({ attribute: false }) since = 0;
  @property({ attribute: false }) format: (seconds: number) => string = String;

  private timer = 0;

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearTimeout(this.timer);
  }

  /** Otherwise a pending update would start the timer again. */
  protected override shouldUpdate(): boolean {
    return this.isConnected;
  }

  protected override render(): string {
    return this.format(this.age);
  }

  protected override updated(): void {
    window.clearTimeout(this.timer);
    const { age } = this;
    const unit = age < MINUTE ? 1 : age < HOUR ? MINUTE : HOUR;
    this.timer = window.setTimeout(() => this.requestUpdate(), (unit - (age % unit)) * 1_000 + 20);
  }

  private get age(): number {
    return Math.max(0, Date.now() / 1_000 - this.since);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-ago": Ago;
  }
}
