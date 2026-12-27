import { mdiPlus, mdiTrashCanOutline } from "@mdi/js";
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
import { buttonReset } from "#ui";
import type { AreasHass } from "./hass";
import {
  collectTargetPresets,
  DAY_MINUTES,
  formatMinute,
  normalizeMoment,
  parseMinute,
  partsForDay,
  partsToSpans,
  resolveMomentMinute,
  setRangeValue,
  splitSpan,
  targetDisplayName,
  toggleDayInGroup,
  updatePartMoment,
  valueColor,
  valueLabel,
} from "./schedule-logic";
import { areasStyles } from "./styles";
import type { AreasTexts } from "./texts";

export interface SelectedSpan {
  readonly target: string | null;
  readonly begin: number;
  readonly end: number;
}

const WEEKDAYS: readonly number[] = [0, 1, 2, 3, 4, 5, 6];

/**
 * Detail card for the currently selected schedule part (or gap in an override).
 * Edits value, weekdays (split/join), begin/end moments (time or sun + offset + bounds),
 * splitting, and removing the row.
 */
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
      .vals {
        margin: 8px 0 10px;
      }
      .day-chips {
        gap: 4px;
      }
      .day-chip {
        height: 28px;
        padding: 0 9px;
        font-size: 12px;
      }
      .moment-box {
        padding: 8px 0;
        border-top: 1px solid var(--ba-line);
      }
      .moment-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        min-height: 38px;
      }
      .moment-sub {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
        gap: 8px;
        margin-top: 6px;
      }
      .sub-field {
        display: grid;
        gap: 3px;
      }
      .sub-field label {
        font-size: 11px;
        color: var(--ba-sub);
      }
      .sub-field input {
        width: 100%;
        height: 32px;
      }
      input.field.time-input {
        width: 112px;
        height: 32px;
      }
      .field-error {
        margin: 4px 0 0;
        color: var(--ba-danger);
        font-size: 12px;
      }
      .shutter-slider {
        width: 100%;
        margin-top: 6px;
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
  @property({ type: Number }) activeDay = 0;
  @property({ attribute: false }) selection?: SelectedSpan;
  @property({ attribute: false }) texts!: AreasTexts;
  @property({ attribute: false }) source?: AreasHass;

  @state() private momentError?: { readonly edge: "begin" | "end"; readonly text: string };

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    if (changed.has("selection") || changed.has("row") || changed.has("activeDay")) {
      this.momentError = undefined;
    }
  }

  private activeSpan(row: ScheduleRow, selection: SelectedSpan) {
    const parts = partsForDay(row, this.activeDay);
    const spans = partsToSpans(parts);
    const span =
      spans.find((s) => s.begin === selection.begin) ??
      spans.find((s) => s.begin <= selection.begin && s.end > selection.begin) ??
      spans[0];
    return { parts, span };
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
    const { parts, span } = this.activeSpan(row, selection);
    if (!span) {
      return html`<div class="card"><p class="note" style="margin:0">${texts.sched_tap_hint}</p></div>`;
    }
    const part = span.part;
    const dotColor = part ? valueColor(this.kind, part.value) : "#444444";
    const rowTitle = targetDisplayName(row.target, this.areas, this.groups, texts);
    const activeGroup = row.week.find((entry) => entry.days.includes(this.activeDay));

    return html`
      <div class="card">
        <h3>
          <i class="dot" style="background:${dotColor}"></i>
          ${rowTitle}
          <span>
            ${formatMinute(span.begin)} ${texts.sched_range_to} ${formatMinute(span.end)}
          </span>
        </h3>
        ${this.renderValueControls(parts, span.begin, span.end, part)}
        ${activeGroup ? this.renderDaysRow(activeGroup.days) : nothing}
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
    parts: readonly SchedulePart[],
    begin: number,
    end: number,
    part: SchedulePart | undefined,
  ): TemplateResult {
    const { kind, texts, row } = this;
    if (kind === "heating") {
      const used = parts.map((p) => p.value);
      const presets = collectTargetPresets(this.house, row?.target ?? null, this.source, used);
      return html`
        <div class="chips vals">
          ${presets.map(
            (preset) => html`
              <button
                class="chip"
                aria-pressed=${part?.value === preset}
                data-val=${preset}
                data-begin=${begin}
                data-end=${end}
                @click=${this.onPickValue}
              >
                <i class="dot" style="background:${valueColor("heating", preset)}"></i>
                ${valueLabel("heating", preset, texts)}
              </button>
            `,
          )}
          ${this.renderAsBelowChip(begin, end, part)}
        </div>
      `;
    }

    if (kind === "shutters") {
      const pos = part ? Number(part.value) : Number.NaN;
      return html`
        <div class="vals">
          <div class="chips">
            <button
              class="chip"
              aria-pressed=${pos === 100}
              data-val="100"
              data-begin=${begin}
              data-end=${end}
              @click=${this.onPickValue}
            >
              <i class="dot" style="background:${valueColor("shutters", "100")}"></i>
              ${texts.sched_shutter_open}
            </button>
            <button
              class="chip"
              aria-pressed=${pos === 0}
              data-val="0"
              data-begin=${begin}
              data-end=${end}
              @click=${this.onPickValue}
            >
              <i class="dot" style="background:${valueColor("shutters", "0")}"></i>
              ${texts.sched_shutter_closed}
            </button>
            ${this.renderAsBelowChip(begin, end, part)}
          </div>
          ${
            part
              ? html`
                  <div class="row shutter-slider">
                    <div class="grow">
                      ${texts.shutter}
                      <small>${valueLabel("shutters", part.value, texts)}</small>
                    </div>
                    <input
                      class="field"
                      type="range"
                      min="0"
                      max="100"
                      step="5"
                      aria-label=${texts.shutter}
                      data-begin=${begin}
                      data-end=${end}
                      .value=${String(Number.isNaN(pos) ? 0 : pos)}
                      @change=${this.onShutterSlider}
                    />
                  </div>
                `
              : nothing
          }
        </div>
      `;
    }

    return html`
      <div class="chips vals">
        <button
          class="chip"
          aria-pressed=${part?.value === "on"}
          data-val="on"
          data-begin=${begin}
          data-end=${end}
          @click=${this.onPickValue}
        >
          <i class="dot" style="background:${valueColor("in_use", "on")}"></i>
          ${texts.sched_in_use_on}
        </button>
        <button
          class="chip"
          aria-pressed=${part?.value === "off"}
          data-val="off"
          data-begin=${begin}
          data-end=${end}
          @click=${this.onPickValue}
        >
          <i class="dot" style="background:${valueColor("in_use", "off")}"></i>
          ${texts.sched_in_use_off}
        </button>
        ${this.renderAsBelowChip(begin, end, part)}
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

  private renderDaysRow(activeDays: readonly number[]): TemplateResult {
    const { texts } = this;
    return html`
      <div class="moment-box">
        <div class="moment-row">
          <span>${texts.sched_days}</span>
          <div class="chips day-chips">
            ${WEEKDAYS.map(
              (day) => html`
                <button
                  class="chip day-chip"
                  aria-pressed=${activeDays.includes(day)}
                  data-day=${day}
                  @click=${this.onToggleDay}
                >
                  ${texts[`day_${day}` as keyof AreasTexts]}
                </button>
              `,
            )}
          </div>
        </div>
      </div>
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
      <div class="moment-box">
        <div class="moment-row">
          <span>${label}</span>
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
        </div>
        ${
          mode === ""
            ? html`
                <div class="moment-row">
                  <span></span>
                  <input
                    class="field time-input"
                    type="text"
                    inputmode="numeric"
                    aria-label=${label}
                    data-edge=${edge}
                    data-part=${partIndex}
                    .value=${formatMinute(resolved)}
                    @change=${this.onMomentTimeChange}
                  />
                </div>
              `
            : html`
                <div class="moment-sub">
                  <div class="sub-field">
                    <label>${texts.sched_offset}</label>
                    <input
                      class="field"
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
                  </div>
                  <div class="sub-field">
                    <label>${texts.sched_not_before}</label>
                    <input
                      class="field"
                      type="time"
                      aria-label=${texts.sched_not_before}
                      data-edge=${edge}
                      data-part=${partIndex}
                      data-sun-field="not_before"
                      .value=${moment.not_before !== undefined ? formatMinute(moment.not_before) : ""}
                      @change=${this.onSunFieldChange}
                    />
                  </div>
                  <div class="sub-field">
                    <label>${texts.sched_not_after}</label>
                    <input
                      class="field"
                      type="time"
                      aria-label=${texts.sched_not_after}
                      data-edge=${edge}
                      data-part=${partIndex}
                      data-sun-field="not_after"
                      .value=${moment.not_after !== undefined ? formatMinute(moment.not_after) : ""}
                      @change=${this.onSunFieldChange}
                    />
                  </div>
                </div>
              `
        }
        ${
          this.momentError?.edge === edge
            ? html`<p class="field-error" role="alert">${this.momentError.text}</p>`
            : nothing
        }
      </div>
    `;
  }

  private emitParts(parts: readonly SchedulePart[], focusMinute: number): void {
    if (!this.row) return;
    this.dispatchEvent(
      new CustomEvent("part-change", {
        detail: { target: this.row.target, parts, focusMinute },
      }),
    );
  }

  private onPickValue(event: Event): void {
    if (!this.row) return;
    const el = event.currentTarget as HTMLElement;
    const raw = el.dataset["val"] ?? "";
    const begin = Number(el.dataset["begin"]);
    const end = Number(el.dataset["end"]);
    const current = partsForDay(this.row, this.activeDay);
    const span = partsToSpans(current).find((s) => s.begin === begin && s.end === end);
    if (raw === "" && span?.kind === "gap") return;
    if (raw !== "" && span?.part?.value === raw) return;
    const next = setRangeValue(current, begin, end, raw === "" ? null : raw);
    this.emitParts(next, begin);
  }

  private onShutterSlider(event: Event): void {
    if (!this.row) return;
    const input = event.currentTarget as HTMLInputElement;
    const begin = Number(input.dataset["begin"]);
    const end = Number(input.dataset["end"]);
    const current = partsForDay(this.row, this.activeDay);
    const next = setRangeValue(current, begin, end, String(Math.round(Number(input.value))));
    this.emitParts(next, begin);
  }

  private onToggleDay(event: Event): void {
    if (!this.row) return;
    const day = Number((event.currentTarget as HTMLElement).dataset["day"]);
    const { week, nextActiveDay } = toggleDayInGroup(this.row.week, this.activeDay, day);
    this.dispatchEvent(
      new CustomEvent("row-week-change", {
        detail: { target: this.row.target, week, nextActiveDay },
      }),
    );
  }

  private onMomentMode(event: Event): void {
    if (!this.row) return;
    const el = event.currentTarget as HTMLElement;
    const edge = el.dataset["edge"] as "begin" | "end";
    const partIndex = Number(el.dataset["part"]);
    const mode = el.dataset["mode"] as "" | SunEvent;
    const current = partsForDay(this.row, this.activeDay);
    const part = current[partIndex];
    if (!part) return;
    const prev = edge === "begin" ? part.begin : part.end;
    if ((prev.sun ?? "") === mode) return;
    const nextMoment: Moment = mode
      ? normalizeMoment({ at: prev.at, sun: mode })
      : { at: resolveMomentMinute(prev) };
    const nextBegin =
      edge === "begin" ? resolveMomentMinute(nextMoment) : resolveMomentMinute(part.begin);
    const nextEnd =
      edge === "end" ? resolveMomentMinute(nextMoment) : resolveMomentMinute(part.end);
    if (nextBegin >= nextEnd) {
      this.momentError = {
        edge,
        text: edge === "end" ? this.texts.sched_err_after_start : this.texts.sched_err_before_end,
      };
      return;
    }
    this.momentError = undefined;
    const next = updatePartMoment(current, partIndex, edge, nextMoment);
    const focus =
      edge === "begin" ? resolveMomentMinute(nextMoment) : resolveMomentMinute(part.begin);
    this.emitParts(next, focus);
  }

  private onMomentTimeChange(event: Event): void {
    if (!this.row) return;
    const input = event.currentTarget as HTMLInputElement;
    const edge = input.dataset["edge"] as "begin" | "end";
    const partIndex = Number(input.dataset["part"]);
    const parsed = parseMinute(input.value);
    const current = partsForDay(this.row, this.activeDay);
    const part = current[partIndex];
    if (!part) return;
    const currentMinute = resolveMomentMinute(edge === "begin" ? part.begin : part.end);
    if (parsed === null) {
      input.value = formatMinute(currentMinute);
      this.momentError = { edge, text: this.texts.sched_err_time_format };
      return;
    }
    const nextBegin = edge === "begin" ? parsed : resolveMomentMinute(part.begin);
    const nextEnd = edge === "end" ? parsed : resolveMomentMinute(part.end);
    if (nextBegin >= nextEnd) {
      input.value = formatMinute(currentMinute);
      this.momentError = {
        edge,
        text: edge === "end" ? this.texts.sched_err_after_start : this.texts.sched_err_before_end,
      };
      return;
    }
    this.momentError = undefined;
    if (parsed === currentMinute) {
      input.value = formatMinute(currentMinute);
      return;
    }
    const next = updatePartMoment(current, partIndex, edge, { at: parsed });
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
    if (!this.row) return;
    const input = event.currentTarget as HTMLInputElement;
    const edge = input.dataset["edge"] as "begin" | "end";
    const partIndex = Number(input.dataset["part"]);
    const field = input.dataset["sunField"] as "offset" | "not_before" | "not_after";
    const current = partsForDay(this.row, this.activeDay);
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
    if (!this.row) return;
    const el = event.currentTarget as HTMLElement;
    const begin = Number(el.dataset["begin"]);
    const end = Number(el.dataset["end"]);
    const isPart = el.dataset["isPart"] === "1";
    const currentVal = el.dataset["val"] ?? "";
    const current = partsForDay(this.row, this.activeDay);
    const alt = this.alternateValue(currentVal, current);
    const { parts, focusMinute } = splitSpan(current, begin, end, isPart, alt);
    this.emitParts(parts, focusMinute);
  }

  private alternateValue(currentVal: string, parts: readonly SchedulePart[]): string {
    if (this.kind === "shutters") return currentVal === "100" ? "0" : "100";
    if (this.kind === "in_use") return currentVal === "on" ? "off" : "on";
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
