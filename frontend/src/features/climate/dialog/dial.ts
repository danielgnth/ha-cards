import {
  css,
  html,
  LitElement,
  nothing,
  type SVGTemplateResult,
  svg,
  type TemplateResult,
} from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { pointerPosition } from "#ui";

/** The dial covers 270 degrees and is open at the bottom, as in Home Assistant. */
const SWEEP = 270;
const START = 135;
const RADIUS = 145;
const TRACK_LENGTH = (RADIUS * 2 * Math.PI * SWEEP) / 360;
const DEGREES = 180 / Math.PI;

const point = (angle: number): string => {
  const radians = angle / DEGREES;
  return `${RADIUS * Math.cos(radians)} ${RADIUS * Math.sin(radians)}`;
};
const ARC = `M ${point(0)} A ${RADIUS} ${RADIUS} 0 1 1 ${point(SWEEP)}`;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/**
 * The round slider of a thermostat. Fires `slider-moved` with the value while
 * dragging, and `slider-changed` with the final one.
 */
@customElement("rp-dial")
export class Dial extends LitElement {
  static override styles = css`
    :host {
      display: block;
    }
    svg {
      display: block;
      width: 100%;
      overflow: visible;
      pointer-events: none;
    }
    path {
      fill: none;
      stroke-linecap: round;
      stroke-width: 24px;
      transition:
        stroke 180ms ease-in-out,
        stroke-dasharray 300ms ease-in-out,
        stroke-dashoffset 300ms ease-in-out,
        opacity 180ms ease-in-out;
    }
    .dragging path {
      transition: none;
    }
    .background {
      stroke: var(--rp-text-muted);
      opacity: 0.2;
    }
    .reach {
      stroke: var(--dial-color);
      opacity: 0.5;
    }
    .active,
    .edge {
      stroke: var(--dial-color);
    }
    .current {
      stroke: var(--rp-text);
      stroke-width: 8px;
      opacity: 0.5;
    }
    .thumb {
      stroke: #ffffff;
      stroke-width: 18px;
    }
    .inactive .reach,
    .inactive .active {
      opacity: 0;
    }
    .touch {
      stroke: transparent;
      stroke-width: 56px;
      cursor: pointer;
      outline: none;
      pointer-events: stroke;
      touch-action: none;
    }
    .touch:focus-visible {
      stroke: var(--rp-control-active);
    }
    .disabled .touch {
      pointer-events: none;
    }
  `;

  @property({ attribute: false }) value?: number;
  @property({ attribute: false }) current?: number;
  @property({ attribute: false }) min = 7;
  @property({ attribute: false }) max = 35;
  @property({ attribute: false }) step = 0.5;
  /** Off, but it still shows its target. */
  @property({ attribute: false }) inactive = false;
  @property({ attribute: false }) disabled = false;
  @property({ attribute: false }) label = "";
  @property({ attribute: false }) format: (value: number) => string = String;

  @state() private dragged?: number;
  private pointer?: number;

  protected override render(): TemplateResult {
    const { min, max } = this;
    const value = this.dragged ?? this.value;
    const classes = [
      this.dragged === undefined ? "" : "dragging",
      this.inactive ? "inactive" : "",
      this.disabled ? "disabled" : "",
    ].join(" ");
    return html`
      <svg viewBox="0 0 320 320" class=${classes}>
        <g transform="translate(160 160) rotate(${START})">
          <path class="background" d=${ARC}></path>
          ${value === undefined ? nothing : this.renderValue(value)}
          <path
            class="touch"
            d=${ARC}
            role="slider"
            tabindex=${this.disabled ? -1 : 0}
            aria-label=${this.label}
            aria-disabled=${this.disabled}
            aria-valuemin=${min}
            aria-valuemax=${max}
            aria-valuenow=${value ?? min}
            aria-valuetext=${value === undefined ? nothing : this.format(value)}
            @pointerdown=${this.start}
            @pointermove=${this.move}
            @pointerup=${this.end}
            @pointercancel=${this.cancel}
            @keydown=${this.press}
          ></path>
        </g>
      </svg>
    `;
  }

  private renderValue(value: number): SVGTemplateResult {
    const { min, current } = this;
    // The bright part is what is still missing to the target.
    const isBelow = current !== undefined && current < value;
    const showCurrent = isBelow && current >= min;
    return svg`
      ${this.renderPart("reach", min, value)}
      ${this.renderPart("active", isBelow ? current : value, value)}
      ${showCurrent ? this.renderPart("current", current, current) : nothing}
      ${this.renderPart("edge", value, value)}
      ${this.renderPart("thumb", value, value)}
    `;
  }

  /** Dashes are used to draw a part, because their length can be animated. */
  private renderPart(name: string, from: number, to: number): SVGTemplateResult {
    const start = this.share(from) * TRACK_LENGTH;
    const length = Math.max(0, this.share(to) * TRACK_LENGTH - start);
    return svg`<path
      class=${name}
      d=${ARC}
      stroke-dasharray="${length} ${TRACK_LENGTH * 2}"
      stroke-dashoffset=${-start}
    ></path>`;
  }

  private share(value: number): number {
    return clamp((value - this.min) / (this.max - this.min || 1), 0, 1);
  }

  private stepped(value: number): number {
    const steps = Math.round((value - this.min) / this.step);
    return Number(clamp(this.min + steps * this.step, this.min, this.max).toFixed(2));
  }

  private valueAt(event: PointerEvent): number {
    const drawing = this.shadowRoot?.querySelector("svg") ?? this;
    const { x, y } = pointerPosition(event, drawing);
    const angle = Math.atan2(y - 0.5, x - 0.5) * DEGREES;
    // Halfway through the gap at the bottom, it jumps from one end to the other.
    const gap = (360 - SWEEP) / 2;
    const along = ((angle - START + gap + 720) % 360) - gap;
    return this.stepped(this.min + clamp(along / SWEEP, 0, 1) * (this.max - this.min));
  }

  private start(event: PointerEvent): void {
    if (this.disabled || !event.isPrimary || event.button !== 0) return;
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
    this.pointer = event.pointerId;
  }

  private move(event: PointerEvent): void {
    if (event.pointerId !== this.pointer) return;
    this.dragged = this.valueAt(event);
    this.dispatchEvent(new CustomEvent("slider-moved", { detail: this.dragged }));
  }

  private end(event: PointerEvent): void {
    if (event.pointerId !== this.pointer) return;
    const value = this.valueAt(event);
    this.cancel(event);
    this.commit(value);
  }

  private cancel(event: PointerEvent): void {
    if (event.pointerId !== this.pointer) return;
    this.pointer = undefined;
    this.dragged = undefined;
    this.dispatchEvent(new CustomEvent("slider-moved"));
  }

  private press(event: KeyboardEvent): void {
    const direction = KEYS.get(event.key);
    if (direction === undefined || this.disabled) return;
    event.preventDefault();
    this.commit(this.stepped((this.value ?? this.min) + direction * this.step));
  }

  private commit(value: number): void {
    this.value = value;
    this.dispatchEvent(new CustomEvent("slider-changed", { detail: value }));
  }
}

const KEYS: ReadonlyMap<string, number> = new Map([
  ["ArrowUp", 1],
  ["ArrowRight", 1],
  ["ArrowDown", -1],
  ["ArrowLeft", -1],
]);

declare global {
  interface HTMLElementTagNameMap {
    "rp-dial": Dial;
  }
}
