import { mdiPower } from "@mdi/js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { buttonReset } from "#shared/ui";

export interface Choice {
  readonly value: string;
  readonly icon: string;
  readonly label: string;
  /** Background while chosen. Without it, the color of the text. */
  readonly color?: string;
}

const BUTTON_PX = 48;

/**
 * The round buttons at the bottom of a popup: a power button and choices, with a
 * marker that slides to the chosen one. Fires `power-pressed` and `choice-pressed`.
 */
@customElement("rp-button-group")
export class ButtonGroup extends LitElement {
  static override styles = [
    buttonReset,
    css`
      :host {
        position: relative;
        display: flex;
        border-radius: 28px;
        background: var(--rp-control);
      }
      button {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 48px;
        height: 48px;
        overflow: hidden;
        border-radius: 50%;
        transition: color 180ms ease-in-out;
      }
      button[aria-checked="true"] {
        color: var(--choice-text, var(--rp-surface));
      }
      button:disabled {
        opacity: 0.4;
      }
      .separator {
        width: 1px;
        margin: 4px 1px;
        background: var(--rp-control-active);
      }
      .choices {
        position: relative;
        display: flex;
      }
      .thumb {
        position: absolute;
        top: 4px;
        left: 4px;
        width: 40px;
        height: 40px;
        border-radius: 50%;
        transition:
          transform 180ms ease-in-out,
          background-color 180ms ease-in-out,
          opacity 180ms ease-in-out;
      }
    `,
  ];

  /** `undefined` for things that cannot be switched. */
  @property({ attribute: false }) isOn?: boolean;
  @property({ attribute: false }) powerLabel = "";
  @property({ attribute: false }) choices: readonly Choice[] = [];
  @property({ attribute: false }) value?: string;
  @property({ attribute: false }) disabled = false;

  protected override render(): TemplateResult {
    const { choices, isOn } = this;
    const chosen = choices.findIndex((choice) => choice.value === this.value);
    const color = choices[chosen]?.color;
    return html`
      ${
        isOn === undefined
          ? nothing
          : html`<button
              aria-label=${this.powerLabel}
              aria-pressed=${isOn}
              ?disabled=${this.disabled}
              @click=${this.pressPower}
            >
              <rp-icon .path=${mdiPower}></rp-icon><rp-ripple></rp-ripple>
            </button>`
      }
      ${isOn === undefined || choices.length === 0 ? nothing : html`<span class="separator"></span>`}
      ${
        choices.length === 0
          ? nothing
          : html`<div
              class="choices"
              role="radiogroup"
              style=${color ? "--choice-text:#ffffff" : nothing}
            >
              <span
                class="thumb"
                style="transform:translateX(${Math.max(0, chosen) * BUTTON_PX}px);opacity:${
                  chosen < 0 ? 0 : 1
                };background-color:${color ?? "var(--rp-text)"}"
              ></span>
              ${choices.map((choice) => this.renderChoice(choice))}
            </div>`
      }
    `;
  }

  private renderChoice({ value, icon, label }: Choice): TemplateResult {
    return html`
      <button
        role="radio"
        aria-label=${label}
        aria-checked=${value === this.value}
        data-value=${value}
        ?disabled=${this.disabled}
        @click=${this.pressChoice}
      >
        <rp-icon .path=${icon}></rp-icon><rp-ripple></rp-ripple>
      </button>
    `;
  }

  private pressPower(): void {
    this.dispatchEvent(new CustomEvent("power-pressed"));
  }

  private pressChoice(event: Event): void {
    const detail = (event.currentTarget as HTMLElement).dataset["value"];
    this.dispatchEvent(new CustomEvent("choice-pressed", { detail }));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-button-group": ButtonGroup;
  }
}
