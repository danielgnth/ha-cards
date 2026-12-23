import {
  mdiAccountArrowRight,
  mdiChevronDown,
  mdiChevronRight,
  mdiCircleMedium,
  mdiHome,
  mdiHomeThermometer,
  mdiKnob,
  mdiLeaf,
  mdiMinus,
  mdiMotionSensor,
  mdiPlus,
  mdiPower,
  mdiRocketLaunch,
  mdiSleep,
  mdiSnowflake,
  mdiSofa,
  mdiThermometer,
  mdiWaterPercent,
} from "@mdi/js";
import { css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, state } from "lit/decorators.js";
import {
  type ClimateView,
  climateView,
  numericState,
  type RoomClimate,
  steppedTarget,
  stringAttribute,
} from "#domain";
import { OptimisticValue, RoomElement } from "#session";
import { buttonReset, cardSurface } from "#ui";

interface PresetStyle {
  readonly icon: string;
  readonly color: string;
}

const NEUTRAL = "#6f7378";

const PRESETS: ReadonlyMap<string, PresetStyle> = new Map([
  ["none", { icon: mdiKnob, color: NEUTRAL }],
  ["frost", { icon: mdiSnowflake, color: "#3f8fd2" }],
  ["eco", { icon: mdiLeaf, color: "#4c9f50" }],
  ["comfort", { icon: mdiSofa, color: "#f2a137" }],
  ["boost", { icon: mdiRocketLaunch, color: "#e0533d" }],
  ["away", { icon: mdiAccountArrowRight, color: NEUTRAL }],
  ["home", { icon: mdiHome, color: "#f2a137" }],
  ["sleep", { icon: mdiSleep, color: "#6a6fc9" }],
  ["activity", { icon: mdiMotionSensor, color: "#4c9f50" }],
]);

const UNKNOWN_PRESET: PresetStyle = { icon: mdiCircleMedium, color: NEUTRAL };

const presetStyle = (preset: string): PresetStyle => PRESETS.get(preset) ?? UNKNOWN_PRESET;

/** Quick taps on plus and minus are sent as one command. */
const TARGET_DELAY_MS = 600;

@customElement("rp-climate")
export class Climate extends RoomElement {
  static override styles = [
    buttonReset,
    cardSurface,
    css`
      :host {
        display: block;
      }
      .title {
        display: flex;
        align-items: center;
        gap: 10px;
        min-height: 40px;
        font-size: 14px;
        font-weight: 500;
      }
      .reading {
        display: flex;
        align-items: center;
        gap: 4px;
        font-size: 14px;
        --rp-icon-size: 16px;
      }
      .card {
        padding: 10px 12px;
      }
      .presets {
        display: flex;
        border-radius: 10px;
        background: var(--rp-control);
        overflow: hidden;
      }
      .presets button {
        position: relative;
        display: flex;
        flex: 1;
        align-items: center;
        justify-content: center;
        height: 44px;
        border-radius: 10px;
        --rp-icon-size: 22px;
      }
      .presets button {
        transition: color 180ms ease-in-out;
      }
      .presets button::before {
        content: "";
        position: absolute;
        inset: 0;
        border-radius: 10px;
        background: var(--preset-color);
        opacity: 0;
        transition: opacity 80ms ease-in-out;
      }
      .presets button[aria-pressed="true"] {
        color: #ffffff;
      }
      .presets button[aria-pressed="true"]::before {
        opacity: 1;
      }
      .presets rp-icon {
        position: relative;
      }
      .presets button:disabled {
        opacity: 0.4;
      }
      .details {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 12px;
        animation: appear 180ms ease-in-out;
      }
      @keyframes appear {
        from {
          opacity: 0;
        }
      }
      .presets + .details {
        margin-top: 10px;
      }
      .details button {
        position: relative;
        display: flex;
        overflow: hidden;
        align-items: center;
        justify-content: center;
        width: 56px;
        height: 44px;
        border-radius: 10px;
        background: var(--rp-control);
      }
      .details button[aria-pressed="true"] {
        color: var(--rp-warm);
      }
      .details button:disabled {
        opacity: 0.4;
      }
      .target {
        min-width: 96px;
        font-size: 22px;
        text-align: center;
      }
    `,
  ];

  @state() private expanded = false;

  private readonly preset = new OptimisticValue<string | undefined>(this);
  private readonly power = new OptimisticValue<boolean>(this);
  private readonly target = new OptimisticValue<number | undefined>(this);
  /** Sends a target that is shown but not yet sent. Bound to the thermostat it was set for. */
  private pendingTarget?: { readonly send: () => void; readonly timer: number };

  protected override entityIds(): readonly string[] {
    const { climate, temperature, humidity } = this.session.room;
    return [climate?.entity, temperature, humidity].filter((id): id is string => Boolean(id));
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.flushTarget();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    // The room may use another thermostat now.
    if (changed.has("session")) this.flushTarget();
  }

  protected override render(): TemplateResult {
    const { climate } = this.session.room;
    const { localize } = this.session;
    const view = climate ? climateView(climate, this.entity(climate.entity)) : undefined;
    const hasPresets = view !== undefined && view.presets.length > 0;
    const hasDetails = view !== undefined && (view.canSetTarget || view.canSwitch);
    const expanded = hasDetails && (this.expanded || !hasPresets);
    return html`
      <rp-section .icon=${mdiHomeThermometer} .heading=${localize.text("climate.title")}>
        ${hasPresets && hasDetails ? this.renderToggle(expanded) : nothing}
        ${this.renderReadings(view)}
        ${climate && (hasPresets || hasDetails) ? this.renderControls(climate, view, expanded) : nothing}
      </rp-section>
    `;
  }

