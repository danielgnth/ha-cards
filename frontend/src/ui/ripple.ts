import { css, html, LitElement, type TemplateResult } from "lit";
import { customElement, query } from "lit/decorators.js";
import { pointerPosition } from "./pointer";

/** Timings of the Material ripple, which Home Assistant uses. */
const GROW_MS = 450;
const MINIMUM_PRESS_MS = 225;
/** A touch shorter than this may still become a scroll. */
const TOUCH_DELAY_MS = 150;
const INITIAL_SCALE = 0.2;
const EDGE_PX = 10;

/**
 * The wave Home Assistant shows on everything that can be pressed. Belongs into a
 * positioned element that clips its overflow, and reacts to presses on it.
 */
@customElement("rp-ripple")
export class Ripple extends LitElement {
  static override styles = css`
    :host {
      position: absolute;
      inset: 0;
      pointer-events: none;
    }
    div {
      position: absolute;
      top: 0;
      left: 0;
      border-radius: 50%;
      background: radial-gradient(
        closest-side,
        var(--rp-ripple-color, var(--rp-text-muted)) 65%,
        transparent
      );
      opacity: 0;
      transition: opacity 375ms linear;
    }
    :host([pressed]) div {
      opacity: 0.12;
      transition-duration: 105ms;
    }
  `;

  @query("div") private readonly wave!: HTMLElement;

  private surface?: HTMLElement;
  private pressedAt = 0;
  private touchTimer = 0;
  private releaseTimer = 0;
  private pendingTouch?: PointerEvent;

  override connectedCallback(): void {
    super.connectedCallback();
    this.surface = this.parentElement ?? undefined;
    // An object with `handleEvent` always runs the current code, also after a hot reload.
    for (const type of EVENTS) this.surface?.addEventListener(type, this);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    for (const type of EVENTS) this.surface?.removeEventListener(type, this);
    window.clearTimeout(this.touchTimer);
    window.clearTimeout(this.releaseTimer);
    this.removeAttribute("pressed");
  }

  handleEvent(event: PointerEvent): void {
    if (event.type === "pointerdown") this.down(event);
    else if (event.type === "pointerup") this.up();
    else this.cancel();
  }

  protected override render(): TemplateResult {
    return html`<div></div>`;
  }

  private down(event: PointerEvent): void {
    if (!event.isPrimary || event.button !== 0 || this.surface?.matches(":disabled")) return;
    if (event.pointerType !== "touch") {
      this.press(event);
      return;
    }
    this.pendingTouch = event;
    this.touchTimer = window.setTimeout(() => this.press(event), TOUCH_DELAY_MS);
  }

  private up(): void {
    if (this.pendingTouch) this.press(this.pendingTouch);
    if (!this.hasAttribute("pressed")) return;
    const remaining = Math.max(0, MINIMUM_PRESS_MS - (performance.now() - this.pressedAt));
    this.releaseTimer = window.setTimeout(() => this.removeAttribute("pressed"), remaining);
  }

  private cancel(): void {
    window.clearTimeout(this.touchTimer);
    this.pendingTouch = undefined;
    this.up();
  }

  private press(event: PointerEvent): void {
    window.clearTimeout(this.touchTimer);
    window.clearTimeout(this.releaseTimer);
    this.pendingTouch = undefined;
    const { offsetWidth: width, offsetHeight: height } = this;
    const { x, y } = pointerPosition(event, this);
    const size = Math.hypot(width, height) + EDGE_PX;
    this.wave.style.width = `${size}px`;
    this.wave.style.height = `${size}px`;
    const at = (centerX: number, centerY: number, scale: number): string =>
      `translate(${centerX - size / 2}px, ${centerY - size / 2}px) scale(${scale})`;
    this.wave.animate(
      { transform: [at(x * width, y * height, INITIAL_SCALE), at(width / 2, height / 2, 1)] },
      { duration: GROW_MS, easing: "cubic-bezier(0.2, 0, 0, 1)", fill: "forwards" },
    );
    this.pressedAt = performance.now();
    this.setAttribute("pressed", "");
  }
}

const EVENTS = ["pointerdown", "pointerup", "pointercancel", "pointerleave"] as const;

declare global {
  interface HTMLElementTagNameMap {
    "rp-ripple": Ripple;
  }
}
