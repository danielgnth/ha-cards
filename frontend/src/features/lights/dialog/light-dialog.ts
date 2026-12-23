import { mdiBrightness6, mdiPalette, mdiPower, mdiThermometer } from "@mdi/js";
import { css, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  cssColor,
  displayName,
  type HueSaturation,
  kelvinToRgb,
  type LightView,
  lightView,
  type RoomEntity,
} from "#domain";
import type { MessageKey } from "#i18n";
import { OptimisticValue, RoomElement } from "#session";
import { buttonReset } from "#ui";
import "#popup";
import "./color-wheel";
import "./slider";

type Control = "brightness" | "color" | "color_temp";

const CONTROLS: Readonly<Record<Control, { readonly icon: string; readonly label: MessageKey }>> = {
  brightness: { icon: mdiBrightness6, label: "light.brightness" },
  color: { icon: mdiPalette, label: "light.color" },
  color_temp: { icon: mdiThermometer, label: "light.color_temp" },
};

/** While a color is dragged, the light follows this often. */
const FOLLOW_MS = 500;
const GRADIENT_STEPS = 8;

/** The popup of a light. Fires `closed`, for the owner to remove it. */
@customElement("rp-light-dialog")
export class LightDialog extends RoomElement {
  static override styles = [
    buttonReset,
    css`
      p {
        margin: 0;
        text-align: center;
      }
      .state {
        font-size: 36px;
        line-height: 1.2;
      }
      .changed {
        margin-bottom: 20px;
        padding: 4px 0;
        font-size: 16px;
        font-weight: 500;
      }
      .controls {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 24px;
      }
      rp-slider,
      rp-color-wheel {
        height: 45vh;
        min-height: 200px;
        max-height: 320px;
        animation: appear 180ms ease-in-out;
      }
      rp-color-wheel {
        width: 45vh;
        min-width: 200px;
        max-width: 320px;
      }
      .group {
        position: relative;
        display: flex;
        border-radius: 28px;
        background: var(--rp-control);
      }
      .group button {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 48px;
        height: 48px;
        overflow: hidden;
        border-radius: 50%;
        transition: color 180ms ease-in-out;
      }
      .group button[aria-checked="true"] {
        color: var(--rp-background);
      }
      .group button:disabled {
        opacity: 0.4;
      }
      .separator {
        width: 1px;
        margin: 4px 1px;
        background: var(--rp-control-active);
      }
      .choices {
        position: relative;
        display: flex;
      }
      .thumb {
        position: absolute;
        top: 4px;
        left: 4px;
        width: 40px;
        height: 40px;
        border-radius: 50%;
        background: var(--rp-text);
        transition: transform 180ms ease-in-out;
      }
      @keyframes appear {
        from {
          opacity: 0;
        }
      }
      /* Everything has to fit without scrolling on the smallest display. */
      @media (max-height: 500px) {
        .state {
          font-size: 28px;
        }
        .changed {
          margin-bottom: 12px;
          padding: 0;
          font-size: 14px;
        }
        .controls {
          gap: 16px;
        }
        rp-slider,
        rp-color-wheel {
          height: 200px;
          min-height: 0;
        }
        rp-color-wheel {
          width: 200px;
        }
      }
    `,
  ];

  @property({ attribute: false }) light!: RoomEntity;

  @state() private control: Control = "brightness";

  private readonly power = new OptimisticValue<boolean>(this);
  private readonly brightness = new OptimisticValue<number | undefined>(this);
  private followedAt = 0;
  private clock = 0;

  override connectedCallback(): void {
    super.connectedCallback();
    this.clock = window.setInterval(() => this.requestUpdate(), 1_000);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearInterval(this.clock);
  }

  protected override entityIds(): readonly string[] {
    return [this.light.entity];
  }

  protected override render(): TemplateResult {
    const { localize } = this.session;
    const entity = this.entity(this.light.entity);
    const view = lightView(entity);
    const isOn = this.power.resolve(view.isOn);
    const brightness = this.brightness.resolve(view.brightness);
    const seconds = entity ? Math.max(0, Date.now() / 1_000 - entity.changedAt) : 0;
    return html`
      <rp-popup
        .heading=${displayName(this.light, entity)}
        .closeLabel=${localize.text("popup.close")}
        @closed=${this.forwardClosed}
      >
        <p class="state">
          ${
            !view.available
              ? localize.text("state.unavailable")
              : isOn && brightness !== undefined
                ? localize.percent(brightness)
                : localize.text(isOn ? "light.on" : "light.off")
          }
        </p>
        <p class="changed">${localize.ago(seconds)}</p>
        <div class="controls">
          ${this.renderControl(view, isOn ? brightness : undefined, isOn)}
          ${this.renderGroup(view, isOn)}
        </div>
      </rp-popup>
    `;
  }

