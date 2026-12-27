import { css, html, LitElement, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { PairingRequest } from "#shared/domain";
import type { PairingGateway } from "#shared/gateway";
import { buttonReset, tokens } from "#shared/ui";
import { textsFor } from "./texts";

const POLL_MS = 2_000;
const RETRY_MS = 5_000;

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Shows the code that logs in this display. Fires `pairing-finished` when that
 * happened, or when somebody prefers to log in with a user name.
 */
@customElement("rp-pairing")
export class Pairing extends LitElement {
  static override styles = [
    tokens,
    buttonReset,
    css`
      :host {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        box-sizing: border-box;
        min-height: 100vh;
        padding: 16px;
        color: var(--rp-text);
        font-family: Roboto, system-ui, sans-serif;
        font-size: clamp(15px, 3vmin, 24px);
        line-height: 1.4;
        text-align: center;
        user-select: none;
        -webkit-user-select: none;
      }
      h1 {
        margin: 0;
        font-size: 1.5em;
        font-weight: 500;
      }
      .code {
        margin: 0.35em 0;
        min-height: 1.4em;
        font-size: clamp(56px, 17vmin, 150px);
        font-weight: 500;
        line-height: 1.4;
        letter-spacing: 0.04em;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      p {
        max-width: 32em;
        margin: 0;
        color: var(--rp-text-muted);
      }
      button {
        position: relative;
        margin-top: 1.5em;
        padding: 0.6em 1.2em;
        overflow: hidden;
        border-radius: 999px;
        color: var(--rp-accent);
      }
    `,
  ];

  @property({ attribute: false }) gateway?: PairingGateway;
  @property({ attribute: false }) slug = "";

  @state() private request?: PairingRequest;

  override connectedCallback(): void {
    super.connectedCallback();
    void this.pair();
  }

  protected override render(): TemplateResult {
    const texts = textsFor(this.request?.language ?? navigator.language);
    const code = this.request?.code ?? "";
    return html`
      <h1>${texts.title}</h1>
      <div class="code" role="status">${code.slice(0, 3)}&nbsp;${code.slice(3)}</div>
      <p>${texts.help}</p>
      <button @click=${this.finish}>
        ${texts.password}
        <rp-ripple></rp-ripple>
      </button>
    `;
  }

  /** Nobody presses reload on a wall, so this goes on until it works. */
  private async pair(): Promise<void> {
    while (this.isConnected && this.gateway) {
      try {
        const request = await this.gateway.request(this.slug);
        if (!request) return this.finish();
        this.request = request;
        if (await this.waitForLogin(this.gateway, request.secret)) return this.finish();
      } catch {
        // Home Assistant is starting or out of reach.
        await delay(RETRY_MS);
      }
    }
  }

  /** Resolves to `false` when the code is no longer valid and a new one is needed. */
  private async waitForLogin(gateway: PairingGateway, secret: string): Promise<boolean> {
    while (this.isConnected) {
      await delay(POLL_MS);
      if (!this.isConnected) break;
      const state = await gateway.claim(secret).catch(() => "waiting");
      if (state !== "waiting") return state === "paired";
    }
    return false;
  }

  private finish(): void {
    if (this.isConnected) this.dispatchEvent(new CustomEvent("pairing-finished"));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-pairing": Pairing;
  }
  interface HTMLElementEventMap {
    "pairing-finished": CustomEvent;
  }
}
