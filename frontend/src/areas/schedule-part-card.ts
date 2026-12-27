import { mdiMinus, mdiPlus, mdiTrashCanOutline } from "@mdi/js";
import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type {
  AreaGroup,
  AreaInfo,
  House,
  Moment,
  ScheduleKind,
  SchedulePart,
  ScheduleRow,
  SunEvent,
} from "#domain";
import {
  clampStepTemperature,
  classifyHeatingValue,
  formatDegrees,
  formatTemperatureValue,
  type HeatingValueKind,
  parseTemperatureString,
} from "#thermostat";
import { buttonReset } from "#ui";
import { type AreasHass, haTemperatureUnit } from "./hass";
import {
  collectTargetPresets,
  formatPresetWithTemperature,
  resolveHeatingBarColor,
  resolveHeatingValueTemperature,
} from "./schedule-heating";
import {
  DAY_MINUTES,
  formatDayGroup,
  formatMinute,
  normalizeMoment,
  parseMinute,
  partsToSpans,
  resolveMomentMinute,
  setRangeValue,
  splitSpan,
  targetDisplayName,
  updatePartMoment,
  valueColor,
  valueLabel,
} from "./schedule-logic";
import type { ScheduleTexts } from "./schedule-texts";
import { areasStyles } from "./styles";

export interface SelectedSpan {
  readonly target: string | null;
  readonly groupIndex: number;
  readonly begin: number;
  readonly end: number;
}

/**
 * Detail card for the currently selected schedule part (or gap in an override).
 * Heating offers Preset | Temperature (compact stepper, no slider) | Off.
 */
const SHUTTER_CHOICES = [100, 50, 0];

