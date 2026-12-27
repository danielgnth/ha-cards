import { css, html, LitElement, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { buttonReset } from "#shared/ui";

export interface ChoiceOption {
  readonly value: string;
  readonly label: string;
}

/** One of a few things, next to each other. Fires `choice-changed` with another value. */
@customElement("rp-editor-choice")
export class EditorChoice extends LitElement {
  static override styles = [
    buttonReset,
    css`
      div {
        display: flex;
        padding: 2px;
        border-radius: 18px;
        background: var(--rp-control);
      }
      button {
        position: relative;
        height: 32px;
        padding: 0 14px;
        overflow: hidden;
        border-radius: 16px;
        color: var(--secondary-text-color);
        font-size: 13px;
        font-weight: 500;
      }
      button[aria-checked="true"] {
        background: var(--primary-color);
        color: var(--text-primary-color, #ffffff);
      }
    `,
  ];

  @property({ attribute: false }) label = "";
  @property({ attribute: false }) options: readonly ChoiceOption[] = [];
  @property({ attribute: false }) value?: string;

  protected override render(): TemplateResult {
    return html`
      <div role="radiogroup" aria-label=${this.label}>
        ${this.options.map(
          ({ value, label }) => html`
            <button
              role="radio"
              aria-checked=${value === this.value}
              data-value=${value}
              @click=${this.choose}
            >
              ${label}<rp-ripple></rp-ripple>
            </button>
          `,
        )}
      </div>
    `;
  }

  private choose(event: Event): void {
    const detail = (event.currentTarget as HTMLElement).dataset["value"];
    if (detail === this.value) return;
    this.dispatchEvent(new CustomEvent("choice-changed", { detail }));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-choice": EditorChoice;
  }
}
