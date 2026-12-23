import { mdiLightbulb, mdiLightbulbOutline } from "@mdi/js";
import { css, html, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { displayName, lightView, type RoomEntity } from "#domain";
import { OptimisticValue, RoomElement } from "#session";
import { buttonReset, cardSurface } from "#ui";

/**
 * Works like a tile in Home Assistant: the icon switches the light, the rest
 * opens its popup. Lights that can only be on or off switch everywhere. Fires
 * `light-selected` to open the popup.
 */
@customElement("rp-light-tile")
export class LightTile extends RoomElement {
  static override styles = [
    buttonReset,
    cardSurface,
    css`
      :host {
        display: block;
        contain: content;
      }
      .card {
        position: relative;
        display: flex;
        align-items: center;
        height: 58px;
        overflow: hidden;
      }
      .surface {
        position: absolute;
        inset: 0;
        --rp-ripple-color: var(--tile-color);
      }
      /* Larger than it looks, to be easy to hit. */
      .icon {
        position: relative;
        flex: none;
        height: 100%;
        padding: 0 8px;
      }
      .shape {
        position: relative;
        display: flex;
        padding: 6px;
        overflow: hidden;
        border-radius: 50%;
        color: var(--tile-color);
        transition:
          color 180ms ease-in-out,
          transform 180ms ease-in-out;
      }
      .shape::before {
        content: "";
        position: absolute;
        inset: 0;
        background: currentColor;
        opacity: 0.2;
      }
      .icon:active:not(:disabled) .shape {
        transform: scale(1.2);
      }
      .text {
        position: relative;
        min-width: 0;
        padding-right: 10px;
        pointer-events: none;
      }
      .name,
      .status {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .name {
        font-size: 14px;
        font-weight: 500;
      }
      .status {
        font-size: 12px;
      }
    `,
  ];

  @property({ attribute: false }) light!: RoomEntity;

  private readonly power = new OptimisticValue<boolean>(this);

  protected override entityIds(): readonly string[] {
    return [this.light.entity];
  }

  protected override render(): TemplateResult {
    const { localize } = this.session;
    const entity = this.entity(this.light.entity);
    const view = lightView(entity);
    const isOn = this.power.resolve(view.isOn, this.light.entity);
    const name = displayName(this.light, entity);
    const status = !view.available
      ? localize.text("state.unavailable")
      : isOn && view.brightness !== undefined
        ? localize.percent(view.brightness)
        : localize.text(isOn ? "light.on" : "light.off");
    const color = isOn ? (view.color ?? "var(--rp-light)") : "var(--rp-text-muted)";
    return html`
      <div class="card" style="--tile-color:${color}">
        <button
          class="surface"
          aria-label="${name}, ${status}"
          aria-haspopup=${view.adjustable ? "dialog" : nothing}
          ?disabled=${!view.available}
          @click=${view.adjustable ? this.select : this.toggle}
        >
          <rp-ripple></rp-ripple>
        </button>
        <button
          class="icon"
          aria-label="${localize.text("light.toggle")}: ${name}"
          aria-pressed=${isOn}
          ?disabled=${!view.available}
          @click=${this.toggle}
        >
          <span class="shape">
            <rp-icon
              .path=${this.light.icon ?? (isOn ? mdiLightbulb : mdiLightbulbOutline)}
            ></rp-icon>
          </span>
        </button>
        <div class="text">
          <div class="name">${name}</div>
          <div class="status">${status}</div>
        </div>
      </div>
    `;
  }

  private select(): void {
    this.dispatchEvent(new CustomEvent("light-selected"));
  }

  private toggle(): void {
    const { entity } = this.light;
    const turnOn = !this.power.resolve(lightView(this.entity(entity)).isOn, entity);
    void this.power.run(turnOn, this.session.actions.setLightPower(entity, turnOn));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-light-tile": LightTile;
  }
}
