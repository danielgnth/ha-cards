import { html, nothing, type TemplateResult } from "lit";
import { OptimisticValue, RoomElement } from "#shared/session";

/** As long as in Home Assistant. */
const HOLD_MS = 500;
/** More movement is the begin of a scroll. */
const HOLD_TOLERANCE_PX = 10;

interface ButtonLook {
  readonly label: string;
  /** Whether it looks like that. */
  readonly isOn: boolean;
  /** A tap runs something, so there is nothing that is pressed. */
  readonly isTrigger?: boolean;
  readonly isDisabled: boolean;
  readonly hasPopup: boolean;
  /** Any CSS color, for whatever shows that it is on. */
  readonly color: string;
  readonly className?: string;
  /** More CSS, such as where it is. */
  readonly style?: string;
}

/** Base of what a tap switches at once, and holding opens. */
export abstract class PowerButton extends RoomElement {
  protected readonly power = new OptimisticValue<boolean>(this);
  private press?: { readonly x: number; readonly y: number };
  private holdTimer = 0;
  /** The click at the end of a long press must not switch anything. */
  private wasHeld = false;

  protected abstract tap(): void;
  /** Returns whether there is anything to open. */
  protected abstract open(): boolean;

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.release();
  }

  /** Shows the result of an action at once, also of one for several lights. */
  expect(isOn: boolean, action: Promise<boolean>): void {
    void this.power.run(isOn, action);
  }

  protected renderButton(
    { label, isOn, isTrigger, isDisabled, hasPopup, color, className = "", style = "" }: ButtonLook,
    content: TemplateResult | typeof nothing = nothing,
  ): TemplateResult {
    return html`
      <button
        class="${className} ${isOn ? "active" : ""}"
        style="--color:${color};${style}"
        aria-label=${label}
        aria-pressed=${isTrigger ? nothing : isOn}
        aria-haspopup=${hasPopup ? "dialog" : nothing}
        ?disabled=${isDisabled}
        @click=${this.finish}
        @contextmenu=${this.openMenu}
        @pointerdown=${this.startPress}
        @pointermove=${this.movePress}
        @pointerup=${this.release}
        @pointercancel=${this.release}
        @pointerleave=${this.release}
      >
        ${content}
      </button>
    `;
  }

  private startPress(event: PointerEvent): void {
    this.wasHeld = false;
    if (!event.isPrimary || event.button !== 0) return;
    this.press = { x: event.clientX, y: event.clientY };
    this.holdTimer = window.setTimeout(() => this.hold(), HOLD_MS);
  }

  private movePress(event: PointerEvent): void {
    if (!this.press) return;
    const distance = Math.hypot(event.clientX - this.press.x, event.clientY - this.press.y);
    if (distance > HOLD_TOLERANCE_PX) this.release();
  }

  private release(): void {
    window.clearTimeout(this.holdTimer);
    this.press = undefined;
  }

  /** Browsers report a long press as well, some of them earlier. Also for a right click. */
  private openMenu(event: Event): void {
    event.preventDefault();
    if (!this.wasHeld) this.hold();
  }

  private hold(): void {
    // No click follows a right click.
    const isPressed = this.press !== undefined;
    this.release();
    this.wasHeld = this.open() && isPressed;
  }

  private finish(): void {
    if (!this.wasHeld) this.tap();
    this.wasHeld = false;
  }
}
