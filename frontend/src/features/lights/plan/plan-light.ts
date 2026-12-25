import { mdiLightbulb, mdiLightbulbOutline } from "@mdi/js";
import { css, html, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { Box, PlanLight } from "#domain";
import { buttonReset, iconCircle } from "#ui";
import { LightButton, type LightLook } from "../light-button";
import type { Glow } from "./glow";
import { across, down } from "./place";

/** Names closer to the lower edge are above their light. */
const SPACE_BELOW = 3.4;
/** About how wide a letter is, in cells. */
const LETTER = 0.4;

/**
 * A light on a floor plan: what it lights up, and unless a tap switches the whole room, its
 * icon with a large area around it to tap. Lies directly in the plan, without a box.
 */
@customElement("rp-plan-light")
export class PlanLightElement extends LightButton {
  static override styles = [
    buttonReset,
    iconCircle,
    css`
      :host {
        display: contents;
      }
      .glow,
      .glow div {
        position: absolute;
        inset: 0;
      }
      .glow {
        z-index: 1;
        opacity: 0;
        pointer-events: none;
        transition: opacity 180ms ease-in-out;
      }
      .color {
        background: var(--color);
      }
      button {
        position: absolute;
        z-index: 4;
        inset: 0;
      }
      .icon,
      .name {
        position: absolute;
        z-index: 3;
        pointer-events: none;
      }
      .icon {
        transform: translate(-50%, -50%);
      }
      button:active + .icon {
        transform: translate(-50%, -50%) scale(1.2);
      }
      /* The area to tap has no edge to outline. */
      button:focus-visible {
        outline: none;
      }
      button:focus-visible + .icon {
        outline: 2px solid var(--rp-accent);
        border-radius: 50%;
      }
      .name {
        padding: 23px 0;
        font-size: 14px;
        font-weight: 500;
        line-height: 18px;
        text-align: center;
        white-space: nowrap;
        transform: translateX(-50%);
      }
      .above {
        transform: translate(-50%, -100%);
      }
      small {
        display: block;
        color: var(--rp-text-muted);
        font-size: 12px;
        font-weight: 400;
        line-height: 15px;
      }
      .gone {
        opacity: 0.5;
      }
    `,
  ];

  @property({ attribute: false }) override light!: PlanLight;
  @property({ attribute: false }) bounds!: Box;
  @property({ attribute: false }) glow!: Glow;
  /** The part of the plan where a tap means this light. */
  @property({ attribute: false }) touchArea?: string;

  protected override render(): TemplateResult {
    const { glow, look } = this;
    const brightness = look.view.brightness ?? 100;
    return html`
      <div class="glow" style="opacity:${look.isOn ? 0.45 + brightness / 182 : 0}">
        <div style=${glow.reach}>
          <div class="color" style="${glow.sides};--color:${look.view.color ?? "var(--rp-light)"}"></div>
        </div>
      </div>
      ${this.touchArea ? this.renderMarker(look, this.touchArea) : nothing}
    `;
  }

  private renderMarker(look: LightLook, touchArea: string): TemplateResult {
    const { bounds, light } = this;
    const { name, view, isOn, brightness, status, color } = look;
    const top = down(light.y, bounds);
    const state = view.available ? "" : "gone";
    const isAbove = light.y > bounds.y + bounds.height - SPACE_BELOW;
    const details = view.available ? brightness : status;
    return html`
      ${this.renderButton({
        label: `${name}, ${status}`,
        isOn,
        isDisabled: !view.available,
        hasPopup: view.adjustable,
        color,
        style: `clip-path:${touchArea}`,
      })}
      <span class="icon ${state}" style="left:${across(light.x, bounds)};top:${top};--color:${color}">
        <rp-icon
          .path=${light.icon ?? (isOn ? mdiLightbulb : mdiLightbulbOutline)}
        ></rp-icon>
      </span>
      <span
        class="name ${state} ${isAbove ? "above" : ""}"
        style="left:${across(this.nameCenter(name), bounds)};top:${top}"
        aria-hidden="true"
      >
        ${name}${details ? html`<small>${details}</small>` : nothing}
      </span>
    `;
  }

  /** Close to the sides, a name moves in as far as it needs. */
  private nameCenter(name: string): number {
    const { x, width } = this.bounds;
    const half = Math.min((name.length * LETTER) / 2 + LETTER, width / 2);
    return Math.max(x + half, Math.min(x + width - half, this.light.x));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-plan-light": PlanLightElement;
  }
}
