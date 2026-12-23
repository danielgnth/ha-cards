import { css, LitElement, type SVGTemplateResult, svg } from "lit";
import { customElement, property } from "lit/decorators.js";

@customElement("rp-icon")
export class Icon extends LitElement {
  static override styles = css`
    :host {
      display: inline-flex;
      width: var(--rp-icon-size, 24px);
      height: var(--rp-icon-size, 24px);
      flex: none;
    }
    svg {
      width: 100%;
      height: 100%;
      fill: currentColor;
      pointer-events: none;
    }
  `;

  @property({ attribute: false }) path = "";

  protected override render(): SVGTemplateResult {
    return svg`<svg viewBox="0 0 24 24" aria-hidden="true"><path d=${this.path}></path></svg>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-icon": Icon;
  }
}
