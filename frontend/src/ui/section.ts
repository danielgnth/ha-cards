import { css, html, LitElement, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import "./icon";

/** Titled block. The `title` slot replaces the plain heading, `actions` sits on the right. */
@customElement("rp-section")
export class Section extends LitElement {
  static override styles = css`
    :host {
      display: block;
    }
    header {
      display: flex;
      align-items: center;
      gap: 10px;
      /* The same for every section, whatever is in it. */
      min-height: 32px;
      padding: 0 4px 6px;
      color: var(--rp-text-muted);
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
  `;

  @property({ attribute: false }) icon = "";
  @property({ attribute: false }) heading = "";

  protected override render(): TemplateResult {
    return html`
      <header>
        <rp-icon .path=${this.icon}></rp-icon>
        <slot name="title"><h2>${this.heading}</h2></slot>
        <div class="actions"><slot name="actions"></slot></div>
      </header>
      <slot></slot>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-section": Section;
  }
}