@customElement("rp-schedule-part-card")
export class SchedulePartCard extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      .dot {
        width: 10px;
        height: 10px;
        border-radius: 50%;
        flex: none;
      }
      /* One thing in one line, as far as the page is wide enough. */
      .line {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px 14px;
        min-height: 36px;
        padding: 8px 0;
      }
      .controls {
        display: flex;
        flex: 1;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px 14px;
        min-width: 220px;
      }
      .line + .line {
        border-top: 1px solid var(--ba-line);
      }
      .name {
        align-self: flex-start;
        width: 64px;
        line-height: 36px;
        font-size: 13px;
      }
      .inline {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        color: var(--ba-sub);
        font-size: 12px;
      }
      input.field.num {
        width: 72px;
        height: 34px;
      }
      input.field.time {
        width: 104px;
        height: 34px;
      }
      .chip[aria-pressed="true"] {
        color: var(--ba-pri);
      }
      .stepper {
        display: inline-flex;
        align-items: center;
        border: 1px solid var(--ba-line);
        border-radius: 18px;
        overflow: hidden;
        background: var(--ba-bg);
      }
      .step-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 34px;
        color: var(--ba-fg);
        --rp-icon-size: 16px;
      }
      .step-btn:hover {
        background: var(--ba-soft);
      }
      .step-input {
        box-sizing: border-box;
        width: 64px;
        height: 34px;
        border: 0;
        border-left: 1px solid var(--ba-line);
        border-right: 1px solid var(--ba-line);
        background: transparent;
        color: var(--ba-fg);
        font: inherit;
        font-size: 14px;
        font-weight: 500;
        text-align: center;
      }
      .unit-tag {
        font-size: 13px;
        color: var(--ba-sub);
      }
      .field-error {
        width: 100%;
        margin: 0;
        color: var(--ba-danger);
        font-size: 12px;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 16px;
        margin-top: 10px;
        padding-top: 8px;
        border-top: 1px solid var(--ba-line);
      }
    `,
  ];

  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) areas: readonly AreaInfo[] = [];
  @property({ attribute: false }) groups: readonly AreaGroup[] = [];
  @property({ attribute: false }) kind: ScheduleKind = "heating";
  @property({ type: Boolean }) isNormal = true;
  @property({ attribute: false }) row?: ScheduleRow;
  @property({ attribute: false }) selection?: SelectedSpan;
  @property({ attribute: false }) texts!: ScheduleTexts;
  @property({ attribute: false }) source?: AreasHass;
  @property({ type: String }) language = "en";

  @state() private momentError?: { readonly edge: "begin" | "end"; readonly text: string };
  @state() private chosenHeatingMode?: HeatingValueKind;

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    if (changed.has("selection") || changed.has("row")) {
      this.momentError = undefined;
      this.chosenHeatingMode = undefined;
    }
  }

  private activeGroup(row: ScheduleRow, selection: SelectedSpan) {
    return row.week[selection.groupIndex] ?? row.week[0];
  }

  private activeSpan(row: ScheduleRow, selection: SelectedSpan) {
    const group = this.activeGroup(row, selection);
    const parts = group?.parts ?? [];
    const spans = partsToSpans(parts);
    const span =
      spans.find((s) => s.begin === selection.begin) ??
      spans.find((s) => s.begin <= selection.begin && s.end > selection.begin) ??
      spans[0];
    return { group, parts, span };
  }

  private removeRowLabel(row: ScheduleRow): string {
    if (row.target === null) return this.texts.sched_remove_row;
    return this.isNormal ? this.texts.sched_back_to_all : this.texts.sched_change_nothing;
  }

  protected override render(): TemplateResult {
    const { texts, row, selection } = this;
    if (!row || !selection) {
      return html`<div class="card"><p class="note" style="margin:0">${texts.sched_tap_hint}</p></div>`;
    }
    const { group, parts, span } = this.activeSpan(row, selection);
    if (!span) {
      return html`<div class="card"><p class="note" style="margin:0">${texts.sched_tap_hint}</p></div>`;
    }
    const part = span.part;
    const unit = haTemperatureUnit(this.source);
    const dotColor = part
      ? this.kind === "heating"
        ? resolveHeatingBarColor(
            this.house,
            row.target,
            row.except_areas,
            part.value,
            this.source,
            unit,
          )
        : valueColor("shutters", part.value)
      : "#696e75";
    const rowTitle = targetDisplayName(row.target, this.areas, this.groups, texts);
    const daySuffix = group ? ` · ${formatDayGroup(group.days, texts)}` : "";

    return html`
      <div class="card">
        <h3>
          <i class="dot" style="background:${dotColor}"></i>
          ${rowTitle}${daySuffix}
          <span>
            ${formatMinute(span.begin)} ${texts.sched_range_to} ${formatMinute(span.end)}
          </span>
        </h3>
        ${this.renderValueControls(row, parts, span.begin, span.end, part)}
        ${this.renderMomentEditors(span)}
        <div class="actions">
          <button
            class="lnk"
            data-begin=${span.begin}
            data-end=${span.end}
            data-is-part=${part ? "1" : "0"}
            data-val=${part?.value ?? ""}
            @click=${this.onSplit}
          >
            <rp-icon .path=${mdiPlus}></rp-icon>${texts.sched_split}
          </button>
          <button class="lnk del" @click=${this.onRemoveRow}>
            <rp-icon .path=${mdiTrashCanOutline}></rp-icon>${this.removeRowLabel(row)}
          </button>
        </div>
      </div>
    `;
  }

  private renderMomentEditors(
    span: ReturnType<typeof partsToSpans>[number],
  ): TemplateResult | typeof nothing {
    if (!span.part || span.partIndex === null) return nothing;
    return html`
      ${span.begin > 0 || !this.isNormal ? this.renderMomentEditor("begin", span.part.begin, span.partIndex) : nothing}
      ${span.end < DAY_MINUTES || !this.isNormal ? this.renderMomentEditor("end", span.part.end, span.partIndex) : nothing}
    `;
  }

  private renderValueControls(
    row: ScheduleRow,
    parts: readonly SchedulePart[],
    begin: number,
    end: number,
    part: SchedulePart | undefined,
  ): TemplateResult {
    if (this.kind === "heating") {
      return this.renderHeatingControls(row, parts, begin, end, part);
    }
    return this.renderShutterControls(begin, end, part);
  }

  private renderHeatingControls(
    row: ScheduleRow,
    parts: readonly SchedulePart[],
    begin: number,
    end: number,
    part: SchedulePart | undefined,
  ): TemplateResult {
    const { texts, language } = this;
    const partKind: HeatingValueKind | null = part ? classifyHeatingValue(part.value) : null;
    const mode: HeatingValueKind = this.chosenHeatingMode ?? partKind ?? "preset";
    const unit = haTemperatureUnit(this.source);
    const presets = collectTargetPresets(
      this.house,
      row.target,
      this.source,
      parts.map((p) => p.value),
    );
    const currentTemp =
      partKind === "temperature" && part
        ? Number(part.value)
        : ((part
            ? resolveHeatingValueTemperature(
                this.house,
                row.target,
                row.except_areas,
                part.value,
                this.source,
              )
            : null) ?? 20);

    return html`
      <div class="line">
        <span class="name">${texts.sched_value}</span>
        <div class="controls">
        <span class="seg" role="group">
          <button
            aria-pressed=${Boolean(part) && mode === "preset"}
            data-hmode="preset"
            data-begin=${begin}
            data-end=${end}
            @click=${this.onHeatingMode}
          >
            ${texts.val_preset}
          </button>
          <button
            aria-pressed=${Boolean(part) && mode === "temperature"}
            data-hmode="temperature"
            data-begin=${begin}
            data-end=${end}
            @click=${this.onHeatingMode}
          >
            ${texts.val_temperature}
          </button>
          <button
            aria-pressed=${Boolean(part) && mode === "off"}
            data-hmode="off"
            data-begin=${begin}
            data-end=${end}
            @click=${this.onHeatingMode}
          >
            ${texts.val_off}
          </button>
        </span>
      ${
        mode === "preset"
          ? html`
              <div class="chips">
                ${presets.map((preset) => {
                  const color = resolveHeatingBarColor(
                    this.house,
                    row.target,
                    row.except_areas,
                    preset,
                    this.source,
                    unit,
                  );
                  const label = formatPresetWithTemperature(
                    this.house,
                    row.target,
                    row.except_areas,
                    preset,
                    this.source,
                    texts,
                    language,
                  );
                  return html`
                    <button
                      class="chip"
                      aria-pressed=${part?.value === preset}
                      data-val=${preset}
                      data-begin=${begin}
                      data-end=${end}
                      @click=${this.onPickValue}
                    >
                      <i class="dot" style="background:${color}"></i>
                      ${label}
                    </button>
                  `;
                })}
              </div>
            `
          : mode === "temperature"
            ? html`
                <div class="chips">
                  <div class="stepper">
                    <button
                      class="step-btn"
                      aria-label=${texts.temp_decrease}
                      data-delta="-0.5"
                      data-begin=${begin}
                      data-end=${end}
                      data-temp=${currentTemp}
                      @click=${this.onStepTemp}
                    >
                      <rp-icon .path=${mdiMinus}></rp-icon>
                    </button>
                    <input
                      class="step-input"
                      type="text"
                      inputmode="decimal"
                      aria-label=${texts.val_temperature}
                      data-begin=${begin}
                      data-end=${end}
                      .value=${formatDegrees(currentTemp, language).replace("°", "")}
                      @change=${this.onTypeTemp}
                    />
                    <button
                      class="step-btn"
                      aria-label=${texts.temp_increase}
                      data-delta="0.5"
                      data-begin=${begin}
                      data-end=${end}
                      data-temp=${currentTemp}
                      @click=${this.onStepTemp}
                    >
                      <rp-icon .path=${mdiPlus}></rp-icon>
                    </button>
                  </div>
                  <span class="unit-tag">${unit}</span>
                </div>
              `
            : nothing
      }
        ${this.renderAsBelowChip(begin, end, part)}
        </div>
      </div>
    `;
  }

  private renderShutterControls(
    begin: number,
    end: number,
    part: SchedulePart | undefined,
  ): TemplateResult {
    const { texts } = this;
    const pos = part ? Number(part.value) : Number.NaN;
    return html`
      <div class="line">
        <span class="name">${texts.sched_value}</span>
        <div class="controls">
        <div class="chips">
          ${SHUTTER_CHOICES.map(
            (value) => html`
              <button
                class="chip"
                aria-pressed=${pos === value}
                data-val=${value}
                data-begin=${begin}
                data-end=${end}
                @click=${this.onPickValue}
              >
                <i class="dot" style="background:${valueColor("shutters", String(value))}"></i>
                ${valueLabel("shutters", String(value), texts, this.language)}
              </button>
            `,
          )}
          ${this.renderAsBelowChip(begin, end, part)}
        </div>
        <label class="inline">
          <input
            class="field num"
            type="number"
            min="0"
            max="100"
            step="5"
            aria-label=${texts.shutter}
            data-begin=${begin}
            data-end=${end}
            .value=${Number.isNaN(pos) ? "" : String(pos)}
            @change=${this.onShutterPosition}
          />
          % ${texts.sched_open_share}
        </label>
        </div>
      </div>
    `;
  }

  private renderAsBelowChip(
    begin: number,
    end: number,
    part: SchedulePart | undefined,
  ): TemplateResult | typeof nothing {
    if (this.isNormal) return nothing;
    return html`
      <button
        class="chip"
        aria-pressed=${!part}
        data-val=""
        data-begin=${begin}
        data-end=${end}
        @click=${this.onPickValue}
      >
        ${this.texts.sched_as_below}
      </button>
    `;
  }

  private renderMomentEditor(
    edge: "begin" | "end",
    moment: Moment,
    partIndex: number,
  ): TemplateResult {
    const { texts } = this;
    const mode = moment.sun ?? "";
    const resolved = resolveMomentMinute(moment);
    const label = edge === "begin" ? texts.sched_begins : texts.sched_ends;
    return html`
      <div class="line">
        <span class="name">${label}</span>
        <div class="controls">
          <span class="seg">
            <button
              aria-pressed=${mode === ""}
              data-edge=${edge}
              data-part=${partIndex}
              data-mode=""
              @click=${this.onMomentMode}
            >
              ${texts.sched_time}
            </button>
            <button
              aria-pressed=${mode === "sunrise"}
              data-edge=${edge}
              data-part=${partIndex}
              data-mode="sunrise"
              @click=${this.onMomentMode}
            >
              ${texts.sched_sunrise}
            </button>
            <button
              aria-pressed=${mode === "sunset"}
              data-edge=${edge}
              data-part=${partIndex}
              data-mode="sunset"
              @click=${this.onMomentMode}
            >
              ${texts.sched_sunset}
            </button>
          </span>
        ${
          mode === ""
            ? html`
                <input
                  class="field time"
                  type="text"
                  inputmode="numeric"
                  aria-label=${label}
                  data-edge=${edge}
                  data-part=${partIndex}
                  .value=${formatMinute(resolved)}
                  @change=${this.onMomentTimeChange}
                />
              `
            : html`
                <label class="inline">
                  <input
                    class="field num"
                    type="number"
                    step="5"
                    min="-180"
                    max="180"
                    aria-label=${texts.sched_offset}
                    data-edge=${edge}
                    data-part=${partIndex}
                    data-sun-field="offset"
                    .value=${String(moment.offset ?? 0)}
                    @change=${this.onSunFieldChange}
                  />
                  ${texts.sched_offset}
                </label>
                ${this.renderLimit("not_before", texts.sched_not_before, edge, moment, partIndex)}
                ${this.renderLimit("not_after", texts.sched_not_after, edge, moment, partIndex)}
              `
        }
        ${
          this.momentError?.edge === edge
            ? html`<p class="field-error" role="alert">${this.momentError.text}</p>`
            : nothing
        }
        </div>
      </div>
    `;
  }

  private renderLimit(
    field: "not_before" | "not_after",
    label: string,
    edge: "begin" | "end",
    moment: Moment,
    partIndex: number,
  ): TemplateResult {
    const minute = moment[field];
    return html`
      <label class="inline">
        ${label}
        <input
          class="field time"
          type="time"
          aria-label=${label}
          data-edge=${edge}
          data-part=${partIndex}
          data-sun-field=${field}
          .value=${minute === undefined ? "" : formatMinute(minute)}
          @change=${this.onSunFieldChange}
        />
      </label>
    `;
  }

  private emitParts(parts: readonly SchedulePart[], focusMinute: number): void {
    if (!this.row || !this.selection) return;
    this.dispatchEvent(
      new CustomEvent("part-change", {
        detail: {
          target: this.row.target,
          groupIndex: this.selection.groupIndex,
          parts,
          focusMinute,
        },
      }),
    );
  }

  private currentParts(): readonly SchedulePart[] {
    if (!this.row || !this.selection) return [];
    return this.activeGroup(this.row, this.selection)?.parts ?? [];
  }

  private onHeatingMode(event: Event): void {
    if (!this.row || !this.selection) return;
    const el = event.currentTarget as HTMLElement;
    const mode = el.dataset["hmode"] as HeatingValueKind | undefined;
    const begin = Number(el.dataset["begin"]);
    const end = Number(el.dataset["end"]);
    if (!mode) return;
    this.chosenHeatingMode = mode;
    const parts = this.currentParts();
    const currentPart = partsToSpans(parts).find((s) => s.begin === begin && s.end === end)?.part;
    const nextValue = this.defaultValueForHeatingMode(mode, currentPart);
    if (nextValue !== undefined) {
      this.emitParts(setRangeValue(parts, begin, end, nextValue), begin);
    }
  }

  private defaultValueForHeatingMode(
    mode: HeatingValueKind,
    currentPart: SchedulePart | undefined,
  ): string | undefined {
    if (!this.row) return undefined;
    if (mode === "off") return currentPart?.value === "off" ? undefined : "off";
    if (mode === "temperature") {
      if (currentPart && classifyHeatingValue(currentPart.value) === "temperature")
        return undefined;
      const base =
        (currentPart
          ? resolveHeatingValueTemperature(
              this.house,
              this.row.target,
              this.row.except_areas,
              currentPart.value,
              this.source,
            )
          : null) ?? 20;
      return formatTemperatureValue(clampStepTemperature(base, 5, 35, 0.5));
    }
    if (currentPart && classifyHeatingValue(currentPart.value) === "preset") return undefined;
    return collectTargetPresets(this.house, this.row.target, this.source)[0] ?? "comfort";
  }

  private onStepTemp(event: Event): void {
    if (!this.row || !this.selection) return;
    const el = event.currentTarget as HTMLElement;
    const delta = Number(el.dataset["delta"]);
    const current = Number(el.dataset["temp"]);
    const begin = Number(el.dataset["begin"]);
    const end = Number(el.dataset["end"]);
    const nextTemp = clampStepTemperature(current + delta, 5, 35, 0.5);
    this.chosenHeatingMode = "temperature";
    this.emitParts(
      setRangeValue(this.currentParts(), begin, end, formatTemperatureValue(nextTemp)),
      begin,
    );
  }

  private onTypeTemp(event: Event): void {
    if (!this.row || !this.selection) return;
    const input = event.currentTarget as HTMLInputElement;
    const begin = Number(input.dataset["begin"]);
    const end = Number(input.dataset["end"]);
    const parsed = parseTemperatureString(input.value);
    if (parsed === null) {
      const span = partsToSpans(this.currentParts()).find(
        (s) => s.begin === begin && s.end === end,
      );
      const fallback =
        span?.part && classifyHeatingValue(span.part.value) === "temperature"
          ? Number(span.part.value)
          : 20;
      input.value = formatDegrees(fallback, this.language).replace("°", "");
      return;
    }
    const clamped = clampStepTemperature(parsed, 5, 35, 0.5);
    input.value = formatDegrees(clamped, this.language).replace("°", "");
    this.chosenHeatingMode = "temperature";
    this.emitParts(
      setRangeValue(this.currentParts(), begin, end, formatTemperatureValue(clamped)),
      begin,
    );
  }

  private onPickValue(event: Event): void {
    if (!this.row || !this.selection) return;
    const el = event.currentTarget as HTMLElement;
    const raw = el.dataset["val"] ?? "";
    const begin = Number(el.dataset["begin"]);
    const end = Number(el.dataset["end"]);
    const current = this.currentParts();
    const span = partsToSpans(current).find((s) => s.begin === begin && s.end === end);
    if (raw === "" && span?.kind === "gap") return;
    if (raw !== "" && span?.part?.value === raw) return;
    if (raw === "") this.chosenHeatingMode = undefined;
    const next = setRangeValue(current, begin, end, raw === "" ? null : raw);
    this.emitParts(next, begin);
  }

  private onShutterPosition(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    if (!this.row || !this.selection || !input.value || !input.reportValidity()) return;
    const begin = Number(input.dataset["begin"]);
    const end = Number(input.dataset["end"]);
    const next = setRangeValue(
      this.currentParts(),
      begin,
      end,
      String(Math.round(Number(input.value))),
    );
    this.emitParts(next, begin);
  }

  private onMomentMode(event: Event): void {
    if (!this.row || !this.selection) return;
    const el = event.currentTarget as HTMLElement;
    const edge = el.dataset["edge"] as "begin" | "end";
    const partIndex = Number(el.dataset["part"]);
    const mode = el.dataset["mode"] as "" | SunEvent;
    const current = this.currentParts();
    const part = current[partIndex];
    if (!part) return;
    const prev = edge === "begin" ? part.begin : part.end;
    if ((prev.sun ?? "") === mode) return;
    const nextMoment: Moment = mode
      ? normalizeMoment({ at: prev.at, sun: mode })
      : { at: resolveMomentMinute(prev) };
    if (!this.hasValidOrder(part, edge, nextMoment)) return;
    this.momentError = undefined;
    const next = updatePartMoment(current, partIndex, edge, nextMoment);
    const focus =
      edge === "begin" ? resolveMomentMinute(nextMoment) : resolveMomentMinute(part.begin);
    this.emitParts(next, focus);
  }

  private onMomentTimeChange(event: Event): void {
    if (!this.row || !this.selection) return;
    const input = event.currentTarget as HTMLInputElement;
    const edge = input.dataset["edge"] as "begin" | "end";
    const partIndex = Number(input.dataset["part"]);
    const parsed = parseMinute(input.value);
    const current = this.currentParts();
    const part = current[partIndex];
    if (!part) return;
    const currentMinute = resolveMomentMinute(edge === "begin" ? part.begin : part.end);
    if (parsed === null) {
      input.value = formatMinute(currentMinute);
      this.momentError = { edge, text: this.texts.sched_err_time_format };
      return;
    }
    const candidate: Moment = { at: parsed };
    if (!this.hasValidOrder(part, edge, candidate)) {
      input.value = formatMinute(currentMinute);
      return;
    }
    this.momentError = undefined;
    if (parsed === currentMinute) {
      input.value = formatMinute(currentMinute);
      return;
    }
    const next = updatePartMoment(current, partIndex, edge, candidate);
    const focus = edge === "begin" ? parsed : resolveMomentMinute(part.begin);
    this.emitParts(next, focus);
  }

  private hasValidOrder(part: SchedulePart, edge: "begin" | "end", moment: Moment): boolean {
    const begin = edge === "begin" ? resolveMomentMinute(moment) : resolveMomentMinute(part.begin);
    const end = edge === "end" ? resolveMomentMinute(moment) : resolveMomentMinute(part.end);
    if (begin < end) return true;
    this.momentError = {
      edge,
      text: edge === "end" ? this.texts.sched_err_after_start : this.texts.sched_err_before_end,
    };
    return false;
  }

  private onSunFieldChange(event: Event): void {
    if (!this.row || !this.selection) return;
    const input = event.currentTarget as HTMLInputElement;
    const edge = input.dataset["edge"] as "begin" | "end";
    const partIndex = Number(input.dataset["part"]);
    const field = input.dataset["sunField"] as "offset" | "not_before" | "not_after";
    const current = this.currentParts();
    const part = current[partIndex];
    const prev = part ? part[edge] : undefined;
    if (!part || !prev?.sun) return;

    const updated = applySunFieldEdit(prev, field, input.value);
    if (!this.hasValidOrder(part, edge, updated)) {
      input.value = formatSunFieldValue(prev, field);
      return;
    }
    this.momentError = undefined;
    const next = updatePartMoment(current, partIndex, edge, updated);
    const focus = edge === "begin" ? resolveMomentMinute(updated) : resolveMomentMinute(part.begin);
    this.emitParts(next, focus);
  }

  private onSplit(event: Event): void {
    if (!this.row || !this.selection) return;
    const el = event.currentTarget as HTMLElement;
    const begin = Number(el.dataset["begin"]);
    const end = Number(el.dataset["end"]);
    const isPart = el.dataset["isPart"] === "1";
    const currentVal = el.dataset["val"] ?? "";
    const current = this.currentParts();
    const alt = this.alternateValue(currentVal, current);
    const { parts, focusMinute } = splitSpan(current, begin, end, isPart, alt);
    this.emitParts(parts, focusMinute);
  }

  private alternateValue(currentVal: string, parts: readonly SchedulePart[]): string {
    if (this.kind === "shutters") return currentVal === "100" ? "0" : "100";
    const presets = collectTargetPresets(
      this.house,
      this.row?.target ?? null,
      this.source,
      parts.map((p) => p.value),
    );
    return presets.find((p) => p !== currentVal) ?? presets[0] ?? "comfort";
  }

  private onRemoveRow(): void {
    if (!this.row) return;
    this.dispatchEvent(new CustomEvent("row-remove", { detail: { target: this.row.target } }));
  }
}

function formatSunFieldValue(moment: Moment, field: "offset" | "not_before" | "not_after"): string {
  if (field === "offset") return String(moment.offset ?? 0);
  const val = moment[field];
  return val !== undefined ? formatMinute(val) : "";
}

function applySunFieldEdit(
  prev: Moment,
  field: "offset" | "not_before" | "not_after",
  rawValue: string,
): Moment {
  if (field === "offset") {
    const offset = Math.max(-180, Math.min(180, Math.round(Number(rawValue) || 0)));
    return normalizeMoment({ ...prev, offset });
  }
  const parsed = rawValue ? parseMinute(rawValue) : null;
  const copy: {
    at: number;
    sun?: SunEvent;
    offset?: number;
    not_before?: number;
    not_after?: number;
  } = { ...prev };
  if (parsed === null) delete copy[field];
  else copy[field] = parsed;
  return normalizeMoment(copy);
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-schedule-part-card": SchedulePartCard;
  }
}
