import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { AreaInfo, House, ScheduleKind, ScheduleLayer, ScheduleRow } from "#domain";
import { buttonReset } from "#ui";
import { type AreasHass, haTemperatureUnit } from "./hass";
import type { BarPartsChangeDetail, BarSelectDetail } from "./schedule-bar";
import { resolveHeatingBarColor } from "./schedule-heating";
import { type DayTemperatureTrace, traceForDayGroup } from "./schedule-history";
import {
  ALL_WEEKDAYS,
  applyDayQuickChoice,
  assignDayToGroup,
  type DayQuickChoice,
  formatDayGroup,
  paintBelowLayers,
  partitionDaysForRows,
  targetDisplayName,
} from "./schedule-logic";
import type { ScheduleTexts } from "./schedule-texts";
import { areasStyles } from "./styles";
import "./schedule-bar";

const CHOICES: readonly (readonly [
  DayQuickChoice,
  "days_quick_every" | "days_quick_week_end" | "days_quick_each",
])[] = [
  ["every_day", "days_quick_every"],
  ["weekdays_weekend", "days_quick_week_end"],
  ["each_day", "days_quick_each"],
];

/**
 * The rows of a schedule day by day, with all rooms below each other. Expects `alignedRows`. Fires
 * the events of its bars, and `rows-edit` with all rows when days are grouped differently.
 */
