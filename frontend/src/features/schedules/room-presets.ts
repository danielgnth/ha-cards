import { css, html, LitElement, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { clampStepTemperature, heatingValueColor } from "#features/thermostat";
import { type AreasHass, areasStyles, haTemperatureUnit } from "#shared/areas-kit";
import type { House, PresetTemperatures } from "#shared/domain";
import { buttonReset } from "#shared/ui";
import {
  collectTargetPresets,
  STANDARD_PRESETS,
  schedulePresetLabel,
  setAreaPresetTemperature,
} from "./heating";
import type { PresetSet } from "./presets";
import { heldPreset, presetSourceOf, usualPreset } from "./pricing";
import type { ScheduleTexts } from "./texts";

/**
 * What presets mean in a single room, one tile each. Fires `preset-set` for what Versatile
 * Thermostat holds, and `house-edit` for all else.
 */
@customElement("rp-room-presets")
export class RoomPresets extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(132px, 1fr));
        gap: 8px;
      }
      label {
        display: grid;
        gap: 2px;
        padding: 10px 12px;
        border: 1px solid var(--ba-line);
        border-radius: 10px;
        min-width: 0;
      }
      label:focus-within {
        border-color: var(--ba-pri);
      }
      .name {
        display: flex;
        align-items: center;
        gap: 7px;
        font-size: 13px;
        font-weight: 500;
      }
      i {
        flex: none;
        width: 9px;
        height: 9px;
        border-radius: 3px;
      }
      .value {
        display: flex;
        align-items: baseline;
        font-size: 20px;
        font-weight: 500;
      }
      input {
        padding: 0;
        border: 0;
        outline: none;
        background: transparent;
        color: inherit;
        font: inherit;
        appearance: textfield;
      }
      input::-webkit-inner-spin-button {
        appearance: none;
      }
      input::placeholder {
        color: var(--ba-fg);
        opacity: 0.75;
      }
      small {
        overflow: hidden;
        color: var(--ba-sub);
        font-size: 11px;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
    `,
  ];

  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) areaId = "";
  @property({ attribute: false }) known: readonly PresetTemperatures[] = [];
  @property({ attribute: false }) source?: AreasHass | undefined;
  @property({ attribute: false }) texts!: ScheduleTexts;

  protected override render(): TemplateResult {
    const there = collectTargetPresets(this.house, this.areaId, this.source);
    const usual = STANDARD_PRESETS.filter((preset) => there.includes(preset));
    const others = there.filter((preset) => !usual.includes(preset) && preset !== "off");
    return html`${[...usual, ...others].map((preset) => this.renderTile(preset))}`;
  }

  private renderTile(preset: string): TemplateResult {
    const { house, known, areaId, texts } = this;
    const { own, inherited } = usualPreset(house, known, areaId, preset);
    const origin = presetSourceOf(known, areaId);
    const color = heatingValueColor(
      preset,
      own ?? inherited ?? null,
      haTemperatureUnit(this.source),
    );
    const from =
      origin === "versatile"
        ? texts.room_preset_versatile
        : origin === "central"
          ? texts.room_preset_central
          : own === undefined
            ? texts.room_preset_shared
            : texts.room_preset_own;
    return html`
      <label>
        <span class="name"><i style="background:${color}"></i>${schedulePresetLabel(preset, texts)}</span>
        <span class="value">
          <input
            type="number"
            inputmode="decimal"
            min="5"
            max="35"
            step="0.5"
            placeholder=${inherited ?? "–"}
            ?disabled=${origin === "central"}
            data-preset=${preset}
            style="width:${String(own ?? inherited ?? "–").length + 0.4}ch"
            .value=${own === undefined ? "" : String(own)}
            @change=${this.change}
          />°
        </span>
        <small>${from}</small>
      </label>
    `;
  }

  private change(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    const preset = input.dataset["preset"] ?? "";
    const { house, areaId, known } = this;
    const held = heldPreset(known, areaId, preset);
    const temperature =
      input.value === "" ? undefined : clampStepTemperature(Number(input.value), 5, 35, 0.1);
    if (held === undefined) {
      const detail = setAreaPresetTemperature(house, areaId, preset, temperature);
      this.dispatchEvent(new CustomEvent<House>("house-edit", { detail }));
    } else if (temperature === undefined) input.value = String(held);
    else {
      const detail: PresetSet = { area: areaId, preset, temperature };
      this.dispatchEvent(new CustomEvent("preset-set", { detail }));
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-room-presets": RoomPresets;
  }
}
