import {
  mdiCalendarClockOutline,
  mdiChartTimelineVariant,
  mdiChevronDown,
  mdiChevronRight,
  mdiPencilOutline,
} from "@mdi/js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { formatDegrees, heatingValueColor } from "#features/thermostat";
import {
  type AreasHass,
  areasStyles,
  errorCode,
  type HouseGateway,
  haTemperatureUnit,
} from "#shared/areas-kit";
import type {
  AreaInfo,
  House,
  ScheduleDay,
  ScheduleDays,
  ScheduleKind,
  ScheduleLayer,
  SchedulePart,
  ScheduleRow,
  ScheduleSegment,
  ScheduleState,
} from "#shared/domain";
import { buttonReset } from "#shared/ui";
import type { BarOpenDetail, BarPartsChangeDetail, BarSelectDetail } from "./bar";
import { collectTargetPresets, resolveHeatingBarColor, schedulePresetLabel } from "./heating";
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
import { layerPresetChangesForArea, pricedHouse } from "./pricing";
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
 * All schedules of a single room, one below the other: what applies now, what presets mean,
 * what applies today from all schedules together, active overrides open right below, then the
 * usual week, and inactive overrides quietly underneath.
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
        gap: 4px 10px;
      }
      .head h3 {
        margin: 0;
        color: var(--ba-fg);
      }
      .head .chip,
      .head .lnk {
        margin-left: auto;
      }
      .head-right {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        margin-left: auto;
      }
      .head-right .lnk {
        margin-left: 0;
      }
      rp-room-presets {
        margin: 10px 0 18px;
      }
      rp-schedule-row-group {
        margin: -10px 0;
      }
      .today-block {
        padding: 4px 0 12px;
      }
      .legend {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 14px;
        margin: 8px 0 0 calc(var(--sched-label-w) + 10px);
        color: var(--ba-sub);
        font-size: 12px;
      }
      .legend-item {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      .legend-swatch {
        width: 12px;
        height: 4px;
        border-radius: 2px;
        flex: none;
      }
      section {
        padding: 12px 0 14px;
        border-top: 1px solid var(--ba-line);
      }
      section:first-of-type {
        margin-top: 6px;
      }
      section:last-of-type {
        padding-bottom: 0;
      }
      section.active-override {
        border-left: 3px solid var(--layer-color, var(--ba-ok));
        padding-left: 10px;
      }
      section.quiet {
        padding: 8px 0 10px;
      }
      section.quiet .layer,
      section.quiet .dot {
        opacity: 0.72;
      }
      .toggle {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        min-height: 28px;
        color: var(--ba-fg);
        text-align: left;
        --rp-icon-size: 18px;
      }
      .toggle rp-icon {
        color: var(--ba-sub);
      }
      .dot {
        display: inline-block;
        width: 9px;
        height: 9px;
        border-radius: 50%;
        flex: none;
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
      .badge.warn {
        background: rgba(230, 154, 46, 0.16);
        color: var(--ba-warn);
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
      .preset-changes {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        margin-top: 8px;
        font-size: 12px;
        color: var(--ba-sub);
      }
      section.quiet .preset-changes {
        margin-top: 4px;
        opacity: 0.8;
      }
      .preset-pill {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 2px 8px;
        border-radius: 10px;
        background: var(--ba-soft);
        color: var(--ba-fg);
        font-variant-numeric: tabular-nums;
      }
      .preset-pill i {
        width: 7px;
        height: 7px;
        border-radius: 2px;
        flex: none;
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
  @property({ attribute: false }) savedManualLayerIds?: readonly string[] | undefined;

  @state() private selected?: Selected | undefined;
  @state() private hasHistory = false;
  @state() private history?: readonly (DayTemperatureTrace | null)[] | undefined;
  @state() private expandedLayers: ReadonlySet<string> = new Set();
  @state() private pendingManual: ReadonlyMap<string, boolean> = new Map();
  @state() private unsavedManualIds: ReadonlySet<string> = new Set();

  private readonly pendingTimers = new Map<string, number>();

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

  private get allLayers(): readonly ScheduleLayer[] {
    return ensureNormalLayer(this.house, this.texts.sched_normal).schedules;
  }

  /** Active overrides first (open), then the usual week, then inactive overrides (quieter). */
  private get orderedLayers(): readonly ScheduleLayer[] {
    const all = this.allLayers;
    const live = new Set(this.scheduleState?.layers ?? []);
    const activeOverrides = all.filter((l) => l.condition !== null && live.has(l.id));
    const normal = all.filter((l) => l.condition === null);
    const inactiveOverrides = all.filter((l) => l.condition !== null && !live.has(l.id));
    return [...activeOverrides, ...normal, ...inactiveOverrides];
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    for (const timer of this.pendingTimers.values()) window.clearTimeout(timer);
    this.pendingTimers.clear();
  }

  protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
    if (changed.has("scheduleState") && this.pendingManual.size > 0) {
      this.reconcilePendingManual();
    }
    if (changed.has("savedManualLayerIds") && this.unsavedManualIds.size > 0) {
      this.unsavedManualIds = new Set();
    }
    if (!changed.has("areaId")) return;
    this.selected = undefined;
    this.history = undefined;
    this.expandedLayers = new Set();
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
                  .activeLayerIds=${this.scheduleState?.layers ?? []}
                  .source=${this.source}
                  .texts=${texts}
                  .language=${this.language}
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
        ${this.renderToday()}
        ${this.orderedLayers.map((layer) => this.renderLayer(layer))}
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
        .layers=${this.allLayers}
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

  private renderToday(): TemplateResult | typeof nothing {
    const todayDay = this.scheduleState?.today.find(
      (entry): entry is ScheduleDay => entry.area === this.areaId && entry.kind === this.kind,
    );
    if (!todayDay || todayDay.segments.length === 0) return nothing;
    const { texts } = this;
    const all = this.allLayers;
    const live = new Set(this.scheduleState?.layers ?? []);
    const activeLayers = all.filter((l) => live.has(l.id));
    const pricedNow = pricedHouse(this.house, this.scheduleState?.presets ?? [], activeLayers);
    const layerColors = new Map(all.map((l) => [l.id, l.color ?? "#8d8d8d"]));
    const now = new Date();
    const nowMinute = now.getHours() * 60 + now.getMinutes();
    const involvedIds = new Set(
      todayDay.segments.map((seg) => seg.layer).filter((id): id is string => id !== null),
    );
    const involvedLayers = all.filter((l) => involvedIds.has(l.id));

    return html`
      <div class="today-block" data-today>
        ${this.renderAxis()}
        <rp-schedule-bar
          .label=${texts.room_today}
          .target=${this.areaId}
          .kind=${this.kind}
          .segments=${todayDay.segments}
          .layerColors=${layerColors}
          .colorForValue=${this.colorsOf(pricedNow)}
          .historyTrace=${this.traceOf([this.today])}
          .nowMinute=${nowMinute}
          .texts=${texts}
          .language=${this.language}
          @bar-open=${this.openFromToday}
        ></rp-schedule-bar>
        ${
          involvedLayers.length > 1
            ? html`
                <div class="legend">
                  ${involvedLayers.map(
                    (layer) => html`
                      <span class="legend-item">
                        <i class="legend-swatch" style="background:${layer.color ?? "#8d8d8d"}"></i>
                        ${layer.name || texts.sched_normal}
                      </span>
                    `,
                  )}
                </div>
              `
            : nothing
        }
      </div>
    `;
  }

  private presetChangesOf(layer: ScheduleLayer): Readonly<Partial<Record<string, number>>> {
    if (this.kind !== "heating" || layer.condition === null) return {};
    return layerPresetChangesForArea(this.house, layer, this.areaId);
  }

  private isLayerOpen(layer: ScheduleLayer, isQuiet: boolean): boolean {
    return !isQuiet || this.expandedLayers.has(layer.id) || this.selected?.layer === layer.id;
  }

  private renderLayer(layer: ScheduleLayer): TemplateResult {
    const row = rowFor(layer.rows[this.kind] ?? [], this.areaId, this.house.groups);
    const isLive = this.scheduleState?.layers.includes(layer.id) ?? false;
    const isOverride = layer.condition !== null;
    const isQuiet = isOverride && !isLive;
    const presetChanges = this.presetChangesOf(layer);
    const sectionClass = isOverride ? (isLive ? "active-override" : "quiet") : "";
    const accent = isOverride && isLive ? `--layer-color:${layer.color ?? "#7fc49a"}` : "";
    return html`
      <section class=${sectionClass} style=${accent} data-layer=${layer.id}>
        ${
          this.isLayerOpen(layer, isQuiet)
            ? this.renderOpenLayer(layer, row, isLive, isQuiet, presetChanges)
            : this.renderClosedLayer(layer, row, isLive, presetChanges)
        }
        ${Object.keys(presetChanges).length > 0 ? this.renderPresetChanges(presetChanges) : nothing}
      </section>
    `;
  }

  private renderClosedLayer(
    layer: ScheduleLayer,
    row: ScheduleRow | undefined,
    isLive: boolean,
    presetChanges: Readonly<Partial<Record<string, number>>>,
  ): TemplateResult {
    const hasPresetChanges = Object.keys(presetChanges).length > 0;
    const manual = this.renderManualSwitch(layer, isLive);
    return html`
      <div class="head">
        ${this.renderTitle(layer, true, false)}
        <span class="origin">${this.originText(layer, row, hasPresetChanges)}</span>
        ${manual === nothing ? nothing : html`<span class="head-right">${manual}</span>`}
      </div>
    `;
  }

  private renderOpenLayer(
    layer: ScheduleLayer,
    row: ScheduleRow | undefined,
    isLive: boolean,
    isQuiet: boolean,
    presetChanges: Readonly<Partial<Record<string, number>>>,
  ): TemplateResult {
    const hasPresetChanges = Object.keys(presetChanges).length > 0;
    const now = new Date();
    const minute = isLive ? now.getHours() * 60 + now.getMinutes() : undefined;
    const priced = pricedHouse(this.house, this.scheduleState?.presets ?? [], [layer]);
    if (row?.target === this.areaId) {
      return this.renderOwnWeek(layer, row, priced, minute, isQuiet, isLive);
    }
    return html`
      <div class="head">
        ${this.renderTitle(layer, isQuiet, true)}
        ${this.renderOwnButton(layer, row, hasPresetChanges, isLive)}
      </div>
      ${row ? this.renderSharedWeek(row, priced, minute) : nothing}
    `;
  }

  private renderTitle(
    layer: ScheduleLayer,
    isCollapsible: boolean,
    isOpen: boolean,
  ): TemplateResult {
    const { texts } = this;
    const isLive = this.scheduleState?.layers.includes(layer.id) ?? false;
    const dotColor = layer.condition === null ? "#8d8d8d" : (layer.color ?? "#7fc49a");
    const namePart = html`
      <i class="dot" style="background:${dotColor}"></i>
      <span class="layer">${layer.name}</span>
    `;
    return html`
      ${
        isCollapsible
          ? html`
              <button
                class="toggle"
                aria-expanded=${isOpen}
                data-layer=${layer.id}
                @click=${this.toggleLayer}
              >
                <rp-icon .path=${isOpen ? mdiChevronDown : mdiChevronRight}></rp-icon>
                ${namePart}
              </button>
            `
          : namePart
      }
      ${isLive && layer.condition !== null ? html`<span class="badge">${texts.room_applies}</span>` : nothing}
      ${layer.is_enabled ? nothing : html`<span class="badge off">${texts.sched_disabled}</span>`}
    `;
  }

  private renderManualSwitch(
    layer: ScheduleLayer,
    isLive: boolean,
  ): TemplateResult | typeof nothing {
    if (layer.condition?.kind !== "manual" || !layer.is_enabled) return nothing;
    const { texts } = this;
    const isSaved =
      !this.unsavedManualIds.has(layer.id) &&
      (this.savedManualLayerIds === undefined || this.savedManualLayerIds.includes(layer.id));
    if (!isSaved) {
      return html`<span class="badge warn">${texts.sched_save_first}</span>`;
    }
    const isChecked = this.pendingManual.get(layer.id) ?? isLive;
    return html`
      <button
        class="sw"
        role="switch"
        aria-label=${layer.name}
        aria-checked=${isChecked}
        data-manual-layer=${layer.id}
        data-next-enabled=${String(!isChecked)}
        @click=${this.toggleManual}
      ></button>
    `;
  }

  private originText(
    layer: ScheduleLayer,
    row: ScheduleRow | undefined,
    hasPresetChanges: boolean,
  ): string {
    const { texts } = this;
    const group = this.house.groups.find(({ id }) => id === row?.target);
    if (group) return formatScheduleText(texts.room_as_group, { group: group.name });
    if (row) return texts.room_as_all;
    if (layer.condition === null) return texts.room_no_times;
    if (hasPresetChanges) return texts.room_changes_presets;
    return texts.room_changes_nothing;
  }

  private renderOwnButton(
    layer: ScheduleLayer,
    row: ScheduleRow | undefined,
    hasPresetChanges: boolean,
    isLive: boolean,
  ): TemplateResult {
    const { texts } = this;
    const isLeftOut = layer.rows[this.kind]?.some(
      ({ target, except_areas }) => target === null && except_areas.includes(this.areaId),
    );
    return html`
      <span class="origin">${this.originText(layer, row, hasPresetChanges)}</span>
      <span class="head-right">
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
        ${this.renderManualSwitch(layer, isLive)}
      </span>
    `;
  }

  private renderPresetChanges(changes: Readonly<Partial<Record<string, number>>>): TemplateResult {
    const { texts } = this;
    const unit = haTemperatureUnit(this.source);
    const entries = Object.entries(changes).filter(
      (pair): pair is [string, number] => pair[1] !== undefined,
    );
    return html`
      <div class="preset-changes">
        <span>${texts.room_override_presets}</span>
        ${entries.map(
          ([preset, temp]) => html`
            <span class="preset-pill">
              <i style="background:${heatingValueColor(preset, temp, unit)}"></i>
              ${schedulePresetLabel(preset, texts)} ${formatDegrees(temp, this.language)}
            </span>
          `,
        )}
      </div>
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
    isCollapsible: boolean,
    isLive: boolean,
  ): TemplateResult {
    const { texts, kind, areaId } = this;
    const selected = this.selected?.layer === layer.id ? this.selected : undefined;
    const others = scheduleTargetsForKind(this.house, this.areas, kind).filter(
      ({ id }) => id !== areaId,
    );
    const manual = this.renderManualSwitch(layer, isLive);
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
        <div class="head" slot="title">
          ${this.renderTitle(layer, isCollapsible, true)}
          ${manual === nothing ? nothing : html`<span class="head-right">${manual}</span>`}
        </div>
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

  private toggleLayer(event: Event): void {
    const id = layerOf(event);
    if (!id) return;
    const next = new Set(this.expandedLayers);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.expandedLayers = next;
  }

  private openFromToday({ detail }: CustomEvent<BarOpenDetail>): void {
    if (!detail.layer) return;
    if (!this.expandedLayers.has(detail.layer)) {
      this.expandedLayers = new Set([...this.expandedLayers, detail.layer]);
    }
    const target = this.renderRoot.querySelector(`section[data-layer="${detail.layer}"]`);
    target?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  private reconcilePendingManual(): void {
    const live = new Set(this.scheduleState?.layers ?? []);
    const next = new Map(this.pendingManual);
    let changed = false;
    for (const [id, wanted] of next) {
      if (live.has(id) === wanted) {
        next.delete(id);
        this.clearPendingTimer(id);
        changed = true;
      }
    }
    if (changed) this.pendingManual = next;
  }

  private clearPendingTimer(layerId: string): void {
    const timer = this.pendingTimers.get(layerId);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      this.pendingTimers.delete(layerId);
    }
  }

  private clearPendingManual(layerId: string): void {
    this.clearPendingTimer(layerId);
    if (!this.pendingManual.has(layerId)) return;
    const next = new Map(this.pendingManual);
    next.delete(layerId);
    this.pendingManual = next;
  }

  private toggleManual(event: Event): void {
    event.stopPropagation();
    const el = event.currentTarget as HTMLElement;
    const layerId = el.dataset["manualLayer"];
    const enabled = el.dataset["nextEnabled"] === "true";
    if (!layerId || !this.gateway?.activateSchedule) return;
    this.clearPendingTimer(layerId);
    const next = new Map(this.pendingManual);
    next.set(layerId, enabled);
    this.pendingManual = next;
    this.pendingTimers.set(
      layerId,
      window.setTimeout(() => this.clearPendingManual(layerId), 2_500),
    );
    void this.gateway.activateSchedule(layerId, enabled).catch((error) => {
      this.clearPendingManual(layerId);
      if (errorCode(error) === "not_found") {
        this.unsavedManualIds = new Set([...this.unsavedManualIds, layerId]);
      }
    });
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
    if (layer && !this.expandedLayers.has(layer)) {
      this.expandedLayers = new Set([...this.expandedLayers, layer]);
    }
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
