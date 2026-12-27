import { css, html, LitElement, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { AreasTexts } from "#shared/areas-kit";
import type { RoofColor } from "#shared/domain";
import { buttonReset } from "#shared/ui";

const COLORS: Readonly<Record<RoofColor, string>> = {
  brown: "#86756b",
  red: "#a8664f",
  anthracite: "#4d5156",
  gray: "#9a9995",
  green: "#6f9284",
  light: "#cdc8be",
};

/** The colors a roof can have. Fires `color-change`. */
@customElement("rp-roof-colors")
export class RoofColors extends LitElement {
  static override styles = [
    buttonReset,
    css`
      :host {
        display: flex;
        gap: 2px;
      }
      button {
        padding: 2px;
        border: 2px solid transparent;
        border-radius: 50%;
      }
      button[aria-pressed="true"] {
        border-color: var(--ba-pri);
      }
      i {
        display: block;
        width: 20px;
        height: 20px;
        border-radius: 50%;
        background: var(--color);
      }
    `,
  ];

  @property({ attribute: false }) color: RoofColor = "brown";
  @property({ attribute: false }) texts!: AreasTexts;

  protected override render(): TemplateResult[] {
    const { texts } = this;
    return (Object.keys(COLORS) as RoofColor[]).map(
      (color) => html`
        <button
          title=${texts[`roof_color_${color}`]}
          aria-label=${texts[`roof_color_${color}`]}
          aria-pressed=${color === this.color}
          data-color=${color}
          @click=${this.choose}
        >
          <i style="--color:${COLORS[color]}"></i>
        </button>
      `,
    );
  }

  private choose(event: Event): void {
    const detail = (event.currentTarget as HTMLElement).dataset["color"] as RoofColor;
    this.dispatchEvent(new CustomEvent<RoofColor>("color-change", { detail }));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-roof-colors": RoofColors;
  }
}
