import { css, html, LitElement, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import "./icon";
import { buttonReset } from "./tokens";

/** `mdiChevronRight` */
const CHEVRON = "M8.59,16.58L13.17,12L8.59,7.41L10,6L16,12L10,18L8.59,16.58Z";

/**
 * Titled block with `actions` on the right. Fires `heading-pressed` if its heading
 * opens a popup.
 */
@customElement("rp-section")
export class Section extends LitElement {
  static override styles = [
    buttonReset,
    css`
    :host {
      display: block;
    }
    header {
      display: flex;
      align-items: center;
      gap: 10px;
      /* The same for every section, whatever is in it. */
      min-height: max(32px, var(--rp-button-height, 32px));
      padding: 0 4px 6px;
      color: var(--rp-heading-color, var(--rp-text-muted));
      --rp-icon-size: 18px;
    }
    h2 {
      margin: 0;
      white-space: nowrap;
      font-size: 14px;
      font-weight: 500;
    }
    .actions {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      margin-left: auto;
      white-space: nowrap;
    }
    button {
      display: flex;
      flex: 1 0 auto;
      align-items: center;
      gap: 10px;
      min-height: 32px;
      font-size: 14px;
      font-weight: 500;
    }
  `,
  ];

  @property({ attribute: false }) icon = "";
  @property({ attribute: false }) heading = "";
  @property({ attribute: false }) opensPopup = false;

  protected override render(): TemplateResult {
    return html`
      <header>
        <rp-icon .path=${this.icon}></rp-icon>
        ${
          this.opensPopup
            ? html`<button aria-haspopup="dialog" @click=${this.press}>
                ${this.heading}<rp-icon .path=${CHEVRON}></rp-icon>
              </button>`
            : html`<h2>${this.heading}</h2>`
        }
        <div class="actions"><slot name="actions"></slot></div>
      </header>
      <slot></slot>
    `;
  }

  private press(): void {
    this.dispatchEvent(new CustomEvent("heading-pressed"));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-section": Section;
  }
}
