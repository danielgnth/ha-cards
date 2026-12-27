import { mdiCheck, mdiClose } from "@mdi/js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { buttonReset } from "#shared/ui";
import type { DraftItem } from "./protocol.generated";
import type { EditorTexts } from "./texts";

export type Color = NonNullable<DraftItem["color"]>;

/** Material colors, in shades that stay readable on the dark cards of a display. */
const COLORS: readonly (readonly [name: keyof EditorTexts, color: Color])[] = [
  ["color_yellow", [255, 235, 59]],
  ["color_amber", [255, 193, 7]],
  ["color_orange", [255, 152, 0]],
  ["color_coral", [255, 112, 67]],
  ["color_red", [239, 83, 80]],
  ["color_pink", [240, 98, 146]],
  ["color_purple", [186, 104, 200]],
  ["color_violet", [149, 117, 205]],
  ["color_indigo", [121, 134, 203]],
  ["color_blue", [33, 150, 243]],
  ["color_sky", [79, 195, 247]],
  ["color_cyan", [0, 188, 212]],
  ["color_teal", [38, 166, 154]],
  ["color_green", [102, 187, 106]],
  ["color_lime", [174, 213, 129]],
  ["color_sand", [255, 213, 170]],
  ["color_gray", [189, 189, 189]],
];

/** Colors from before there was a selection count as the one they look like. */
const isAlike = (one: Color, other: Color): boolean =>
  one.reduce((sum, channel, index) => sum + Math.abs(channel - (other[index] ?? 0)), 0) <= 30;

/** Colors that go well together. Fires `color-selected`, with `undefined` for none. */
@customElement("rp-editor-color")
export class ColorSelect extends LitElement {
  static override styles = [
    buttonReset,
    css`
      :host {
        display: block;
        margin-top: 20px;
      }
      .label {
        margin-bottom: 8px;
        color: var(--secondary-text-color);
        font-size: 12px;
      }
      .colors {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }
      button {
        display: flex;
        align-items: center;
        justify-content: center;
        box-sizing: border-box;
        width: 36px;
        height: 36px;
        border-radius: 50%;
        background: var(--swatch);
        color: #1c1c1c;
        --rp-icon-size: 20px;
      }
      .none {
        border: 1px dashed var(--secondary-text-color);
        color: var(--secondary-text-color);
      }
      .none[aria-checked="true"] {
        border: 2px solid var(--primary-color);
        color: var(--primary-color);
      }
    `,
  ];

  @property({ attribute: false }) texts!: EditorTexts;
  @property({ attribute: false }) value?: Color;

  protected override render(): TemplateResult {
    const { texts, value } = this;
    const chosen = value && COLORS.find(([, color]) => isAlike(color, value))?.[1];
    return html`
      <div class="label" id="label">${texts.color}</div>
      <div class="colors" role="radiogroup" aria-labelledby="label">
        <button
          class="none"
          role="radio"
          aria-checked=${value === undefined}
          aria-label=${texts.color_none}
          title=${texts.color_none}
          @click=${this.clear}
        >
          <rp-icon .path=${mdiClose}></rp-icon>
        </button>
        ${COLORS.map(([name, color]) => this.renderColor(texts[name], color, color === chosen))}
        ${value && !chosen ? this.renderColor(texts.color_own, value, true) : nothing}
      </div>
    `;
  }

  private renderColor(name: string, color: Color, isChosen: boolean): TemplateResult {
    return html`
      <button
        role="radio"
        aria-checked=${isChosen}
        aria-label=${name}
        title=${name}
        data-color=${color.join()}
        style="--swatch:rgb(${color.join()})"
        @click=${this.choose}
      >
        ${isChosen ? html`<rp-icon .path=${mdiCheck}></rp-icon>` : nothing}
      </button>
    `;
  }

  private choose(event: Event): void {
    const { color = "" } = (event.currentTarget as HTMLElement).dataset;
    this.select(color.split(",").map(Number) as unknown as Color);
  }

  private clear(): void {
    this.select(undefined);
  }

  private select(detail: Color | undefined): void {
    this.dispatchEvent(new CustomEvent("color-selected", { detail }));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-color": ColorSelect;
  }
}
