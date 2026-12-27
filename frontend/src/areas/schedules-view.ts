import { mdiClockOutline, mdiDownloadOutline, mdiPlus } from "@mdi/js";
import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type {
  AreaInfo,
  House,
  ScheduleDay,
  ScheduleDays,
  ScheduleImport,
  ScheduleKind,
  ScheduleLayer,
  SchedulePart,
  ScheduleRow,
  ScheduleState,
} from "#domain";
import { buttonReset } from "#ui";
import { errorCode, type HouseGateway } from "./gateway";
import { type AreasHass, entityFriendlyName } from "./hass";
import type { BarOpenDetail, BarPartsChangeDetail, BarSelectDetail } from "./schedule-bar";
import {
  addOverrideLayer,
  addScheduleRow,
  collectTargetPresets,
  currentWeekday,
  DAY_MINUTES,
  ensureNormalLayer,
  formatCondition,
  formatDayGroup,
  isoDateForWeekday,
  joinEqualDays,
  moveScheduleLayer,
  paintBelowLayers,
  partitionDaysForRows,
  partsForDay,
  partsToSpans,
  removeScheduleLayer,
  removeScheduleRow,
  scheduleTargetsForKind,
  setNormalStarter,
  setPartsForDays,
  targetDisplayName,
  todayIsoDate,
  toggleExceptArea,
  updateRowWeek,
  updateScheduleLayer,
  weekdayOfIsoDate,
} from "./schedule-logic";
import type { SelectedSpan } from "./schedule-part-card";
import { areasStyles } from "./styles";
import { type AreasTexts, formatText } from "./texts";
import "./schedule-bar";
import "./schedule-layer-card";
import "./schedule-now-card";
import "./schedule-part-card";

const HOURS = [0, 3, 6, 9, 12, 15, 18, 21, 24];

