import {
  mdiAlertCircleOutline,
  mdiChevronDown,
  mdiChevronRight,
  mdiMinus,
  mdiOpenInNew,
  mdiPauseCircleOutline,
  mdiPlayCircleOutline,
  mdiPlus,
  mdiWindowOpenVariant,
} from "@mdi/js";
import { html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { ScheduleSegment, ThermostatSchedule } from "#domain";
import { buttonReset, type Drag, startDrag } from "#ui";
import {
  buildWeekRows,
  clampStepTemperature,
  DAY_MINUTES,
  formatBarHeatingValue,
  formatClockMinute,
  formatDegrees,
  formatHeatingValue,
  formatProblemText,
  formatTemperatureValue,
  HOLD_STEP_MINUTES,
  heatingValueColor,
  holdSpanForDay,
  minuteOnDayToIso,
  OFF_COLOR,
  parseTemperatureString,
  resolveNextChangeTarget,
  resolveStatus,
  segmentTemperature,
} from "./logic";
import { thermostatScheduleStyles } from "./styles";
import { type ThermostatTexts, thermostatTextsFor } from "./texts";

export interface ThermostatHoldDetail {
  readonly value?: string;
  readonly until?: string;
  readonly minutes?: number;
  readonly end?: "next";
}

export interface ThermostatPauseDetail {
  readonly is_paused: boolean;
}

export interface ThermostatOpenSchedulesDetail {
  readonly area: string;
}

interface ActiveHoldDrag {
  readonly pointer: Drag;
  readonly dayIso: string;
  readonly minMinute: number;
  readonly startMinute: number;
}

const CLOCK_TICKS = [0, 6, 12, 18, 24];
const EXTEND_CHOICES: readonly (readonly [minutes: number, label: string])[] = [
  [30, "+30 min"],
  [60, "+1 h"],
  [120, "+2 h"],
];

/**
 * Self-contained thermostat schedule block for Home Assistant's more-info dialog (`variant="full"`)
 * and Room Panels wall displays (`variant="wall"`). Knows nothing about where its data comes from.
 */
@customElement("rp-thermostat-schedule")
export class ThermostatScheduleBlock extends LitElement {
  static override styles = [buttonReset, thermostatScheduleStyles];

  @property({ attribute: false }) schedule: ThermostatSchedule | null = null;
  @property({ type: String }) language = "en";
  @property({ type: String }) temperatureUnit = "°C";
  @property({ attribute: false }) texts?: ThermostatTexts;
  @property({ type: Boolean }) canOpenSchedules = false;
  @property({ type: String, reflect: true }) variant: "full" | "wall" = "full";
  @property({ attribute: false }) now?: Date;
  @property({ attribute: false }) error: string | null = null;

  @state() private changeOpen = false;
  @state() private weekOpen = false;
  @state() private draftTemp = 20;
  @state() private dragMinute?: number;

  private activeDrag?: ActiveHoldDrag;
  private minuteTimer = 0;

  override connectedCallback(): void {
    super.connectedCallback();
    if (!this.now) {
      this.minuteTimer = window.setInterval(() => this.requestUpdate(), 60_000);
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearInterval(this.minuteTimer);
    this.minuteTimer = 0;
    this.activeDrag = undefined;
    this.dragMinute = undefined;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    if (changed.has("schedule") && this.schedule) {
      if (this.schedule.hold || this.schedule.is_paused) {
        this.changeOpen = false;
      }
      if (!this.changeOpen) {
        this.draftTemp = this.initialTemperature(this.schedule);
      }
    }
  }

  protected override render(): TemplateResult | typeof nothing {
    const { schedule } = this;
    if (!schedule) return nothing;
    const t = this.resolvedTexts;
    const now = this.currentNow;
    const isWall = this.variant === "wall";
    const status = resolveStatus(schedule, t, this.language, now);
    const problemText = formatProblemText(schedule.problem, schedule.problem_until, t, now);
    const today = schedule.week[0];

    return html`
      <div class="wrap ${schedule.hold ? "is-held" : ""}">
        <div class="head">
          <span class="status">${status.primary}</span>
          ${status.layerName ? html`<span class="layer-pill">· ${status.layerName}</span>` : nothing}
        </div>
        ${status.secondary ? html`<div class="sub-status">${status.secondary}</div>` : nothing}
        ${
          problemText
            ? html`
                <div class="problem" role="status">
                  <rp-icon
                    .path=${schedule.problem === "window_open" ? mdiWindowOpenVariant : mdiAlertCircleOutline}
                  ></rp-icon>
                  <span>${problemText}</span>
                </div>
              `
            : nothing
        }
        ${this.error ? html`<div class="error-note" role="alert">${this.error}</div>` : nothing}
        ${schedule.hold ? this.renderHoldControls(schedule, t, now, isWall) : nothing}
        ${!schedule.hold && !schedule.is_paused && !isWall ? this.renderStartHold(schedule, t) : nothing}
        ${today ? this.renderTodayBar(schedule, today.date, today.segments, t, now) : nothing}
        ${!isWall ? this.renderFoldedWeek(schedule, t) : nothing}
        ${!isWall ? this.renderFooter(schedule, t) : nothing}
      </div>
    `;
  }

  private renderHoldControls(
    schedule: ThermostatSchedule,
    t: ThermostatTexts,
    now: Date,
    isWall: boolean,
  ): TemplateResult {
    const nextTarget = resolveNextChangeTarget(schedule, t, now);

    return html`
      <div class="actions">
        ${(isWall ? EXTEND_CHOICES.slice(0, 2) : EXTEND_CHOICES).map(
          ([minutes, label]) => html`
            <button class="pill" data-minutes=${minutes} @click=${this.onExtendMinutes}>
              ${label}<rp-ripple></rp-ripple>
            </button>
          `,
        )}
        ${
          nextTarget
            ? html`
                <button class="pill" data-end="next" @click=${this.onHoldUntilNext}>
                  ${isWall ? nextTarget.short : nextTarget.label}<rp-ripple></rp-ripple>
                </button>
              `
            : nothing
        }
        <button
          class="pill danger"
          data-act="release"
          aria-label=${t.back_to_schedule}
          @click=${this.onRelease}
        >
          ${isWall ? t.end_now : t.back_to_schedule}<rp-ripple></rp-ripple>
        </button>
      </div>
    `;
  }

  private renderStartHold(schedule: ThermostatSchedule, t: ThermostatTexts): TemplateResult {
    return html`
      <div class="actions">
        <button
          class="pill ${this.changeOpen ? "accent" : ""}"
          aria-expanded=${this.changeOpen}
          data-act="toggle-change"
          @click=${this.onToggleChange}
        >
          ${t.change_for_a_while}<rp-ripple></rp-ripple>
        </button>
      </div>
      ${
        this.changeOpen
          ? html`
              <div class="editor-panel">
                <div class="actions">
                  ${schedule.presets.map((preset) => {
                    const color = heatingValueColor(
                      preset.value,
                      preset.temperature,
                      this.temperatureUnit,
                    );
                    const label = formatHeatingValue(
                      preset.value,
                      preset.temperature,
                      t,
                      this.language,
                    );
                    return html`
                      <button
                        class="pill"
                        data-preset=${preset.value}
                        @click=${this.onPickPreset}
                      >
                        <i class="dot" style="background:${color}"></i>${label}<rp-ripple></rp-ripple>
                      </button>
                    `;
                  })}
                  <button class="pill" data-preset="off" @click=${this.onPickPreset}>
                    <i class="dot" style="background:${OFF_COLOR}"></i>${t.off}<rp-ripple></rp-ripple>
                  </button>
                </div>
                <div class="stepper-row">
                  <div class="stepper">
                    <button
                      class="step-btn"
                      aria-label=${t.decrease}
                      data-delta="-1"
                      @click=${this.onStepTemp}
                    >
                      <rp-icon .path=${mdiMinus}></rp-icon><rp-ripple></rp-ripple>
                    </button>
                    <input
                      class="step-input"
                      type="text"
                      inputmode="decimal"
                      aria-label=${t.temperature_label}
                      .value=${formatDegrees(this.draftTemp, this.language).replace("°", "")}
                      @change=${this.onTypeTemp}
                      @keydown=${this.onTempKeyDown}
                    />
                    <button
                      class="step-btn"
                      aria-label=${t.increase}
                      data-delta="1"
                      @click=${this.onStepTemp}
                    >
                      <rp-icon .path=${mdiPlus}></rp-icon><rp-ripple></rp-ripple>
                    </button>
                  </div>
                  <button class="pill accent" data-act="apply-temp" @click=${this.onApplyTemp}>
                    ${t.set_temperature} ${formatDegrees(this.draftTemp, this.language)}<rp-ripple></rp-ripple>
                  </button>
                </div>
              </div>
            `
          : nothing
      }
    `;
  }

  private renderTodayBar(
    schedule: ThermostatSchedule,
    dayIso: string,
    segments: readonly ScheduleSegment[],
    t: ThermostatTexts,
    now: Date,
  ): TemplateResult {
    const nowMinute = now.getHours() * 60 + now.getMinutes();
    const holdSpan = holdSpanForDay(schedule.hold, dayIso);
    const activeEnd = this.dragMinute ?? holdSpan?.end;
    const canDragGrip = Boolean(holdSpan?.endsOnDay && schedule.hold);

    return html`
      <div class="bar-block">
        <div
          class="bar-wrap"
          @pointermove=${this.onPointerMove}
          @pointerup=${this.onPointerEnd}
          @pointercancel=${this.onPointerEnd}
          @lostpointercapture=${this.onPointerEnd}
        >
          <div class="bar">
            ${segments.map((seg) => this.renderSegment(schedule, seg, t, true))}
            ${
              holdSpan && activeEnd !== undefined && activeEnd > holdSpan.begin
                ? html`
                    <div
                      class="hold-stretch"
                      style="left:${pct(holdSpan.begin)};width:${pct(activeEnd - holdSpan.begin)}"
                    ></div>
                  `
                : nothing
            }
            <div class="now-mark" style="left:${pct(nowMinute)}"></div>
          </div>
          ${
            canDragGrip && holdSpan && activeEnd !== undefined
              ? html`
                  <div
                    class="hold-grip"
                    role="slider"
                    tabindex="0"
                    aria-label=${t.drag_end_label}
                    aria-valuemin=${Math.min(DAY_MINUTES, nowMinute + HOLD_STEP_MINUTES)}
                    aria-valuemax=${DAY_MINUTES}
                    aria-valuenow=${activeEnd}
                    aria-valuetext=${formatClockMinute(activeEnd)}
                    style="left:${pct(activeEnd)}"
                    data-day=${dayIso}
                    data-end=${holdSpan.end}
                    @pointerdown=${this.onGripPointerDown}
                    @keydown=${this.onGripKeyDown}
                  ></div>
                `
              : nothing
          }
          ${
            this.dragMinute !== undefined
              ? html`
                  <span class="drag-tip" style="left:${pct(this.dragMinute)}">
                    ${formatClockMinute(this.dragMinute)}
                  </span>
                `
              : nothing
          }
        </div>
        <div class="ticks" aria-hidden="true">
          ${CLOCK_TICKS.map((h) => html`<span>${h}</span>`)}
        </div>
      </div>
    `;
  }

  private renderSegment(
    schedule: ThermostatSchedule,
    seg: ScheduleSegment,
    t: ThermostatTexts,
    showText: boolean,
  ): TemplateResult {
    const temp = segmentTemperature(seg.value, schedule.presets);
    const bg = heatingValueColor(seg.value, temp, this.temperatureUnit);
    const label = formatBarHeatingValue(seg.value, t, this.language);
    const duration = seg.end - seg.begin;
    const fullMin = (6 + label.length) * 32 + 50;
    const labelMin = label.length * 32 + 50;
    const title = `${formatClockMinute(seg.begin)}–${formatClockMinute(seg.end)} ${formatHeatingValue(seg.value, temp, t, this.language)}`;

    return html`
      <div
        class="seg"
        style="left:${pct(seg.begin)};width:${pct(duration)};background:${bg}"
        title=${title}
      >
        ${
          showText && duration >= fullMin
            ? html`<b>${formatClockMinute(seg.begin)}</b><span>${label}</span>`
            : showText && duration >= labelMin
              ? html`<b>${label}</b>`
              : nothing
        }
      </div>
    `;
  }

  private renderFoldedWeek(
    schedule: ThermostatSchedule,
    t: ThermostatTexts,
  ): TemplateResult | typeof nothing {
    const rows = buildWeekRows(schedule.week, t);
    if (rows.length <= 1) return nothing;
    return html`
      <details class="week-details" .open=${this.weekOpen} @toggle=${this.onWeekToggle}>
        <summary>
          <rp-icon .path=${this.weekOpen ? mdiChevronDown : mdiChevronRight}></rp-icon>
          <span>${t.week}</span>
        </summary>
        <div class="week-grid">
          ${rows.map((row) => {
            const holdSpan = holdSpanForDay(schedule.hold, row.date);
            return html`
              <span class="week-day ${row.isToday ? "today" : ""}">${row.label}</span>
              <div class="bar slim">
                ${row.segments.map((seg) => this.renderSegment(schedule, seg, t, false))}
                ${
                  holdSpan
                    ? html`
                        <div
                          class="hold-stretch"
                          style="left:${pct(holdSpan.begin)};width:${pct(holdSpan.end - holdSpan.begin)}"
                        ></div>
                      `
                    : nothing
                }
              </div>
            `;
          })}
        </div>
      </details>
    `;
  }

  private renderFooter(schedule: ThermostatSchedule, t: ThermostatTexts): TemplateResult {
    return html`
      <div class="foot">
        ${
          this.canOpenSchedules
            ? html`
                <button class="link-btn" data-act="open-schedules" @click=${this.onOpenSchedules}>
                  <rp-icon .path=${mdiOpenInNew}></rp-icon>${t.edit_schedules}
                </button>
              `
            : html`<span class="foot-spacer"></span>`
        }
        <button class="pill" data-act="pause" @click=${this.onTogglePause}>
          <rp-icon .path=${schedule.is_paused ? mdiPlayCircleOutline : mdiPauseCircleOutline}></rp-icon>
          ${schedule.is_paused ? t.resume_schedule : t.pause_schedule}
          <rp-ripple></rp-ripple>
        </button>
      </div>
    `;
  }

  private get resolvedTexts(): ThermostatTexts {
    return this.texts ?? thermostatTextsFor(this.language);
  }

  private get currentNow(): Date {
    return this.now ?? new Date();
  }

  private initialTemperature(schedule: ThermostatSchedule): number {
    const candidate = schedule.now.temperature ?? schedule.planned.temperature ?? 20;
    return clampStepTemperature(candidate, schedule.minimum, schedule.maximum, schedule.step);
  }

  private emitHold(detail: ThermostatHoldDetail): void {
    this.dispatchEvent(new CustomEvent<ThermostatHoldDetail>("hold", { detail }));
  }

  private onExtendMinutes(event: Event): void {
    const minutes = Number((event.currentTarget as HTMLElement).dataset["minutes"]);
    if (Number.isFinite(minutes) && minutes > 0) this.emitHold({ minutes });
  }

  private onHoldUntilNext(): void {
    this.emitHold({ end: "next" });
  }

  private onRelease(): void {
    this.dispatchEvent(new CustomEvent("release"));
  }

  private onToggleChange(): void {
    this.changeOpen = !this.changeOpen;
    if (this.changeOpen && this.schedule) {
      this.draftTemp = this.initialTemperature(this.schedule);
    }
  }

  private onPickPreset(event: Event): void {
    const value = (event.currentTarget as HTMLElement).dataset["preset"];
    if (!value) return;
    this.changeOpen = false;
    this.emitHold({ value });
  }

  private onStepTemp(event: Event): void {
    if (!this.schedule) return;
    const delta = Number((event.currentTarget as HTMLElement).dataset["delta"]);
    const step = this.schedule.step || 0.5;
    this.draftTemp = clampStepTemperature(
      this.draftTemp + delta * step,
      this.schedule.minimum,
      this.schedule.maximum,
      step,
    );
  }

  private onTypeTemp(event: Event): void {
    if (!this.schedule) return;
    const input = event.currentTarget as HTMLInputElement;
    const parsed = parseTemperatureString(input.value);
    if (parsed === null) {
      input.value = formatDegrees(this.draftTemp, this.language).replace("°", "");
      return;
    }
    this.draftTemp = clampStepTemperature(
      parsed,
      this.schedule.minimum,
      this.schedule.maximum,
      this.schedule.step,
    );
    input.value = formatDegrees(this.draftTemp, this.language).replace("°", "");
  }

  private onTempKeyDown(event: KeyboardEvent): void {
    if (event.key === "Enter") {
      this.onTypeTemp(event);
      this.onApplyTemp();
    }
  }

  private onApplyTemp(): void {
    this.changeOpen = false;
    this.emitHold({ value: formatTemperatureValue(this.draftTemp) });
  }

  private onWeekToggle(event: Event): void {
    this.weekOpen = (event.currentTarget as HTMLDetailsElement).open;
  }

  private onTogglePause(): void {
    if (!this.schedule) return;
    this.dispatchEvent(
      new CustomEvent<ThermostatPauseDetail>("pause", {
        detail: { is_paused: !this.schedule.is_paused },
      }),
    );
  }

  private onOpenSchedules(): void {
    if (!this.schedule) return;
    this.dispatchEvent(
      new CustomEvent<ThermostatOpenSchedulesDetail>("open-schedules", {
        detail: { area: this.schedule.area },
      }),
    );
  }

  private onGripPointerDown(event: PointerEvent): void {
    const grip = event.currentTarget as HTMLElement;
    const dayIso = grip.dataset["day"];
    const startMinute = Number(grip.dataset["end"]);
    const bar = this.renderRoot.querySelector(".bar");
    if (!dayIso || !Number.isFinite(startMinute) || !bar) return;
    event.stopPropagation();
    const pointer = startDrag(event, bar);
    if (!pointer) return;
    const now = this.currentNow;
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const minMinute = Math.min(
      DAY_MINUTES,
      Math.ceil((nowMin + 1) / HOLD_STEP_MINUTES) * HOLD_STEP_MINUTES,
    );
    this.activeDrag = { pointer, dayIso, minMinute, startMinute };
    this.dragMinute = startMinute;
  }

  private onPointerMove(event: PointerEvent): void {
    const drag = this.activeDrag;
    if (!drag || event.pointerId !== drag.pointer.id) return;
    if (event.buttons === 0) {
      this.activeDrag = undefined;
      this.dragMinute = undefined;
      return;
    }
    const raw = drag.pointer.position(event).x * DAY_MINUTES;
    const snapped = Math.round(raw / HOLD_STEP_MINUTES) * HOLD_STEP_MINUTES;
    this.dragMinute = Math.max(drag.minMinute, Math.min(DAY_MINUTES, snapped));
  }

  private onPointerEnd(event: PointerEvent): void {
    const drag = this.activeDrag;
    if (!drag || event.pointerId !== drag.pointer.id) return;
    const finalMinute = this.dragMinute;
    this.activeDrag = undefined;
    this.dragMinute = undefined;
    if (finalMinute !== undefined && finalMinute !== drag.startMinute) {
      const iso = minuteOnDayToIso(drag.dayIso, finalMinute, this.currentNow);
      if (iso) this.emitHold({ until: iso });
    }
  }

  private onGripKeyDown(event: KeyboardEvent): void {
    const delta =
      event.key === "ArrowLeft"
        ? -HOLD_STEP_MINUTES
        : event.key === "ArrowRight"
          ? HOLD_STEP_MINUTES
          : 0;
    if (!delta) return;
    const grip = event.currentTarget as HTMLElement;
    const dayIso = grip.dataset["day"];
    const currentEnd = Number(grip.dataset["end"]);
    if (!dayIso || !Number.isFinite(currentEnd)) return;
    event.preventDefault();
    const now = this.currentNow;
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const minMinute = Math.min(
      DAY_MINUTES,
      Math.ceil((nowMin + 1) / HOLD_STEP_MINUTES) * HOLD_STEP_MINUTES,
    );
    const nextEnd = Math.max(minMinute, Math.min(DAY_MINUTES, currentEnd + delta));
    if (nextEnd === currentEnd) return;
    const iso = minuteOnDayToIso(dayIso, nextEnd, now);
    if (iso) this.emitHold({ until: iso });
  }
}

function pct(minutes: number): string {
  return `${((minutes / DAY_MINUTES) * 100).toFixed(4)}%`;
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-thermostat-schedule": ThermostatScheduleBlock;
  }
}
