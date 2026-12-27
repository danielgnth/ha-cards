import { mdiCalendarClockOutline, mdiChartTimelineVariant, mdiPencilOutline } from "@mdi/js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  type AreasHass,
  areasStyles,
  type HouseGateway,
  haTemperatureUnit,
} from "#shared/areas-kit";
import type {
  AreaInfo,
  House,
  ScheduleDays,
  ScheduleKind,
  ScheduleLayer,
  SchedulePart,
  ScheduleRow,
  ScheduleSegment,
  ScheduleState,
} from "#shared/domain";
import { buttonReset } from "#shared/ui";
import type { BarPartsChangeDetail, BarSelectDetail } from "./bar";
import { collectTargetPresets, resolveHeatingBarColor } from "./heating";
import {
  buildHistoryWindow,
  type DayTemperatureTrace,
  parseTemperatureHistory,
  traceForDayGroup,
} from "./history";
import {
  copyScheduleRow,
  currentWeekday,
  ensureNormalLayer,
  formatDayGroup,
  removeScheduleRow,
  rowFor,
  scheduleTargetsForKind,
  toggleExceptArea,
  updateGroupParts,
  updateRowWeek,
  weekdayOfIsoDate,
  withOwnRow,
} from "./logic";
import type {
  ScheduleNowHoldDetail,
  ScheduleNowPauseDetail,
  ScheduleNowResumeDetail,
} from "./now-card";
import type { SelectedSpan } from "./part-card";
import type { PresetSet } from "./presets";
import { pricedHouse } from "./pricing";
import type { RowCopyDetail, RowWeekEditDetail } from "./row-group";
import { formatScheduleText, type ScheduleTexts, scheduleTextsFor } from "./texts";
import "./bar";
import "./now-card";
import "./part-card";
import "./room-presets";
import "./row-group";

const HOURS = [0, 6, 12, 18, 24];

interface Selected extends SelectedSpan {
  readonly layer: string;
}

/**
 * All schedules of a single room, one below the other: what applies now, what presets mean, and
 * the week that each schedule has for it. Times that it shares with other rooms are only shown,
 * until somebody gives it some of its own.
 *
 * Fires the same events as `rp-areas-schedules`, but across shadow roots.
 */
