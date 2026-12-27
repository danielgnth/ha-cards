import { mdiLightbulb, mdiLightbulbOutline } from "@mdi/js";
import { css, html, nothing, type TemplateResult } from "lit";
import { customElement } from "lit/decorators.js";
import { bigButton, buttonReset, cardSurface } from "#shared/ui";
import { LightButton } from "./light-button";

/** A light, or a switch with a lamp. Looks like the button of a scene. */
@customElement("rp-light-tile")
export class LightTile extends LightButton {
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

  protected override render(): TemplateResult {
    const { name, view, isOn, brightness, status, color } = this.look;
    return this.renderButton(
      {
        label: `${name}, ${status}`,
        isOn,
        isDisabled: !view.available,
        hasPopup: view.adjustable,
        color,
        className: "card",
      },
      html`
        <span class="icon">
          <rp-icon
            .path=${this.light.icon ?? (isOn ? mdiLightbulb : mdiLightbulbOutline)}
          ></rp-icon>
        </span>
        <span class="name">${name}</span>
        ${view.available ? nothing : html`<span class="status">${status}</span>`}
        ${brightness ? html`<span class="status brightness">${brightness}</span>` : nothing}
        <rp-ripple></rp-ripple>
      `,
    );
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-light-tile": LightTile;
  }
}
