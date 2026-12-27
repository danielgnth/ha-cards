import { mdiCalendarRange, mdiContentCopy, mdiLinkVariant } from "@mdi/js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { type AreasHass, areasStyles, haTemperatureUnit } from "#shared/areas-kit";
import type {
  AreaInfo,
  House,
  ScheduleDays,
  ScheduleKind,
  ScheduleLayer,
  SchedulePart,
  ScheduleRow,
} from "#shared/domain";
import { buttonReset } from "#shared/ui";
import type { BarPartsChangeDetail, BarSelectDetail } from "./bar";
import { resolveHeatingBarColor } from "./heating";
import { type DayTemperatureTrace, traceForDayGroup } from "./history";
import {
  ALL_WEEKDAYS,
  applyDayQuickChoice,
  assignDayToGroup,
  copyDayGroupToDays,
  type DayQuickChoice,
  findEqualDayGroups,
  formatDayGroup,
  mergeDayGroups,
  paintBelowLayers,
  type ScheduleTarget,
  splitDaysOff,
  targetDisplayName,
  unassignedDays,
} from "./logic";
import { formatScheduleText, type ScheduleTexts } from "./texts";
import "./bar";

export interface RowWeekEditDetail {
  readonly target: string | null;
  readonly week: readonly ScheduleDays[];
}

export interface RowCopyDetail {
  readonly sourceTarget: string | null;
  readonly destinationTargets: readonly (string | null)[];
}

/**
 * Renders one editable schedule row (`ScheduleRow`) as a list of day-group bars (`ScheduleDays[]`),
 * with clickable day-group labels opening seven round day chips, "Different on some days" split,
 * equal-group "Same as …" join, quick day choices, and copy day group / copy whole row.
 */