@customElement("rp-room-schedule")
export class RoomSchedule extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        display: grid;
        gap: 12px;
        min-width: 0;
        --sched-label-w: 76px;
      }
      .head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 12px;
      }
      .head h3 {
        margin: 0;
        color: var(--ba-fg);
      }
      .head .chip,
      .head .lnk {
        margin-left: auto;
      }
      rp-room-presets {
        margin: 10px 0 18px;
      }
      rp-schedule-row-group {
        margin: -10px 0;
      }
      section {
        padding: 12px 0 14px;
        border-top: 1px solid var(--ba-line);
      }
      section:first-of-type {
        margin-top: 10px;
      }
      section:last-of-type {
        padding-bottom: 0;
      }
      .layer {
        font-size: 14px;
        font-weight: 500;
      }
      .badge {
        padding: 2px 9px;
        border-radius: 10px;
        background: rgba(76, 175, 122, 0.18);
        color: var(--ba-ok);
        font-size: 12px;
        font-weight: 500;
      }
      .badge.off {
        background: var(--ba-soft);
        color: var(--ba-sub);
      }
      .origin {
        color: var(--ba-sub);
        font-size: 12px;
      }
      .axis {
        position: relative;
        height: 16px;
        margin: 8px 0 2px calc(var(--sched-label-w) + 10px);
        color: var(--ba-sub);
        font-size: 11px;
      }
      .axis span {
        position: absolute;
      }
      .bars {
        display: grid;
        gap: 6px;
      }
      .shared {
        opacity: 0.7;
      }
      rp-schedule-part-card {
        display: block;
        margin-top: 12px;
      }
    `,
  ];

  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) areas: readonly AreaInfo[] = [];
  @property({ attribute: false }) areaId = "";
  @property({ attribute: false }) kind: ScheduleKind = "heating";
  @property({ attribute: false }) source?: AreasHass | undefined;
  @property({ attribute: false }) gateway?: HouseGateway | undefined;
  @property({ attribute: false }) scheduleState?: ScheduleState | undefined;
  @state() private selected?: Selected | undefined;
  @state() private hasHistory = false;
  @state() private history?: readonly (DayTemperatureTrace | null)[] | undefined;

  private get language(): string {
    return this.source?.locale.language ?? "en";
  }

  private get texts(): ScheduleTexts {
    return scheduleTextsFor(this.language);
  }

  private get climate(): string | undefined {
    return this.house.areas[this.areaId]?.heating?.climate;
  }

  private get today(): number {
    return weekdayOfIsoDate(this.scheduleState?.day) ?? currentWeekday();
  }

  /** The usual week first, then what differs from it, the most important one last. */
  private get layers(): readonly ScheduleLayer[] {
    return [...ensureNormalLayer(this.house, this.texts.sched_normal).schedules].reverse();
  }

  protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
    if (!changed.has("areaId")) return;
    this.selected = undefined;
    this.history = undefined;
    if (this.hasHistory) void this.loadHistory();
  }

  protected override render(): TemplateResult {
    const { texts } = this;
    const isHeating = this.kind === "heating";
    if (isHeating && !this.climate)
      return html`<div class="card"><p class="note">${texts.room_no_thermostat}</p></div>`;
    return html`
      ${this.renderNow()}
      <div class="card">
        ${
          isHeating
            ? html`
                <div class="head"><h3>${texts.room_presets}</h3></div>
                <rp-room-presets
                  .house=${this.house}
                  .areaId=${this.areaId}
                  .known=${this.scheduleState?.presets ?? []}
                  .source=${this.source}
                  .texts=${texts}
                  @house-edit=${this.relayEdit}
                  @preset-set=${this.setPreset}
                ></rp-room-presets>
              `
            : nothing
        }
        <div class="head">
          <h3>
            <rp-icon .path=${mdiCalendarClockOutline}></rp-icon>
            ${isHeating ? texts.room_weeks : texts.sched_kind_shutters}
          </h3>
          ${isHeating && this.gateway?.fetchTemperatureHistory ? this.renderHistoryToggle() : nothing}
        </div>
        ${this.layers.map((layer) => this.renderLayer(layer))}
      </div>
    `;
  }

  private renderNow(): TemplateResult | typeof nothing {
    const items = (this.scheduleState?.now ?? []).filter(
      ({ area, kind }) => area === this.areaId && kind === this.kind,
    );
    if (items.length === 0) return nothing;
    return html`
      <rp-schedule-now-card
        .house=${this.house}
        .items=${items}
        .today=${this.scheduleState?.today ?? []}
        .kind=${this.kind}
        .layers=${this.layers}
        .areas=${this.areas}
        .groups=${this.house.groups}
        .source=${this.source}
        .texts=${this.texts}
        .language=${this.language}
        .isRoom=${true}
        @schedule-hold=${this.hold}
        @schedule-pause=${this.pause}
        @schedule-resume=${this.resume}
      ></rp-schedule-now-card>
    `;
  }

  private renderHistoryToggle(): TemplateResult {
    return html`
      <button class="chip" aria-pressed=${this.hasHistory} @click=${this.toggleHistory}>
        <rp-icon .path=${mdiChartTimelineVariant}></rp-icon>${this.texts.history_toggle}
      </button>
    `;
  }

  private renderLayer(layer: ScheduleLayer): TemplateResult {
    const row = rowFor(layer.rows[this.kind] ?? [], this.areaId, this.house.groups);
    const isLive = this.scheduleState?.layers.includes(layer.id) ?? false;
    const now = new Date();
    const minute = isLive ? now.getHours() * 60 + now.getMinutes() : undefined;
    const priced = pricedHouse(this.house, this.scheduleState?.presets ?? [], [layer]);
    return html`
      <section data-layer=${layer.id}>
        ${
          row?.target === this.areaId
            ? this.renderOwnWeek(layer, row, priced, minute)
            : html`
                <div class="head">${this.renderTitle(layer)} ${this.renderOwnButton(layer, row)}</div>
                ${row ? this.renderSharedWeek(row, priced, minute) : nothing}
              `
        }
      </section>
    `;
  }

  private renderTitle(layer: ScheduleLayer): TemplateResult {
    const { texts } = this;
    const isLive = this.scheduleState?.layers.includes(layer.id) ?? false;
    return html`
      <span class="layer">${layer.name}</span>
      ${isLive ? html`<span class="badge">${texts.room_applies}</span>` : nothing}
      ${layer.is_enabled ? nothing : html`<span class="badge off">${texts.sched_disabled}</span>`}
    `;
  }

  private renderOwnButton(layer: ScheduleLayer, row: ScheduleRow | undefined): TemplateResult {
    const { texts } = this;
    const group = this.house.groups.find(({ id }) => id === row?.target);
    const origin = group
      ? formatScheduleText(texts.room_as_group, { group: group.name })
      : row
        ? texts.room_as_all
        : layer.condition === null
          ? texts.room_no_times
          : texts.room_changes_nothing;
    const isLeftOut = layer.rows[this.kind]?.some(
      ({ target, except_areas }) => target === null && except_areas.includes(this.areaId),
    );
    return html`
      <span class="origin">${origin}</span>
      ${
        !row && isLeftOut
          ? html`<button class="lnk" data-layer=${layer.id} @click=${this.includeAgain}>
              ${texts.room_as_all}
            </button>`
          : nothing
      }
      <button class="lnk" data-layer=${layer.id} @click=${this.addOwnTimes}>
        <rp-icon .path=${mdiPencilOutline}></rp-icon>${texts.room_own_times}
      </button>
    `;
  }

  private renderAxis(): TemplateResult {
    return html`
      <div class="axis" slot="axis" aria-hidden="true">
        ${HOURS.map((hour) => {
          const at = (hour / 24) * 100;
          return html`<span style="left:${at}%;transform:translateX(-${at}%)">${hour}</span>`;
        })}
      </div>
    `;
  }

  private renderSharedWeek(
    row: ScheduleRow,
    priced: House,
    minute: number | undefined,
  ): TemplateResult {
    const { texts, today } = this;
    return html`
      ${this.renderAxis()}
      <div class="bars shared">
        ${row.week.map(
          (group) => html`
            <rp-schedule-bar
              .label=${formatDayGroup(group.days, texts)}
              .kind=${this.kind}
              .segments=${segmentsOf(group)}
              .colorForValue=${this.colorsOf(priced)}
              .historyTrace=${this.traceOf(group.days)}
              .nowMinute=${group.days.includes(today) ? minute : undefined}
              .texts=${texts}
              .language=${this.language}
            ></rp-schedule-bar>
          `,
        )}
      </div>
    `;
  }

  private renderOwnWeek(
    layer: ScheduleLayer,
    row: ScheduleRow,
    priced: House,
    minute: number | undefined,
  ): TemplateResult {
    const { texts, kind, areaId } = this;
    const selected = this.selected?.layer === layer.id ? this.selected : undefined;
    const others = scheduleTargetsForKind(this.house, this.areas, kind).filter(
      ({ id }) => id !== areaId,
    );
    return html`
      <rp-schedule-row-group
        data-layer=${layer.id}
        .house=${priced}
        .areas=${this.areas}
        .allLayers=${this.house.schedules}
        .activeLayer=${layer}
        .row=${row}
        .kind=${kind}
        .selectedGroupIndex=${selected?.groupIndex}
        .selectedBegin=${selected?.begin}
        .copyTargets=${others}
        .allowCopyToAll=${true}
        .historyByWeekday=${this.hasHistory ? this.history : undefined}
        .todayWeekday=${this.today}
        .nowMinute=${minute}
        .texts=${texts}
        .source=${this.source}
        .language=${this.language}
        @bar-select=${this.select}
        @bar-drag-begin=${this.beginDrag}
        @bar-parts-change=${this.drag}
        @bar-drag-end=${this.endDrag}
        @row-week-edit=${this.editWeek}
        @row-copy=${this.copyWeek}
      >
        <div class="head" slot="title">${this.renderTitle(layer)}</div>
        ${this.renderAxis()}
      </rp-schedule-row-group>
      ${
        selected
          ? html`
              <rp-schedule-part-card
                data-layer=${layer.id}
                .house=${priced}
                .areas=${this.areas}
                .groups=${this.house.groups}
                .kind=${kind}
                .isNormal=${layer.condition === null}
                .row=${row}
                .selection=${selected}
                .texts=${texts}
                .source=${this.source}
                .language=${this.language}
                @part-change=${this.changePart}
                @row-remove=${this.removeOwnTimes}
              ></rp-schedule-part-card>
            `
          : nothing
      }
    `;
  }

  private colorsOf(priced: House): ((value: string) => string) | undefined {
    if (this.kind !== "heating") return undefined;
    const unit = haTemperatureUnit(this.source);
    return (value) => resolveHeatingBarColor(priced, this.areaId, [], value, this.source, unit);
  }

  private traceOf(days: readonly number[]): DayTemperatureTrace | null {
    return this.hasHistory ? (traceForDayGroup(this.history, days, this.today) ?? null) : null;
  }

  private toggleHistory(): void {
    this.hasHistory = !this.hasHistory;
    if (this.hasHistory && !this.history) void this.loadHistory();
  }

  private async loadHistory(): Promise<void> {
    const { climate, gateway } = this;
    if (!climate || !gateway?.fetchTemperatureHistory) return;
    const now = new Date();
    const { startIso, endIso } = buildHistoryWindow(now);
    const raw = await gateway
      .fetchTemperatureHistory([climate], startIso, endIso)
      .catch(() => undefined);
    // Somebody may be in another room by now.
    if (raw && climate === this.climate)
      this.history = parseTemperatureHistory(raw, now).get(climate);
  }

  private announce(type: string, detail?: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  private edit(house: House): void {
    this.announce("house-edit", house);
  }

  private relayEdit({ detail }: CustomEvent<House>): void {
    this.edit(detail);
  }

  private get base(): House {
    return ensureNormalLayer(this.house, this.texts.sched_normal);
  }

  private addOwnTimes(event: Event): void {
    const layer = layerOf(event);
    const presets = collectTargetPresets(this.house, this.areaId, this.source);
    this.edit(withOwnRow(this.base, layer, this.kind, this.areaId, presets));
  }

  private removeOwnTimes(event: Event): void {
    const { base } = this;
    const layer = layerOf(event);
    const isOverride = base.schedules.some(({ id, condition }) => id === layer && condition);
    this.selected = undefined;
    this.edit(removeScheduleRow(base, layer, this.kind, this.areaId, isOverride));
  }

  private includeAgain(event: Event): void {
    this.edit(toggleExceptArea(this.base, layerOf(event), this.kind, this.areaId));
  }

  private select(event: CustomEvent<BarSelectDetail>): void {
    const { begin, end, groupIndex = 0 } = event.detail;
    this.selected = { layer: layerOf(event), target: this.areaId, groupIndex, begin, end };
  }

  private beginDrag(): void {
    this.announce("schedule-drag-begin");
  }

  private endDrag(): void {
    this.announce("schedule-drag-end");
  }

  private drag(event: CustomEvent<BarPartsChangeDetail>): void {
    const { groupIndex = 0, parts, focusMinute } = event.detail;
    const house = this.withParts(layerOf(event), groupIndex, parts, focusMinute);
    if (house) this.announce("schedule-drag-update", house);
  }

  private changePart(
    event: CustomEvent<{
      readonly groupIndex: number;
      readonly parts: readonly SchedulePart[];
      readonly focusMinute: number;
    }>,
  ): void {
    const { groupIndex, parts, focusMinute } = event.detail;
    const house = this.withParts(layerOf(event), groupIndex, parts, focusMinute);
    if (house) this.edit(house);
  }

  private withParts(
    layer: string,
    groupIndex: number,
    parts: readonly SchedulePart[],
    minute: number,
  ): House | undefined {
    const { base, kind, areaId } = this;
    const row = base.schedules
      .find(({ id }) => id === layer)
      ?.rows[kind]?.find(({ target }) => target === areaId);
    if (!row) return undefined;
    this.selected = { layer, target: areaId, groupIndex, begin: minute, end: minute };
    return updateRowWeek(base, layer, kind, areaId, updateGroupParts(row.week, groupIndex, parts));
  }

  private editWeek(event: CustomEvent<RowWeekEditDetail>): void {
    this.selected = undefined;
    const { week } = event.detail;
    this.edit(updateRowWeek(this.base, layerOf(event), this.kind, this.areaId, week));
  }

  private copyWeek(event: CustomEvent<RowCopyDetail>): void {
    const { destinationTargets } = event.detail;
    const { base, kind, areaId } = this;
    this.edit(copyScheduleRow(base, layerOf(event), kind, areaId, destinationTargets));
  }

  /** Changes a number of Versatile Thermostat, which has no unsaved state. */
  private setPreset({ detail }: CustomEvent<PresetSet>): void {
    const { area, preset, temperature } = detail;
    // If that fails, the number that is still there is shown again.
    void this.gateway
      ?.setPresetTemperature?.(area, preset, temperature)
      .catch(() => this.requestUpdate());
  }

  private hold({ detail }: CustomEvent<ScheduleNowHoldDetail>): void {
    void this.gateway?.holdThermostat?.(detail.entityId, detail.hold).catch(() => undefined);
  }

  private pause({ detail }: CustomEvent<ScheduleNowPauseDetail>): void {
    void this.gateway?.pauseThermostat?.(detail.entityId, detail.is_paused).catch(() => undefined);
  }

  private resume({ detail }: CustomEvent<ScheduleNowResumeDetail>): void {
    if (detail.entityId && this.gateway?.releaseThermostat)
      void this.gateway.releaseThermostat(detail.entityId).catch(() => undefined);
    else this.announce("schedule-resume", { kind: detail.kind, area: detail.area });
  }
}

const layerOf = (event: Event): string =>
  (event.currentTarget as HTMLElement).dataset["layer"] ?? "";

const segmentsOf = ({ parts }: ScheduleDays): ScheduleSegment[] =>
  parts.map(({ begin, end, value }) => ({
    begin: begin.at,
    end: end.at,
    value,
    layer: null,
    row: null,
  }));

declare global {
  interface HTMLElementTagNameMap {
    "rp-room-schedule": RoomSchedule;
  }
}
