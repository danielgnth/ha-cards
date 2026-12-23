import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { styleMap } from "lit/directives/style-map.js";
import { pointerPosition } from "#ui";

/** Less movement is a tap: the bar then moves there instead of jumping. */
const DRAG_THRESHOLD_PX = 10;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/**
 * The large vertical slider of Home Assistant's popups. Fires `slider-moved` with
 * the value while dragging, and `slider-changed` with the final one.
 */
@customElement("rp-slider")
export class Slider extends LitElement {
  static override styles = css`
    :host {
      position: relative;
      display: block;
      width: 130px;
      --handle-space: 36px;
      --cursor-size: 32px;
    }
    .track {
      position: relative;
      height: 100%;
      overflow: hidden;
      border-radius: 36px;
      cursor: pointer;
      outline: none;
      touch-action: none;
    }
    .track:focus-visible {
      outline: 2px solid var(--slider-color);
      outline-offset: 2px;
    }
    .background,
    .bar,
    .cursor,
    .tooltip-rail {
      position: absolute;
      inset: 0;
    }
    .background {
      background: var(--slider-background, var(--slider-color));
      opacity: var(--slider-background-opacity, 0.2);
      transition: background-color 180ms ease-in-out;
    }
    .bar {
      border-radius: 8px;
      background: var(--slider-color);
      transform: translate3d(0, calc((1 - var(--position)) * (100% - var(--handle-space))), 0);
      transition:
        transform 180ms ease-in-out,
        background-color 180ms ease-in-out;
    }
    .bar.empty {
      transform: translate3d(0, 100%, 0);
    }
    .bar::after,
    .cursor div::after {
      content: "";
      position: absolute;
      left: 25%;
      width: 50%;
      height: 4px;
      border-radius: 4px;
      background: #ffffff;
    }
    .bar::after {
      top: 16px;
    }
    .cursor {
      transform: translate3d(0, calc((1 - var(--position)) * (100% - var(--cursor-size))), 0);
      transition: transform 180ms ease-in-out;
    }
    .cursor div {
      position: relative;
      height: var(--cursor-size);
      border-radius: 4px;
      background: #ffffff;
    }
    .cursor div::after {
      top: 14px;
      background: #727272;
    }
    .tooltip-rail {
      right: 100%;
      left: auto;
      transform: translate3d(0, calc((1 - var(--position)) * (100% - var(--handle-space))), 0);
      opacity: 0;
      pointer-events: none;
      transition: opacity 180ms ease-in-out;
    }
    .tooltip {
      position: absolute;
      top: 0;
      right: 8px;
      padding: 4px 8px;
      border: 1px solid var(--rp-border);
      border-radius: 12px;
      background: var(--rp-background);
      font-size: 20px;
      white-space: nowrap;
    }
    .dragging .bar,
    .dragging .cursor {
      transition: none;
    }
    .dragging .tooltip-rail {
      opacity: 1;
    }
    .disabled {
      opacity: 0.4;
      pointer-events: none;
    }
  `;

  /** `undefined` shows an empty slider. */
  @property({ attribute: false }) value?: number;
  @property({ attribute: false }) min = 0;
  @property({ attribute: false }) max = 100;
  /** A bar filled from the bottom, or a cursor on a background that shows the values. */
  @property({ attribute: false }) kind: "bar" | "cursor" = "bar";
  /** Puts the smallest value at the top. */
  @property({ attribute: false }) inverted = false;
  @property({ attribute: false }) disabled = false;
  @property({ attribute: false }) label = "";
  @property({ attribute: false }) format: (value: number) => string = String;

  @state() private dragged?: number;
  private press?: { readonly id: number; readonly x: number; readonly y: number };

  protected override render(): TemplateResult {
    const value = this.dragged ?? this.value;
    const share = ((value ?? this.min) - this.min) / (this.max - this.min || 1);
    const position = clamp(this.inverted ? 1 - share : share, 0, 1);
    const text = value === undefined ? "" : this.format(value);
    const classes = `${this.dragged === undefined ? "" : "dragging"} ${this.disabled ? "disabled" : ""}`;
    return html`
      <div class=${classes} style=${styleMap({ height: "100%", "--position": String(position) })}>
        <div
          class="track"
          role="slider"
          tabindex=${this.disabled ? -1 : 0}
          aria-label=${this.label}
          aria-orientation="vertical"
          aria-disabled=${this.disabled}
          aria-valuemin=${this.min}
          aria-valuemax=${this.max}
          aria-valuenow=${value ?? this.min}
          aria-valuetext=${text || nothing}
          @pointerdown=${this.start}
          @pointermove=${this.move}
          @pointerup=${this.end}
          @pointercancel=${this.cancel}
          @keydown=${this.step}
        >
          <div class="background"></div>
          ${
            this.kind === "bar"
              ? html`<div class="bar ${value === undefined ? "empty" : ""}"></div>`
              : value === undefined
                ? nothing
                : html`<div class="cursor"><div></div></div>`
          }
        </div>
        <div class="tooltip-rail"><span class="tooltip">${text}</span></div>
      </div>
    `;
  }

  private valueAt(event: PointerEvent): number {
    const { y } = pointerPosition(event, event.currentTarget as HTMLElement);
    const share = clamp(this.inverted ? y : 1 - y, 0, 1);
    return Math.round(this.min + share * (this.max - this.min));
  }

  private start(event: PointerEvent): void {
    if (this.disabled || !event.isPrimary || event.button !== 0) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.press = { id: event.pointerId, x: event.clientX, y: event.clientY };
  }

  private move(event: PointerEvent): void {
    const { press } = this;
    if (event.pointerId !== press?.id) return;
    const distance = Math.hypot(event.clientX - press.x, event.clientY - press.y);
    if (this.dragged === undefined && distance < DRAG_THRESHOLD_PX) return;
    this.dragged = this.valueAt(event);
    this.dispatchEvent(new CustomEvent("slider-moved", { detail: this.dragged }));
  }

  private end(event: PointerEvent): void {
    if (event.pointerId !== this.press?.id) return;
    this.press = undefined;
    this.dragged = undefined;
    this.commit(this.valueAt(event));
  }

  private cancel(event: PointerEvent): void {
    if (event.pointerId !== this.press?.id) return;
    this.press = undefined;
    this.dragged = undefined;
  }

  private step(event: KeyboardEvent): void {
    const direction = STEPS.get(event.key);
    if (direction === undefined || this.disabled) return;
    event.preventDefault();
    const size = (this.max - this.min) * direction * (this.inverted ? -1 : 1);
    this.commit(Math.round(clamp((this.value ?? this.min) + size, this.min, this.max)));
  }

  private commit(value: number): void {
    // Shown at once. The owner replaces it with what the light reports.
    this.value = value;
    this.dispatchEvent(new CustomEvent("slider-changed", { detail: value }));
  }
}

/** Shares of the whole range. */
const STEPS: ReadonlyMap<string, number> = new Map([
  ["ArrowUp", 0.01],
  ["ArrowRight", 0.01],
  ["ArrowDown", -0.01],
  ["ArrowLeft", -0.01],
  ["PageUp", 0.1],
  ["PageDown", -0.1],
  ["End", 1],
  ["Home", -1],
]);

declare global {
  interface HTMLElementTagNameMap {
    "rp-slider": Slider;
  }
}
