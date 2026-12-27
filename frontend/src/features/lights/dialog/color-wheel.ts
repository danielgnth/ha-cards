import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { HueSaturation } from "#shared/domain";
import { type Drag, startDrag } from "#shared/ui";

const DEGREES = 180 / Math.PI;

/**
 * Hue around the circle, saturation from its center. Fires `color-moved` with the
 * color while dragging, and `color-changed` with the final one.
 */
@customElement("rp-color-wheel")
export class ColorWheel extends LitElement {
  static override styles = css`
    :host {
      display: block;
    }
    .wheel {
      position: relative;
      width: 100%;
      height: 100%;
      border-radius: 50%;
      background:
        radial-gradient(closest-side, #ffffff, rgba(255, 255, 255, 0)),
        conic-gradient(from 90deg, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00);
      cursor: pointer;
      touch-action: none;
    }
    .rail {
      position: absolute;
      inset: 0;
      pointer-events: none;
      transition: transform 200ms ease-in-out;
    }
    .marker {
      position: absolute;
      top: -16px;
      left: -16px;
      box-sizing: border-box;
      width: 32px;
      height: 32px;
      border: 2px solid #ffffff;
      border-radius: 50%;
      transition: transform 100ms ease-in-out;
    }
    .dragging .rail {
      transition: none;
    }
    .dragging .marker {
      transform: translateY(-24px) scale(2.5);
    }
    .disabled {
      opacity: 0.4;
      pointer-events: none;
    }
  `;

  @property({ attribute: false }) value?: HueSaturation;
  @property({ attribute: false }) disabled = false;
  @property({ attribute: false }) label = "";

  @state() private dragged?: HueSaturation;
  private drag?: Drag | undefined;

  protected override render(): TemplateResult {
    const value = this.dragged ?? this.value;
    const classes = `${this.dragged ? "dragging" : ""} ${this.disabled ? "disabled" : ""}`;
    return html`
      <div
        class="wheel ${classes}"
        role="img"
        aria-label=${this.label}
        @pointerdown=${this.start}
        @pointermove=${this.move}
        @pointerup=${this.end}
        @pointercancel=${this.cancel}
        @lostpointercapture=${this.cancel}
      >
        ${value ? this.renderMarker(value) : nothing}
      </div>
    `;
  }

  private renderMarker([hue, saturation]: HueSaturation): TemplateResult {
    const angle = hue / DEGREES;
    const x = 50 + (Math.cos(angle) * saturation) / 2;
    const y = 50 + (Math.sin(angle) * saturation) / 2;
    const color = `hsl(${hue}, 100%, ${100 - saturation / 2}%)`;
    return html`
      <div class="rail" style="transform:translate(${x}%, ${y}%)">
        <div class="marker" style="background:${color}"></div>
      </div>
    `;
  }

  private colorAt(event: PointerEvent, drag: Drag): HueSaturation {
    const { x, y } = drag.position(event);
    const angle = Math.atan2(y - 0.5, x - 0.5) * DEGREES;
    const saturation = Math.min(100, Math.hypot(x - 0.5, y - 0.5) * 200);
    return [Math.round((angle + 360) % 360), Math.round(saturation)];
  }

  private start(event: PointerEvent): void {
    if (this.disabled || this.drag) return;
    this.drag = startDrag(event, event.currentTarget as Element);
    if (this.drag) this.dragged = this.colorAt(event, this.drag);
  }

  private move(event: PointerEvent): void {
    if (event.pointerId !== this.drag?.id) return;
    this.dragged = this.colorAt(event, this.drag);
    this.dispatchEvent(new CustomEvent("color-moved", { detail: this.dragged }));
  }

  private end(event: PointerEvent): void {
    if (event.pointerId !== this.drag?.id) return;
    const detail = this.colorAt(event, this.drag);
    this.cancel(event);
    this.dispatchEvent(new CustomEvent("color-changed", { detail }));
  }

  private cancel(event: PointerEvent): void {
    if (event.pointerId !== this.drag?.id) return;
    this.drag = undefined;
    this.dragged = undefined;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-color-wheel": ColorWheel;
  }
}
