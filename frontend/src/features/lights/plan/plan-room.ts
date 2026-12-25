import { mdiLightbulb, mdiLightbulbOutline, mdiPlay } from "@mdi/js";
import { css, html, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { type LightView, lightView, type PlanLight, type PlanShape } from "#domain";
import { buttonReset, iconCircle } from "#ui";
import { PowerButton } from "../power-button";

/** Less high than this, in cells, the name is next to the icon. */
const LOW = 4.6;

export interface RoomSwitched {
  readonly isOn: boolean;
  readonly action: Promise<boolean>;
}

/**
 * A room on a floor plan, with everything in it. A tap switches all of its lights, or runs
 * the action of the room. Fires `room-switched` for the lights to follow at once, and
 * `room-selected` when it is held.
 */
@customElement("rp-plan-room")
export class PlanRoom extends PowerButton {
  static override styles = [
    buttonReset,
    iconCircle,
    css`
      :host {
        position: absolute;
        z-index: 3;
      }
      button {
        position: relative;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        width: 100%;
        height: 100%;
        overflow: hidden;
        border-radius: var(--rp-radius);
        font-size: 14px;
        font-weight: 500;
        --rp-ripple-color: var(--color);
      }
      button::before {
        content: "";
        position: absolute;
        inset: 0;
        background: var(--color);
        opacity: 0;
        transition: opacity 180ms ease-in-out;
      }
      button.active::before {
        opacity: 0.1;
      }
      button:active:not(:disabled) .icon {
        transform: scale(1.2);
      }
      button:disabled {
        opacity: 0.5;
      }
      button.low {
        flex-direction: row;
        gap: 8px;
      }
      .low .icon {
        padding: 6px;
        --rp-icon-size: 22px;
      }
      .name {
        position: relative;
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      small {
        font-size: 12px;
        font-weight: 400;
      }
      .count {
        position: absolute;
        top: 6px;
        right: 9px;
      }
    `,
  ];

  @property({ attribute: false }) shape!: PlanShape;
  @property({ attribute: false }) lights: readonly PlanLight[] = [];

  protected override entityIds(): readonly string[] {
    return this.lights.map(({ entity }) => entity);
  }

  protected override render(): TemplateResult {
    return this.lights.length > 0 ? this.renderLights() : this.renderTrigger();
  }

  /** Only something to run, which is neither on nor off. */
  private renderTrigger(): TemplateResult {
    const { action, icon, name } = this.shape;
    return this.renderButton(
      {
        label: name ?? action ?? "",
        isOn: false,
        isTrigger: true,
        isDisabled: false,
        hasPopup: false,
        color: "var(--rp-text-muted)",
        className: this.shapeClass,
      },
      this.renderContent(icon ?? mdiPlay),
    );
  }

  private renderLights(): TemplateResult {
    const { localize } = this.session;
    const { action, icon, name } = this.shape;
    const views = this.views;
    const lit = views.filter(({ isOn }) => isOn);
    const isGone = !action && !views.some(({ available }) => available);
    const isOn = !isGone && this.power.resolve(lit.length > 0, this.subject);
    const isPartly = isOn && lit.length > 0 && lit.length < views.length;
    const status = localize.text(isGone ? "state.unavailable" : isOn ? "light.on" : "light.off");
    return this.renderButton(
      {
        label: [name, status].filter(Boolean).join(", "),
        isOn,
        isTrigger: Boolean(action),
        isDisabled: isGone,
        hasPopup: this.hasPopup,
        color: isOn ? (lit[0]?.color ?? "var(--rp-light)") : "var(--rp-text-muted)",
        className: this.shapeClass,
      },
      html`
        ${this.renderContent(icon ?? (isOn ? mdiLightbulb : mdiLightbulbOutline))}
        ${isGone ? html`<small>${status}</small>` : nothing}
        ${isPartly ? html`<small class="count">${lit.length}/${views.length}</small>` : nothing}
      `,
    );
  }

  private renderContent(icon: string): TemplateResult {
    const { name } = this.shape;
    return html`
      <span class="icon"><rp-icon .path=${icon}></rp-icon></span>
      ${name ? html`<span class="name">${name}</span>` : nothing}
      <rp-ripple></rp-ripple>
    `;
  }

  private get shapeClass(): string {
    return this.shape.height < LOW ? "low" : "";
  }

  protected override open(): boolean {
    if (!this.hasPopup) return false;
    this.dispatchEvent(new CustomEvent("room-selected"));
    return true;
  }

  protected override tap(): void {
    const { actions } = this.session;
    if (this.shape.action) {
      void actions.activate(this.shape.action);
      return;
    }
    const isOn = !this.power.resolve(
      this.views.some((view) => view.isOn),
      this.subject,
    );
    const action = actions.setPower(this.entityIds(), isOn);
    this.expect(isOn, action);
    this.dispatchEvent(
      new CustomEvent<RoomSwitched>("room-switched", { detail: { isOn, action } }),
    );
  }

  /** Something to run has no state to show. */
  override expect(isOn: boolean, action: Promise<boolean>): void {
    if (this.lights.length > 0) super.expect(isOn, action);
  }

  /** A single switch has nothing more to offer than a tap already does. */
  private get hasPopup(): boolean {
    const [first, ...others] = this.views;
    return (
      first !== undefined && (others.length > 0 || Boolean(this.shape.action) || first.adjustable)
    );
  }

  private get subject(): string {
    return this.entityIds().join();
  }

  private get views(): readonly LightView[] {
    return this.lights.map(({ entity }) => lightView(this.entity(entity)));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-plan-room": PlanRoom;
  }
}
