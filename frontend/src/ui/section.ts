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
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 10px;
      min-height: 32px;
      padding: 0 4px 4px;
      color: var(--rp-text-muted);
      --rp-icon-size: 18px;
    }
    h2 {
      margin: 0;
      font-size: 14px;
      font-weight: 500;
    }
    .actions {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-left: auto;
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
