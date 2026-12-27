import { mdiClockOutline, mdiClockRemoveOutline } from "@mdi/js";
import { html, LitElement, nothing, svg } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { buttonReset } from "#shared/ui";
import { layoutStyles } from "./layout-styles";
import { DEFAULTS, type SharedConfig } from "./protocol.generated";
import type { EditorTexts } from "./texts";
import "./stepper";

const defaults = DEFAULTS.SharedConfig;
const settings = {
  top_spacing: [0, defaults.top_spacing, 16, 40],
  section_spacing: [6, defaults.section_spacing, 24, 40],
  popup_spacing: [12, defaults.popup_spacing, 48, 120],
  tab_size: [28, defaults.tab_size, 48, 72],
  button_size: [26, defaults.button_size, 44, 72],
} as const;
export type Measure = keyof typeof settings;
export type LayoutKey = Measure | "clock";

/** Click a part of the drawing, then choose its size below. Fires `shared-changed`. */
@customElement("rp-editor-layout")
export class EditorLayout extends LitElement {
  static override styles = [buttonReset, layoutStyles];
  @property({ attribute: false }) texts!: EditorTexts;
  @property({ attribute: false }) values: SharedConfig = {};
  @state() private selected: LayoutKey = "section_spacing";
  @state() private custom = false;

  private value<K extends LayoutKey>(key: K) {
    return this.values[key] ?? defaults[key];
  }
  private control(name: LayoutKey, style = "band") {
    const { texts: t, selected: key } = this;
    const value = this.value(name);
    const max = name === "popup_spacing" ? 120 : 40;
    const height =
      typeof value === "boolean"
        ? 28
        : style === "band"
          ? 28 + Math.round((12 * value) / max)
          : 26 + Math.round((value - 24) / 4);
    return html`
      <button
        class=${style}
        data-field=${name}
        aria-pressed=${key === name}
        style="min-height:${height}px"
        @click=${this.select}
      >
        ${
          name === "clock"
            ? html`
                <i></i>
                ${t.group_clock}
                <strong>${value ? "12:26" : t.off}</strong>
              `
            : html`
                ${
                  name === "tab_size"
                    ? html`
                        <i></i>
                      `
                    : nothing
                }${t[name]}
                <strong>${value} px</strong>
              `
        }
        <rp-ripple></rp-ripple>
      </button>
    `;
  }
  protected override render() {
    const { selected: key, texts: t } = this;
    return html`
      <div class="panel">
        ${this.control("top_spacing")}
        <div class="row top">
          ${this.control("tab_size", "pill")}${this.control("clock", this.value("clock") ? "time on" : "time")}
        </div>
        <div class="block">
          ${t.scenes}
          <div class="boxes">
            <i></i>
            <i></i>
            <i></i>
            <i></i>
          </div>
        </div>
        ${this.control("section_spacing")}
        <div class="block">
          <div class="row">${t.lights}${this.control("button_size", "pill")}</div>
          <div class="boxes">
            <i></i>
            <i></i>
          </div>
        </div>
        ${this.control("popup_spacing")}
      </div>
      <h3>${key === "clock" ? t.group_clock : t[key]}</h3>
      ${key === "clock" ? this.clock() : this.tiles(key)}
    `;
  }
  private clock() {
    return html`
      <div class="tiles clock">
        ${[true, false].map(
          (value) => html`
            <button
              aria-pressed=${value === this.value("clock")}
              data-preset=${value}
              @click=${this.choose}
            >
              <rp-icon .path=${value ? mdiClockOutline : mdiClockRemoveOutline}></rp-icon>
              ${value ? this.texts.shown : this.texts.hidden}
              <rp-ripple></rp-ripple>
            </button>
          `,
        )}
      </div>
    `;
  }
  private tiles(key: Measure) {
    const { texts: t } = this;
    const [first, normal, last, max] = settings[key];
    const sizes = key === "tab_size" || key === "button_size";
    const labels = sizes
      ? [t.small, t.medium, t.large, t.custom]
      : [t.compact, t.normal, t.roomy, t.custom];
    const value = this.value(key);
    const values: number[] = [first, normal, last];
    const custom = this.custom || !values.includes(value);
    return html`
      <div class="tiles">
        ${labels.map((label, i) => {
          const preset = values[i];
          return html`
            <button
              aria-pressed=${preset === undefined ? custom : !custom && value === preset}
              data-preset=${preset ?? ""}
              @click=${this.choose}
            >
              ${picture(i, sizes)}${label}
              <rp-ripple></rp-ripple>
            </button>
          `;
        })}
      </div>
      ${
        custom
          ? html`
              <div class="row custom">
                ${t[key]}
                <rp-editor-stepper
                  .label=${t[key]}
                  .value=${value}
                  .min=${sizes ? 24 : 0}
                  .max=${max}
                  @number-changed=${this.adjust}
                ></rp-editor-stepper>
              </div>
            `
          : nothing
      }
    `;
  }
  private choose(event: Event) {
    const preset = (event.currentTarget as HTMLElement).dataset["preset"];
    this.custom = !preset;
    if (preset)
      this.change({
        [this.selected]: this.selected === "clock" ? preset === "true" : Number(preset),
      });
  }
  private adjust({ detail }: CustomEvent<number>) {
    this.custom = true;
    this.change({ [this.selected]: detail });
  }
  private select(event: Event) {
    const key = (event.currentTarget as HTMLElement).dataset["field"] as LayoutKey;
    if (this.selected !== key) this.custom = false;
    this.selected = key;
    this.dispatchEvent(
      new CustomEvent("layout-selected", { detail: key, bubbles: true, composed: true }),
    );
  }
  private change(detail: SharedConfig) {
    this.dispatchEvent(new CustomEvent("shared-changed", { detail }));
  }
}

function picture(i: number, sizes: boolean) {
  const h = 8 - i * 2;
  const r = 4 + i * 2;
  return svg`<svg viewBox="0 0 48 36" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5">
 ${
   i === 3
     ? [20, 30, 24].map(
         (x, j) =>
           svg`<path d="M12 ${11 + j * 7}h24"/><circle cx=${x} cy=${11 + j * 7} r="2.5" fill="var(--rp-surface)"/>`,
       )
     : sizes
       ? svg`<rect x=${14 - r} y=${18 - r} width=${20 + r * 2} height=${r * 2} rx=${r} fill="currentColor" fill-opacity=".14"/><circle cx="18" cy="18" r=${r / 2}/><path d="M24 18h8"/>`
       : [0, 1, 2].map(
           (j) =>
             svg`<rect x="6" y=${3 + 2 * i + j * (11 - i)} width="36" height=${h} rx="2" fill="currentColor" fill-opacity=${j === 0 ? 0.14 : 0}/>`,
         )
 }
 </svg>`;
}
declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-layout": EditorLayout;
  }
}