  private renderToggle(expanded: boolean): TemplateResult {
    const { localize } = this.session;
    return html`
      <button
        class="title"
        slot="title"
        aria-expanded=${expanded}
        title=${localize.text("climate.details")}
        @click=${this.toggleDetails}
      >
        ${localize.text("climate.title")}
        <rp-icon .path=${expanded ? mdiChevronDown : mdiChevronRight}></rp-icon>
      </button>
    `;
  }

  private renderReadings(view: ClimateView | undefined): TemplateResult {
    const { room, localize } = this.session;
    const sensor = this.entity(room.temperature);
    const measured = numericState(sensor);
    const temperature = measured ?? view?.current;
    // A sensor can have another unit than the rest of the home.
    const unit =
      (measured !== undefined && stringAttribute(sensor, "unit_of_measurement")) ||
      room.temperature_unit;
    const humidity = numericState(this.entity(room.humidity));
    return html`
      ${
        temperature === undefined
          ? nothing
          : html`<span class="reading" slot="actions" data-reading="temperature">
              <rp-icon .path=${mdiThermometer}></rp-icon>${localize.number(temperature, 1)} ${unit}
            </span>`
      }
      ${
        humidity === undefined
          ? nothing
          : html`<span class="reading" slot="actions" data-reading="humidity">
              <rp-icon .path=${mdiWaterPercent}></rp-icon>${localize.percent(Math.round(humidity))}
            </span>`
      }
    `;
  }

  private renderControls(
    climate: RoomClimate,
    view: ClimateView,
    expanded: boolean,
  ): TemplateResult {
    const active = this.preset.resolve(view.preset, climate.entity);
    return html`
      <div class="card" data-entity=${climate.entity}>
        ${
          view.presets.length > 0
            ? html`<div class="presets">
                ${view.presets.map((preset) =>
                  this.renderPreset(preset, preset === active, view.available),
                )}
              </div>`
            : nothing
        }
        ${expanded ? this.renderDetails(climate, view) : nothing}
      </div>
    `;
  }

  private renderPreset(preset: string, isActive: boolean, available: boolean): TemplateResult {
    const { icon, color } = presetStyle(preset);
    return html`
      <button
        aria-label=${this.session.localize.preset(preset)}
        aria-pressed=${isActive}
        data-preset=${preset}
        style="--preset-color:${color}"
        ?disabled=${!available}
        @click=${this.selectPreset}
      >
        <rp-icon .path=${icon}></rp-icon>
      </button>
    `;
  }

  private renderDetails(climate: RoomClimate, view: ClimateView): TemplateResult {
    const { localize, room } = this.session;
    const isOn = this.power.resolve(!view.isOff, climate.entity);
    const target = this.target.resolve(view.target, climate.entity);
    const adjustable = view.available && view.canSetTarget && isOn;
    return html`
      <div class="details">
        <button
          aria-label=${localize.text(isOn ? "climate.turn_off" : "climate.turn_on")}
          aria-pressed=${isOn}
          data-on=${isOn}
          ?disabled=${!view.available || !view.canSwitch}
          @click=${this.togglePower}
        >
          <rp-icon .path=${mdiPower}></rp-icon><rp-ripple></rp-ripple>
        </button>
        <button
          aria-label=${localize.text("climate.decrease")}
          data-direction="-1"
          ?disabled=${!adjustable}
          @click=${this.stepTarget}
        >
          <rp-icon .path=${mdiMinus}></rp-icon><rp-ripple></rp-ripple>
        </button>
        <span class="target" aria-live="polite">
          ${
            isOn
              ? target === undefined
                ? "–"
                : `${localize.number(target, 1)} ${room.temperature_unit}`
              : localize.text("climate.off")
          }
        </span>
        <button
          aria-label=${localize.text("climate.increase")}
          data-direction="1"
          ?disabled=${!adjustable}
          @click=${this.stepTarget}
        >
          <rp-icon .path=${mdiPlus}></rp-icon><rp-ripple></rp-ripple>
        </button>
      </div>
    `;
  }

  private toggleDetails(): void {
    this.expanded = !this.expanded;
  }

  private selectPreset(event: Event): void {
    const preset = (event.currentTarget as HTMLElement).dataset["preset"];
    const { climate } = this.session.room;
    if (!preset || !climate) return;
    this.discardTarget();
    void this.preset.run(preset, this.session.actions.setClimatePreset(climate.entity, preset));
  }

  private togglePower(event: Event): void {
    const turnOn = (event.currentTarget as HTMLElement).dataset["on"] !== "true";
    const { climate } = this.session.room;
    if (climate) {
      this.discardTarget();
      void this.power.run(turnOn, this.session.actions.setClimatePower(climate.entity, turnOn));
    }
  }

  private stepTarget(event: Event): void {
    const direction = (event.currentTarget as HTMLElement).dataset["direction"] === "1" ? 1 : -1;
    const { actions, room } = this.session;
    if (!room.climate) return;
    const { entity } = room.climate;
    const view = climateView(room.climate, this.entity(entity));
    const next = steppedTarget(
      { ...view, target: this.target.resolve(view.target, entity) },
      direction,
    );
    if (next === undefined) return;
    this.target.propose(next);
    window.clearTimeout(this.pendingTarget?.timer);
    this.pendingTarget = {
      send: () => void this.target.run(next, actions.setClimateTarget(entity, next)),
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

  /** Forgets the target, because a preset or switching off replaces it. */
  private discardTarget(): void {
    window.clearTimeout(this.pendingTarget?.timer);
    this.pendingTarget = undefined;
    this.target.clear();
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-climate": Climate;
  }
}