@customElement("rp-schedule-day-rows")
export class ScheduleDayRows extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      section {
        display: grid;
        gap: 6px;
        padding: 10px 0;
      }
      section + section {
        border-top: 1px solid var(--ba-line);
      }
      .head,
      .days {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
      }
      .head > button {
        position: relative;
        overflow: hidden;
        min-height: 28px;
        padding: 0 8px;
        margin-left: -8px;
        border-radius: 6px;
        font-size: 13px;
        font-weight: 600;
      }
      .head > button:hover,
      .head > button[aria-expanded="true"] {
        background: var(--ba-soft);
      }
      .days button {
        padding: 0;
        text-align: center;
        width: 34px;
        height: 34px;
        border-radius: 50%;
        background: var(--ba-soft);
        color: var(--ba-sub);
        font-size: 12px;
        font-weight: 500;
      }
      .days button[aria-pressed="true"] {
        background: var(--ba-pri);
        color: #ffffff;
      }
      .chips {
        margin-top: 4px;
      }
      .label {
        color: var(--ba-sub);
        font-size: 12px;
      }
    `,
  ];

  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) areas: readonly AreaInfo[] = [];
  @property({ attribute: false }) allLayers: readonly ScheduleLayer[] = [];
  @property({ attribute: false }) activeLayer!: ScheduleLayer;
  @property({ attribute: false }) rows: readonly ScheduleRow[] = [];
  @property({ attribute: false }) kind: ScheduleKind = "heating";
  @property({ attribute: false }) selected?:
    | { readonly target: string | null; readonly groupIndex: number; readonly begin: number }
    | undefined;
  /** By thermostat, and day of the week. */
  @property({ attribute: false }) history?:
    | ReadonlyMap<string, readonly (DayTemperatureTrace | null)[]>
    | undefined;
  @property({ attribute: false }) today = 0;
  @property({ attribute: false }) texts!: ScheduleTexts;
  @property({ attribute: false }) source?: AreasHass | undefined;
  @property({ attribute: false }) language = "en";

  @state() private open?: number | undefined;

  private get isOverride(): boolean {
    return this.activeLayer.condition !== null;
  }

  protected override render(): TemplateResult {
    const { rows, texts } = this;
    const groups = partitionDaysForRows(rows).filter((days) =>
      rows.some((row) => indexOf(row, days[0]) >= 0),
    );
    return html`
      ${groups.map((days) => this.renderDays(days))}
      <div class="chips">
        <span class="label">${texts.days_for_all}</span>
        ${CHOICES.map(
          ([choice, label]) => html`
            <button class="chip" data-quick=${choice} @click=${this.divide}>${texts[label]}</button>
          `,
        )}
      </div>
    `;
  }

  private renderDays(days: readonly number[]): TemplateResult {
    const { texts, rows } = this;
    const [first = 0] = days;
    const isOpen = this.open === first;
    return html`
      <section>
        <div class="head">
          <button aria-expanded=${isOpen} data-day=${first} @click=${this.toggle}>
            ${formatDayGroup(days, texts)}<rp-ripple></rp-ripple>
          </button>
        </div>
        ${
          isOpen
            ? html`
                <div class="days">
                  ${ALL_WEEKDAYS.map(
                    (day) => html`
                      <button
                        aria-pressed=${days.includes(day)}
                        data-group=${first}
                        data-day=${day}
                        @click=${this.moveDay}
                      >
                        ${texts[`day_${day}` as keyof ScheduleTexts]}
                      </button>
                    `,
                  )}
                  <span class="label">${texts.days_chip_hint}</span>
                </div>
              `
            : nothing
        }
        ${rows.map((row) => this.renderBar(row, days))}
      </section>
    `;
  }

  private renderBar(row: ScheduleRow, days: readonly number[]): TemplateResult | typeof nothing {
    const { kind, house, texts, selected, source } = this;
    const [first = 0] = days;
    const index = indexOf(row, first);
    const group = row.week[index];
    if (!group) return nothing;
    const ghost = this.isOverride
      ? paintBelowLayers(this.allLayers, this.activeLayer.id, kind, row.target, house.groups, first)
      : [];
    const climate = row.target === null ? undefined : house.areas[row.target]?.heating?.climate;
    const unit = haTemperatureUnit(source);
    const colorForValue =
      kind === "heating"
        ? (value: string): string =>
            resolveHeatingBarColor(house, row.target, row.except_areas, value, source, unit)
        : undefined;
    const isSelected = selected?.target === row.target && selected.groupIndex === index;
    return html`
      <rp-schedule-bar
        .label=${targetDisplayName(row.target, this.areas, house.groups, texts)}
        .target=${row.target}
        .groupIndex=${index}
        .kind=${kind}
        .editable=${true}
        .parts=${group.parts}
        .ghost=${ghost}
        .colorForValue=${colorForValue}
        .historyTrace=${traceForDayGroup(climate ? this.history?.get(climate) : undefined, days, this.today)}
        .selectedBegin=${isSelected ? selected.begin : undefined}
        .texts=${texts}
        .language=${this.language}
        @bar-select=${this.relay}
        @bar-drag-begin=${this.relay}
        @bar-parts-change=${this.relay}
        @bar-drag-end=${this.relay}
      ></rp-schedule-bar>
    `;
  }

  private toggle(event: Event): void {
    const day = Number((event.currentTarget as HTMLElement).dataset["day"]);
    this.open = this.open === day ? undefined : day;
  }

  private moveDay(event: Event): void {
    const { group, day } = (event.currentTarget as HTMLElement).dataset;
    const from = Number(group);
    const moved = Number(day);
    this.edit((row) => assignDayToGroup(row.week, indexOf(row, from), moved, this.isOverride));
    // The group is found by its first day, which may be the one that has just changed.
    if (moved === from) this.open = undefined;
    else this.open = Math.min(from, moved);
  }

  private divide(event: Event): void {
    const choice = (event.currentTarget as HTMLElement).dataset["quick"] as DayQuickChoice;
    this.open = undefined;
    this.edit((row) => applyDayQuickChoice(row.week, choice, this.isOverride));
  }

  private edit(week: (row: ScheduleRow) => ScheduleRow["week"]): void {
    const detail = this.rows.map((row) => ({ ...row, week: week(row) }));
    this.dispatchEvent(new CustomEvent<readonly ScheduleRow[]>("rows-edit", { detail }));
  }

  private relay({ type, detail }: CustomEvent<BarSelectDetail | BarPartsChangeDetail>): void {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }
}

const indexOf = (row: ScheduleRow, day: number | undefined): number =>
  row.week.findIndex(({ days }) => day !== undefined && days.includes(day));

declare global {
  interface HTMLElementTagNameMap {
    "rp-schedule-day-rows": ScheduleDayRows;
  }
}
