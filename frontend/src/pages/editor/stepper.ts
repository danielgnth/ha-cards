import { css, html, LitElement, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import { buttonReset } from "#shared/ui";

/** Native number editing, including arrow keys. Commit typed values on Enter or blur. */
@customElement("rp-editor-stepper")
export class EditorStepper extends LitElement {
  static override styles = [
    buttonReset,
    css`
      :host {
        display: inline-flex;
        align-items: center;
        height: 32px;
        border: 1px solid var(--rp-border);
        border-radius: 8px;
        font-size: 13px;
        font-weight: 500;
        background: var(--rp-surface);
      }
      button {
        position: relative;
        width: 32px;
        height: 100%;
        text-align: center;
        color: var(--rp-text-muted);
        font-size: 18px;
        border-radius: 8px;
        overflow: hidden;
      }
      button:hover {
        background: var(--rp-control);
      }
      button:disabled {
        opacity: 0.35;
      }
      label {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 4px;
        padding: 0 6px;
        border-left: 1px solid var(--rp-border);
        border-right: 1px solid var(--rp-border);
        color: var(--rp-text-muted);
      }
      input {
        font: inherit;
        color: var(--rp-text);
        background: none;
        width: 3.5ch;
        border: 0;
        text-align: right;
        font-variant-numeric: tabular-nums;
        appearance: textfield;
        padding: 0;
      }
      input::-webkit-inner-spin-button,
      input::-webkit-outer-spin-button {
        appearance: none;
        margin: 0;
      }
    `,
  ];
  @property({ attribute: false }) label = "";
  @property({ attribute: false }) unit = "px";
  @property({ attribute: false }) value = 0;
  @property({ attribute: false }) min = 0;
  @property({ attribute: false }) max = 40;
  @property({ attribute: false }) step = 2;

  protected override render(): TemplateResult {
    const { min, max, step, value, label } = this;
    const button = (dir: number, sign: string) => html`
      <button
        aria-label="${label} ${sign}"
        ?disabled=${dir < 0 ? value <= min : value >= max}
        data-dir=${dir}
        @click=${this.adjust}
      >
        ${sign}
        <rp-ripple></rp-ripple>
      </button>
    `;
    return html`
      ${button(-1, "−")}
      <label>
        <input
          aria-label=${label}
          type="number"
          inputmode="numeric"
          min=${min}
          max=${max}
          step=${step}
          .value=${live(String(value))}
          @change=${this.change}
          @keydown=${this.key}
        />
        ${this.unit}
      </label>
      ${button(1, "+")}
    `;
  }
  private adjust(event: Event) {
    this.commit(
      this.value + Number((event.currentTarget as HTMLElement).dataset["dir"]) * this.step,
    );
  }
  private key(event: KeyboardEvent): void {
    const input = event.currentTarget as HTMLInputElement;
    if (event.key === "Enter") input.blur();
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const current = Number.isFinite(input.valueAsNumber) ? input.valueAsNumber : this.value;
      input.value = String(
        this.commit(current + (event.key === "ArrowUp" ? this.step : -this.step)),
      );
    }
  }
  private change(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    input.value = String(this.commit(input.valueAsNumber));
  }
  private commit(raw: number): number {
    if (!Number.isFinite(raw)) return this.value;
    const detail = Math.max(
      this.min,
      Math.min(this.max, this.min + Math.round((raw - this.min) / this.step) * this.step),
    );
    if (detail !== this.value) this.dispatchEvent(new CustomEvent("number-changed", { detail }));
    return detail;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-stepper": EditorStepper;
  }
}
