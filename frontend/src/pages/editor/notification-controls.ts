import { css, html, LitElement, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { buttonReset } from "#shared/ui";
import { DEFAULTS, type SharedConfig } from "./protocol.generated";
import type { EditorTexts } from "./texts";
import "./stepper";

const times = [0, 5, 10, 15, 30];

@customElement("rp-notification-controls")
export class NotificationControls extends LitElement {
  static override styles = [
    buttonReset,
    css`
      :host {
        display: flex;
        flex-direction: column;
        gap: 8px;
        font-size: 13px;
        color: var(--rp-text-muted);
      }
      .row,
      .bar {
        display: flex;
        align-items: center;
        gap: 12px;
      }
      .bar {
        flex: 1;
        background: var(--rp-control);
        border-radius: 9px;
        padding: 2px;
        gap: 2px;
      }
      button {
        position: relative;
        overflow: hidden;
        flex: 1;
        height: 30px;
        text-align: center;
        border-radius: 7px;
        font-size: 12px;
        font-weight: 500;
      }
      button[aria-pressed="true"] {
        background: var(--rp-surface);
        border: 1px solid var(--rp-border);
        color: var(--rp-text);
      }
      .volume {
        padding: 1px 5px;
        gap: 4px;
      }
      .volume button {
        display: flex;
        align-items: center;
      }
      i {
        display: block;
        width: 100%;
        height: 10px;
        border-radius: 3px;
        background: var(--rp-control-active);
      }
      .filled i {
        background: var(--rp-accent);
      }
      .half i::before {
        content: "";
        display: block;
        width: 50%;
        height: 100%;
        background: var(--rp-accent);
        border-radius: 3px 0 0 3px;
      }
      rp-editor-stepper {
        align-self: flex-end;
      }
    `,
  ];
  @property({ attribute: false }) texts!: EditorTexts;
  @property({ attribute: false }) config!: SharedConfig;
  @property({ attribute: false }) volume = false;
  @state() private custom = false;

  private choose(event: Event) {
    const number = (event.currentTarget as HTMLElement).dataset["number"];
    this.custom = !number;
    if (number) this.announce(Number(number));
  }
  private change({ detail }: CustomEvent<number>) {
    this.custom = true;
    this.announce(detail);
  }
  private announce(value: number) {
    const detail = this.volume ? { announce_volume: value } : { openings_after: value };
    this.dispatchEvent(new CustomEvent("shared-changed", { detail }));
  }
  protected override render() {
    const { texts: t, volume } = this;
    const key = volume ? "announce_volume" : "openings_after";
    const value = this.config[key] ?? DEFAULTS.SharedConfig[key];
    const stepper = html`
      <rp-editor-stepper
        .value=${value}
        .label=${t[key]}
        .min=${volume ? 5 : 0}
        .max=${volume ? 100 : 60}
        .step=${5}
        .unit=${volume ? "%" : "min"}
        @number-changed=${this.change}
      ></rp-editor-stepper>
    `;
    if (volume)
      return html`
        ${t[key]}
        <div class="row">
          <div class="bar volume">
            ${Array.from({ length: 10 }, (_, i) => {
              const n = (i + 1) * 10;
              return html`
                <button
                  aria-label="${n} %"
                  title="${n} %"
                  class=${n <= value ? "filled" : n - value === 5 ? "half" : ""}
                  data-number=${n}
                  @click=${this.choose}
                >
                  <i></i>
                  <rp-ripple></rp-ripple>
                </button>
              `;
            })}
          </div>
          ${stepper}
        </div>
      `;
    const custom = this.custom || !times.includes(value);
    return html`
      ${t[key]}
      <div class="bar">
        ${[...times, undefined].map(
          (n) => html`
            <button
              aria-pressed=${n === undefined ? custom : !custom && value === n}
              data-number=${n ?? ""}
              @click=${this.choose}
            >
              ${n === undefined ? t.custom : n === 0 ? t.off : n === 30 ? "30 min" : n}
              <rp-ripple></rp-ripple>
            </button>
          `,
        )}
      </div>
      ${custom ? stepper : nothing}
    `;
  }
}
