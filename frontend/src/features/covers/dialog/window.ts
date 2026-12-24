import { css, html, LitElement, nothing, svg, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { pointerPosition } from "#ui";

/** Less movement is a tap: the cover then goes there instead of being dragged. */
const DRAG_THRESHOLD_PX = 6;
/** What stays visible of an open cover. Must match `--rolled` in the styles. */
const ROLLED_PX = 14;

/** So close to an end, people mean the end. */
const SNAP = 4;

const clamp = (value: number): number => Math.min(100, Math.max(0, value));

const snap = (value: number): number =>
  value < SNAP ? 0 : value > 100 - SNAP ? 100 : Math.round(value);

/** Slats of a roller shutter, with the slots between them. Counted from the bottom edge. */
const SLATS = svg`
  <defs>
    <pattern id="slats" width="16" height="14" patternUnits="userSpaceOnUse">
      <path class="gap" d="M0 13.5h16"></path>
      <rect class="slot" x="4.5" y="12.2" width="7" height="2.6" rx="1.3"></rect>
      <rect class="slot" x="4.5" y="-1.8" width="7" height="2.6" rx="1.3"></rect>
    </pattern>
  </defs>
  <rect width="100%" height="100%" fill="url(#slats)"></rect>
`;

/**
 * A window with a cover that can be dragged, as in Home Assistant's popup. Fires
 * `window-dragged` with the value while dragging, or `null` when that ends, and
 * `window-changed` with the chosen one.
 */
@customElement("rp-cover-window")
export class CoverWindow extends LitElement {
  static override styles = css`
    :host {
      --rolled: 14px;
      --frame: #2b2f34;
      --cover: #5a6069;
      --cover-edge: #858e99;
      --slot: #3b5f96;
      --handle: #f2f4f6;
      display: block;
    }
    .frame {
      position: relative;
      box-sizing: border-box;
      height: 100%;
      padding: 10px;
      border-radius: 28px;
      background: var(--frame);
      outline: none;
    }
    .interactive {
      cursor: grab;
      touch-action: none;
    }
    .interactive.dragging {
      cursor: grabbing;
    }
    .frame:focus-visible {
      outline: 2px solid var(--rp-accent);
      outline-offset: 2px;
    }
    .unavailable {
      opacity: 0.4;
    }
    .area {
      position: relative;
      height: 100%;
    }
    .opening {
      position: absolute;
      inset: 0;
      overflow: hidden;
      border-radius: 18px;
      background: linear-gradient(#1a2140, #2c5490);
    }
    /* Everything that follows a position is as high as the way of the cover. */
    .way {
      position: absolute;
      top: var(--rolled);
      right: 0;
      bottom: 0;
      left: 0;
      transform: translate3d(0, calc((var(--covered) - 1) * 100%), 0);
      transition: transform 400ms ease-out;
      pointer-events: none;
    }
    .dragging .way {
      transition: none;
    }
    .cover {
      position: absolute;
      top: calc(-1 * var(--rolled));
      right: 0;
      bottom: 0;
      left: 0;
      box-sizing: border-box;
      border-bottom: 5px solid var(--cover-edge);
      background: var(--cover);
    }
    /* Turned over, so that the slats start at the edge that moves. */
    .cover svg {
      display: block;
      width: 100%;
      height: 100%;
      transform: scaleY(-1);
    }
    .gap {
      stroke: var(--cover-edge);
    }
    .slot {
      fill: var(--slot);
      transition: opacity 400ms ease-out;
    }
    .shut .slot {
      opacity: 0;
    }
    .headrail {
      position: absolute;
      top: 0;
      right: 0;
      left: 0;
      height: var(--rolled);
      background: #676e78;
    }
    .line {
      position: absolute;
      right: 0;
      bottom: 1px;
      left: 0;
      height: 2px;
      background: var(--handle);
    }
    .handle {
      position: absolute;
      bottom: -14px;
      left: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 34px;
      height: 34px;
      margin-left: -17px;
      border-radius: 50%;
      background: var(--handle);
    }
    .shut .handle {
      bottom: -6px;
    }
    .handle svg,
    .hint svg {
      fill: none;
      stroke: #3a4149;
      stroke-linecap: round;
      stroke-linejoin: round;
      stroke-width: 2;
    }
    .hint {
      position: absolute;
      top: 50%;
      left: 50%;
      margin: -14px 0 0 -14px;
    }
    .hint svg {
      display: block;
      stroke: var(--handle);
      stroke-width: 2.5;
      animation: drift 1400ms linear infinite;
    }
    .hint.down {
      transform: rotate(180deg);
    }
    @keyframes drift {
      from {
        opacity: 0;
        transform: translateY(5px);
      }
      50% {
        opacity: 1;
      }
      to {
        opacity: 0;
        transform: translateY(-5px);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .hint svg {
        animation: none;
      }
    }
  `;

  /** Where the cover is, from closed (0) to open (100). `undefined` hides it. */
  @property({ attribute: false }) value?: number;
  /** Where it was sent, while it is on its way. */
  @property({ attribute: false }) target?: number;
  @property({ attribute: false }) moving?: "up" | "down";
  @property({ attribute: false }) opensDown = false;
  @property({ attribute: false }) hasSlats = false;
  /** Whether it can be sent to a position. */
  @property({ attribute: false }) interactive = false;
  @property({ attribute: false }) unavailable = false;
  @property({ attribute: false }) label = "";
  @property({ attribute: false }) format: (value: number) => string = String;

  @state() private dragged?: number;
  private press?: {
    readonly id: number;
    readonly x: number;
    readonly y: number;
    readonly from: number;
    readonly pointer: number;
  };

  protected override render(): TemplateResult {
    const aim = this.dragged ?? this.target ?? this.value;
    if (!this.interactive) {
      return html`
        <div class="frame ${this.state}" role="img" aria-label=${this.label}>
          ${this.renderArea(aim)}
        </div>
      `;
    }
    return html`
      <div
        class="frame interactive ${this.state}"
        role="slider"
        tabindex="0"
        aria-label=${this.label}
        aria-orientation="vertical"
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow=${aim ?? 0}
        aria-valuetext=${aim === undefined ? nothing : this.format(aim)}
        @pointerdown=${this.start}
        @pointermove=${this.move}
        @pointerup=${this.end}
        @pointercancel=${this.cancel}
        @keydown=${this.step}
      >
        ${this.renderArea(aim)}
      </div>
    `;
  }

  private get state(): string {
    const drawn = this.dragged ?? this.value ?? 100;
    return [
      this.unavailable ? "unavailable" : "",
      this.dragged === undefined ? "" : "dragging",
      this.covered(drawn) === 1 ? "shut" : "",
    ].join(" ");
  }

  private renderArea(aim: number | undefined): TemplateResult {
    const drawn = this.dragged ?? this.value;
    const hasLine = aim !== undefined && aim !== drawn;
    return html`
      <div class="area">
        <div class="opening">
          ${drawn === undefined ? nothing : this.renderCover(drawn)}
          <div class="headrail"></div>
          ${
            hasLine
              ? html`<div class="way" style=${this.at(aim)}><div class="line"></div></div>`
              : nothing
          }
          ${this.moving ? renderHint(this.moving) : nothing}
        </div>
        ${this.interactive && aim !== undefined ? this.renderHandle(aim) : nothing}
      </div>
    `;
  }

  private renderCover(value: number): TemplateResult {
    return html`
      <div class="way" style=${this.at(value)}>
        <div class="cover">
          ${this.hasSlats ? html`<svg aria-hidden="true">${SLATS}</svg>` : nothing}
        </div>
      </div>
    `;
  }

  private renderHandle(value: number): TemplateResult {
    return html`
      <div class="way" style=${this.at(value)}>
        <div class="handle">
          <svg width="20" height="20" viewBox="-10 -10 20 20" aria-hidden="true">
            <path d="M-4 -3 L0 -7 L4 -3 M-4 3 L0 7 L4 3"></path>
          </svg>
        </div>
      </div>
    `;
  }

  /** The share of the window that is covered. */
  private covered(value: number): number {
    return (this.opensDown ? value : 100 - value) / 100;
  }

  private at(value: number): string {
    return `--covered:${this.covered(value)}`;
  }

  private valueAt(event: PointerEvent): number {
    const area = this.renderRoot.querySelector<HTMLElement>(".area");
    if (!area) return 0;
    const rolled = ROLLED_PX / (area.offsetHeight || 1);
    const share = (pointerPosition(event, area).y - rolled) / (1 - rolled);
    return 100 * (this.opensDown ? share : 1 - share);
  }

  private start(event: PointerEvent): void {
    if (!this.interactive || !event.isPrimary || event.button !== 0) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    const pointer = this.valueAt(event);
    this.press = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      from: this.target ?? this.value ?? pointer,
      pointer,
    };
  }

  private move(event: PointerEvent): void {
    const { press } = this;
    if (event.pointerId !== press?.id) return;
    const distance = Math.hypot(event.clientX - press.x, event.clientY - press.y);
    if (this.dragged === undefined && distance < DRAG_THRESHOLD_PX) return;
    // Moves along with the finger, wherever it touched.
    this.drag(snap(press.from + this.valueAt(event) - press.pointer));
  }

  private end(event: PointerEvent): void {
    if (event.pointerId !== this.press?.id) return;
    const value = this.dragged ?? snap(this.valueAt(event));
    this.press = undefined;
    this.drag(undefined);
    this.commit(value);
  }

  private cancel(event: PointerEvent): void {
    if (event.pointerId !== this.press?.id) return;
    this.press = undefined;
    this.drag(undefined);
  }

  private step(event: KeyboardEvent): void {
    const step = STEPS.get(event.key);
    if (step === undefined || !this.interactive) return;
    event.preventDefault();
    this.commit(clamp((this.target ?? this.value ?? 0) + step));
  }

  private drag(value: number | undefined): void {
    if (value === this.dragged) return;
    this.dragged = value;
    this.dispatchEvent(new CustomEvent("window-dragged", { detail: value ?? null }));
  }

  private commit(value: number): void {
    this.dispatchEvent(new CustomEvent("window-changed", { detail: value }));
  }
}

const renderHint = (direction: "up" | "down"): TemplateResult => html`
  <div class="hint ${direction}">
    <svg width="28" height="28" viewBox="-14 -14 28 28" aria-hidden="true">
      <path d="M-8 1 L0 -7 L8 1 M-8 10 L0 2 L8 10"></path>
    </svg>
  </div>
`;

const STEPS: ReadonlyMap<string, number> = new Map([
  ["ArrowUp", 1],
  ["ArrowRight", 1],
  ["ArrowDown", -1],
  ["ArrowLeft", -1],
  ["PageUp", 10],
  ["PageDown", -10],
  ["End", 100],
  ["Home", -100],
]);

declare global {
  interface HTMLElementTagNameMap {
    "rp-cover-window": CoverWindow;
  }
}
