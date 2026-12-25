import { mdiLightbulb, mdiLightbulbOutline } from "@mdi/js";
import { css, html, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { displayName, lightView, type RoomEntity } from "#domain";
import { OptimisticValue, RoomElement } from "#session";
import { bigButton, buttonReset, cardSurface } from "#ui";

/** As long as in Home Assistant. */
const HOLD_MS = 500;
/** More movement is the begin of a scroll. */
const HOLD_TOLERANCE_PX = 10;

/**
 * Looks like the button of a scene. A tap switches the light, holding it fires
 * `light-selected` to open its popup, if there is anything to adjust.
 */
@customElement("rp-light-tile")
export class LightTile extends RoomElement {
  static override styles = [
    buttonReset,
    cardSurface,
    bigButton,
    css`
      :host {
        display: flex;
        contain: content;
      }
      .card {
        text-align: center;
      }
      .card:active:not(:disabled) .icon {
        transform: scale(1.2);
      }
      .name {
        margin-top: 4px;
        font-size: 14px;
        font-weight: 500;
      }
      .status {
        font-size: 12px;
        line-height: 15px;
      }
      /* In the corner, so that the name stays where it is when the light is switched. */
      .brightness {
        position: absolute;
        top: 6px;
        right: 9px;
      }
    `,
  ];

  @property({ attribute: false }) light!: RoomEntity;

  private readonly power = new OptimisticValue<boolean>(this);
  private press?: { readonly x: number; readonly y: number };
  private holdTimer = 0;
  /** The click at the end of a long press must not switch the light. */
  private wasHeld = false;

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.release();
  }

  protected override entityIds(): readonly string[] {
    return [this.light.entity];
  }

  protected override render(): TemplateResult {
    const { localize } = this.session;
    const entity = this.entity(this.light.entity);
    const view = lightView(entity);
    // "All on" is also meant for those that cannot be reached.
    const isOn = view.available && this.power.resolve(view.isOn, this.light.entity);
    const name = displayName(this.light, entity);
    // Whether it is on is visible anyway, so only a screen reader says it.
    const brightness =
      isOn && view.brightness !== undefined ? localize.percent(view.brightness) : undefined;
    const status = !view.available
      ? localize.text("state.unavailable")
      : (brightness ?? localize.text(isOn ? "light.on" : "light.off"));
    const color = isOn ? (view.color ?? "var(--rp-light)") : "var(--rp-text-muted)";
    return html`
      <button
        class="card ${isOn ? "active" : ""}"
        style="--color:${color}"
        aria-label="${name}, ${status}"
        aria-pressed=${isOn}
        aria-haspopup=${view.adjustable ? "dialog" : nothing}
        ?disabled=${!view.available}
        @click=${this.tap}
        @contextmenu=${this.openMenu}
        @pointerdown=${this.startPress}
        @pointermove=${this.movePress}
        @pointerup=${this.release}
        @pointercancel=${this.release}
        @pointerleave=${this.release}
      >
        <span class="icon">
          <rp-icon
            .path=${this.light.icon ?? (isOn ? mdiLightbulb : mdiLightbulbOutline)}
          ></rp-icon>
        </span>
        <span class="name">${name}</span>
        ${view.available ? nothing : html`<span class="status">${status}</span>`}
        ${brightness ? html`<span class="status brightness">${brightness}</span>` : nothing}
        <rp-ripple></rp-ripple>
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
    this.release();
    if (!lightView(this.entity(this.light.entity)).adjustable) return;
    this.wasHeld = true;
    this.dispatchEvent(new CustomEvent("light-selected"));
  }

  private tap(): void {
    if (!this.wasHeld) this.toggle();
    this.wasHeld = false;
  }

  private toggle(): void {
    const { entity } = this.light;
    const turnOn = !this.power.resolve(lightView(this.entity(entity)).isOn, entity);
    this.expect(turnOn, this.session.actions.setPower([entity], turnOn));
  }

  /** Shows the result of an action at once, also of one for several lights. */
  expect(isOn: boolean, action: Promise<boolean>): void {
    void this.power.run(isOn, action);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-light-tile": LightTile;
  }
}
