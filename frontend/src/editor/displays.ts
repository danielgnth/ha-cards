import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { tokens } from "#ui";
import { type EditorGateway, errorCode } from "./editor-gateway";
import type { Display } from "./protocol.generated";
import { type EditorTexts, errorText } from "./texts";

const CODE_LENGTH = 6;

/** Logs displays in with the code they show, and out again. */
@customElement("rp-editor-displays")
export class EditorDisplays extends LitElement {
  static override styles = [
    tokens,
    css`
      :host {
        display: block;
      }
      ha-card {
        padding: 16px;
      }
      h2 {
        margin: 0;
        font-size: 18px;
        font-weight: 500;
      }
      p {
        max-width: 70ch;
        margin: 8px 0 16px;
        color: var(--secondary-text-color);
      }
      form {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 12px;
      }
      input {
        box-sizing: border-box;
        width: 9em;
        height: 48px;
        padding: 0 12px;
        border: 1px solid var(--divider-color);
        border-radius: 12px;
        background: var(--primary-background-color);
        color: inherit;
        font: inherit;
        font-size: 22px;
        letter-spacing: 0.1em;
        font-variant-numeric: tabular-nums;
      }
      input:focus {
        outline: none;
        border-color: var(--primary-color);
      }
      ha-alert {
        display: block;
        margin-top: 12px;
      }
      ul {
        margin: 16px 0 0;
        padding: 0;
        list-style: none;
      }
      li {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 8px 0;
        border-top: 1px solid var(--divider-color);
      }
      li div {
        flex: 1;
        min-width: 0;
      }
      small {
        display: block;
        color: var(--secondary-text-color);
      }
    `,
  ];

  @property({ attribute: false }) texts!: EditorTexts;
  @property({ attribute: false }) gateway!: EditorGateway;
  @property({ attribute: false }) language = "en";

  @state() private displays: readonly Display[] = [];
  @state() private notice?: { readonly type: "success" | "error"; readonly text: string };
  @state() private isPairing = false;
  /** The display whose removal has to be confirmed. */
  @state() private removing?: string;

  @query("input") private input!: HTMLInputElement;

  protected override firstUpdated(): void {
    this.input.focus();
    void this.attempt(() => this.load());
  }

  protected override render(): TemplateResult {
    const { texts, notice } = this;
    return html`
      <ha-card>
        <h2>${texts.displays}</h2>
        <p>${texts.displays_help}</p>
        <form @submit=${this.pair}>
          <input
            aria-label=${texts.displays_code}
            placeholder="123 456"
            inputmode="numeric"
            autocomplete="off"
            maxlength="7"
            @input=${this.clearNotice}
          />
          <ha-button ?disabled=${this.isPairing} @click=${this.pair}>
            ${texts.displays_pair}
          </ha-button>
        </form>
        ${notice ? html`<ha-alert alert-type=${notice.type}>${notice.text}</ha-alert>` : nothing}
        ${
          this.displays.length > 0
            ? html`<ul>
                ${this.displays.map((display) => this.renderDisplay(display))}
              </ul>`
            : nothing
        }
      </ha-card>
    `;
  }

  private renderDisplay({ id, name, address, last_used }: Display): TemplateResult {
    const { texts } = this;
    const lastUsed =
      last_used &&
      `${texts.displays_last_used}: ${new Date(last_used).toLocaleString(this.language, {
        dateStyle: "medium",
        timeStyle: "short",
      })}`;
    return html`
      <li>
        <div>
          ${name}
          <small>${[address, lastUsed].filter(Boolean).join(" · ")}</small>
        </div>
        <ha-button appearance="plain" variant="danger" data-id=${id} @click=${this.logOut}>
          ${this.removing === id ? texts.displays_remove_confirm : texts.displays_remove}
        </ha-button>
      </li>
    `;
  }

  private async load(): Promise<void> {
    this.displays = await this.gateway.displays();
  }

  private clearNotice(): void {
    this.notice = undefined;
  }

  private async pair(event: Event): Promise<void> {
    event.preventDefault();
    const code = this.input.value.replace(/\D/g, "");
    if (this.isPairing) return;
    if (code.length !== CODE_LENGTH) {
      this.input.focus();
      return;
    }
    this.isPairing = true;
    await this.attempt(async () => {
      const { name } = await this.gateway.pairDisplay(code);
      this.input.value = "";
      this.notice = { type: "success", text: `${this.texts.displays_paired} ${name}` };
      await this.load();
    });
    this.isPairing = false;
  }

  private async logOut(event: Event): Promise<void> {
    const { id } = (event.currentTarget as HTMLElement).dataset;
    if (!id) return;
    if (this.removing !== id) {
      this.removing = id;
      return;
    }
    this.removing = undefined;
    this.notice = undefined;
    await this.attempt(() => this.gateway.removeDisplay(id));
    await this.attempt(() => this.load());
  }

  private async attempt(action: () => Promise<void>): Promise<void> {
    try {
      await action();
    } catch (error) {
      this.notice = { type: "error", text: errorText(this.texts, errorCode(error)) };
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-displays": EditorDisplays;
  }
}
