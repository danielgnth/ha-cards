import { mdiThermometer } from "@mdi/js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { AreaInfo, House, PresetTemperatures, ScheduleLayer } from "#domain";
import { clampStepTemperature, heatingValueColor } from "#thermostat";
import { buttonReset } from "#ui";
import { type AreasHass, haTemperatureUnit } from "./hass";
import {
  collectHousePresets,
  schedulePresetLabel,
  setAreaPresetTemperature,
  setHousePresetTemperature,
} from "./schedule-heating";
import { usualTemperatures, withPresetChange } from "./schedule-pricing";
import { formatScheduleText, type ScheduleTexts } from "./schedule-texts";
import { areasStyles } from "./styles";

export interface PresetSet {
  readonly area: string | null;
  readonly preset: string;
  readonly temperature: number;
}

/**
 * What presets mean, usually or while an override applies. The numbers of a Versatile Thermostat
 * are its own: `preset-set` changes them there. Everything else is part of the house (`house-edit`)
 * or of the override (`override-presets`).
 */
@customElement("rp-schedule-presets")
export class SchedulePresets extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      .scroll {
        overflow-x: auto;
      }
      table {
        width: 100%;
        border-collapse: collapse;
        font-size: 13px;
      }
      th {
        padding: 6px 4px;
        font-weight: 500;
      }
      thead th {
        color: var(--ba-sub);
        font-size: 12px;
        white-space: nowrap;
      }
      tbody tr {
        border-top: 1px solid var(--ba-line);
      }
      tbody th {
        padding-left: 0;
        text-align: left;
      }
      small {
        display: block;
        color: var(--ba-sub);
        font-size: 11px;
        font-weight: 400;
      }
      td {
        width: 92px;
        padding: 6px 4px;
        text-align: center;
      }
      .dot {
        display: inline-block;
        width: 8px;
        height: 8px;
        margin-right: 6px;
        border-radius: 50%;
      }
      input.field {
        width: 100%;
        max-width: 92px;
        height: 34px;
        padding: 0 4px;
        text-align: center;
        font-weight: 500;
      }
      input.field::placeholder {
        color: var(--ba-sub);
        font-weight: 400;
        opacity: 0.75;
      }
      input.field:disabled {
        border-color: transparent;
        background: transparent;
      }
      @media (max-width: 520px) {
        td {
          width: 62px;
          padding: 6px 2px;
        }
        .dot {
          display: none;
        }
      }
    `,
  ];

  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) areas: readonly AreaInfo[] = [];
  @property({ attribute: false }) known: readonly PresetTemperatures[] = [];
  /** An override, or nothing for what presets usually mean. */
  @property({ attribute: false }) layer?: ScheduleLayer | undefined;
  @property({ attribute: false }) source?: AreasHass | undefined;
  @property({ attribute: false }) texts!: ScheduleTexts;

  protected override render(): TemplateResult {
    const { house, texts, layer } = this;
    const presets = collectHousePresets(house, this.source);
    const heated = this.areas.filter(({ id }) => house.areas[id]?.heating?.climate);
    const unit = haTemperatureUnit(this.source);
    const usual = usualTemperatures(house, this.known, null);
    const hasVersatile = this.known.some(
      ({ source }) => source === "versatile" || source === "central",
    );
    return html`
      <div class="card">
        <h3><rp-icon .path=${mdiThermometer}></rp-icon>${texts.presets_house_heading}</h3>
        <p class="note">
          ${layer ? formatScheduleText(texts.presets_layer_note, { name: layer.name }) : texts.presets_house_note}
          ${hasVersatile ? texts.presets_versatile_note : nothing}
        </p>
        <div class="scroll">
          <table>
            <thead>
              <tr>
                <th></th>
                ${presets.map(
                  (preset) => html`
                    <th scope="col">
                      <i class="dot" style="background:${heatingValueColor(preset, usual[preset] ?? null, unit)}"></i>${schedulePresetLabel(preset, texts)}
                    </th>
                  `,
                )}
              </tr>
            </thead>
            <tbody>
              ${this.renderRow(null, texts.all_areas, presets)}
              ${heated.map(({ id, name }) => this.renderRow(id, name, presets))}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  private sourceOf(area: string | null): PresetTemperatures["source"] {
    return this.known.find((row) => row.area === area)?.source ?? "house";
  }

  private renderRow(area: string | null, name: string, presets: readonly string[]): TemplateResult {
    const { texts } = this;
    const source = this.sourceOf(area);
    const hint =
      source === "versatile"
        ? "Versatile Thermostat"
        : source === "central"
          ? area === null
            ? texts.presets_central
            : texts.presets_as_all
          : "";
    return html`
      <tr>
        <th scope="row">${name}${hint ? html`<small>${hint}</small>` : nothing}</th>
        ${presets.map((preset) => html`<td>${this.renderCell(area, name, preset)}</td>`)}
      </tr>
    `;
  }

  private renderCell(area: string | null, name: string, preset: string): TemplateResult {
    const { own, inherited } = this.valuesOf(area, preset);
    // A thermostat with the central numbers has none of its own to change.
    const isFixed = area !== null && this.sourceOf(area) === "central";
    return html`
      <input
        class="field"
        type="number"
        inputmode="decimal"
        min="5"
        max="35"
        step="0.5"
        aria-label=${`${name}, ${schedulePresetLabel(preset, this.texts)}`}
        placeholder=${inherited ?? "–"}
        ?disabled=${isFixed}
        data-area=${area ?? ""}
        data-preset=${preset}
        .value=${own === undefined ? "" : String(own)}
        @change=${this.change}
      />
    `;
  }

  /** What is set in this place, and what applies as long as nothing is. */
  private valuesOf(
    area: string | null,
    preset: string,
  ): { readonly own: number | undefined; readonly inherited: number | undefined } {
    const { house, known, layer } = this;
    const usual = usualTemperatures(house, known, area)[preset];
    if (layer) {
      const rows = layer.presets ?? [];
      const everywhere = rows.find((row) => row.target === null)?.temperatures[preset];
      const own = rows.find((row) => row.target === area)?.temperatures[preset];
      return { own, inherited: (area === null ? undefined : everywhere) ?? usual };
    }
    if (area === null) return { own: usual, inherited: undefined };
    if (this.sourceOf(area) === "versatile") return { own: usual, inherited: undefined };
    return {
      own: house.areas[area]?.heating?.presets?.[preset],
      inherited: usualTemperatures(house, known, null)[preset],
    };
  }

  private change(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    const area = input.dataset["area"] || null;
    const preset = input.dataset["preset"] ?? "";
    const typed = input.value === "" ? undefined : Number(input.value);
    const value = typed === undefined ? undefined : clampStepTemperature(typed, 5, 35, 0.1);
    const { house, layer } = this;
    if (layer) {
      this.announce("override-presets", withPresetChange(layer, area, preset, value));
      return;
    }
    const isHeldThere = this.known.find(
      (row) => row.area === area && ["versatile", "central"].includes(row.source),
    )?.usual[preset];
    if (isHeldThere !== undefined) {
      if (value === undefined) input.value = String(isHeldThere);
      else this.announce("preset-set", { area, preset, temperature: value } satisfies PresetSet);
      return;
    }
    this.announce(
      "house-edit",
      area === null
        ? setHousePresetTemperature(house, preset, value)
        : setAreaPresetTemperature(house, area, preset, value),
    );
  }

  private announce(type: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-schedule-presets": SchedulePresets;
  }
}
