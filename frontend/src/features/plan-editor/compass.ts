import { css, html, LitElement, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { AreasTexts } from "#shared/areas-kit";
import { buttonReset } from "#shared/ui";

const STEP = 5;

/** Shows where north is, and turns it if one may. Fires `north-begin`, `north-change` and `north-end`. */
@customElement("rp-editor-compass")
export class EditorCompass extends LitElement {
  static override styles = [
    buttonReset,
    css`
      :host {
        position: absolute;
        top: 12px;
        right: 12px;
        touch-action: none;
      }
      button {
        width: 60px;
        height: 60px;
        border: 1px solid var(--ba-line);
        border-radius: 50%;
        background: var(--ba-card);
        color: var(--ba-sub);
        cursor: grab;
      }
      button:disabled {
        cursor: default;
        opacity: 0.75;
      }
      svg {
        display: block;
        width: 100%;
        height: 100%;
      }
      text {
        font-size: 12px;
        font-weight: 700;
        text-anchor: middle;
      }
    `,
  ];

  /** In degrees, clockwise from the top. */
  @property({ attribute: false }) north = 0;
  @property({ attribute: false }) isFixed = false;
  @property({ attribute: false }) texts!: AreasTexts;

  protected override render(): TemplateResult {
    const { north, texts } = this;
    return html`
      <button
        role="slider"
        title=${this.isFixed ? texts.ed_north_fixed : texts.ed_north_hint}
        aria-label=${texts.ed_north}
        aria-valuemin="0"
        aria-valuemax="359"
        aria-valuenow=${north}
        ?disabled=${this.isFixed}
        @pointerdown=${this.press}
        @pointermove=${this.turn}
        @pointerup=${this.release}
        @pointercancel=${this.release}
        @keydown=${this.key}
      >
        <svg viewBox="0 0 60 60" aria-hidden="true">
          <g transform="rotate(${north} 30 30)">
            <path d="M30 17 L36 33 L30 30 L24 33 Z" fill="var(--ba-pri)"></path>
            <path d="M30 47 L36 33 L30 30 L24 33 Z" fill="currentColor" opacity="0.4"></path>
            <text x="30" y="14" fill="currentColor" transform="rotate(${-north} 30 10)">N</text>
          </g>
        </svg>
      </button>
    `;
  }

  private press(event: PointerEvent): void {
    if (this.isFixed) return;
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
    this.dispatchEvent(new CustomEvent("north-begin"));
  }

  private turn(event: PointerEvent): void {
    const dial = event.currentTarget as Element;
    if (!dial.hasPointerCapture(event.pointerId)) return;
    const { left, top, width, height } = dial.getBoundingClientRect();
    const [x, y] = [event.clientX - left - width / 2, event.clientY - top - height / 2];
    // Near the middle, the direction would jump.
    if (Math.hypot(x, y) < 6) return;
    const step = event.altKey || event.metaKey || event.ctrlKey ? 1 : STEP;
    this.set(Math.round((Math.atan2(x, -y) * 180) / Math.PI / step) * step);
  }

  private release(event: PointerEvent): void {
    if ((event.currentTarget as Element).hasPointerCapture(event.pointerId))
      this.dispatchEvent(new CustomEvent("north-end"));
  }

  private key(event: KeyboardEvent): void {
    const by = { ArrowRight: STEP, ArrowUp: STEP, ArrowLeft: -STEP, ArrowDown: -STEP }[event.key];
    if (!by || this.isFixed) return;
    event.preventDefault();
    event.stopPropagation();
    this.dispatchEvent(new CustomEvent("north-begin"));
    this.set(this.north + by);
    this.dispatchEvent(new CustomEvent("north-end"));
  }

  private set(degrees: number): void {
    const detail = ((degrees % 360) + 360) % 360;
    if (detail !== this.north) this.dispatchEvent(new CustomEvent("north-change", { detail }));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-compass": EditorCompass;
  }
}
