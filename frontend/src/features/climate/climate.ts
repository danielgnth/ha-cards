import {
  mdiChevronRight,
  mdiHomeThermometer,
  mdiThermometer,
  mdiThermostat,
  mdiWaterPercent,
} from "@mdi/js";
import { css, html, nothing, type TemplateResult } from "lit";
import { customElement } from "lit/decorators.js";
import {
  type ClimateView,
  climateView,
  numericState,
  type RoomClimate,
  stringAttribute,
} from "#domain";
import { LazyPopup, OptimisticValue, RoomElement } from "#session";
import { buttonReset, cardSurface } from "#ui";
import { presetStyle } from "./presets";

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
        min-height: 32px;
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
      /* Belongs to the temperature before it, and is less important. */
      .target {
        margin-left: -4px;
        opacity: 0.65;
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
        transition: color 180ms ease-in-out;
        --rp-icon-size: 22px;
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
      .open {
        position: relative;
        display: flex;
        align-items: center;
        gap: 10px;
        width: 100%;
        min-height: 58px;
        overflow: hidden;
        font-size: 14px;
        font-weight: 500;
      }
    `,
  ];

  private readonly preset = new OptimisticValue<string | undefined>(this);
  private readonly popup = new LazyPopup(this, () => import("./dialog/climate-dialog"));

  protected override entityIds(): readonly string[] {
    const { climate, temperature, humidity } = this.session.room;
    return [climate?.entity, temperature, humidity].filter((id): id is string => Boolean(id));
  }

  protected override render(): TemplateResult {
    const { climate } = this.session.room;
    const { localize } = this.session;
    const view = climate ? climateView(climate, this.entity(climate.entity)) : undefined;
    const hasPopup = view !== undefined && (view.canSetTarget || view.canSwitch);
    return html`
      <rp-section .icon=${mdiHomeThermometer} .heading=${localize.text("climate.title")}>
        ${hasPopup ? this.renderTitle() : nothing}
        ${this.renderReadings(view)}
        ${climate && view ? this.renderControls(climate, view, hasPopup) : nothing}
      </rp-section>
      ${
        this.popup.isOpen && hasPopup
          ? html`<rp-climate-dialog
              .session=${this.session}
              @closed=${this.closePopup}
            ></rp-climate-dialog>`
          : nothing
      }
    `;
  }

  private renderTitle(): TemplateResult {
    const { localize } = this.session;
    return html`
      <button
        class="title"
        slot="title"
        aria-haspopup="dialog"
        title=${localize.text("climate.details")}
        @click=${this.openPopup}
      >
        ${localize.text("climate.title")}
        <rp-icon .path=${mdiChevronRight}></rp-icon>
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
    const hasTarget = room.climate_target && view?.available && !view.isOff;
    const target = hasTarget ? view.target : undefined;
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
        target === undefined
          ? nothing
          : html`<span
              class="reading target"
              slot="actions"
              data-reading="target"
              title=${localize.text("climate.target")}
            >
              → ${localize.number(target, 1)} ${room.temperature_unit}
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
    hasPopup: boolean,
  ): TemplateResult | typeof nothing {
    if (view.presets.length === 0) return hasPopup ? this.renderTarget(view) : nothing;
    const active = this.preset.resolve(view.preset, climate.entity);
    return html`
      <div class="card" data-entity=${climate.entity}>
        <div class="presets">
          ${view.presets.map((preset) =>
            this.renderPreset(preset, preset === active, view.available),
          )}
        </div>
      </div>
    `;
  }

  /** For thermostats without presets: the target, which opens the popup. */
  private renderTarget(view: ClimateView): TemplateResult {
    const { localize, room } = this.session;
    const text = !view.available
      ? localize.text("state.unavailable")
      : view.isOff || view.target === undefined
        ? localize.text(view.isOff ? "climate.off" : "climate.title")
        : `${localize.number(view.target, 1)} ${room.temperature_unit}`;
    return html`
      <button
        class="card open"
        aria-haspopup="dialog"
        ?disabled=${!view.available}
        @click=${this.openPopup}
      >
        <rp-icon .path=${mdiThermostat}></rp-icon>${text}<rp-ripple></rp-ripple>
      </button>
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

  private openPopup(): void {
    void this.popup.open();
  }

  private closePopup(): void {
    this.popup.close();
  }

  private selectPreset(event: Event): void {
    const preset = (event.currentTarget as HTMLElement).dataset["preset"];
    const { climate } = this.session.room;
    if (!preset || !climate) return;
    void this.preset.run(preset, this.session.actions.setClimatePreset(climate.entity, preset));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-climate": Climate;
  }
}
