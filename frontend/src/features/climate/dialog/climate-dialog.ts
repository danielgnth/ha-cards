import { mdiMinus, mdiPlus, mdiThermometer } from "@mdi/js";
import { css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { ThermostatHoldDetail } from "#shared/domain";
import {
  type ClimateView,
  climateView,
  displayName,
  type RoomClimate,
  steppedTarget,
  type ThermostatSchedule,
} from "#shared/domain";
import type { Choice } from "#shared/popup";
import { type House, OptimisticValue, RoomElement } from "#shared/session";
import { buttonReset } from "#shared/ui";
import "#shared/popup";
import "#features/thermostat";
import { presetStyle } from "../presets";
import "./dial";
import { TEXTS } from "./texts";

/** Quick taps on plus and minus are sent as one command. */
const TARGET_DELAY_MS = 600;

/** The popup of a thermostat. Fires `closed`, for the owner to remove it. */
@customElement("rp-climate-dialog")
export class ClimateDialog extends RoomElement {
  static override styles = [
    buttonReset,
    css`
      p {
        margin: 0;
      }
      .controls {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 24px;
      }
      .measured {
        text-align: center;
      }
      .measured span {
        display: block;
        color: var(--rp-text-muted);
        font-size: 14px;
      }
      .measured strong {
        font-size: 20px;
        font-weight: 500;
      }
      .dial {
        position: relative;
        width: 320px;
        max-width: 100%;
        height: 300px;
      }
      /* A glow in the color of what the thermostat is doing. */
      .dial::before {
        content: "";
        position: absolute;
        inset: -10%;
        background: radial-gradient(closest-side, var(--action-color, transparent), transparent);
        opacity: 0.15;
        pointer-events: none;
      }
      .info {
        position: absolute;
        inset: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 8px;
        height: 320px;
        pointer-events: none;
      }
      .action {
        min-height: 1.35em;
        color: var(--action-color, inherit);
        font-size: 16px;
        font-weight: 500;
      }
      .target {
        display: flex;
        font-size: 57px;
        line-height: 1;
      }
      .target.off {
        font-size: 36px;
      }
      .small {
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        padding: 2px 0 2px 2px;
        font-size: 22px;
      }
      .inside {
        display: none;
        align-items: center;
        gap: 4px;
        font-size: 14px;
        --rp-icon-size: 16px;
      }
      .steps {
        position: absolute;
        right: 0;
        bottom: 0;
        left: 0;
        display: flex;
        justify-content: center;
        gap: 24px;
        pointer-events: none;
      }
      .steps button {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
        box-sizing: border-box;
        width: 48px;
        height: 48px;
        overflow: hidden;
        border: 1px solid var(--rp-text-muted);
        border-radius: 50%;
        pointer-events: auto;
      }
      .steps button:disabled {
        opacity: 0.4;
      }
      .schedule {
        width: 100%;
        max-width: 440px;
      }
      /* The schedule needs its place as well, also on a wide display. */
      @media (min-height: 501px) and (max-height: 900px) {
        .has-schedule .measured {
          display: none;
        }
        .has-schedule .inside {
          display: flex;
        }
        .controls.has-schedule {
          gap: 18px;
        }
        .has-schedule .dial {
          width: 256px;
          height: 240px;
        }
        .has-schedule .info {
          height: 256px;
        }
        .has-schedule .target {
          font-size: 48px;
        }
        .has-schedule .target.off {
          font-size: 32px;
        }
        .has-schedule .small {
          font-size: 18px;
        }
      }
      /* Everything has to fit without scrolling on the smallest display. */
      @media (max-height: 500px) {
        .measured {
          display: none;
        }
        .controls {
          gap: 14px;
        }
        /* What the rest of the popup leaves. */
        .dial {
          --size: min(320px, max(200px, calc(100vh - var(--rp-popup-space, 24px) - 128px)));
          width: var(--size);
          height: calc(var(--size) - 16px);
        }
        .info {
          gap: 4px;
          height: calc(var(--size) - 16px);
        }
        .inside {
          display: flex;
        }
        .controls.has-schedule {
          gap: 10px;
        }
        .controls.has-schedule .dial {
          --size: min(216px, max(188px, calc(100vh - var(--rp-popup-space, 24px) - 224px)));
        }
        .controls.has-schedule .action {
          font-size: 14px;
        }
        .controls.has-schedule .target {
          font-size: 40px;
        }
        .controls.has-schedule .target.off {
          font-size: 28px;
        }
        .controls.has-schedule .small {
          font-size: 15px;
        }
        .controls.has-schedule .inside {
          font-size: 12px;
          --rp-icon-size: 14px;
        }
        .controls.has-schedule .steps button {
          width: 42px;
          height: 42px;
        }
      }
    `,
  ];

  @property({ attribute: false }) climate!: RoomClimate;
  /** The heading. `null` falls back to the name of the thermostat. */
  @property({ attribute: false }) name: string | null = null;

  /** Follows the finger on the dial. */
  @state() private dragged?: number;
  @state() private schedule: ThermostatSchedule | null = null;

  private readonly power = new OptimisticValue<boolean>(this);
  private readonly preset = new OptimisticValue<string | undefined>(this);
  private readonly target = new OptimisticValue<number | undefined>(this);
  /** Sends a target that is shown but not yet sent. Bound to the thermostat it was set for. */
  private pendingTarget?: { readonly send: () => void; readonly timer: number };
  private stopSchedule?: () => void;
  private scheduleWatch?: { readonly house: House; readonly entity: string };

  override disconnectedCallback(): void {
    // First, or the target would wait for an answer that nobody shows any more.
    this.flushTarget();
    this.stopScheduleWatch();
    super.disconnectedCallback();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    // It may be about another thermostat now.
    if (changed.has("session") || changed.has("climate")) this.flushTarget();
    this.ensureScheduleWatch();
  }

  protected override entityIds(): readonly string[] {
    return [this.climate.entity];
  }

  protected override render(): TemplateResult {
    const { room, localize } = this.session;
    const { entity: id } = this.climate;
    const entity = this.entity(id);
    const view = climateView(this.climate, entity);
    const isOn = this.power.resolve(!view.isOff, id);
    const measured =
      view.current === undefined
        ? undefined
        : `${localize.number(view.current, 1)} ${room.temperature_unit}`;
    const colors = `--dial-color:${(isOn && view.color) || "var(--rp-text-muted)"};--action-color:${
      isOn && view.actionColor ? view.actionColor : "initial"
    }`;
    return html`
      <rp-popup
        .heading=${displayName({ entity: id, name: this.name }, entity)}
        .closeLabel=${localize.text("popup.close")}
        @closed=${this.forwardClosed}
      >
        <div class="controls ${this.schedule ? "has-schedule" : ""}">
          ${
            measured
              ? html`<p class="measured">
                  <span>${TEXTS[localize.language].current}</span><strong>${measured}</strong>
                </p>`
              : nothing
          }
          <div class="dial" style=${colors}>
            ${this.renderDial(view, isOn, this.target.resolve(view.target, id), measured)}
          </div>
          ${this.renderGroup(view, isOn, this.preset.resolve(view.preset, id))}
          ${
            this.schedule
              ? html`
                  <rp-thermostat-schedule
                    class="schedule"
                    .schedule=${this.schedule}
                    .language=${localize.language}
                    .temperatureUnit=${room.temperature_unit}
                    variant="wall"
                    @hold=${this.onScheduleHold}
                    @release=${this.onScheduleRelease}
                  ></rp-thermostat-schedule>
                `
              : nothing
          }
        </div>
      </rp-popup>
    `;
  }

  private renderDial(
    view: ClimateView,
    isOn: boolean,
    target: number | undefined,
    measured: string | undefined,
  ): TemplateResult {
    const { localize } = this.session;
    const adjustable = view.available && view.canSetTarget && isOn;
    const shown = this.dragged ?? target;
    return html`
      <rp-dial
        .value=${view.canSetTarget ? target : undefined}
        .current=${view.current}
        .min=${view.min}
        .max=${view.max}
        .step=${view.step}
        .inactive=${!isOn}
        .disabled=${!adjustable}
        .label=${localize.text("climate.target")}
        .format=${this.format}
        @slider-moved=${this.follow}
        @slider-changed=${this.setTarget}
      ></rp-dial>
      <div class="info">
        <p class="action">
          ${isOn && view.action ? (TEXTS[localize.language].actions.get(view.action) ?? nothing) : nothing}
        </p>
        ${this.renderTarget(view, isOn, shown)}
        ${
          measured
            ? html`<p class="inside">
                <rp-icon .path=${mdiThermometer}></rp-icon>${measured}
              </p>`
            : nothing
        }
      </div>
      <div class="steps">
        ${this.renderStep(-1, mdiMinus, adjustable)} ${this.renderStep(1, mdiPlus, adjustable)}
      </div>
    `;
  }

  private renderTarget(
    view: ClimateView,
    isOn: boolean,
    value: number | undefined,
  ): TemplateResult {
    const { localize, room } = this.session;
    if (!view.available) {
      return html`<p class="target off">${localize.text("state.unavailable")}</p>`;
    }
    if (!isOn) return html`<p class="target off">${localize.text("climate.off")}</p>`;
    if (value === undefined) return html`<p class="target">–</p>`;
    // Large whole degrees with small decimals, like Home Assistant.
    const text = localize.number(value, 1);
    return html`
      <p class="target" aria-label="${text} ${room.temperature_unit}">
        ${text.slice(0, -2)}
        <span class="small">
          <span>${room.temperature_unit}</span><span>${text.slice(-2)}</span>
        </span>
      </p>
    `;
  }

  private renderStep(direction: 1 | -1, icon: string, enabled: boolean): TemplateResult {
    const label = direction === 1 ? "increase" : "decrease";
    return html`
      <button
        aria-label=${TEXTS[this.session.localize.language][label]}
        data-direction=${direction}
        ?disabled=${!enabled}
        @click=${this.stepTarget}
      >
        <rp-icon .path=${icon}></rp-icon><rp-ripple></rp-ripple>
      </button>
    `;
  }

  private renderGroup(
    view: ClimateView,
    isOn: boolean,
    preset: string | undefined,
  ): TemplateResult | typeof nothing {
    const { localize } = this.session;
    if (!view.canSwitch && view.presets.length === 0) return nothing;
    return html`
      <rp-button-group
        .isOn=${view.canSwitch ? isOn : undefined}
        .powerLabel=${TEXTS[localize.language][isOn ? "turn_off" : "turn_on"]}
        .choices=${view.presets.map(
          (value): Choice => ({ value, label: localize.preset(value), ...presetStyle(value) }),
        )}
        .value=${isOn ? preset : undefined}
        .disabled=${!view.available}
        @power-pressed=${this.togglePower}
        @choice-pressed=${this.selectPreset}
      ></rp-button-group>
    `;
  }

  private get format(): (value: number) => string {
    const { localize, room } = this.session;
    return (value) => `${localize.number(value, 1)} ${room.temperature_unit}`;
  }

  private forwardClosed(): void {
    this.dispatchEvent(new CustomEvent("closed"));
  }

  private follow({ detail }: CustomEvent<number | null>): void {
    this.dragged = detail ?? undefined;
  }

  private setTarget({ detail }: CustomEvent<number>): void {
    this.discardTarget();
    this.propose(detail);
    this.flushTarget();
  }

  private stepTarget(event: Event): void {
    const direction = (event.currentTarget as HTMLElement).dataset["direction"] === "1" ? 1 : -1;
    const { climate } = this;
    const view = climateView(climate, this.entity(climate.entity));
    const target = this.target.resolve(view.target, climate.entity);
    const next = steppedTarget({ ...view, target }, direction);
    if (next !== undefined) this.propose(next);
  }

  private propose(value: number): void {
    const { actions } = this.session;
    const { entity } = this.climate;
    this.target.propose(value);
    window.clearTimeout(this.pendingTarget?.timer);
    this.pendingTarget = {
      send: () => void this.target.run(value, actions.setClimateTarget(entity, value)),
      timer: window.setTimeout(() => this.flushTarget(), TARGET_DELAY_MS),
    };
  }

  /** Sends a pending target now, so it is not lost. */
  private flushTarget(): void {
    const pending = this.pendingTarget;
    if (!pending) return;
    window.clearTimeout(pending.timer);
    this.pendingTarget = undefined;
    pending.send();
  }

  /** Forgets the target, because something else replaces it. */
  private discardTarget(): void {
    window.clearTimeout(this.pendingTarget?.timer);
    this.pendingTarget = undefined;
    this.target.clear();
  }

  private selectPreset({ detail }: CustomEvent<string>): void {
    this.discardTarget();
    const action = this.session.actions.setClimatePreset(this.climate.entity, detail);
    void this.preset.run(detail, action);
  }

  private togglePower(): void {
    const { entity } = this.climate;
    const view = climateView(this.climate, this.entity(entity));
    const turnOn = !this.power.resolve(!view.isOff, entity);
    this.discardTarget();
    void this.power.run(turnOn, this.session.actions.setClimatePower(entity, turnOn));
  }

  private ensureScheduleWatch(): void {
    const house = this.session?.house;
    const entity = this.climate?.entity;
    if (!house?.watchThermostatSchedule || !entity) {
      this.stopScheduleWatch();
      return;
    }
    if (this.scheduleWatch?.house === house && this.scheduleWatch.entity === entity) return;
    this.stopScheduleWatch();
    const target = { house, entity };
    this.scheduleWatch = target;
    this.stopSchedule = house.watchThermostatSchedule(entity, (schedule) => {
      if (this.scheduleWatch === target) this.schedule = schedule;
    });
  }

  private stopScheduleWatch(): void {
    this.stopSchedule?.();
    this.stopSchedule = undefined;
    this.scheduleWatch = undefined;
    this.schedule = null;
  }

  private onScheduleHold({ detail }: CustomEvent<ThermostatHoldDetail>): void {
    void this.session.house.holdThermostat?.(this.climate.entity, detail);
  }

  private onScheduleRelease(): void {
    void this.session.house.releaseThermostat?.(this.climate.entity);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-climate-dialog": ClimateDialog;
  }
}
