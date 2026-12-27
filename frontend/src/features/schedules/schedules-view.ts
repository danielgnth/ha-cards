import { mdiChartTimelineVariant, mdiDownloadOutline, mdiPlus } from "@mdi/js";
import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  type AreasHass,
  areasStyles,
  entityFriendlyName,
  errorCode,
  type HouseGateway,
  haTemperatureUnit,
} from "#shared/areas-kit";
import type {
  AreaInfo,
  House,
  ScheduleDay,
  ScheduleImport,
  ScheduleKind,
  ScheduleLayer,
  SchedulePart,
  ScheduleRow,
  ScheduleState,
} from "#shared/domain";
import { buttonReset } from "#shared/ui";
import type { BarOpenDetail, BarPartsChangeDetail, BarSelectDetail } from "./bar";
import { collectTargetPresets, resolveHeatingBarColor } from "./heating";
import { buildHistoryWindow, type DayTemperatureTrace, parseTemperatureHistory } from "./history";
import {
  addOverrideLayer,
  addScheduleRow,
  alignedRows,
  applyScheduleImport,
  copyScheduleRow,
  currentWeekday,
  DAY_MINUTES,
  ensureNormalLayer,
  formatDayGroup,
  isoDateForWeekday,
  moveScheduleLayer,
  partitionDaysForRows,
  partsToSpans,
  removeScheduleLayer,
  removeScheduleRow,
  scheduleTargetsForKind,
  setNormalStarter,
  targetDisplayName,
  todayIsoDate,
  toggleExceptArea,
  updateGroupParts,
  updateRowWeek,
  updateScheduleLayer,
  weekdayOfIsoDate,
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
import "./by-hand";
import "./day-rows";
import "./layer-card";
import "./layers-list";
import "./now-card";
import "./part-card";
import "./presets";
import "./row-group";

const GROUPING_KEY = "rp-areas-schedule-grouping";
type Grouping = "rooms" | "days";

function loadGrouping(): Grouping {
  try {
    return window.localStorage.getItem(GROUPING_KEY) === "days" ? "days" : "rooms";
  } catch {
    return "rooms";
  }
}

const HOURS = [0, 3, 6, 9, 12, 15, 18, 21, 24];

/**
 * Schedules page for Better Areas.
 * Left column: `<rp-schedule-layers-list>`.
 * Right column: 24h bars (per-row day groups in edit mode; resolved bars in overview),
 * part & layer editors or "Right now" card, and the "By hand and presets" accordion.
 */
@customElement("rp-areas-schedules")
export class AreasSchedulesView extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        display: block;
        min-width: 0;
        --sched-label-w: 104px;
      }
      .lays {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: 12px;
        align-items: start;
      }
      @media (min-width: 1000px) {
        .lays {
          grid-template-columns: 270px minmax(0, 1fr);
        }
      }
      .bar-head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px 14px;
        margin-bottom: 12px;
      }
      .head-right {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
      }
      .ax {
        position: relative;
        height: 16px;
        color: var(--ba-sub);
        font-size: 11px;
        margin-left: calc(var(--sched-label-w) + 10px);
        margin-bottom: 2px;
      }
      .ax span {
        position: absolute;
        top: 0;
      }
      .sch {
        position: relative;
        display: grid;
        gap: 6px;
      }
      .edit-rows > rp-schedule-row-group + rp-schedule-row-group {
        border-top: 1px solid var(--ba-line);
      }
      .now-line {
        position: absolute;
        top: 0;
        bottom: 0;
        width: 2px;
        background: var(--ba-fg);
        pointer-events: none;
        z-index: 4;
      }
      .row-chips {
        margin-top: 10px;
        align-items: center;
      }
      .row-chips-label {
        min-width: 96px;
        color: var(--ba-sub);
        font-size: 12px;
      }
      .trial-banner {
        margin-bottom: 10px;
        border-color: rgba(0, 154, 199, 0.5);
        background: rgba(0, 154, 199, 0.1);
      }
      .empty-box {
        padding: 12px 0 4px;
      }
      .empty-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px 12px;
        margin-top: 12px;
      }
      .import-report ul {
        margin: 6px 0 0;
        padding-left: 18px;
        color: var(--ba-fg);
        font-size: 13px;
      }
      .import-report li + li {
        margin-top: 4px;
      }
      @media (max-width: 520px) {
        :host {
          --sched-label-w: 76px;
        }
      }
    `,
  ];

  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) areas: readonly AreaInfo[] = [];
  /** Accepted for compatibility with `areas-page.ts`; schedules use `schedule-texts.ts`. */
  @property({ attribute: false }) texts?: unknown;
  @property({ attribute: false }) source?: AreasHass;
  @property({ attribute: false }) gateway?: HouseGateway;
  @property({ attribute: false }) scheduleState?: ScheduleState;
  @property({ attribute: false }) savedManualLayerIds?: readonly string[];
  @property({ type: Boolean }) hasUnsavedChanges = false;
  @property({ attribute: false }) initialKind?: ScheduleKind;

  @state() private kind: ScheduleKind = "heating";
  @state() private selectedLayerId: string | null = null;
  @state() private grouping: Grouping = loadGrouping();
  @state() private chosenDay?: number;
  @state() private selectedSpan?: SelectedSpan;
  @state() private trialLayerIds?: readonly string[];
  @state() private pendingManual: ReadonlyMap<string, boolean> = new Map();
  @state() private unsavedManualIds: ReadonlySet<string> = new Set();
  @state() private previewDays?: readonly ScheduleDay[];
  @state() private showHistory = false;
  @state() private historyLoading = false;
  @state() private historyByEntity: ReadonlyMap<string, readonly (DayTemperatureTrace | null)[]> =
    new Map();
  @state() private chauffageData?: ScheduleImport;
  @state() private confirmingImport = false;
  @state() private importReport?: ScheduleImport;

  private previewToken = 0;
  private historyToken = 0;
  private probedImport = false;
  private lastPreviewKey = "";
  private readonly pendingTimers = new Map<string, number>();

  private get language(): string {
    return this.source?.locale.language ?? "en";
  }

  private get schedTexts(): ScheduleTexts {
    return scheduleTextsFor(this.language);
  }

  private get haDay(): number {
    return weekdayOfIsoDate(this.scheduleState?.day) ?? currentWeekday();
  }

  private get activeDay(): number {
    return this.chosenDay ?? this.haDay;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    document.addEventListener("visibilitychange", this);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    document.removeEventListener("visibilitychange", this);
    for (const timer of this.pendingTimers.values()) window.clearTimeout(timer);
    this.pendingTimers.clear();
  }

  handleEvent(event: Event): void {
    if (event.type === "visibilitychange" && document.visibilityState === "visible") {
      this.requestUpdate();
    }
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    if (changed.has("initialKind") && this.initialKind) {
      if (this.availableKinds().includes(this.initialKind)) {
        this.kind = this.initialKind;
        this.selectedSpan = undefined;
      }
    }
    const kinds = this.availableKinds();
    if (kinds.length > 0 && !kinds.includes(this.kind)) {
      const first = kinds[0];
      if (first) this.kind = first;
      this.selectedSpan = undefined;
    }
    if (changed.has("scheduleState") && this.pendingManual.size > 0) {
      this.reconcilePendingManual();
    }
    if (changed.has("savedManualLayerIds") && this.unsavedManualIds.size > 0) {
      this.unsavedManualIds = new Set();
    }
    if (
      this.selectedLayerId !== null &&
      !this.layers().some((l) => l.id === this.selectedLayerId)
    ) {
      this.selectedLayerId = null;
      this.selectedSpan = undefined;
    }
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed);
    if (!this.probedImport && this.gateway?.importSchedules) {
      this.probedImport = true;
      void this.probeChauffage();
    }
    if (
      changed.has("house") ||
      changed.has("selectedLayerId") ||
      changed.has("chosenDay") ||
      changed.has("trialLayerIds") ||
      changed.has("scheduleState") ||
      changed.has("hasUnsavedChanges")
    ) {
      this.maybeFetchPreview();
    }
  }

  private async probeChauffage(): Promise<void> {
    if (!this.gateway?.importSchedules) return;
    try {
      this.chauffageData = await this.gateway.importSchedules();
    } catch (error) {
      const code = errorCode(error);
      if (code === "not_found" || code === "unknown_command") {
        this.chauffageData = undefined;
      }
    }
  }

  private layers(): readonly ScheduleLayer[] {
    return this.shaped.schedules;
  }

  /** With the days of the open schedule divided alike in all rows, if it is shown day by day. */
  private get shaped(): House {
    const house = ensureNormalLayer(this.house, this.schedTexts.sched_normal);
    const layer = house.schedules.find(({ id }) => id === this.selectedLayerId);
    const rows = layer?.rows[this.kind];
    if (this.grouping === "rooms" || !layer || !rows) return house;
    return updateScheduleLayer(house, layer.id, {
      rows: { ...layer.rows, [this.kind]: alignedRows(rows) },
    });
  }

  private availableKinds(): ScheduleKind[] {
    const out: ScheduleKind[] = [];
    if (this.house.plugins.includes("heating")) out.push("heating");
    if (this.house.plugins.includes("openings")) out.push("shutters");
    return out;
  }

  private effectiveTrialLayerIds(): readonly string[] {
    if (this.trialLayerIds !== undefined) return this.trialLayerIds;
    if (this.scheduleState) return this.scheduleState.layers;
    const normal = this.layers()[this.layers().length - 1];
    return normal ? [normal.id] : [];
  }

  private previewIsoDay(): string {
    const base = this.scheduleState?.day ?? todayIsoDate();
    return isoDateForWeekday(base, this.activeDay);
  }

  private needsPreview(): boolean {
    if (this.selectedLayerId !== null) return false;
    if (!this.gateway?.previewSchedules) return false;
    if (this.trialLayerIds !== undefined) return true;
    if (this.hasUnsavedChanges) return true;
    if (!this.scheduleState) return true;
    return this.previewIsoDay() !== this.scheduleState.day;
  }

  private maybeFetchPreview(): void {
    if (!this.needsPreview() || !this.gateway?.previewSchedules) {
      this.lastPreviewKey = "";
      this.previewToken++;
      if (this.previewDays !== undefined) this.previewDays = undefined;
      return;
    }
    const layerIds = this.trialLayerIds;
    const day = this.previewIsoDay();
    const key = `${day}|${layerIds?.join(",")}|${JSON.stringify(this.house)}`;
    if (key === this.lastPreviewKey) return;
    this.lastPreviewKey = key;
    const token = ++this.previewToken;
    void this.gateway
      .previewSchedules(this.house, day, layerIds)
      .then((days) => {
        if (token === this.previewToken) this.previewDays = days;
      })
      .catch(() => {
        if (token === this.previewToken) this.previewDays = undefined;
      });
  }

  private async loadTemperatureHistory(): Promise<void> {
    if (!this.gateway?.fetchTemperatureHistory) return;
    const entityIds = [
      ...new Set(
        Object.values(this.house.areas)
          .map((s) => s?.heating?.climate)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    if (entityIds.length === 0) return;
    const token = ++this.historyToken;
    this.historyLoading = true;
    const { startIso, endIso } = buildHistoryWindow(new Date(), 7);
    try {
      const raw = await this.gateway.fetchTemperatureHistory(entityIds, startIso, endIso);
      if (token === this.historyToken) {
        this.historyByEntity = parseTemperatureHistory(raw, new Date());
      }
    } catch {
      if (token === this.historyToken) this.historyByEntity = new Map();
    } finally {
      if (token === this.historyToken) this.historyLoading = false;
    }
  }

  protected override render(): TemplateResult {
    const texts = this.schedTexts;
    const kinds = this.availableKinds();
    if (kinds.length === 0) {
      return html`<div class="card"><p class="note">${texts.sched_no_plugins}</p></div>`;
    }
    const allLayers = this.layers();
    const activeLayer =
      this.selectedLayerId !== null
        ? allLayers.find((l) => l.id === this.selectedLayerId)
        : undefined;

    return html`
      <div class="lays">
        <rp-schedule-layers-list
          .layers=${allLayers}
          .selectedLayerId=${this.selectedLayerId}
          .liveLayerIds=${this.scheduleState?.layers ?? []}
          .savedManualLayerIds=${this.effectiveSavedManualIds()}
          .pendingManual=${this.pendingManual}
          .isTrialMode=${this.trialLayerIds !== undefined}
          .trialLayerIds=${this.effectiveTrialLayerIds()}
          .areas=${this.areas}
          .groups=${this.house.groups}
          .source=${this.source}
          .texts=${texts}
          .language=${this.language}
          .canImportChauffage=${Boolean(this.chauffageData)}
          @sched-layer-select=${this.onSelectLayer}
          @sched-layer-move=${this.onLayerMove}
          @sched-layer-activate=${this.onActivateLayer}
          @sched-layer-trial=${this.onToggleTrial}
          @sched-layer-add=${this.onAddOverride}
          @sched-layer-import=${this.onClickImport}
        ></rp-schedule-layers-list>

        <div class="col">
          ${this.confirmingImport ? this.renderImportConfirm() : nothing}
          ${this.importReport ? this.renderImportReport(this.importReport) : nothing}
          ${activeLayer?.condition ? this.renderLayerCard(allLayers, activeLayer) : nothing}
          ${this.renderBarsCard(allLayers, activeLayer, kinds)}
          ${
            activeLayer
              ? this.renderPartCard(activeLayer)
              : html`
                  <rp-schedule-now-card
                    .house=${this.priced}
                    .items=${this.scheduleState?.now ?? []}
                    .today=${this.previewDays ?? this.scheduleState?.today ?? []}
                    .kind=${this.kind}
                    .layers=${allLayers}
                    .areas=${this.areas}
                    .groups=${this.house.groups}
                    .source=${this.source}
                    .texts=${texts}
                    .language=${this.language}
                    .isTrial=${this.trialLayerIds !== undefined}
                    @schedule-hold=${this.onScheduleHold}
                    @schedule-pause=${this.onSchedulePause}
                    @schedule-resume=${this.onResume}
                  ></rp-schedule-now-card>
                `
          }
          ${this.kind === "heating" ? this.renderHeatingSettings(activeLayer) : nothing}
        </div>
      </div>
    `;
  }

  /** What presets mean belongs to a schedule. Changes by hand are the same for all. */
  private renderHeatingSettings(activeLayer: ScheduleLayer | undefined): TemplateResult {
    const texts = this.schedTexts;
    return activeLayer
      ? html`
                    <rp-schedule-presets
                      .house=${this.house}
                      .areas=${this.areas}
                      .known=${this.scheduleState?.presets ?? []}
                      .layer=${activeLayer.condition === null ? undefined : activeLayer}
                      .source=${this.source}
                      .texts=${texts}
                      @house-edit=${this.onRelayHouseEdit}
                      @override-presets=${this.onLayerPresets}
                      @preset-set=${this.onPresetSet}
                    ></rp-schedule-presets>
                  `
      : html`
                    <rp-schedule-by-hand
                      .house=${this.house}
                      .texts=${texts}
                      @house-edit=${this.onRelayHouseEdit}
                    ></rp-schedule-by-hand>