@customElement("rp-schedule-row-group")
export class ScheduleRowGroup extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      .row-block {
        padding: 10px 0;
      }
      .row-head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 6px 12px;
        margin-bottom: 8px;
      }
      .row-title {
        font-size: 13px;
        font-weight: 600;
        color: var(--ba-fg);
      }
      .row-tools {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 10px;
      }
      .tool-lnk {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        min-height: 28px;
        padding: 0 6px;
        border-radius: 6px;
        color: var(--ba-sub);
        font-size: 12px;
        font-weight: 500;
        --rp-icon-size: 15px;
      }
      .tool-lnk:hover {
        color: var(--ba-fg);
        background: var(--ba-soft);
      }
      .tool-lnk[aria-expanded="true"] {
        color: var(--ba-pri);
        background: rgba(3, 155, 229, 0.14);
      }
      .bars {
        display: grid;
        gap: 6px;
      }
      .popover {
        margin: 4px 0 8px calc(var(--sched-label-w, 104px) + 10px);
        padding: 10px 12px;
        border: 1px solid var(--ba-line);
        border-radius: 10px;
        background: rgba(127, 127, 127, 0.06);
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .round-days {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
      }
      .day-dot {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 34px;
        height: 34px;
        border-radius: 50%;
        background: var(--ba-soft);
        color: var(--ba-sub);
        font-size: 12px;
        font-weight: 500;
      }
      .day-dot[aria-pressed="true"] {
        background: var(--ba-pri);
        color: #ffffff;
      }
      .pop-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 10px;
      }
      .pop-note {
        font-size: 12px;
        color: var(--ba-sub);
      }
      .unassigned {
        margin-left: calc(var(--sched-label-w, 104px) + 10px);
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        font-size: 12px;
        color: var(--ba-sub);
        padding-top: 2px;
      }
      .inline-panel {
        margin-bottom: 10px;
        padding: 10px 12px;
        border: 1px solid var(--ba-line);
        border-radius: 10px;
        background: rgba(127, 127, 127, 0.06);
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .quick-btn {
        height: 28px;
        padding: 0 10px;
        border-radius: 14px;
        font-size: 12px;
      }
      .chip[aria-pressed="true"] {
        color: var(--ba-pri);
      }
      @media (max-width: 520px) {
        .popover,
        .unassigned {
          margin-left: 0;
        }
      }
    `,
  ];

  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) areas: readonly AreaInfo[] = [];
  @property({ attribute: false }) allLayers: readonly ScheduleLayer[] = [];
  @property({ attribute: false }) activeLayer!: ScheduleLayer;
  @property({ attribute: false }) row!: ScheduleRow;
  @property({ attribute: false }) kind: ScheduleKind = "heating";
  @property({ attribute: false }) selectedGroupIndex?: number;
  @property({ attribute: false }) selectedBegin?: number;
  @property({ attribute: false }) copyTargets: readonly ScheduleTarget[] = [];
  @property({ type: Boolean }) allowCopyToAll = false;
  @property({ attribute: false }) historyByWeekday?: readonly (DayTemperatureTrace | null)[];
  @property({ type: Number }) todayWeekday = 0;
  /** Shows the time right now in the days of today. */
  @property({ attribute: false }) nowMinute?: number | undefined;
  @property({ attribute: false }) texts!: ScheduleTexts;
  @property({ attribute: false }) source?: AreasHass;
  @property({ type: String }) language = "en";

  @state() private openDayGroup?: number;
  @state() private splitMode = false;
  @state() private splitDays: readonly number[] = [];
  @state() private copyGroupMode = false;
  @state() private copyGroupDays: readonly number[] = [];
  @state() private copyRowOpen = false;
  @state() private copyRowTargets: readonly (string | null)[] = [];

  private get isOverride(): boolean {
    return this.activeLayer.condition !== null;
  }

  protected override render(): TemplateResult {
    const { row, texts } = this;
    const title = targetDisplayName(row.target, this.areas, this.house.groups, texts);
    const missing = this.isOverride ? unassignedDays(row.week) : [];
    const hasCopyTargets = this.copyTargets.length > 0 || this.allowCopyToAll;

    return html`
      <div class="row-block">
        <div class="row-head">
          <slot name="title"><span class="row-title">${title}</span></slot>
          <div class="row-tools">
            <button
              class="tool-lnk"
              aria-expanded=${this.splitMode}
              data-act="toggle-split-days"
              @click=${this.onToggleSplitMode}
            >
              <rp-icon .path=${mdiCalendarRange}></rp-icon>${texts.days_diff_some}
            </button>
            ${
              hasCopyTargets
                ? html`
                    <button
                      class="tool-lnk"
                      aria-expanded=${this.copyRowOpen}
                      data-act="toggle-copy-row"
                      @click=${this.onToggleCopyRow}
                    >
                      <rp-icon .path=${mdiContentCopy}></rp-icon>${texts.copy_row}
                    </button>
                  `
                : nothing
            }
          </div>
        </div>

        ${this.splitMode ? this.renderSplitPanel() : nothing}
        ${this.copyRowOpen ? this.renderCopyRowPanel() : nothing}

        <slot name="axis"></slot>
        <div class="bars">
          ${row.week.map((group, idx) => this.renderDayGroup(group, idx))}
          ${
            missing.length > 0
              ? html`
                  <div class="unassigned">
                    <span>
                      ${formatScheduleText(texts.days_unassigned, {
                        days: formatDayGroup(missing, texts),
                      })}
                    </span>
                    <button class="lnk" data-act="add-unassigned" @click=${this.onAddUnassigned}>
                      ${texts.days_add}
                    </button>
                  </div>
                `
              : nothing
          }
        </div>
      </div>
    `;
  }

  private renderDayGroup(group: ScheduleDays, groupIndex: number): TemplateResult {
    const { texts, row, kind } = this;
    const label = formatDayGroup(group.days, texts);
    const isOpen = this.openDayGroup === groupIndex;
    const firstDay = group.days[0] ?? 0;
    const ghost = this.isOverride
      ? paintBelowLayers(
          this.allLayers,
          this.activeLayer.id,
          kind,
          row.target,
          this.house.groups,
          firstDay,
        )
      : [];
    const selectedBegin = this.selectedGroupIndex === groupIndex ? this.selectedBegin : undefined;
    const trace = traceForDayGroup(this.historyByWeekday, group.days, this.todayWeekday);
    const unit = haTemperatureUnit(this.source);
    const colorForValue =
      kind === "heating"
        ? (val: string): string =>
            resolveHeatingBarColor(this.house, row.target, row.except_areas, val, this.source, unit)
        : undefined;

    return html`
      <rp-schedule-bar
        .label=${label}
        .labelInteractive=${true}
        .labelExpanded=${isOpen}
        .target=${row.target}
        .groupIndex=${groupIndex}
        .kind=${kind}
        .editable=${true}
        .parts=${group.parts}
        .ghost=${ghost}
        .colorForValue=${colorForValue}
        .historyTrace=${trace}
        .selectedBegin=${selectedBegin}
        .nowMinute=${group.days.includes(this.todayWeekday) ? this.nowMinute : undefined}
        .texts=${texts}
        .language=${this.language}
        @bar-label-click=${this.onToggleDayPopover}
        @bar-select=${this.onRelaySelect}
        @bar-drag-begin=${this.onRelayEvent}
        @bar-parts-change=${this.onRelayPartsChange}
        @bar-drag-end=${this.onRelayEvent}
      ></rp-schedule-bar>
      ${isOpen ? this.renderDayPopover(group, groupIndex) : nothing}
    `;
  }

  private renderDayPopover(group: ScheduleDays, groupIndex: number): TemplateResult {
    const { texts, row } = this;
    const equalIndices = findEqualDayGroups(row.week, groupIndex);
    const otherDays = ALL_WEEKDAYS.filter((d) => !group.days.includes(d));

    return html`
      <div class="popover" data-day-popover=${groupIndex}>
        <div class="round-days">
          ${ALL_WEEKDAYS.map(
            (day) => html`
              <button
                class="day-dot"
                aria-pressed=${group.days.includes(day)}
                aria-label=${texts[`day_${day}` as keyof ScheduleTexts]}
                data-group=${groupIndex}
                data-day=${day}
                @click=${this.onToggleDayChip}
              >
                ${texts[`day_${day}` as keyof ScheduleTexts]}
              </button>
            `,
          )}
        </div>
        <span class="pop-note">${texts.days_chip_hint}</span>

        <div class="pop-row">
          ${equalIndices.map((otherIdx) => {
            const other = row.week[otherIdx];
            if (!other) return nothing;
            const otherLabel = formatDayGroup(other.days, texts);
            return html`
              <button
                class="chip quick-btn"
                data-target-group=${groupIndex}
                data-source-group=${otherIdx}
                @click=${this.onJoinEqual}
              >
                <rp-icon .path=${mdiLinkVariant}></rp-icon>
                ${formatScheduleText(texts.days_same_as, { days: otherLabel })}
              </button>
            `;
          })}
          ${
            otherDays.length > 0
              ? html`
                  <button
                    class="chip quick-btn"
                    aria-pressed=${this.copyGroupMode}
                    data-act="toggle-copy-group"
                    @click=${this.onToggleCopyGroup}
                  >
                    <rp-icon .path=${mdiContentCopy}></rp-icon>${texts.copy_group}
                  </button>
                `
              : nothing
          }
        </div>

        ${
          this.copyGroupMode && otherDays.length > 0
            ? html`
                <div class="pop-row">
                  <div class="round-days">
                    ${otherDays.map(
                      (day) => html`
                        <button
                          class="day-dot"
                          aria-pressed=${this.copyGroupDays.includes(day)}
                          data-copy-day=${day}
                          @click=${this.onToggleCopyDay}
                        >
                          ${texts[`day_${day}` as keyof ScheduleTexts]}
                        </button>
                      `,
                    )}
                  </div>
                  <button
                    class="btn-primary quick-btn"
                    ?disabled=${this.copyGroupDays.length === 0}
                    data-source-group=${groupIndex}
                    @click=${this.onApplyCopyGroup}
                  >
                    ${texts.copy_apply}
                  </button>
                </div>
              `
            : nothing
        }
      </div>
    `;
  }

  private renderSplitPanel(): TemplateResult {
    const { texts } = this;
    const quick: readonly (readonly [DayQuickChoice, string])[] = [
      ["every_day", texts.days_quick_every],
      ["weekdays_weekend", texts.days_quick_week_end],
      ["each_day", texts.days_quick_each],
    ];
    return html`
      <div class="inline-panel">
        <div class="pop-row">
          ${quick.map(
            ([choice, label]) => html`
              <button
                class="chip quick-btn"
                data-quick=${choice}
                @click=${this.onQuickChoice}
              >
                ${label}
              </button>
            `,
          )}
        </div>
        <span class="pop-note">${texts.days_diff_pick}</span>
        <div class="pop-row">
          <div class="round-days">
            ${ALL_WEEKDAYS.map(
              (day) => html`
                <button
                  class="day-dot"
                  aria-pressed=${this.splitDays.includes(day)}
                  data-split-day=${day}
                  @click=${this.onToggleSplitDay}
                >
                  ${texts[`day_${day}` as keyof ScheduleTexts]}
                </button>
              `,
            )}
          </div>
          <button
            class="btn-primary quick-btn"
            ?disabled=${this.splitDays.length === 0}
            data-act="confirm-split-days"
            @click=${this.onConfirmSplitDays}
          >
            ${texts.days_split_confirm}
          </button>
        </div>
      </div>
    `;
  }

  private renderCopyRowPanel(): TemplateResult {
    const { texts } = this;
    return html`
      <div class="inline-panel">
        <span class="pop-note">${texts.copy_row_to}</span>
        <div class="chips">
          ${
            this.allowCopyToAll
              ? html`
                  <button
                    class="chip quick-btn"
                    aria-pressed=${this.copyRowTargets.includes(null)}
                    data-copy-target=""
                    @click=${this.onToggleCopyRowTarget}
                  >
                    ${texts.all_areas}
                  </button>
                `
              : nothing
          }
          ${this.copyTargets.map(
            (target) => html`
              <button
                class="chip quick-btn"
                aria-pressed=${this.copyRowTargets.includes(target.id)}
                data-copy-target=${target.id}
                @click=${this.onToggleCopyRowTarget}
              >
                ${target.name}
              </button>
            `,
          )}
        </div>
        <div class="pop-row">
          <button
            class="btn-primary quick-btn"
            ?disabled=${this.copyRowTargets.length === 0}
            data-act="confirm-copy-row"
            @click=${this.onConfirmCopyRow}
          >
            ${texts.copy_apply}
          </button>
          <button class="btn-ghost quick-btn" @click=${this.onToggleCopyRow}>
            ${texts.cancel}
          </button>
        </div>
      </div>
    `;
  }

  private emitWeek(week: readonly ScheduleDays[]): void {
    this.dispatchEvent(
      new CustomEvent<RowWeekEditDetail>("row-week-edit", {
        detail: { target: this.row.target, week },
      }),
    );
  }

  private onToggleDayPopover({ detail }: CustomEvent<{ readonly groupIndex?: number }>): void {
    const idx = detail.groupIndex;
    this.copyGroupMode = false;
    this.copyGroupDays = [];
    this.openDayGroup = this.openDayGroup === idx ? undefined : idx;
  }

  private onToggleDayChip(event: Event): void {
    const el = event.currentTarget as HTMLElement;
    const groupIdx = Number(el.dataset["group"]);
    const day = Number(el.dataset["day"]);
    const next = assignDayToGroup(this.row.week, groupIdx, day, this.isOverride);
    if (next.length === 0 || groupIdx >= next.length) {
      this.openDayGroup = undefined;
    }
    this.emitWeek(next);
  }

  private onJoinEqual(event: Event): void {
    const el = event.currentTarget as HTMLElement;
    const targetIdx = Number(el.dataset["targetGroup"]);
    const sourceIdx = Number(el.dataset["sourceGroup"]);
    const next = mergeDayGroups(this.row.week, targetIdx, sourceIdx);
    this.openDayGroup = undefined;
    this.emitWeek(next);
  }

  private onToggleCopyGroup(): void {
    this.copyGroupMode = !this.copyGroupMode;
    this.copyGroupDays = [];
  }

  private onToggleCopyDay(event: Event): void {
    const day = Number((event.currentTarget as HTMLElement).dataset["copyDay"]);
    this.copyGroupDays = this.copyGroupDays.includes(day)
      ? this.copyGroupDays.filter((d) => d !== day)
      : [...this.copyGroupDays, day];
  }

  private onApplyCopyGroup(event: Event): void {
    const sourceIdx = Number((event.currentTarget as HTMLElement).dataset["sourceGroup"]);
    const next = copyDayGroupToDays(this.row.week, sourceIdx, this.copyGroupDays);
    this.copyGroupMode = false;
    this.copyGroupDays = [];
    this.openDayGroup = undefined;
    this.emitWeek(next);
  }

  private onToggleSplitMode(): void {
    this.splitMode = !this.splitMode;
    this.copyRowOpen = false;
    this.splitDays = [];
  }

  private onToggleSplitDay(event: Event): void {
    const day = Number((event.currentTarget as HTMLElement).dataset["splitDay"]);
    this.splitDays = this.splitDays.includes(day)
      ? this.splitDays.filter((d) => d !== day)
      : [...this.splitDays, day];
  }

  private onQuickChoice(event: Event): void {
    const choice = (event.currentTarget as HTMLElement).dataset["quick"] as
      | DayQuickChoice
      | undefined;
    if (!choice) return;
    const next = applyDayQuickChoice(this.row.week, choice, this.isOverride);
    this.splitMode = false;
    this.openDayGroup = undefined;
    this.emitWeek(next);
  }

  private onConfirmSplitDays(): void {
    if (this.splitDays.length === 0) return;
    const firstPicked = this.splitDays[0] ?? 0;
    const sourceIdx = Math.max(
      0,
      this.row.week.findIndex((g) => g.days.includes(firstPicked)),
    );
    const fallback: readonly SchedulePart[] = this.row.week[0]?.parts ?? [];
    const next = splitDaysOff(this.row.week, sourceIdx, this.splitDays, fallback);
    this.splitMode = false;
    this.splitDays = [];
    this.openDayGroup = undefined;
    this.emitWeek(next);
  }

  private onAddUnassigned(): void {
    const missing = unassignedDays(this.row.week);
    if (missing.length === 0) return;
    const template = this.row.week[0]?.parts ?? [
      {
        begin: { at: 9 * 60 },
        end: { at: 12 * 60 },
        value: this.kind === "heating" ? "comfort" : "0",
      },
    ];
    const next = splitDaysOff(this.row.week, -1, missing, template);
    this.emitWeek(next);
  }

  private onToggleCopyRow(): void {
    this.copyRowOpen = !this.copyRowOpen;
    this.splitMode = false;
    this.copyRowTargets = [];
  }

  private onToggleCopyRowTarget(event: Event): void {
    const raw = (event.currentTarget as HTMLElement).dataset["copyTarget"] ?? "";
    const target = raw === "" ? null : raw;
    this.copyRowTargets = this.copyRowTargets.includes(target)
      ? this.copyRowTargets.filter((t) => t !== target)
      : [...this.copyRowTargets, target];
  }

  private onConfirmCopyRow(): void {
    if (this.copyRowTargets.length === 0) return;
    this.dispatchEvent(
      new CustomEvent<RowCopyDetail>("row-copy", {
        detail: { sourceTarget: this.row.target, destinationTargets: this.copyRowTargets },
      }),
    );
    this.copyRowOpen = false;
    this.copyRowTargets = [];
  }

  private onRelaySelect({ detail }: CustomEvent<BarSelectDetail>): void {
    this.dispatchEvent(new CustomEvent<BarSelectDetail>("bar-select", { detail }));
  }

  private onRelayPartsChange({ detail }: CustomEvent<BarPartsChangeDetail>): void {
    this.dispatchEvent(new CustomEvent<BarPartsChangeDetail>("bar-parts-change", { detail }));
  }

  private onRelayEvent(event: Event): void {
    this.dispatchEvent(new CustomEvent(event.type));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-schedule-row-group": ScheduleRowGroup;
  }
}
