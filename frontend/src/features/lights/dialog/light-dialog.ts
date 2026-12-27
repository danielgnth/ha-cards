import { mdiBrightness6, mdiPalette, mdiThermometer } from "@mdi/js";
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
} from "#shared/domain";
import type { MessageKey } from "#shared/i18n";
import type { Choice } from "#shared/popup";
import { OptimisticValue, RoomElement } from "#shared/session";
import "#shared/popup";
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
        /* What the rest of the popup leaves. */
        .controls {
          --size: max(120px, calc(100vh - var(--rp-popup-space, 24px) - 214px));
        }
        rp-slider,
        rp-color-wheel {
          height: var(--size);
          min-height: 0;
        }
        rp-color-wheel {
          width: var(--size);
          min-width: 0;
        }
      }
    `,
  ];

  @property({ attribute: false }) light!: RoomEntity;

  @state() private control: Control = "brightness";

  private readonly power = new OptimisticValue<boolean>(this);
  private readonly brightness = new OptimisticValue<number | undefined>(this);
  private readonly kelvin = new OptimisticValue<number | undefined>(this);
  private readonly color = new OptimisticValue<HueSaturation | undefined>(this, isSameColor);
  private followedAt = 0;

  protected override entityIds(): readonly string[] {
    return [this.light.entity];
  }

  protected override render(): TemplateResult {
    const { localize } = this.session;
    const entity = this.entity(this.light.entity);
    const view = lightView(entity);
    const isOn = this.power.resolve(view.isOn, this.light.entity);
    const brightness = this.brightness.resolve(view.brightness, this.light.entity);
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
        <p class="changed">
          ${entity ? html`<rp-ago .since=${entity.changedAt} .format=${localize.ago}></rp-ago>` : nothing}
        </p>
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
      const color = this.color.resolve(view.hueSaturation.value, this.light.entity);
      return html`<rp-color-wheel
        .value=${isOn ? color : undefined}
        .disabled=${!view.available}
        .label=${label}
        @color-moved=${this.followColor}
        @color-changed=${this.setColor}
      ></rp-color-wheel>`;
    }
    if (this.control === "color_temp" && view.kelvin) {
      const { value, min, max } = view.kelvin;
      const kelvin = this.kelvin.resolve(value, this.light.entity);
      return html`<rp-slider
        style="--slider-color:var(--rp-accent);--slider-background:${gradient(min, max)};--slider-background-opacity:1"
        .kind=${"cursor"}
        .inverted=${true}
        .value=${isOn ? kelvin : undefined}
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
    const controls: Control[] = ["brightness"];
    if (view.hueSaturation) controls.push("color");
    if (view.kelvin) controls.push("color_temp");
    const choices = controls.map(
      (value): Choice => ({
        value,
        icon: CONTROLS[value].icon,
        label: localize.text(CONTROLS[value].label),
      }),
    );
    return html`
      <rp-button-group
        .isOn=${isOn}
        .powerLabel=${localize.text("light.toggle")}
        .choices=${choices.length > 1 ? choices : []}
        .value=${this.control}
        .disabled=${!view.available}
        @power-pressed=${this.toggle}
        @choice-pressed=${this.choose}
      ></rp-button-group>
    `;
  }

  private forwardClosed(): void {
    this.dispatchEvent(new CustomEvent("closed"));
  }

  private choose({ detail }: CustomEvent<Control>): void {
    this.control = detail;
  }

  private toggle(): void {
    const { entity } = this.light;
    const turnOn = !this.power.resolve(lightView(this.entity(entity)).isOn, entity);
    for (const value of [this.brightness, this.kelvin, this.color]) value.clear();
    void this.power.run(turnOn, this.session.actions.setPower([entity], turnOn));
  }

  private setBrightness({ detail }: CustomEvent<number>): void {
    const action = this.session.actions.setLightBrightness(this.light.entity, detail);
    void this.power.run(true, action);
    void this.brightness.run(detail, action);
  }

  private setKelvin({ detail }: CustomEvent<number>): void {
    const action = this.session.actions.setLightKelvin(this.light.entity, detail);
    this.color.clear();
    void this.power.run(true, action);
    void this.kelvin.run(detail, action);
  }

  private setColor({ detail }: CustomEvent<HueSaturation>): void {
    const action = this.session.actions.setLightColor(this.light.entity, detail);
    this.kelvin.clear();
    void this.power.run(true, action);
    void this.color.run(detail, action);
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

/** Lights report what they made of a color, which is not exactly the same. */
const isSameColor = (a?: HueSaturation, b?: HueSaturation): boolean =>
  String(a?.map(Math.round)) === String(b?.map(Math.round));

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
