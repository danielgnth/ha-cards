import { css, html, LitElement, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { clampStepTemperature, formatDegrees, heatingValueColor } from "#features/thermostat";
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
import { activePresetOverride, heldPreset, presetSourceOf, usualPreset } from "./pricing";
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
        grid-template-columns: repeat(auto-fill, minmax(148px, 1fr));
        gap: 8px;
      }
      label {
        display: grid;
        gap: 3px;
        padding: 10px 12px;
        border: 1px solid var(--ba-line);
        border-radius: 10px;
        min-width: 0;
        align-content: start;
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
      .name i {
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
        font-variant-numeric: tabular-nums;
      }
      .value.now {
        font-weight: 600;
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
      .override-note {
        display: flex;
        align-items: flex-start;
        gap: 5px;
        color: var(--ba-sub);
        font-size: 11px;
        line-height: 1.35;
      }
      .ov-dot {
        flex: none;
        width: 7px;
        height: 7px;
        margin-top: 4px;
        border-radius: 50%;
      }
      .usual-inline {
        display: inline-flex;
        align-items: baseline;
        color: var(--ba-fg);
        font-variant-numeric: tabular-nums;
      }
      .usual-inline input {
        border-bottom: 1px dashed var(--ba-line);
        text-align: center;
      }
      .usual-inline input:focus {
        border-bottom-color: var(--ba-pri);
      }
      .usual-inline input:disabled {
        border-bottom-color: transparent;
      }
    `,
  ];

  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) areaId = "";
  @property({ attribute: false }) known: readonly PresetTemperatures[] = [];
  @property({ attribute: false }) activeLayerIds: readonly string[] = [];
  @property({ attribute: false }) source?: AreasHass | undefined;
  @property({ attribute: false }) texts!: ScheduleTexts;
  @property({ type: String }) language = "en";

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
    const entry = known.find((row) => row.area === areaId);
    const serverNow = entry?.now[preset];
    const baseline = entry?.usual[preset] ?? own ?? inherited;
    const isOverridden =
      serverNow !== undefined && baseline !== undefined && Math.abs(serverNow - baseline) >= 0.01;
    const shownTemp = isOverridden ? serverNow : (own ?? inherited ?? null);
    const color = heatingValueColor(preset, shownTemp, haTemperatureUnit(this.source));
    const input = this.renderInput(preset, own, inherited, origin === "central");

    if (isOverridden) {
      const override = activePresetOverride(house, this.activeLayerIds, areaId, preset);
      const ovColor = override?.layer.color ?? "var(--ba-pri)";
      const nowText = formatDegrees(serverNow, this.language);
      const prefix = override ? `${override.layer.name}: ${nowText}` : nowText;
      return html`
        <label class="overridden" style="border-color:${ovColor}">
          <span class="name"><i style="background:${color}"></i>${schedulePresetLabel(preset, texts)}</span>
          <span class="value now">${nowText}</span>
          <span class="override-note">
            <i class="ov-dot" style="background:${ovColor}"></i>
            <span>
              ${prefix}, ${texts.room_preset_usually}
              <span class="usual-inline">${input}°</span>
            </span>
          </span>
        </label>
      `;
    }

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
        <span class="value">${input}°</span>
        <small>${from}</small>
      </label>
    `;
  }

  private renderInput(
    preset: string,
    own: number | undefined,
    inherited: number | undefined,
    isDisabled: boolean,
  ): TemplateResult {
    return html`
      <input
        type="number"
        inputmode="decimal"
        min="5"
        max="35"
        step="0.5"
        aria-label=${`${schedulePresetLabel(preset, this.texts)} (${this.texts.room_preset_usually})`}
        placeholder=${inherited ?? "–"}
        ?disabled=${isDisabled}
        data-preset=${preset}
        style="width:${String(own ?? inherited ?? "–").length + 0.25}ch"
        .value=${own === undefined ? "" : String(own)}
        @change=${this.change}
      />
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