  private renderControl(
    view: LightView,
    brightness: number | undefined,
    isOn: boolean,
  ): TemplateResult {
    const { localize } = this.session;
    const label = localize.text(CONTROLS[this.control].label);
    if (this.control === "color" && view.hueSaturation) {
      return html`<rp-color-wheel
        .value=${isOn ? view.hueSaturation.value : undefined}
        .disabled=${!view.available}
        .label=${label}
        @color-moved=${this.followColor}
        @color-changed=${this.setColor}
      ></rp-color-wheel>`;
    }
    if (this.control === "color_temp" && view.kelvin) {
      const { value, min, max } = view.kelvin;
      return html`<rp-slider
        style="--slider-color:var(--rp-accent);--slider-background:${gradient(min, max)};--slider-background-opacity:1"
        .kind=${"cursor"}
        .inverted=${true}
        .value=${value}
        .min=${min}
        .max=${max}
        .disabled=${!view.available}
        .label=${label}
        .format=${formatKelvin}
        @slider-moved=${this.followKelvin}
        @slider-changed=${this.setKelvin}
      ></rp-slider>`;
    }
    const color = isOn ? (view.color ?? "var(--rp-light)") : "var(--rp-text-muted)";
    return html`<rp-slider
      style="--slider-color:${color}"
      .value=${brightness}
      .min=${1}
      .disabled=${!view.available}
      .label=${label}
      .format=${localize.percent}
      @slider-changed=${this.setBrightness}
    ></rp-slider>`;
  }

  private renderGroup(view: LightView, isOn: boolean): TemplateResult {
    const { localize } = this.session;
    const choices: Control[] = ["brightness"];
    if (view.hueSaturation) choices.push("color");
    if (view.kelvin) choices.push("color_temp");
    const offset = Math.max(0, choices.indexOf(this.control)) * 48;
    return html`
      <div class="group">
        <button
          aria-label=${localize.text("light.toggle")}
          aria-pressed=${isOn}
          ?disabled=${!view.available}
          @click=${this.toggle}
        >
          <rp-icon .path=${mdiPower}></rp-icon><rp-ripple></rp-ripple>
        </button>
        ${
          choices.length === 1
            ? nothing
            : html`
                <span class="separator"></span>
                <div class="choices" role="radiogroup">
                  <span class="thumb" style="transform:translateX(${offset}px)"></span>
                  ${choices.map(
                    (choice) => html`
                      <button
                        role="radio"
                        aria-label=${localize.text(CONTROLS[choice].label)}
                        aria-checked=${choice === this.control}
                        data-control=${choice}
                        @click=${this.choose}
                      >
                        <rp-icon .path=${CONTROLS[choice].icon}></rp-icon><rp-ripple></rp-ripple>
                      </button>
                    `,
                  )}
                </div>
              `
        }
      </div>
    `;
  }

  private forwardClosed(): void {
    this.dispatchEvent(new CustomEvent("closed"));
  }

  private choose(event: Event): void {
    this.control = (event.currentTarget as HTMLElement).dataset["control"] as Control;
  }

  private toggle(event: Event): void {
    const turnOn = (event.currentTarget as HTMLElement).getAttribute("aria-pressed") !== "true";
    this.brightness.clear();
    void this.power.run(turnOn, this.session.actions.setLightPower(this.light.entity, turnOn));
  }

  private setBrightness({ detail }: CustomEvent<number>): void {
    const action = this.session.actions.setLightBrightness(this.light.entity, detail);
    void this.power.run(true, action);
    void this.brightness.run(detail, action);
  }

  private setKelvin({ detail }: CustomEvent<number>): void {
    void this.session.actions.setLightKelvin(this.light.entity, detail);
  }

  private setColor({ detail }: CustomEvent<HueSaturation>): void {
    void this.session.actions.setLightColor(this.light.entity, detail);
  }

  private followKelvin(event: CustomEvent<number>): void {
    if (this.mayFollow()) this.setKelvin(event);
  }

  private followColor(event: CustomEvent<HueSaturation>): void {
    if (this.mayFollow()) this.setColor(event);
  }

  private mayFollow(): boolean {
    const now = performance.now();
    if (now - this.followedAt < FOLLOW_MS) return false;
    this.followedAt = now;
    return true;
  }
}

const formatKelvin = (value: number): string => `${value} K`;

function gradient(min: number, max: number): string {
  const colors = Array.from({ length: GRADIENT_STEPS + 1 }, (_, step) =>
    cssColor(kelvinToRgb(min + ((max - min) * step) / GRADIENT_STEPS)),
  );
  return `linear-gradient(${colors.join(",")})`;
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-light-dialog": LightDialog;
  }
}