`;
  }

  private renderBarsCard(
    allLayers: readonly ScheduleLayer[],
    activeLayer: ScheduleLayer | undefined,
    kinds: readonly ScheduleKind[],
  ): TemplateResult {
    const texts = this.schedTexts;
    const rows = activeLayer ? this.orderedRows(activeLayer) : [];
    const isEmptyNormal =
      (activeLayer?.condition === null && rows.length === 0) ||
      (!activeLayer && allLayers.every((l) => (l.rows[this.kind]?.length ?? 0) === 0));

    return html`
      <div class="card">
        <div class="bar-head">
          <span class="seg" role="group">
            ${kinds.map(
              (k) => html`
                <button
                  aria-pressed=${this.kind === k}
                  data-kind=${k}
                  @click=${this.onSelectKind}
                >
                  ${texts[`sched_kind_${k}`]}
                </button>
              `,
            )}
          </span>
          <div class="head-right">
            ${activeLayer ? this.renderGrouping(rows) : this.renderOverviewDaySwitcher(allLayers)}
            ${this.renderHistoryToggle(isEmptyNormal)}
          </div>
        </div>
        ${this.renderTrialBanner()}
        ${
          isEmptyNormal
            ? this.renderEmptyStarter()
            : html`
                ${this.renderAxis()}
                ${
                  activeLayer
                    ? this.renderEditRows(allLayers, activeLayer, rows)
                    : this.renderOverviewBars(allLayers)
                }
                ${activeLayer ? this.renderRowChips(activeLayer, rows) : html`<p class="note">${texts.sched_origin_note}</p>`}
              `
        }
        ${this.kind === "shutters" ? html`<p class="note">${texts.sched_shutter_note}</p>` : nothing}
      </div>
    `;
  }

  private renderGrouping(rows: readonly ScheduleRow[]): TemplateResult | typeof nothing {
    if (rows.length === 0) return nothing;
    const texts = this.schedTexts;
    return html`
      <span class="seg" role="group" aria-label=${texts.group_rows}>
        ${(["rooms", "days"] as const).map(
          (grouping) => html`
            <button
              aria-pressed=${this.grouping === grouping}
              data-grouping=${grouping}
              @click=${this.onGroup}
            >
              ${texts[`group_${grouping}`]}
            </button>
          `,
        )}
      </span>
    `;
  }

  private renderOverviewDaySwitcher(
    allLayers: readonly ScheduleLayer[],
  ): TemplateResult | typeof nothing {
    const overviewRows = allLayers.flatMap((l) => (l.is_enabled ? (l.rows[this.kind] ?? []) : []));
    const dayGroups = partitionDaysForRows(overviewRows);
    if (dayGroups.length <= 1) return nothing;
    const activeGroup = dayGroups.find((g) => g.includes(this.activeDay)) ?? dayGroups[0] ?? [0];
    return html`
      <span class="seg" role="group">
        ${dayGroups.map(
          (days) => html`
            <button
              aria-pressed=${days === activeGroup}
              data-day=${days[0] ?? 0}
              @click=${this.onSelectDay}
            >
              ${formatDayGroup(days, this.schedTexts)}
            </button>
          `,
        )}
      </span>
    `;
  }

  private renderHistoryToggle(isEmptyNormal: boolean): TemplateResult | typeof nothing {
    if (this.kind !== "heating" || isEmptyNormal) return nothing;
    const texts = this.schedTexts;
    return html`
      <button
        class="chip"
        aria-pressed=${this.showHistory}
        data-act="toggle-history"
        @click=${this.onToggleHistory}
      >
        <rp-icon .path=${mdiChartTimelineVariant}></rp-icon>
        ${this.historyLoading ? texts.history_loading : texts.history_toggle}
      </button>
    `;
  }

  private renderTrialBanner(): TemplateResult | typeof nothing {
    if (this.selectedLayerId !== null || this.trialLayerIds === undefined) return nothing;
    const texts = this.schedTexts;
    return html`
      <div class="banner trial-banner">
        <span>${texts.sched_trial_banner}</span>
        <div class="banner-actions">
          <button class="btn-ghost" @click=${this.onResetTrial}>
            ${texts.sched_trial_reset}
          </button>
        </div>
      </div>
    `;
  }

  private renderEmptyStarter(): TemplateResult {
    const texts = this.schedTexts;
    const desc = this.kind === "heating" ? texts.sched_empty_heating : texts.sched_empty_shutters;
    const startLabel =
      this.kind === "heating" ? texts.sched_start_heating : texts.sched_start_shutters;

    return html`
      <div class="empty-box">
        <h3>${texts.sched_empty_title}</h3>
        <p class="note">${desc}</p>
        <div class="empty-actions">
          <button class="btn-primary" @click=${this.onStartNormal}>${startLabel}</button>
          ${
            this.chauffageData && this.kind === "heating"
              ? html`
                  <button class="btn-ghost" @click=${this.onClickImport}>
                    <rp-icon .path=${mdiDownloadOutline}></rp-icon>${texts.sched_import_btn}
                  </button>
                `
              : nothing
          }
        </div>
        <p class="note">${texts.sched_unsaved_note}</p>
      </div>
    `;
  }

  private renderAxis(): TemplateResult {
    return html`
      <div class="ax" aria-hidden="true">
        ${HOURS.map(
          (h) => html`
            <span style="left:${(h / 24) * 100}%;transform:translateX(-${(h / 24) * 100}%)">
              ${h}
            </span>
          `,
        )}
      </div>
    `;
  }

  private renderNowLine(): TemplateResult | typeof nothing {
    if (this.activeDay !== this.haDay) return nothing;
    const now = new Date();
    const fraction = (now.getHours() * 60 + now.getMinutes()) / DAY_MINUTES;
    return html`
      <i
        class="now-line"
        style="left:calc(var(--sched-label-w) + 10px + (100% - var(--sched-label-w) - 10px) * ${fraction.toFixed(5)})"
      ></i>
    `;
  }

  private renderOverviewBars(allLayers: readonly ScheduleLayer[]): TemplateResult {
    const texts = this.schedTexts;
    const sourceDays = this.previewDays ?? this.scheduleState?.today ?? [];
    const matching = sourceDays.filter((d) => d.kind === this.kind);
    const layerColors = new Map<string, string>(allLayers.map((l) => [l.id, l.color ?? "#8d8d8d"]));
    const unit = haTemperatureUnit(this.source);
    const { priced } = this;

    if (matching.length === 0) {
      return html`<p class="note">${texts.sched_nothing_differs}</p>`;
    }

    return html`
      <div class="sch">
        ${matching.map((day) => {
          const climateId = this.house.areas[day.area]?.heating?.climate;
          const trace =
            this.showHistory && climateId
              ? (this.historyByEntity.get(climateId)?.[this.activeDay] ?? null)
              : null;
          const colorForValue =
            this.kind === "heating"
              ? (val: string): string =>
                  resolveHeatingBarColor(priced, day.area, [], val, this.source, unit)
              : undefined;
          return html`
            <rp-schedule-bar
              .label=${targetDisplayName(day.area, this.areas, this.house.groups, texts)}
              .target=${day.area}
              .kind=${this.kind}
              .editable=${false}
              .segments=${day.segments}
              .layerColors=${layerColors}
              .colorForValue=${colorForValue}
              .historyTrace=${trace}
              .texts=${texts}
              .language=${this.language}
              @bar-open=${this.onBarOpen}
            ></rp-schedule-bar>
          `;
        })}
        ${this.renderNowLine()}
      </div>
    `;
  }

  private renderEditRows(
    allLayers: readonly ScheduleLayer[],
    activeLayer: ScheduleLayer,
    rows: readonly ScheduleRow[],
  ): TemplateResult {
    const texts = this.schedTexts;
    if (rows.length === 0) {
      return html`<p class="note">${texts.sched_nothing_differs}</p>`;
    }
    const allTargets = scheduleTargetsForKind(this.house, this.areas, this.kind);
    const { priced } = this;
    if (this.grouping === "days") {
      return html`
        <rp-schedule-day-rows
          .house=${priced}
          .areas=${this.areas}
          .allLayers=${allLayers}
          .activeLayer=${activeLayer}
          .rows=${rows}
          .kind=${this.kind}
          .selected=${this.selectedSpan}
          .history=${this.showHistory ? this.historyByEntity : undefined}
          .today=${this.haDay}
          .texts=${texts}
          .source=${this.source}
          .language=${this.language}
          @bar-select=${this.onBarSelect}
          @bar-drag-begin=${this.onBarDragBegin}
          @bar-parts-change=${this.onBarPartsChange}
          @bar-drag-end=${this.onBarDragEnd}
          @rows-edit=${this.onRowsEdit}
        ></rp-schedule-day-rows>
      `;
    }

    return html`
      <div class="edit-rows">
        ${rows.map((row) => {
          const isSelectedRow = this.selectedSpan?.target === row.target;
          const copyTargets = allTargets.filter((t) => t.id !== row.target);
          const climateId =
            row.target !== null ? this.house.areas[row.target]?.heating?.climate : undefined;
          const historyByWeekday =
            this.showHistory && climateId ? this.historyByEntity.get(climateId) : undefined;
          return html`
            <rp-schedule-row-group
              .house=${priced}
              .areas=${this.areas}
              .allLayers=${allLayers}
              .activeLayer=${activeLayer}
              .row=${row}
              .kind=${this.kind}
              .selectedGroupIndex=${isSelectedRow ? this.selectedSpan?.groupIndex : undefined}
              .selectedBegin=${isSelectedRow ? this.selectedSpan?.begin : undefined}
              .copyTargets=${copyTargets}
              .allowCopyToAll=${row.target !== null}
              .historyByWeekday=${historyByWeekday}
              .todayWeekday=${this.haDay}
              .texts=${texts}
              .source=${this.source}
              .language=${this.language}
              @bar-select=${this.onBarSelect}
              @bar-drag-begin=${this.onBarDragBegin}
              @bar-parts-change=${this.onBarPartsChange}
              @bar-drag-end=${this.onBarDragEnd}
              @row-week-edit=${this.onRowWeekEdit}
              @row-copy=${this.onRowCopy}
            ></rp-schedule-row-group>
          `;
        })}
      </div>
    `;
  }

  private renderRowChips(activeLayer: ScheduleLayer, rows: readonly ScheduleRow[]): TemplateResult {
    const texts = this.schedTexts;
    const allRow = rows.find((r) => r.target === null);
    const existingTargets = new Set(
      rows.map((r) => r.target).filter((t): t is string => t !== null),
    );
    const candidates = scheduleTargetsForKind(this.house, this.areas, this.kind).filter(
      (t) => !existingTargets.has(t.id),
    );
    const isOverride = activeLayer.condition !== null;

    return html`
      ${
        isOverride && allRow && candidates.length > 0
          ? html`
              <div class="chips row-chips">
                <span class="row-chips-label">${texts.sched_applies_to}</span>
                ${candidates.map((t) => {
                  const directExcluded = allRow.except_areas.includes(t.id);
                  const excludedByGroup = !t.isGroup
                    ? this.house.groups.find(
                        (g) => g.areas.includes(t.id) && allRow.except_areas.includes(g.id),
                      )
                    : undefined;
                  const included = !directExcluded && !excludedByGroup;
                  const viaText = excludedByGroup
                    ? formatScheduleText(texts.sched_except_via, { group: excludedByGroup.name })
                    : "";
                  return html`
                    <button
                      class="chip"
                      aria-pressed=${included}
                      ?disabled=${Boolean(excludedByGroup)}
                      title=${viaText}
                      data-except=${t.id}
                      @click=${this.onToggleExcept}
                    >
                      ${excludedByGroup ? `${t.name} (${viaText})` : t.name}
                    </button>
                  `;
                })}
              </div>
            `
          : nothing
      }
      <div class="chips row-chips">
        <span class="row-chips-label">
          ${allRow ? texts.sched_own_row_for : texts.sched_add_row_for}
        </span>
        ${
          !allRow
            ? html`
                <button class="chip" data-add-target="" @click=${this.onAddRow}>
                  <rp-icon .path=${mdiPlus}></rp-icon>${texts.all_areas}
                </button>
              `
            : nothing
        }
        ${candidates.map(
          (t) => html`
            <button class="chip" data-add-target=${t.id} @click=${this.onAddRow}>
              <rp-icon .path=${mdiPlus}></rp-icon>${t.name}
            </button>
          `,
        )}
      </div>
    `;
  }

  private renderPartCard(activeLayer: ScheduleLayer): TemplateResult {
    const texts = this.schedTexts;
    const rows = this.orderedRows(activeLayer);
    const selectedRow = this.selectedSpan
      ? rows.find((r) => r.target === this.selectedSpan?.target)
      : undefined;

    return html`
        <rp-schedule-part-card
          .house=${this.priced}
          .areas=${this.areas}
          .groups=${this.house.groups}
          .kind=${this.kind}
          .isNormal=${activeLayer.condition === null}
          .row=${selectedRow}
          .selection=${this.selectedSpan}
          .texts=${texts}
          .source=${this.source}
          .language=${this.language}
          @part-change=${this.onPartCardChange}
          @row-remove=${this.onRemoveRow}
        ></rp-schedule-part-card>
    `;
  }

  private renderLayerCard(
    allLayers: readonly ScheduleLayer[],
    activeLayer: ScheduleLayer,
  ): TemplateResult {
    const layerIndex = allLayers.findIndex((l) => l.id === activeLayer.id);
    const overrideCount = allLayers.filter((l) => l.condition !== null).length;
    return html`
        <rp-schedule-layer-card
          .house=${this.house}
          .layer=${activeLayer}
          .layerIndex=${layerIndex}
          .overrideCount=${overrideCount}
          .areas=${this.areas}
          .groups=${this.house.groups}
          .texts=${this.schedTexts}
          .source=${this.source}
          @sched-layer-patch=${this.onLayerPatch}
          @sched-text-begin=${this.onTextBegin}
          @sched-text-end=${this.onTextEnd}
          @sched-layer-move=${this.onLayerMove}
          @sched-layer-remove=${this.onLayerRemove}
        ></rp-schedule-layer-card>
    `;
  }

  private renderImportConfirm(): TemplateResult {
    const texts = this.schedTexts;
    return html`
      <div class="banner warn-box" role="alert">
        <span>${texts.sched_import_confirm}</span>
        <div class="banner-actions">
          <button class="btn-ghost" @click=${this.onCancelImport}>${texts.cancel}</button>
          <button class="btn-primary" @click=${this.onConfirmImport}>
            ${texts.sched_import_confirm_ok}
          </button>
        </div>
      </div>
    `;
  }

  private renderImportReport(report: ScheduleImport): TemplateResult {
    const texts = this.schedTexts;
    const areaNames = report.areas.map((id) =>
      targetDisplayName(id, this.areas, this.house.groups, texts),
    );
    const missingNames = report.missing.map((id) => entityFriendlyName(this.source, id));
    return html`
      <div class="card import-report">
        <h3>
          <rp-icon .path=${mdiDownloadOutline}></rp-icon>
          ${texts.sched_import_done}
          <span>
            <button class="lnk" @click=${this.onDismissImportReport}>${texts.sched_dismiss}</button>
          </span>
        </h3>
        <ul>
          <li>
            ${
              areaNames.length > 0
                ? formatScheduleText(texts.sched_import_areas, { list: areaNames.join(", ") })
                : texts.sched_import_no_areas
            }
          </li>
          ${
            missingNames.length > 0
              ? html`<li>${formatScheduleText(texts.sched_import_missing, { list: missingNames.join(", ") })}</li>`
              : nothing
          }
          ${report.has_rules ? html`<li>${texts.sched_import_rules}</li>` : nothing}
          <li><strong>${texts.sched_import_pause}</strong></li>
        </ul>
      </div>
    `;
  }

  private orderedRows(layer: ScheduleLayer): ScheduleRow[] {
    const rows = layer.rows[this.kind] ?? [];
    const allRow = rows.filter((r) => r.target === null);
    const rest = rows.filter((r) => r.target !== null);
    return [...allRow, ...rest];
  }

  private emitEdit(house: House): void {
    this.dispatchEvent(new CustomEvent<House>("house-edit", { detail: house }));
  }

  /** With the temperatures of what is shown: one schedule, or all that apply together. */
  private get priced(): House {
    const { selectedLayerId } = this;
    const isShown = selectedLayerId
      ? (id: string) => id === selectedLayerId
      : (id: string) => this.effectiveTrialLayerIds().includes(id);
    const layers = this.layers().filter(({ id }) => isShown(id));
    return pricedHouse(this.house, this.scheduleState?.presets ?? [], layers);
  }

  private onLayerPresets({ detail }: CustomEvent<ScheduleLayer>): void {
    const schedules = this.layers().map((layer) => (layer.id === detail.id ? detail : layer));
    this.emitEdit({ ...this.house, schedules });
  }

  /** Changes a number of Versatile Thermostat, which has no unsaved state. */
  private onPresetSet({ detail }: CustomEvent<PresetSet>): void {
    const { area, preset, temperature } = detail;
    void this.gateway?.setPresetTemperature?.(area, preset, temperature).catch(() => {
      // The number that is still there is shown again.
      this.requestUpdate();
    });
  }

  private onRelayHouseEdit({ detail }: CustomEvent<House>): void {
    this.emitEdit(detail);
  }

  private onSelectLayer({ detail }: CustomEvent<{ readonly layerId: string | null }>): void {
    this.selectedLayerId = detail.layerId;
    this.selectedSpan = undefined;
  }

  private effectiveSavedManualIds(): readonly string[] | undefined {
    if (this.savedManualLayerIds === undefined && this.unsavedManualIds.size === 0) {
      return undefined;
    }
    const base =
      this.savedManualLayerIds ??
      this.layers()
        .filter((l) => l.condition?.kind === "manual")
        .map((l) => l.id);
    if (this.unsavedManualIds.size === 0) return base;
    return base.filter((id) => !this.unsavedManualIds.has(id));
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

  private onActivateLayer({
    detail,
  }: CustomEvent<{ readonly layerId: string; readonly enabled: boolean }>): void {
    const { layerId, enabled } = detail;
    if (!this.gateway?.activateSchedule) return;
    this.clearPendingTimer(layerId);
    const next = new Map(this.pendingManual);
    next.set(layerId, enabled);
    this.pendingManual = next;
    // Optimistic at most for a moment; real state wins once it arrives or times out.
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

  private onToggleTrial({ detail }: CustomEvent<{ readonly layerId: string }>): void {
    const current = new Set(this.effectiveTrialLayerIds());
    if (current.has(detail.layerId)) current.delete(detail.layerId);
    else current.add(detail.layerId);
    const normal = this.layers()[this.layers().length - 1];
    if (normal) current.add(normal.id);
    this.selectedLayerId = null;
    this.selectedSpan = undefined;
    const live = new Set(this.scheduleState?.layers ?? (normal ? [normal.id] : []));
    const sameAsLive = current.size === live.size && [...current].every((id) => live.has(id));
    this.trialLayerIds = sameAsLive ? undefined : [...current];
  }

  private onResetTrial(): void {
    this.trialLayerIds = undefined;
  }

  private onAddOverride(): void {
    const { house, layer } = addOverrideLayer(this.house, this.schedTexts.sched_new_override);
    this.emitEdit(house);
    this.selectedLayerId = layer.id;
    this.selectedSpan = undefined;
  }

  private onSelectKind(event: Event): void {
    const next = (event.currentTarget as HTMLElement).dataset["kind"] as ScheduleKind | undefined;
    if (!next) return;
    this.kind = next;
    this.selectedSpan = undefined;
  }

  private onSelectDay(event: Event): void {
    const day = Number((event.currentTarget as HTMLElement).dataset["day"]);
    if (Number.isNaN(day)) return;
    const overviewRows = this.layers().flatMap((l) =>
      l.is_enabled ? (l.rows[this.kind] ?? []) : [],
    );
    const chosenGroup = partitionDaysForRows(overviewRows).find((g) => g.includes(day));
    this.chosenDay = chosenGroup?.includes(this.haDay) ? undefined : day;
    this.selectedSpan = undefined;
  }

  private onToggleHistory(): void {
    this.showHistory = !this.showHistory;
    if (this.showHistory && this.historyByEntity.size === 0) {
      void this.loadTemperatureHistory();
    }
  }

  private onStartNormal(): void {
    const presets = collectTargetPresets(this.house, null, this.source);
    const next = setNormalStarter(this.house, this.kind, presets);
    const normal = next.schedules[next.schedules.length - 1];
    this.emitEdit(next);
    if (normal) {
      this.selectedLayerId = normal.id;
      this.selectedSpan = { target: null, groupIndex: 0, begin: 0, end: DAY_MINUTES };
    }
  }

  private onBarSelect({ detail }: CustomEvent<BarSelectDetail>): void {
    this.selectedSpan = {
      target: detail.target,
      groupIndex: detail.groupIndex ?? 0,
      begin: detail.begin,
      end: detail.end,
    };
  }

  /** Opens the layer, row, and day group where a resolved segment comes from. */
  private onBarOpen({ detail }: CustomEvent<BarOpenDetail>): void {
    const { layer: id, row: target, begin, end } = detail;
    if (id === null) return;
    this.selectedLayerId = id;
    const rows = this.layers().find((layer) => layer.id === id)?.rows[this.kind] ?? [];
    const row = rows.find((entry) => entry.target === target);
    if (!row) {
      this.selectedSpan = undefined;
      return;
    }
    const groupIdx = Math.max(
      0,
      row.week.findIndex((g) => g.days.includes(this.activeDay)),
    );
    const parts = row.week[groupIdx]?.parts ?? [];
    const spans = partsToSpans(parts);
    const mid = (begin + end) / 2;
    const span =
      spans.find((s) => s.begin === begin && s.end === end) ??
      spans.find((s) => s.begin <= begin && s.end >= end) ??
      spans.find((s) => s.begin <= mid && mid < s.end);
    this.selectedSpan = span
      ? { target: row.target, groupIndex: groupIdx, begin: span.begin, end: span.end }
      : undefined;
  }

  private onBarDragBegin(): void {
    this.dispatchEvent(new CustomEvent("schedule-drag-begin"));
  }

  private onBarPartsChange({ detail }: CustomEvent<BarPartsChangeDetail>): void {
    const groupIndex = detail.groupIndex ?? 0;
    const updated = this.applyPartsToGroup(detail.target, groupIndex, detail.parts);
    if (!updated) return;
    this.selectedSpan = {
      target: detail.target,
      groupIndex,
      begin: detail.focusMinute,
      end: detail.focusMinute,
    };
    this.dispatchEvent(new CustomEvent<House>("schedule-drag-update", { detail: updated }));
  }

  private onBarDragEnd(): void {
    this.dispatchEvent(new CustomEvent("schedule-drag-end"));
  }

  private onTextBegin(): void {
    this.dispatchEvent(new CustomEvent("schedule-drag-begin"));
  }

  private onTextEnd(): void {
    this.dispatchEvent(new CustomEvent("schedule-drag-end"));
  }

  private onPartCardChange({
    detail,
  }: CustomEvent<{
    readonly target: string | null;
    readonly groupIndex: number;
    readonly parts: readonly SchedulePart[];
    readonly focusMinute: number;
  }>): void {
    const updated = this.applyPartsToGroup(detail.target, detail.groupIndex, detail.parts);
    if (!updated) return;
    this.selectedSpan = {
      target: detail.target,
      groupIndex: detail.groupIndex,
      begin: detail.focusMinute,
      end: detail.focusMinute,
    };
    this.emitEdit(updated);
  }

  private applyPartsToGroup(
    target: string | null,
    groupIndex: number,
    parts: readonly SchedulePart[],
  ): House | undefined {
    const layerId = this.selectedLayerId;
    if (!layerId) return undefined;
    const base = this.shaped;
    const layer = base.schedules.find((l) => l.id === layerId);
    const row = layer?.rows[this.kind]?.find((r) => r.target === target);
    if (!row) return undefined;
    const nextWeek = updateGroupParts(row.week, groupIndex, parts);
    return updateRowWeek(base, layerId, this.kind, target, nextWeek);
  }

  private onRowsEdit({ detail }: CustomEvent<readonly ScheduleRow[]>): void {
    const layer = this.layers().find(({ id }) => id === this.selectedLayerId);
    if (!layer) return;
    this.selectedSpan = undefined;
    const rows = { ...layer.rows, [this.kind]: detail };
    this.emitEdit(updateScheduleLayer(this.shaped, layer.id, { rows }));
  }

  private onGroup(event: Event): void {
    this.grouping = (event.currentTarget as HTMLElement).dataset["grouping"] as Grouping;
    this.selectedSpan = undefined;
    try {
      window.localStorage.setItem(GROUPING_KEY, this.grouping);
    } catch {
      // Then it is only remembered until the page is left.
    }
  }

  private onRowWeekEdit({ detail }: CustomEvent<RowWeekEditDetail>): void {
    if (!this.selectedLayerId) return;
    const base = this.shaped;
    if (this.selectedSpan?.target === detail.target) {
      if (detail.week.length === 0 || this.selectedSpan.groupIndex >= detail.week.length) {
        this.selectedSpan = undefined;
      }
    }
    this.emitEdit(updateRowWeek(base, this.selectedLayerId, this.kind, detail.target, detail.week));
  }

  private onRowCopy({ detail }: CustomEvent<RowCopyDetail>): void {
    if (!this.selectedLayerId) return;
    const base = ensureNormalLayer(this.house, this.schedTexts.sched_normal);
    const next = copyScheduleRow(
      base,
      this.selectedLayerId,
      this.kind,
      detail.sourceTarget,
      detail.destinationTargets,
    );
    if (next !== base) this.emitEdit(next);
  }

  private onToggleExcept(event: Event): void {
    const areaId = (event.currentTarget as HTMLElement).dataset["except"];
    if (!areaId || !this.selectedLayerId) return;
    this.emitEdit(toggleExceptArea(this.house, this.selectedLayerId, this.kind, areaId));
  }

  private onAddRow(event: Event): void {
    const raw = (event.currentTarget as HTMLElement).dataset["addTarget"] ?? "";
    const target = raw === "" ? null : raw;
    if (!this.selectedLayerId) return;
    const defaultValue = this.defaultValueForTarget(target);
    const next = addScheduleRow(this.house, this.selectedLayerId, this.kind, target, defaultValue);
    this.emitEdit(next);
    const layer = next.schedules.find((l) => l.id === this.selectedLayerId);
    const row = layer?.rows[this.kind]?.find((r) => r.target === target);
    const firstPart = row?.week[0]?.parts[0];
    this.selectedSpan = {
      target,
      groupIndex: 0,
      begin: firstPart?.begin.at ?? 0,
      end: firstPart?.end.at ?? DAY_MINUTES,
    };
  }

  private defaultValueForTarget(target: string | null): string {
    if (this.kind === "shutters") return "0";
    const presets = collectTargetPresets(this.house, target, this.source);
    return presets[0] ?? "comfort";
  }

  private onRemoveRow({ detail }: CustomEvent<{ readonly target: string | null }>): void {
    if (!this.selectedLayerId) return;
    const layer = this.layers().find((l) => l.id === this.selectedLayerId);
    const isOverride = layer?.condition !== null;
    this.selectedSpan = undefined;
    this.emitEdit(
      removeScheduleRow(this.house, this.selectedLayerId, this.kind, detail.target, isOverride),
    );
  }

  private onLayerPatch({
    detail,
  }: CustomEvent<{
    readonly layerId: string;
    readonly patch: Partial<ScheduleLayer>;
    readonly isTransaction?: boolean;
  }>): void {
    const next = updateScheduleLayer(this.house, detail.layerId, detail.patch);
    if (detail.isTransaction) {
      this.dispatchEvent(new CustomEvent<House>("schedule-drag-update", { detail: next }));
    } else {
      this.emitEdit(next);
    }
  }

  private onLayerMove({
    detail,
  }: CustomEvent<{ readonly fromIndex: number; readonly toIndex: number }>): void {
    const next = moveScheduleLayer(this.house, detail.fromIndex, detail.toIndex);
    if (next !== this.house) this.emitEdit(next);
  }

  private onLayerRemove({ detail }: CustomEvent<{ readonly layerId: string }>): void {
    this.selectedLayerId = null;
    this.selectedSpan = undefined;
    this.emitEdit(removeScheduleLayer(this.house, detail.layerId));
  }

  private onScheduleHold({ detail }: CustomEvent<ScheduleNowHoldDetail>): void {
    if (this.trialLayerIds !== undefined) return;
    void this.gateway?.holdThermostat?.(detail.entityId, detail.hold).catch(() => undefined);
  }

  private onSchedulePause({ detail }: CustomEvent<ScheduleNowPauseDetail>): void {
    if (this.trialLayerIds !== undefined) return;
    void this.gateway?.pauseThermostat?.(detail.entityId, detail.is_paused).catch(() => undefined);
  }

  private onResume({ detail }: CustomEvent<ScheduleNowResumeDetail>): void {
    if (this.trialLayerIds !== undefined) return;
    if (detail.entityId && this.gateway?.releaseThermostat) {
      void this.gateway.releaseThermostat(detail.entityId).catch(() => undefined);
      return;
    }
    this.dispatchEvent(
      new CustomEvent("schedule-resume", { detail: { kind: detail.kind, area: detail.area } }),
    );
  }

  private onClickImport(): void {
    if (!this.chauffageData) return;
    const hasExisting = this.layers().some(
      (l) => l.condition !== null || Object.values(l.rows).some((r) => (r?.length ?? 0) > 0),
    );
    if (hasExisting) {
      this.confirmingImport = true;
      return;
    }
    void this.takeOverChauffage();
  }

  private onCancelImport(): void {
    this.confirmingImport = false;
  }

  private onConfirmImport(): void {
    this.confirmingImport = false;
    void this.takeOverChauffage();
  }

  /** Asks again, as areas may have got a thermostat since the page was opened. */
  private async takeOverChauffage(): Promise<void> {
    const data = await this.gateway?.importSchedules?.(this.house).catch(() => undefined);
    const newest = data ?? this.chauffageData;
    if (newest) this.applyChauffageImport(newest);
  }

  private applyChauffageImport(data: ScheduleImport): void {
    this.importReport = data;
    this.selectedLayerId = null;
    this.selectedSpan = undefined;
    this.emitEdit(applyScheduleImport(this.house, data));
  }

  private onDismissImportReport(): void {
    this.importReport = undefined;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-areas-schedules": AreasSchedulesView;
  }
}
