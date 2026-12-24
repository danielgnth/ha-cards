import { mdiHomeOffOutline, mdiWifiOff } from "@mdi/js";
import { css, html, LitElement, type TemplateResult } from "lit";
import { customElement, property, query } from "lit/decorators.js";
import type { Outage } from "#gateway";
import { tokens } from "#ui";
import type { OfflineTexts } from "./texts";

/** Tells why the display is offline, and what it is doing about it. */
@customElement("rp-offline")
export class OfflineScreen extends LitElement {
  static override styles = [
    tokens,
    css`
      dialog {
        position: fixed;
        inset: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        box-sizing: border-box;
        width: 100%;
        max-width: none;
        height: 100%;
        max-height: none;
        margin: 0;
        padding: 1.5em;
        border: 0;
        outline: none;
        background: var(--rp-background);
        color: var(--rp-text);
        font-family: Roboto, system-ui, sans-serif;
        font-size: clamp(14px, 3vmin, 19px);
        line-height: 1.45;
        text-align: center;
        user-select: none;
        -webkit-user-select: none;
        /* Most interruptions are over before that. */
        animation: appear 200ms 1s ease both;
      }
      dialog::backdrop {
        background: none;
      }
      .badge {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 5.5em;
        height: 5.5em;
        margin-bottom: 1.5em;
        border-radius: 50%;
        background: rgba(242, 161, 55, 0.14);
        color: var(--rp-warm);
        --rp-icon-size: 2.6em;
      }
      .badge::before,
      .badge::after {
        content: "";
        position: absolute;
        inset: -8px;
        border: 2px solid rgba(242, 161, 55, 0.24);
        border-radius: 50%;
      }
      .badge::after {
        border-color: var(--rp-accent) var(--rp-accent) transparent transparent;
        opacity: 0;
        transition: opacity 200ms ease;
      }
      .trying .badge::after {
        opacity: 1;
        animation: spin 1.4s linear infinite;
      }
      h1 {
        margin: 0;
        font-size: 1.65em;
        font-weight: 500;
        line-height: 1.2;
      }
      p {
        margin: 0;
      }
      .reason {
        max-width: 26em;
        margin-top: 0.55em;
        color: var(--rp-text-muted);
      }
      .details {
        box-sizing: border-box;
        width: 100%;
        max-width: 22em;
        margin-top: 1.6em;
        padding: 0.9em 1.2em;
        border: 1px solid var(--rp-border);
        border-radius: var(--rp-radius);
        background: var(--rp-surface);
        color: var(--rp-text-muted);
        font-size: 0.85em;
        font-variant-numeric: tabular-nums;
      }
      .state {
        margin-bottom: 0.25em;
        color: var(--rp-text);
        font-size: 1.1em;
        font-weight: 500;
      }
      .trying .state {
        color: var(--rp-accent);
      }
      @keyframes appear {
        from {
          opacity: 0;
        }
      }
      @keyframes spin {
        to {
          transform: rotate(360deg);
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .trying .badge::after {
          animation: none;
        }
      }
    `,
  ];

  @property({ attribute: false }) outage!: Outage;
  @property({ attribute: false }) texts!: OfflineTexts;
  @property({ attribute: false }) timeZone: string | undefined;

  @query("dialog") private readonly dialog!: HTMLDialogElement;
  private countdown = 0;

  override connectedCallback(): void {
    super.connectedCallback();
    this.countdown = window.setInterval(() => this.requestUpdate(), 1_000);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearInterval(this.countdown);
  }

  protected override firstUpdated(): void {
    // The only way above popups that are open.
    this.dialog.showModal();
  }

  protected override render(): TemplateResult {
    const { outage, texts } = this;
    const { isNetworkDown, nextAttempt } = outage;
    const seconds = Math.ceil(((nextAttempt ?? 0) - Date.now()) / 1_000);
    const isTrying = nextAttempt === undefined || seconds < 1;
    return html`
      <dialog class=${isTrying ? "trying" : ""} tabindex="-1" @cancel=${this.stay}>
        <div class="badge">
          <rp-icon .path=${isNetworkDown ? mdiWifiOff : mdiHomeOffOutline}></rp-icon>
        </div>
        <div role="status">
          <h1>${texts.title}</h1>
          <p class="reason">${isNetworkDown ? texts.network : texts.server}</p>
        </div>
        <div class="details">
          <p class="state">
            ${isTrying ? texts.trying : `${texts.next_attempt} ${seconds} s`}
          </p>
          <p>${texts.last_attempt} ${this.time(outage.lastAttempt, true)}</p>
          <p>${texts.since} ${this.time(outage.since, false)} ${this.renderFailed()}</p>
        </div>
      </dialog>
    `;
  }

  private renderFailed(): string {
    const { failedAttempts } = this.outage;
    return `· ${this.texts.failed_attempts}: ${failedAttempts}`;
  }

  /** Like the clock of the room. */
  private time(at: number, hasSeconds: boolean): string {
    return new Date(at).toLocaleTimeString("de", {
      hour: "2-digit",
      minute: "2-digit",
      ...(hasSeconds && { second: "2-digit" }),
      ...(this.timeZone && { timeZone: this.timeZone }),
    });
  }

  private stay(event: Event): void {
    event.preventDefault();
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-offline": OfflineScreen;
  }
}