/**
 * Full Schedules page for Better Areas.
 * Left column: "What happens" + override layers + "Normal".
 * Right column: 24h bars, "Right now, and why" or part & layer editors, and "While not in use".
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
      .sched-two {
        display: grid;
        gap: 12px;
        align-items: start;
      }
      @media (min-width: 900px) {
        .sched-two {
          grid-template-columns: 1fr 1fr;
        }
      }
      .lay {
        cursor: pointer;
        min-height: 52px;
        margin: 0 -8px;
        padding: 4px 8px;
        width: auto;
        border-radius: 10px;
        border-top: 0;
      }
      .lay.cur {
        background: rgba(3, 155, 229, 0.13);
      }
      .lay.off-layer {
        opacity: 0.6;
      }
      .lay.drop-target {
        outline: 2px solid var(--ba-pri);
        outline-offset: -2px;
      }
      .lay-main {
        display: flex;
        align-items: center;
        gap: 10px;
        flex: 1;
        min-width: 0;
      }
      .lay-main > .grow {
        flex: 1;
        min-width: 0;
      }
      .lay-title {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .active-pill {
        display: inline-block;
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: var(--ba-ok);
        flex: none;
      }
      .disabled-tag {
        font-size: 11px;
        color: var(--ba-sub);
        font-weight: 400;
      }
      .dot {
        width: 10px;
        height: 10px;
        border-radius: 50%;
        flex: none;
      }
      .bar-head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px 14px;
        margin-bottom: 12px;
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
      .left-actions {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 2px;
        margin-top: 4px;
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
  @property({ attribute: false }) texts!: AreasTexts;
  @property({ attribute: false }) source?: AreasHass;
  @property({ attribute: false }) gateway?: HouseGateway;
  @property({ attribute: false }) scheduleState?: ScheduleState;
  @property({ type: Boolean }) hasUnsavedChanges = false;
  @property({ attribute: false }) initialKind?: ScheduleKind;

  @state() private kind: ScheduleKind = "heating";
  @state() private selectedLayerId: string | null = null;
  @state() private chosenDay?: number;
  @state() private selectedSpan?: SelectedSpan;
  @state() private trialLayerIds?: readonly string[];
  @state() private previewDays?: readonly ScheduleDay[];
  @state() private dragLayerIndex?: number;
  @state() private dropLayerIndex?: number;
  @state() private chauffageData?: ScheduleImport;
  @state() private confirmingImport = false;
  @state() private importReport?: ScheduleImport;

  private previewToken = 0;
  private probedImport = false;
  private lastPreviewKey = "";
  private dragTarget?: string | null;
  private dragMoved = false;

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

  private get language(): string {
    return this.source?.locale.language ?? "en";
  }

  private layers(): readonly ScheduleLayer[] {
    return ensureNormalLayer(this.house, this.texts.sched_normal).schedules;
  }

  private availableKinds(): ScheduleKind[] {
    const out: ScheduleKind[] = [];
    if (this.house.plugins.includes("heating")) out.push("heating");
    if (this.house.plugins.includes("openings")) out.push("shutters");
    if (this.house.plugins.includes("in_use")) out.push("in_use");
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

  protected override render(): TemplateResult {
    const { texts } = this;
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
        ${this.renderLayersColumn(allLayers)}
        <div class="col">
          ${this.confirmingImport ? this.renderImportConfirm() : nothing}
          ${this.importReport ? this.renderImportReport(this.importReport) : nothing}
          ${this.renderBarsCard(allLayers, activeLayer, kinds)}
          ${
            activeLayer
              ? this.renderLayerEditors(allLayers, activeLayer)
              : html`
                  <rp-schedule-now-card
                    .items=${this.scheduleState?.now ?? []}
                    .kind=${this.kind}
                    .layers=${allLayers}
                    .areas=${this.areas}
                    .groups=${this.house.groups}
                    .texts=${texts}
                    .language=${this.language}
                    .isTrial=${this.trialLayerIds !== undefined}
                    @schedule-resume=${this.onResume}
                  ></rp-schedule-now-card>
                `
          }
          ${
            this.kind === "in_use"
              ? html`
                  <rp-schedule-in-use-card
                    .house=${this.house}
                    .areas=${this.areas}
                    .groups=${this.house.groups}
                    .texts=${texts}
                    .source=${this.source}
                    @house-edit=${this.onRelayHouseEdit}
                  ></rp-schedule-in-use-card>
                `
              : nothing
          }
        </div>
      </div>
    `;
  }

  private renderLayersColumn(allLayers: readonly ScheduleLayer[]): TemplateResult {
    const { texts } = this;
    const liveSet = new Set(this.scheduleState?.layers ?? []);
    const trialSet = new Set(this.effectiveTrialLayerIds());
    const overrides = allLayers.filter((l) => l.condition !== null);
    const normal = allLayers.find((l) => l.condition === null);
    const hasAnyRows = allLayers.some((l) =>
      Object.values(l.rows).some((list) => (list?.length ?? 0) > 0),
    );

    return html`
      <div class="card">
        <div
          class="row lay ${this.selectedLayerId === null ? "cur" : ""}"
          role="button"
          tabindex="0"
          data-layer=""
          @click=${this.onSelectLayer}
          @keydown=${this.onLayerRowKeyDown}
        >
          <div class="lay-main">
            <rp-icon class="row-icon" .path=${mdiClockOutline}></rp-icon>
            <div class="grow">
              <strong>${texts.sched_what_happens}</strong>
              <small>${texts.sched_all_together}</small>
            </div>
          </div>
        </div>

        ${overrides.map((layer, idx) =>
          this.renderOverrideRow(layer, idx, liveSet.has(layer.id), trialSet.has(layer.id)),
        )}

        ${
          normal
            ? html`
                <div
                  class="row lay ${this.selectedLayerId === normal.id ? "cur" : ""}"
                  role="button"
                  tabindex="0"
                  data-layer=${normal.id}
                  @click=${this.onSelectLayer}
                  @keydown=${this.onLayerRowKeyDown}
                >
                  <div class="lay-main">
                    <i class="dot" style="background:#8d8d8d"></i>
                    <div class="grow">
                      <strong>${normal.name || texts.sched_normal}</strong>
                      <small>${texts.sched_normal_when}</small>
                    </div>
                  </div>
                </div>
              `
            : nothing
        }

        <div class="left-actions">
          <button class="lnk" @click=${this.onAddOverride}>
            <rp-icon .path=${mdiPlus}></rp-icon>${texts.sched_add_override}
          </button>
          ${
            this.chauffageData && hasAnyRows
              ? html`
                  <button class="lnk" @click=${this.onClickImport}>
                    <rp-icon .path=${mdiDownloadOutline}></rp-icon>${texts.sched_import_btn}
                  </button>
                `
              : nothing
          }
        </div>
        <p class="note">${texts.sched_layers_note}</p>
      </div>
    `;
  }

  private renderOverrideRow(
    layer: ScheduleLayer,
    idx: number,
    isLiveActive: boolean,
    isTrialChecked: boolean,
  ): TemplateResult {
    const { texts } = this;
    const when = formatCondition(
      layer.condition,
      this.areas,
      this.house.groups,
      this.source,
      texts,
      this.language,
    );
    const isSelected = this.selectedLayerId === layer.id;
    const isDropTarget = this.dropLayerIndex === idx && this.dragLayerIndex !== idx;
    return html`
      <div
        class="row lay ${isSelected ? "cur" : ""} ${layer.is_enabled ? "" : "off-layer"} ${isDropTarget ? "drop-target" : ""}"
        role="button"
        tabindex="0"
        draggable="true"
        data-layer=${layer.id}
        data-idx=${idx}
        @click=${this.onSelectLayer}
        @keydown=${this.onLayerRowKeyDown}
        @dragstart=${this.onLayerDragStart}
        @dragover=${this.onLayerDragOver}
        @drop=${this.onLayerDrop}
        @dragend=${this.onLayerDragEnd}
      >
        <div class="lay-main">
          <i class="dot" style="background:${layer.color ?? "#7fc49a"}"></i>
          <div class="grow">
            <div class="lay-title">
              <strong>${layer.name}</strong>
              ${
                isLiveActive
                  ? html`<i class="active-pill" title=${texts.sched_active_now}></i>`
                  : nothing
              }
              ${
                !layer.is_enabled
                  ? html`<span class="disabled-tag">${texts.sched_disabled}</span>`
                  : nothing
              }
            </div>
            <small>${when}</small>
          </div>
        </div>
        <button
          class="sw"
          role="switch"
          aria-label=${layer.name}
          aria-checked=${isTrialChecked}
          data-trial-layer=${layer.id}
          @click=${this.onToggleTrial}
        ></button>
      </div>
    `;
  }

  private renderBarsCard(
    allLayers: readonly ScheduleLayer[],
    activeLayer: ScheduleLayer | undefined,
    kinds: readonly ScheduleKind[],
  ): TemplateResult {
    const { texts } = this;
    const rows = activeLayer ? this.orderedRows(activeLayer) : [];
    const dayPartitionRows = activeLayer
      ? rows
      : allLayers.flatMap((l) => (l.is_enabled ? (l.rows[this.kind] ?? []) : []));
    const dayGroups = partitionDaysForRows(dayPartitionRows);
    const activeGroup = dayGroups.find((g) => g.includes(this.activeDay)) ?? dayGroups[0] ?? [0];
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
          ${
            dayGroups.length > 1
              ? html`
                  <span class="seg" role="group">
                    ${dayGroups.map(
                      (days) => html`
                        <button
                          aria-pressed=${days === activeGroup}
                          data-day=${days[0] ?? 0}
                          @click=${this.onSelectDay}
                        >
                          ${formatDayGroup(days, texts)}
                        </button>
                      `,
                    )}
                  </span>
                `
              : nothing
          }
        </div>

        ${
          this.selectedLayerId === null && this.trialLayerIds !== undefined
            ? html`
                <div class="banner trial-banner">
                  <span>${texts.sched_trial_banner}</span>
                  <div class="banner-actions">
                    <button class="btn-ghost" @click=${this.onResetTrial}>
                      ${texts.sched_trial_reset}
                    </button>
                  </div>
                </div>
              `
            : nothing
        }

        ${
          isEmptyNormal
            ? this.renderEmptyStarter()
            : html`
                ${this.renderAxis()}
                ${
                  activeLayer
                    ? this.renderEditBars(allLayers, activeLayer, rows)
                    : this.renderOverviewBars(allLayers)
                }
                ${activeLayer ? this.renderRowChips(activeLayer, rows) : html`<p class="note">${texts.sched_origin_note}</p>`}
              `
        }
        ${this.kind === "shutters" ? html`<p class="note">${texts.sched_shutter_note}</p>` : nothing}
      </div>
    `;
  }

  private renderEmptyStarter(): TemplateResult {
    const { texts } = this;
    const desc =
      this.kind === "heating"
        ? texts.sched_empty_heating
        : this.kind === "shutters"
          ? texts.sched_empty_shutters
          : texts.sched_empty_in_use;
    const startLabel =
      this.kind === "heating"
        ? texts.sched_start_heating
        : this.kind === "shutters"
          ? texts.sched_start_shutters
          : texts.sched_start_in_use;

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
    const { texts } = this;
    const sourceDays = this.previewDays ?? this.scheduleState?.today ?? [];
    const matching = sourceDays.filter((d) => d.kind === this.kind);
    const layerColors = new Map<string, string>(allLayers.map((l) => [l.id, l.color ?? "#8d8d8d"]));

    if (matching.length === 0) {
      return html`<p class="note">${texts.sched_nothing_differs}</p>`;
    }

    return html`
      <div class="sch">
        ${matching.map(
          (day) => html`
            <rp-schedule-bar
              .label=${targetDisplayName(day.area, this.areas, this.house.groups, texts)}
              .target=${day.area}
              .kind=${this.kind}
              .editable=${false}
              .segments=${day.segments}
              .layerColors=${layerColors}
              .texts=${texts}
              @bar-open=${this.onBarOpen}
            ></rp-schedule-bar>
          `,
        )}
        ${this.renderNowLine()}
      </div>
    `;
  }

  private renderEditBars(
    allLayers: readonly ScheduleLayer[],
    activeLayer: ScheduleLayer,
    rows: readonly ScheduleRow[],
  ): TemplateResult {
    const { texts } = this;
    if (rows.length === 0) {
      return html`<p class="note">${texts.sched_nothing_differs}</p>`;
    }
    const isOverride = activeLayer.condition !== null;
    return html`
      <div class="sch">
        ${rows.map((row) => {
          const parts = partsForDay(row, this.activeDay);
          const ghost = isOverride
            ? paintBelowLayers(
                allLayers,
                activeLayer.id,
                this.kind,
                row.target,
                this.house.groups,
                this.activeDay,
              )
            : [];
          const selectedBegin =
            this.selectedSpan && this.selectedSpan.target === row.target
              ? this.selectedSpan.begin
              : undefined;
          return html`
            <rp-schedule-bar
              .label=${targetDisplayName(row.target, this.areas, this.house.groups, texts)}
              .target=${row.target}
              .kind=${this.kind}
              .editable=${true}
              .parts=${parts}
              .ghost=${ghost}
              .selectedBegin=${selectedBegin}
              .texts=${texts}
              @bar-select=${this.onBarSelect}
              @bar-drag-begin=${this.onBarDragBegin}
              @bar-parts-change=${this.onBarPartsChange}
              @bar-drag-end=${this.onBarDragEnd}
            ></rp-schedule-bar>
          `;
        })}
        ${this.renderNowLine()}
      </div>
    `;
  }

  private renderRowChips(activeLayer: ScheduleLayer, rows: readonly ScheduleRow[]): TemplateResult {
    const { texts } = this;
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
                    ? formatText(texts.sched_except_via, { group: excludedByGroup.name })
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

  private renderLayerEditors(
    allLayers: readonly ScheduleLayer[],
    activeLayer: ScheduleLayer,
  ): TemplateResult {
    const rows = this.orderedRows(activeLayer);
    const selectedRow = this.selectedSpan
      ? rows.find((r) => r.target === this.selectedSpan?.target)
      : undefined;
    const layerIndex = allLayers.findIndex((l) => l.id === activeLayer.id);
    const overrideCount = allLayers.filter((l) => l.condition !== null).length;

    return html`
      <div class="sched-two">
        <rp-schedule-part-card
          .house=${this.house}
          .areas=${this.areas}
          .groups=${this.house.groups}
          .kind=${this.kind}
          .isNormal=${activeLayer.condition === null}
          .row=${selectedRow}
          .activeDay=${this.activeDay}
          .selection=${this.selectedSpan}
          .texts=${this.texts}
          .source=${this.source}
          @part-change=${this.onPartCardChange}
          @row-week-change=${this.onRowWeekChange}
          @row-remove=${this.onRemoveRow}
        ></rp-schedule-part-card>

        <rp-schedule-layer-card
          .house=${this.house}
          .layer=${activeLayer}
          .layerIndex=${layerIndex}
          .overrideCount=${overrideCount}
          .areas=${this.areas}
          .groups=${this.house.groups}
          .texts=${this.texts}
          .source=${this.source}
          @sched-layer-patch=${this.onLayerPatch}
          @sched-text-begin=${this.onTextBegin}
          @sched-text-end=${this.onTextEnd}
          @sched-layer-move=${this.onLayerMove}
          @sched-layer-remove=${this.onLayerRemove}
        ></rp-schedule-layer-card>
      </div>
    `;
  }

  private renderImportConfirm(): TemplateResult {
    const { texts } = this;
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
    const { texts } = this;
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
                ? formatText(texts.sched_import_areas, { list: areaNames.join(", ") })
                : texts.sched_import_no_areas
            }
          </li>
          ${
            missingNames.length > 0
              ? html`<li>${formatText(texts.sched_import_missing, { list: missingNames.join(", ") })}</li>`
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

  private onRelayHouseEdit({ detail }: CustomEvent<House>): void {
    this.emitEdit(detail);
  }

  private onSelectLayer(event: Event): void {
    const id = (event.currentTarget as HTMLElement).dataset["layer"] ?? "";
    this.selectedLayerId = id || null;
    this.selectedSpan = undefined;
  }

  private onLayerRowKeyDown(event: KeyboardEvent): void {
    const el = event.currentTarget as HTMLElement;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      this.onSelectLayer(event);
      return;
    }
    if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      const idx = Number(el.dataset["idx"]);
      if (Number.isNaN(idx)) return;
      event.preventDefault();
      const dir = event.key === "ArrowUp" ? -1 : 1;
      const next = moveScheduleLayer(this.house, idx, idx + dir);
      if (next !== this.house) this.emitEdit(next);
    }
  }

  private onLayerDragStart(event: DragEvent): void {
    const idx = Number((event.currentTarget as HTMLElement).dataset["idx"]);
    if (Number.isNaN(idx)) return;
    this.dragLayerIndex = idx;
    event.dataTransfer?.setData("text/plain", String(idx));
  }

  private onLayerDragOver(event: DragEvent): void {
    if (this.dragLayerIndex === undefined) return;
    event.preventDefault();
    const idx = Number((event.currentTarget as HTMLElement).dataset["idx"]);
    if (!Number.isNaN(idx)) this.dropLayerIndex = idx;
  }

  private onLayerDrop(event: DragEvent): void {
    event.preventDefault();
    const from = this.dragLayerIndex;
    const to = Number((event.currentTarget as HTMLElement).dataset["idx"]);
    this.dragLayerIndex = undefined;
    this.dropLayerIndex = undefined;
    if (from === undefined || Number.isNaN(to) || from === to) return;
    const next = moveScheduleLayer(this.house, from, to);
    if (next !== this.house) this.emitEdit(next);
  }

  private onLayerDragEnd(): void {
    this.dragLayerIndex = undefined;
    this.dropLayerIndex = undefined;
  }

  private onToggleTrial(event: Event): void {
    event.stopPropagation();
    const layerId = (event.currentTarget as HTMLElement).dataset["trialLayer"];
    if (!layerId) return;
    const current = new Set(this.effectiveTrialLayerIds());
    if (current.has(layerId)) current.delete(layerId);
    else current.add(layerId);
    const normal = this.layers()[this.layers().length - 1];
    if (normal) current.add(normal.id);
    this.trialLayerIds = [...current];
  }

  private onResetTrial(): void {
    this.trialLayerIds = undefined;
  }

  private onAddOverride(): void {
    const { house, layer } = addOverrideLayer(this.house, this.texts.sched_new_override);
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
    const allLayers = this.layers();
    const activeLayer =
      this.selectedLayerId !== null
        ? allLayers.find((l) => l.id === this.selectedLayerId)
        : undefined;
    const partitionRows = activeLayer
      ? this.orderedRows(activeLayer)
      : allLayers.flatMap((l) => (l.is_enabled ? (l.rows[this.kind] ?? []) : []));
    const chosenGroup = partitionDaysForRows(partitionRows).find((g) => g.includes(day));
    this.chosenDay = chosenGroup?.includes(this.haDay) ? undefined : day;
    this.selectedSpan = undefined;
  }

  private onStartNormal(): void {
    const presets = collectTargetPresets(this.house, null, this.source);
    const next = setNormalStarter(this.house, this.kind, presets);
    const normal = next.schedules[next.schedules.length - 1];
    this.emitEdit(next);
    if (normal) {
      this.selectedLayerId = normal.id;
      this.selectedSpan = { target: null, begin: 0, end: DAY_MINUTES };
    }
  }

  private onBarSelect({ detail }: CustomEvent<BarSelectDetail>): void {
    this.selectedSpan = { target: detail.target, begin: detail.begin, end: detail.end };
  }

  /** Goes to where something comes from, as it can only be changed there. */
  private onBarOpen({ detail }: CustomEvent<BarOpenDetail>): void {
    const { layer: id, row: target, begin, end } = detail;
    if (id === null) {
      if (this.availableKinds().includes("in_use")) this.kind = "in_use";
      return;
    }
    const rows = this.layers().find((layer) => layer.id === id)?.rows[this.kind] ?? [];
    const row = rows.find((entry) => entry.target === target);
    this.selectedLayerId = id;
    const spans = row ? partsToSpans(partsForDay(row, this.activeDay)) : [];
    const mid = (begin + end) / 2;
    const span =
      spans.find((s) => s.begin === begin && s.end === end) ??
      spans.find((s) => s.begin <= begin && s.end >= end) ??
      spans.find((s) => s.begin <= mid && mid < s.end);
    this.selectedSpan = row && span && { target: row.target, begin: span.begin, end: span.end };
  }

  private onBarDragBegin(): void {
    this.dragTarget = undefined;
    this.dragMoved = false;
    this.dispatchEvent(new CustomEvent("schedule-drag-begin"));
  }

  private onBarPartsChange({ detail }: CustomEvent<BarPartsChangeDetail>): void {
    const updated = this.applyPartsToActiveDay(detail.target, detail.parts, false);
    if (!updated) return;
    this.dragTarget = detail.target;
    this.dragMoved = true;
    this.selectedSpan = {
      target: detail.target,
      begin: detail.focusMinute,
      end: detail.focusMinute,
    };
    this.dispatchEvent(new CustomEvent<House>("schedule-drag-update", { detail: updated }));
  }

  private onBarDragEnd(): void {
    if (this.dragMoved && this.dragTarget !== undefined && this.selectedLayerId) {
      const layer = this.layers().find((l) => l.id === this.selectedLayerId);
      const row = layer?.rows[this.kind]?.find((r) => r.target === this.dragTarget);
      if (row) {
        const joined = joinEqualDays(row.week);
        if (JSON.stringify(joined) !== JSON.stringify(row.week)) {
          const base = ensureNormalLayer(this.house, this.texts.sched_normal);
          const merged = updateRowWeek(base, this.selectedLayerId, this.kind, row.target, joined);
          this.dispatchEvent(new CustomEvent<House>("schedule-drag-update", { detail: merged }));
        }
      }
    }
    this.dragTarget = undefined;
    this.dragMoved = false;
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
    readonly parts: readonly SchedulePart[];
    readonly focusMinute: number;
  }>): void {
    const updated = this.applyPartsToActiveDay(detail.target, detail.parts, true);
    if (!updated) return;
    this.selectedSpan = {
      target: detail.target,
      begin: detail.focusMinute,
      end: detail.focusMinute,
    };
    this.emitEdit(updated);
  }

  private applyPartsToActiveDay(
    target: string | null,
    parts: readonly SchedulePart[],
    mergeEqual: boolean,
  ): House | undefined {
    const layerId = this.selectedLayerId;
    if (!layerId) return undefined;
    const base = ensureNormalLayer(this.house, this.texts.sched_normal);
    const layer = base.schedules.find((l) => l.id === layerId);
    const rows = layer?.rows[this.kind] ?? [];
    const row = rows.find((r) => r.target === target);
    if (!row) return undefined;
    const dayGroups = partitionDaysForRows(rows);
    const visibleDays = dayGroups.find((g) => g.includes(this.activeDay)) ??
      dayGroups[0] ?? [this.activeDay];
    const nextWeek = setPartsForDays(row.week, visibleDays, parts, mergeEqual);
    return updateRowWeek(base, layerId, this.kind, target, nextWeek);
  }

  private onRowWeekChange({
    detail,
  }: CustomEvent<{
    readonly target: string | null;
    readonly week: readonly ScheduleDays[];
    readonly nextActiveDay: number;
  }>): void {
    if (!this.selectedLayerId) return;
    const base = ensureNormalLayer(this.house, this.texts.sched_normal);
    this.chosenDay = detail.nextActiveDay;
    this.emitEdit(updateRowWeek(base, this.selectedLayerId, this.kind, detail.target, detail.week));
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
    const firstPart = row ? partsForDay(row, this.activeDay)[0] : undefined;
    this.selectedSpan = {
      target,
      begin: firstPart?.begin.at ?? 0,
      end: firstPart?.end.at ?? DAY_MINUTES,
    };
  }

  private defaultValueForTarget(target: string | null): string {
    if (this.kind === "shutters") return "0";
    if (this.kind === "in_use") return "on";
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

  private onResume({
    detail,
  }: CustomEvent<{ readonly kind: ScheduleKind; readonly area: string }>): void {
    if (this.trialLayerIds !== undefined) return;
    this.dispatchEvent(new CustomEvent("schedule-resume", { detail }));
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
    this.applyChauffageImport(this.chauffageData);
  }

  private onCancelImport(): void {
    this.confirmingImport = false;
  }

  private onConfirmImport(): void {
    this.confirmingImport = false;
    if (this.chauffageData) this.applyChauffageImport(this.chauffageData);
  }

  private applyChauffageImport(data: ScheduleImport): void {
    this.importReport = data;
    this.selectedLayerId = null;
    this.selectedSpan = undefined;
    this.emitEdit({ ...this.house, schedules: data.schedules });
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
