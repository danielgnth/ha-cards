import {
  mdiLightbulbOutline,
  mdiMotionSensor,
  mdiPencilOutline,
  mdiPlus,
  mdiThermometer,
  mdiTrashCanOutline,
  mdiUndo,
  mdiWindowClosedVariant,
} from "@mdi/js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  type AreaInfo,
  type EntityStates,
  type FloorInfo,
  type House,
  type HouseHint,
  type OpeningKind,
  type Plan,
  type PlanViewTarget,
  type PluginKey,
  type ScheduleKind,
  type ScheduleState,
  viewBounds,
} from "#domain";
import { ALL_LAYERS, type FloorplanLayers, type FloorplanSelection } from "#floorplan";
import { buttonReset, tokens } from "#ui";
import {
  type AreaRegistryUpdate,
  createHouseGateway,
  errorCode,
  type HouseGateway,
} from "./gateway";
import {
  type AreasHass,
  collectHouseEntityIds,
  entityFriendlyName,
  extractRelevantStates,
  haTemperatureUnit,
  listDomainEntities,
  type RawEntityState,
} from "./hass";
import {
  addAreaGroup,
  addLightToPlan,
  addOpeningToPlan,
  addPlan,
  addRoomToPlan,
  applyDraftHouse,
  moveLightArea,
  placeOpeningOnPlan,
  removeLightFromPlan,
  removePlan,
  removeRoomFromPlan,
  renamePlan,
  setAlarmEntity,
  togglePlugin,
  unplaceOpening,
} from "./house-edits";
import { type HouseStore, sessionHouseStore } from "./house-store";
import type { EditHouseDetail, LightMovedAreaDetail } from "./plan-editor-overlay";
import { areasStyles } from "./styles";
import { type AreasTexts, areasErrorText, formatText, textsFor } from "./texts";
import "./detail-panel";
import "./overview-panel";
import "./plan-editor-overlay";
import "./plan-start";
import "./plugins-view";
import "./schedules-view";

type SectionTab = "plan" | "schedules" | "plugins";

type FloorAction =
  | { readonly kind: "add" }
  | { readonly kind: "rename"; readonly planId: string }
  | { readonly kind: "remove"; readonly planId: string };

interface Notice {
  readonly kind: "ok" | "err";
  readonly text: string;
}

interface PendingLightMove {
  readonly entity: string;
  readonly fromAreaId: string;
  readonly toAreaId: string;
}

/**
 * The Better Areas sidebar page (`room-panels-areas`).
 * Hosts Plan (Live/Edit floor plan, area & group overview, hints, and details),
 * a hidden Schedules placeholder, and Plugins switches.
 */
@customElement("room-panels-areas")
export class RoomPanelsAreas extends LitElement {
  static override styles = [
    tokens,
    buttonReset,
    areasStyles,
    css`
      :host {
        display: block;
        min-height: 100%;
        background: var(--ba-bg);
        color: var(--ba-fg);
        font-family: Roboto, system-ui, -apple-system, sans-serif;
        font-size: 14px;
        line-height: 1.4;
      }
      .shell {
        max-width: 1400px;
        margin: 0 auto;
        padding: 0 16px 32px;
      }
      header {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 20px;
        min-height: var(--header-height, 56px);
        margin-bottom: 14px;
        border-bottom: 1px solid var(--ba-line);
      }
      .brand {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 20px;
        font-weight: 400;
        padding: 8px 0;
      }
      .tabs {
        display: flex;
        align-items: center;
        gap: 20px;
      }
      .tab {
        height: 44px;
        padding: 0 2px;
        color: var(--ba-sub);
        font-size: 14px;
        font-weight: 500;
        border-bottom: 2px solid transparent;
      }
      .tab[aria-pressed="true"] {
        color: var(--ba-pri);
        border-color: var(--ba-pri);
      }
      .header-actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        margin-left: auto;
        padding: 6px 0;
      }
      .unsaved-dot {
        color: var(--ba-warn);
        font-size: 12px;
        font-weight: 500;
      }
      .bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px 16px;
        margin-bottom: 12px;
      }
      .plan-layout {
        display: block;
      }
      .plan-left {
        min-width: 0;
      }
      .tools {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 14px;
        margin-top: 10px;
        min-height: 36px;
        color: var(--ba-sub);
        font-size: 13px;
      }
      .info-grid {
        display: grid;
        gap: 12px;
        align-items: start;
        margin-top: 12px;
      }
      @media (min-width: 640px) {
        .info-grid {
          grid-template-columns: 1fr 1fr;
        }
      }
      @media (min-width: 1080px) {
        .plan-layout {
          display: grid;
          grid-template-columns: minmax(0, 1fr) 360px;
          gap: 0 16px;
          align-items: start;
        }
        .plan-layout > .bar,
        .plan-layout > .floor-panel {
          grid-column: 1 / -1;
        }
        .info-grid {
          grid-template-columns: 1fr;
          margin-top: 0;
        }
      }
      .bar-left {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 12px;
      }
      .floor-panel {
        margin-bottom: 12px;
      }
      .floor-form {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
      }
      .floor-input {
        width: auto;
        min-width: 180px;
        flex: 1;
        max-width: 280px;
      }
      .floor-chips {
        margin-bottom: 10px;
      }
      .btn-danger {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        height: 34px;
        padding: 0 14px;
        border-radius: 17px;
        background: var(--ba-danger);
        color: #ffffff;
        font-size: 13px;
        font-weight: 500;
        white-space: nowrap;
      }
      .loading {
        padding: 40px 16px;
        color: var(--ba-sub);
        text-align: center;
      }
      .add-light-select {
        height: 32px;
        width: auto;
        max-width: 170px;
        font-size: 13px;
      }
    `,
  ];

  @property({ type: Boolean }) narrow = false;
  /** Optional injected gateway (used in tests and previews). */
  @property({ attribute: false }) gateway?: HouseGateway;

  @state() private tab: SectionTab = "plan";
  @state() private mode: "live" | "edit" = "live";
  @state() private viewKey = "";
  @state() private layers: FloorplanLayers = ALL_LAYERS;
  @state() private selected?: FloorplanSelection;
  @state() private notice?: Notice;
  @state() private pendingLightMove?: PendingLightMove;
  @state() private drafting = false;
  @state() private floorAction?: FloorAction;
  @state() private floorDraftName = "";
  @state() private scheduleState?: ScheduleState;
  @state() private scheduleInitialKind?: ScheduleKind;

  private source?: AreasHass;
  private store?: HouseStore;
  private activeGateway?: HouseGateway;
  private storeKey?: object;
  private unsubscribeSchedules?: () => void;
  private scheduleConnectToken = 0;
  private relevantStates: EntityStates = new Map();
  private relevantRaw: ReadonlyMap<string, RawEntityState | undefined> = new Map();
  private cachedViews?: {
    readonly plans: readonly Plan[];
    readonly outdoorsLabel: string;
    readonly options: readonly {
      readonly key: string;
      readonly name: string;
      readonly target: PlanViewTarget;
    }[];
  };

  set hass(source: AreasHass) {
    const before = this.source;
    this.source = source;
    if (!this.gateway && before?.connection !== source.connection) {
      this.connectGateway(createHouseGateway(source.connection), source.connection);
    }
    const languageChanged = before?.locale.language !== source.locale.language;
    const statesChanged = this.syncRelevantStates();
    if (languageChanged || statesChanged) this.requestUpdate();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("keydown", this);
    if (this.gateway && this.activeGateway !== this.gateway) {
      this.connectGateway(this.gateway, this.gateway);
    } else if (this.store) {
      this.attachStoreListener();
      if (!this.store.isConnected) this.reconnectStore();
    } else if (!this.gateway && this.source) {
      this.connectGateway(createHouseGateway(this.source.connection), this.source.connection);
    }
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener("keydown", this);
    this.store?.release(this);
    this.disconnectSchedules();
  }

  protected override updated(): void {
    if (this.gateway && this.activeGateway !== this.gateway) {
      this.connectGateway(this.gateway, this.gateway);
    }
  }

  handleEvent(event: Event): void {
    if (event.type === "keydown") {
      const key = event as KeyboardEvent;
      if ((key.metaKey || key.ctrlKey) && key.key.toLowerCase() === "z" && !key.shiftKey) {
        if (isEditableTarget(key)) return;
        if (this.store?.canUndo) {
          key.preventDefault();
          this.store.undo();
        }
      }
    }
  }

  private attachStoreListener(): void {
    this.store?.attach(this, () => {
      this.ensureValidView();
      this.syncRelevantStates();
      if (
        this.tab === "schedules" &&
        this.store?.house &&
        !this.store.house.plugins.includes("schedules")
      ) {
        this.tab = "plan";
      }
      this.requestUpdate();
    });
  }

  private connectGateway(gateway: HouseGateway, key: object): void {
    if (this.storeKey !== key) this.store?.release(this);
    this.disconnectSchedules();
    this.activeGateway = gateway;
    this.storeKey = key;
    this.store = sessionHouseStore(key, gateway);
    this.attachStoreListener();
    this.ensureValidView();
    this.syncRelevantStates();
    this.reconnectStore();
  }

  private reconnectStore(): void {
    if (!this.store) return;
    void this.store.connect().catch((error) => {
      this.notice = { kind: "err", text: areasErrorText(this.texts, errorCode(error)) };
    });
    this.connectSchedules();
  }

  private connectSchedules(): void {
    this.disconnectSchedules();
    const gateway = this.activeGateway;
    if (!gateway?.subscribeSchedules) return;
    const token = ++this.scheduleConnectToken;
    void gateway
      .subscribeSchedules((state) => {
        if (token === this.scheduleConnectToken) {
          this.scheduleState = state;
        }
      })
      .then((unsub) => {
        if (token !== this.scheduleConnectToken) {
          unsub();
          return;
        }
        this.unsubscribeSchedules = unsub;
      })
      .catch(() => {
        // Older backend without schedule commands: editing still works.
      });
  }

  private disconnectSchedules(): void {
    this.scheduleConnectToken++;
    this.unsubscribeSchedules?.();
    this.unsubscribeSchedules = undefined;
  }

  private syncRelevantStates(): boolean {
    const snapshot = this.store?.currentSnapshot;
    const house = this.store?.house;
    if (!snapshot || !house) return false;
    const ids = collectHouseEntityIds(house, snapshot.areas, snapshot.hints, this.source);
    const result = extractRelevantStates(this.source, ids, this.relevantRaw, this.relevantStates);
    if (!result.changed) return false;
    this.relevantStates = result.states;
    this.relevantRaw = result.raw;
    return true;
  }

  private get language(): string {
    return this.source?.locale.language ?? "en";
  }

  private get texts(): AreasTexts {
    return textsFor(this.language);
  }

  private get viewOptions(): readonly {
    readonly key: string;
    readonly name: string;
    readonly target: PlanViewTarget;
  }[] {
    const house = this.store?.house;
    if (!house) return [];
    const outdoorsLabel = this.texts.view_outdoors;
    if (
      this.cachedViews &&
      this.cachedViews.plans === house.plans &&
      this.cachedViews.outdoorsLabel === outdoorsLabel
    ) {
      return this.cachedViews.options;
    }
    const options: {
      readonly key: string;
      readonly name: string;
      readonly target: PlanViewTarget;
    }[] = [];
    const groundWithOutdoors = house.plans.find((plan) =>
      plan.rooms.some((room) => room.is_outdoors),
    );
    if (groundWithOutdoors) {
      options.push({
        key: `outdoors:${groundWithOutdoors.id}`,
        name: outdoorsLabel,
        target: { kind: "outdoors", planId: groundWithOutdoors.id },
      });
    }
    for (const plan of house.plans) {
      options.push({
        key: `floor:${plan.id}`,
        name: plan.name,
        target: { kind: "floor", planId: plan.id },
      });
    }
    this.cachedViews = { plans: house.plans, outdoorsLabel, options };
    return options;
  }

  private ensureValidView(): void {
    const options = this.viewOptions;
    if (options.length === 0) return;
    if (options.some((o) => o.key === this.viewKey)) return;
    // Prefer the first indoor floor plan as default view (matching the mock's Ground floor default).
    const firstFloor = options.find((o) => o.target.kind === "floor") ?? options[0];
    if (firstFloor) this.viewKey = firstFloor.key;
  }

  private currentViewOption():
    | { readonly key: string; readonly name: string; readonly target: PlanViewTarget }
    | undefined {
    const options = this.viewOptions;
    return options.find((o) => o.key === this.viewKey) ?? options[0];
  }

  protected override render(): TemplateResult {
    const { texts, store } = this;
    const snapshot = store?.currentSnapshot;
    const house = store?.house;

    return html`
      <div class="shell">
        ${this.renderHeader()}
        ${store?.hasConflict ? this.renderConflictBanner() : nothing}
        ${this.notice ? html`<div class="banner ${this.notice.kind === "ok" ? "ok-box" : "err-box"}">${this.notice.text}</div>` : nothing}
        ${this.pendingLightMove ? this.renderLightMoveBanner() : nothing}
        ${
          !snapshot || !house
            ? html`<div class="loading">…</div>`
            : this.tab === "plan"
              ? this.renderPlanTab(house, snapshot.areas, snapshot.floors, snapshot.hints)
              : this.tab === "plugins"
                ? html`
                    <rp-areas-plugins
                      .house=${house}
                      .texts=${texts}
                      .source=${this.source}
                      @plugin-toggle=${this.onPluginToggle}
                      @alarm-change=${this.onAlarmChange}
                    ></rp-areas-plugins>
                  `
                : html`
                    <rp-areas-schedules
                      .house=${house}
                      .areas=${snapshot.areas}
                      .texts=${texts}
                      .source=${this.source}
                      .gateway=${this.activeGateway}
                      .scheduleState=${this.scheduleState}
                      .hasUnsavedChanges=${Boolean(store?.hasChanges)}
                      .initialKind=${this.scheduleInitialKind}
                      @house-edit=${this.onDetailHouseEdit}
                      @schedule-drag-begin=${this.onEditBegin}
                      @schedule-drag-update=${this.onScheduleDragUpdate}
                      @schedule-drag-end=${this.onEditEnd}
                      @schedule-resume=${this.onScheduleResume}
                    ></rp-areas-schedules>
                  `
        }
      </div>
    `;
  }

  private renderHeader(): TemplateResult {
    const { texts, store } = this;
    const hasChanges = Boolean(store?.hasChanges);
    const canUndo = Boolean(store?.canUndo);
    const hasUndoHistory = Boolean(store?.hasUndoHistory);
    const isSaving = Boolean(store?.isSaving);
    const showSchedules = Boolean(store?.house?.plugins.includes("schedules"));
    return html`
      <header>
        <div class="brand">
          <ha-menu-button .hass=${this.source} .narrow=${this.narrow}></ha-menu-button>
          <span>${texts.title}</span>
        </div>
        <nav class="tabs" aria-label=${texts.title}>
          <button
            class="tab"
            aria-pressed=${this.tab === "plan"}
            data-tab="plan"
            @click=${this.selectTab}
          >
            ${texts.tab_plan}
          </button>
          ${
            showSchedules
              ? html`
                  <button
                    class="tab"
                    aria-pressed=${this.tab === "schedules"}
                    data-tab="schedules"
                    @click=${this.selectTab}
                  >
                    ${texts.tab_schedules}
                  </button>
                `
              : nothing
          }
          <button
            class="tab"
            aria-pressed=${this.tab === "plugins"}
            data-tab="plugins"
            @click=${this.selectTab}
          >
            ${texts.tab_plugins}
          </button>
        </nav>
        ${
          hasChanges || hasUndoHistory
            ? html`
                <div class="header-actions">
                  ${hasChanges ? html`<span class="unsaved-dot">${texts.unsaved}</span>` : nothing}
                  ${
                    hasUndoHistory
                      ? html`
                          <button class="btn-ghost" ?disabled=${!canUndo} @click=${this.undo}>
                            <rp-icon .path=${mdiUndo}></rp-icon>${texts.undo}
                          </button>
                        `
                      : nothing
                  }
                  ${
                    hasChanges
                      ? html`
                          <button class="btn-ghost" ?disabled=${isSaving} @click=${this.discard}>
                            ${texts.discard}
                          </button>
                          <button class="btn-primary" ?disabled=${isSaving} @click=${this.save}>
                            ${texts.save}
                          </button>
                        `
                      : nothing
                  }
                </div>
              `
            : nothing
        }
      </header>
    `;
  }

  private renderConflictBanner(): TemplateResult {
    const { texts, store } = this;
    const isSaving = Boolean(store?.isSaving);
    return html`
      <div class="banner warn-box" role="alert">
        <span>${texts.conflict_title}</span>
        <div class="banner-actions">
          <button class="btn-ghost" ?disabled=${isSaving} @click=${this.discard}>
            ${texts.conflict_discard}
          </button>
          <button class="btn-primary" ?disabled=${isSaving} @click=${this.saveOverwrite}>
            ${texts.conflict_overwrite}
          </button>
        </div>
      </div>
    `;
  }

  private renderLightMoveBanner(): TemplateResult | typeof nothing {
    const move = this.pendingLightMove;
    if (!move) return nothing;
    const { texts } = this;
    const areas = this.store?.currentSnapshot?.areas ?? [];
    const toName = areas.find((a) => a.id === move.toAreaId)?.name ?? move.toAreaId;
    const lightName = entityFriendlyName(this.source, move.entity);
    return html`
      <div class="banner warn-box">
        <span>${formatText(texts.move_light_prompt, { light: lightName, area: toName })}</span>
        <div class="banner-actions">
          <button class="btn-ghost" @click=${this.dismissLightMove}>
            ${texts.move_light_keep}
          </button>
          <button class="btn-primary" @click=${this.confirmLightMove}>
            ${formatText(texts.move_light_confirm, { area: toName })}
          </button>
        </div>
      </div>
    `;
  }

  private renderPlanTab(
    house: House,
    areas: readonly AreaInfo[],
    floors: readonly FloorInfo[],
    hints: readonly HouseHint[],
  ): TemplateResult {
    const { texts } = this;
    if (house.plans.length === 0) {
      return html`
        <rp-areas-start
          .areas=${areas}
          .busy=${this.drafting}
          .texts=${texts}
          @start-draft=${this.onStartDraft}
          @start-empty=${this.onStartEmpty}
        ></rp-areas-start>
      `;
    }
    const views = this.viewOptions;
    const current = this.currentViewOption();

    return html`
      <section class="plan-layout">
        <div class="bar">
          <div class="bar-left">
            <span class="seg" role="group">
              ${views.map(
                (opt) => html`
                  <button
                    aria-pressed=${opt.key === current?.key}
                    data-view=${opt.key}
                    @click=${this.selectView}
                  >
                    ${opt.name}
                  </button>
                `,
              )}
            </span>
            ${
              this.mode === "edit"
                ? html`
                    <button class="lnk" data-floor-action="add" @click=${this.openFloorAction}>
                      <rp-icon .path=${mdiPlus}></rp-icon>${texts.add_floor}
                    </button>
                    ${
                      current
                        ? html`
                            <button
                              class="lnk"
                              data-floor-action="rename"
                              @click=${this.openFloorAction}
                            >
                              <rp-icon .path=${mdiPencilOutline}></rp-icon>${texts.rename_floor}
                            </button>
                            <button
                              class="lnk del"
                              data-floor-action="remove"
                              @click=${this.openFloorAction}
                            >
                              <rp-icon .path=${mdiTrashCanOutline}></rp-icon>${texts.remove_floor}
                            </button>
                          `
                        : nothing
                    }
                  `
                : nothing
            }
          </div>
          <span class="seg" role="group">
            <button
              aria-pressed=${this.mode === "live"}
              data-mode="live"
              @click=${this.selectMode}
            >
              ${texts.mode_live}
            </button>
            <button
              aria-pressed=${this.mode === "edit"}
              data-mode="edit"
              @click=${this.selectMode}
            >
              ${texts.mode_edit}
            </button>
          </span>
        </div>

        ${this.mode === "edit" && this.floorAction ? this.renderFloorActionPanel(house, floors) : nothing}

        <div class="plan-left">
          ${
            current
              ? html`
                  <rp-floorplan
                    .house=${house}
                    .areas=${areas}
                    .states=${this.relevantStates}
                    .view=${current.target}
                    .layers=${this.layers}
                    .selected=${this.selected}
                    .mode=${this.mode}
                    .temperatureUnit=${haTemperatureUnit(this.source)}
                    @light-toggle=${this.onLightToggle}
                    @light-select=${this.onLightSelect}
                    @room-select=${this.onRoomSelect}
                    @opening-select=${this.onOpeningSelect}
                    @plan-background-tap=${this.clearSelection}
                  >
                    ${
                      this.mode === "edit"
                        ? html`
                            <rp-areas-edit-overlay
                              slot="overlay"
                              .house=${house}
                              .areas=${areas}
                              .view=${current.target}
                              .selected=${this.selected}
                              .texts=${texts}
                              @edit-begin=${this.onEditBegin}
                              @edit-house=${this.onEditHouse}
                              @edit-end=${this.onEditEnd}
                              @edit-select=${this.onEditSelect}
                              @edit-delete=${this.onEditDelete}
                              @light-moved-area=${this.onLightMovedArea}
                            ></rp-areas-edit-overlay>
                          `
                        : nothing
                    }
                  </rp-floorplan>
                `
              : nothing
          }
          ${this.renderToolbar(house, current?.target)}
        </div>

        <div class="info-grid">
          ${
            this.selected && current
              ? html`
                  <rp-areas-detail
                    .house=${house}
                    .areas=${areas}
                    .states=${this.relevantStates}
                    .planId=${current.target.planId}
                    .selected=${this.selected}
                    .mode=${this.mode}
                    .texts=${texts}
                    .source=${this.source}
                    .hasOccupancy=${Boolean(this.store?.currentSnapshot?.has_occupancy)}
                    @select-item=${this.onSelectItem}
                    @house-edit=${this.onDetailHouseEdit}
                    @house-edit-update=${this.onScheduleDragUpdate}
                    @edit-begin=${this.onEditBegin}
                    @edit-end=${this.onEditEnd}
                    @area-registry-update=${this.onAreaRegistryUpdate}
                    @entity-area-change=${this.onEntityAreaChange}
                    @suggest-area=${this.onSuggestArea}
                    @place-light=${this.onPlaceLight}
                    @place-opening=${this.onPlaceOpening}
                    @cover-position=${this.onCoverPosition}
                    @open-schedule=${this.onOpenSchedule}
                  ></rp-areas-detail>
                `
              : current
                ? html`
                    <rp-areas-overview
                      .house=${house}
                      .areas=${areas}
                      .hints=${hints}
                      .states=${this.relevantStates}
                      .view=${current.target}
                      .viewName=${current.name}
                      .texts=${texts}
                      .source=${this.source}
                      @select-item=${this.onSelectItem}
                      @create-group=${this.onCreateGroup}
                      @entity-area-change=${this.onEntityAreaChange}
                      @place-area=${this.onPlaceArea}
                      @place-opening=${this.onPlaceOpening}
                      @open-schedule=${this.onOpenSchedule}
                    ></rp-areas-overview>
                  `
                : nothing
          }
        </div>
      </section>
    `;
  }

  private renderFloorActionPanel(
    house: House,
    floors: readonly FloorInfo[],
  ): TemplateResult | typeof nothing {
    const action = this.floorAction;
    if (!action) return nothing;
    const { texts } = this;

    if (action.kind === "add") {
      const usedFloors = new Set(house.plans.map((p) => p.floor).filter(Boolean));
      const availableFloors = floors.filter((f) => !usedFloors.has(f.id));
      return html`
        <div class="card floor-panel">
          ${
            availableFloors.length > 0
              ? html`
                  <div class="chips floor-chips">
                    ${availableFloors.map(
                      (floor) => html`
                        <button
                          class="chip"
                          data-floor-id=${floor.id}
                          data-floor-name=${floor.name}
                          @click=${this.addKnownFloor}
                        >
                          <rp-icon .path=${mdiPlus}></rp-icon>${floor.name}
                        </button>
                      `,
                    )}
                  </div>
                `
              : nothing
          }
          <div class="floor-form">
            <input
              class="field floor-input"
              type="text"
              placeholder=${texts.floor_name_placeholder}
              aria-label=${texts.floor_name_placeholder}
              .value=${this.floorDraftName}
              @input=${this.onFloorDraftInput}
              @keydown=${this.onFloorInputKey}
            />
            <button
              class="btn-primary"
              ?disabled=${!this.floorDraftName.trim()}
              @click=${this.confirmFloorAction}
            >
              ${texts.add}
            </button>
            <button class="btn-ghost" @click=${this.cancelFloorAction}>${texts.cancel}</button>
          </div>
        </div>
      `;
    }

    if (action.kind === "rename") {
      return html`
        <div class="card floor-panel">
          <div class="floor-form">
            <input
              class="field floor-input"
              type="text"
              aria-label=${texts.floor_name_placeholder}
              .value=${this.floorDraftName}
              @input=${this.onFloorDraftInput}
              @keydown=${this.onFloorInputKey}
            />
            <button
              class="btn-primary"
              ?disabled=${!this.floorDraftName.trim()}
              @click=${this.confirmFloorAction}
            >
              ${texts.save}
            </button>
            <button class="btn-ghost" @click=${this.cancelFloorAction}>${texts.cancel}</button>
          </div>
        </div>
      `;
    }

    const plan = house.plans.find((p) => p.id === action.planId);
    if (!plan) return nothing;
    return html`
      <div class="banner warn-box floor-panel" role="alert">
        <span>${formatText(texts.remove_floor_confirm, { name: plan.name })}</span>
        <div class="banner-actions">
          <button class="btn-ghost" @click=${this.cancelFloorAction}>${texts.cancel}</button>
          <button class="btn-danger" @click=${this.confirmFloorAction}>
            ${texts.confirm_remove}
          </button>
        </div>
      </div>
    `;
  }

  private renderToolbar(house: House, target?: PlanViewTarget): TemplateResult {
    const { texts } = this;
    if (this.mode === "edit") {
      const lights = listDomainEntities(this.source, ["light", "switch"]);
      const placed = new Set(house.plans.flatMap((p) => p.items.map((i) => i.entity)));
      const availableLights = lights.filter((l) => !placed.has(l.id));
      return html`
        <div class="tools">
          <button class="lnk" @click=${this.onAddRoom}>
            <rp-icon .path=${mdiPlus}></rp-icon>${texts.add_room}
          </button>
          <button class="lnk" data-kind="window" @click=${this.onAddOpening}>
            <rp-icon .path=${mdiPlus}></rp-icon>${texts.add_window}
          </button>
          <button class="lnk" data-kind="door" @click=${this.onAddOpening}>
            <rp-icon .path=${mdiPlus}></rp-icon>${texts.add_door}
          </button>
          <button class="lnk" data-kind="passage" @click=${this.onAddOpening}>
            <rp-icon .path=${mdiPlus}></rp-icon>${texts.add_passage}
          </button>
          ${
            availableLights.length > 0 && target
              ? html`
                  <select
                    class="field add-light-select"
                    aria-label=${texts.add_light}
                    @change=${this.onAddLightFromSelect}
                  >
                    <option value="">+ ${texts.add_light}</option>
                    ${availableLights.map((l) => html`<option value=${l.id}>${l.name}</option>`)}
                  </select>
                `
              : nothing
          }
          <span>${texts.edit_hint}</span>
        </div>
      `;
    }

    const layerItems: readonly (readonly [keyof FloorplanLayers, string, string, boolean])[] = [
      ["lights", texts.layer_lights, mdiLightbulbOutline, house.plugins.includes("lights")],
      ["climate", texts.layer_climate, mdiThermometer, true],
      [
        "openings",
        texts.layer_openings,
        mdiWindowClosedVariant,
        house.plugins.includes("openings"),
      ],
      ["presence", texts.layer_presence, mdiMotionSensor, house.plugins.includes("presence")],
    ];

    return html`
      <div class="tools">
        <span class="chips">
          ${layerItems
            .filter(([, , , visible]) => visible)
            .map(
              ([key, label, icon]) => html`
                <button
                  class="chip"
                  aria-pressed=${this.layers[key]}
                  data-layer=${key}
                  @click=${this.toggleLayer}
                >
                  <rp-icon .path=${icon}></rp-icon>${label}
                </button>
              `,
            )}
        </span>
      </div>
    `;
  }

  private selectTab(event: Event): void {
    const tab = (event.currentTarget as HTMLElement).dataset["tab"] as SectionTab | undefined;
    if (!tab) return;
    this.tab = tab;
    this.notice = undefined;
  }

  private selectView(event: Event): void {
    const key = (event.currentTarget as HTMLElement).dataset["view"];
    if (!key) return;
    this.viewKey = key;
    this.selected = undefined;
  }

  private selectMode(event: Event): void {
    const mode = (event.currentTarget as HTMLElement).dataset["mode"] as
      | "live"
      | "edit"
      | undefined;
    if (!mode) return;
    this.mode = mode;
    if (mode !== "edit") this.floorAction = undefined;
  }

  private onStartDraft(): void {
    const house = this.store?.house;
    const gateway = this.activeGateway;
    if (!house || !gateway || this.drafting) return;
    this.drafting = true;
    this.notice = undefined;
    void this.attempt(async () => {
      try {
        const drafted = await gateway.draft();
        const current = this.store?.house ?? house;
        const merged = applyDraftHouse(current, drafted);
        this.store?.edit(merged);
        this.mode = "edit";
        this.selected = undefined;
        this.ensureValidView();
        this.notice = { kind: "ok", text: this.texts.draft_ready };
      } finally {
        this.drafting = false;
      }
    });
  }

  private onStartEmpty(): void {
    const house = this.store?.house;
    const floors = this.store?.currentSnapshot?.floors ?? [];
    if (!house) return;
    const first = floors[0];
    const { house: next, plan } = addPlan(
      house,
      first?.name ?? this.texts.default_floor_name,
      first?.id ?? null,
    );
    this.notice = undefined;
    this.store?.edit(next);
    this.viewKey = `floor:${plan.id}`;
    this.mode = "edit";
    this.selected = undefined;
  }

  private openFloorAction(event: Event): void {
    const kind = (event.currentTarget as HTMLElement).dataset["floorAction"] as
      | FloorAction["kind"]
      | undefined;
    const current = this.currentViewOption();
    const house = this.store?.house;
    if (!kind || !house) return;
    if (kind === "add") {
      this.floorAction = { kind: "add" };
      this.floorDraftName = "";
      return;
    }
    if (!current) return;
    const plan = house.plans.find((p) => p.id === current.target.planId);
    if (!plan) return;
    this.floorAction = { kind, planId: plan.id };
    this.floorDraftName = plan.name;
  }

  private addKnownFloor(event: Event): void {
    const el = event.currentTarget as HTMLElement;
    const floorId = el.dataset["floorId"] ?? null;
    const name = el.dataset["floorName"]?.trim();
    const house = this.store?.house;
    if (!house || !name) return;
    const { house: next, plan } = addPlan(house, name, floorId);
    this.notice = undefined;
    this.floorAction = undefined;
    this.floorDraftName = "";
    this.store?.edit(next);
    this.viewKey = `floor:${plan.id}`;
    this.selected = undefined;
  }

  private onFloorDraftInput(event: Event): void {
    this.floorDraftName = (event.currentTarget as HTMLInputElement).value;
  }

  private onFloorInputKey(event: KeyboardEvent): void {
    if (event.key === "Enter") {
      event.preventDefault();
      this.confirmFloorAction();
    } else if (event.key === "Escape") {
      event.preventDefault();
      this.cancelFloorAction();
    }
  }

  private cancelFloorAction(): void {
    this.floorAction = undefined;
    this.floorDraftName = "";
  }

  private confirmFloorAction(): void {
    const action = this.floorAction;
    const house = this.store?.house;
    if (!action || !house) return;
    if (action.kind === "add") {
      const name = this.floorDraftName.trim();
      if (!name) return;
      const { house: next, plan } = addPlan(house, name, null);
      this.notice = undefined;
      this.floorAction = undefined;
      this.floorDraftName = "";
      this.store?.edit(next);
      this.viewKey = `floor:${plan.id}`;
      this.selected = undefined;
      return;
    }
    if (action.kind === "rename") {
      const name = this.floorDraftName.trim();
      if (!name) return;
      this.notice = undefined;
      this.floorAction = undefined;
      this.floorDraftName = "";
      this.store?.edit(renamePlan(house, action.planId, name));
      return;
    }
    this.notice = undefined;
    this.floorAction = undefined;
    this.selected = undefined;
    this.store?.edit(removePlan(house, action.planId));
    this.ensureValidView();
  }

  private toggleLayer(event: Event): void {
    const key = (event.currentTarget as HTMLElement).dataset["layer"] as
      | keyof FloorplanLayers
      | undefined;
    if (!key) return;
    this.layers = { ...this.layers, [key]: !this.layers[key] };
  }

  private clearSelection(): void {
    this.selected = undefined;
  }

  private onLightToggle({ detail }: CustomEvent<{ readonly entity: string }>): void {
    void this.attempt(() => this.activeGateway?.toggleLight(detail.entity));
  }

  private onLightSelect({ detail }: CustomEvent<{ readonly entity: string }>): void {
    this.selected = { kind: "light", entity: detail.entity };
  }

  private onRoomSelect({
    detail,
  }: CustomEvent<{ readonly areaId: string; readonly roomId: string }>): void {
    if (this.selected?.kind === "area" && this.selected.id === detail.areaId) {
      this.selected = undefined;
    } else {
      this.selected = { kind: "area", id: detail.areaId, roomId: detail.roomId };
    }
  }

  private onOpeningSelect({ detail }: CustomEvent<{ readonly openingId: string }>): void {
    if (this.selected?.kind === "opening" && this.selected.id === detail.openingId) {
      this.selected = undefined;
    } else {
      this.selected = { kind: "opening", id: detail.openingId };
    }
  }

  private onSelectItem({ detail }: CustomEvent<FloorplanSelection | undefined>): void {
    this.selected = detail;
    if (detail) this.switchViewForSelection(detail);
  }

  private switchViewForSelection(selection: FloorplanSelection): void {
    const house = this.store?.house;
    if (!house) return;
    let plan: Plan | undefined;
    let isOutdoors = false;
    if (selection.kind === "area") {
      plan = house.plans.find((p) => p.rooms.some((r) => r.area === selection.id));
      const room = plan?.rooms.find((r) => r.area === selection.id);
      isOutdoors = Boolean(room?.is_outdoors);
    } else if (selection.kind === "opening") {
      const opening = house.openings.find((o) => o.id === selection.id);
      if (opening?.place) {
        plan = house.plans.find((p) => p.rooms.some((r) => r.id === opening.place?.room));
      }
    } else if (selection.kind === "light") {
      plan = house.plans.find((p) => p.items.some((i) => i.entity === selection.entity));
    } else if (selection.kind === "group") {
      const group = house.groups.find((g) => g.id === selection.id);
      if (group) {
        plan = house.plans.find((p) => p.rooms.some((r) => group.areas.includes(r.area)));
      }
    }
    if (!plan) return;
    const targetKey = isOutdoors ? `outdoors:${plan.id}` : `floor:${plan.id}`;
    if (this.viewOptions.some((o) => o.key === targetKey)) {
      this.viewKey = targetKey;
    }
  }

  private onEditBegin(): void {
    this.notice = undefined;
    this.store?.beginTransaction();
  }

  private onEditHouse({ detail }: CustomEvent<EditHouseDetail>): void {
    this.store?.updateTransaction(detail.house);
  }

  private onEditEnd(): void {
    this.store?.endTransaction();
  }

  private onEditSelect({ detail }: CustomEvent<FloorplanSelection | undefined>): void {
    this.selected = detail;
  }

  private onEditDelete({ detail }: CustomEvent<FloorplanSelection>): void {
    const house = this.store?.house;
    const planId = this.currentViewOption()?.target.planId;
    if (!house || !planId) return;
    this.notice = undefined;
    if (detail.kind === "area" && detail.roomId) {
      this.store?.edit(removeRoomFromPlan(house, planId, detail.roomId));
    } else if (detail.kind === "opening") {
      this.store?.edit(unplaceOpening(house, detail.id));
    } else if (detail.kind === "light") {
      this.store?.edit(removeLightFromPlan(house, planId, detail.entity));
    }
    this.selected = undefined;
  }

  private onLightMovedArea({ detail }: CustomEvent<LightMovedAreaDetail>): void {
    this.pendingLightMove = detail;
  }

  private dismissLightMove(): void {
    this.pendingLightMove = undefined;
  }

  private confirmLightMove(): void {
    const move = this.pendingLightMove;
    const house = this.store?.house;
    if (!move || !house) return;
    this.pendingLightMove = undefined;
    this.store?.edit(moveLightArea(house, move.entity, move.toAreaId));
    void this.attempt(() => this.activeGateway?.setEntityArea(move.entity, move.toAreaId));
  }

  private onDetailHouseEdit({ detail }: CustomEvent<House>): void {
    this.notice = undefined;
    this.store?.edit(detail);
  }

  private onScheduleDragUpdate({ detail }: CustomEvent<House>): void {
    this.store?.updateTransaction(detail);
  }

  private onScheduleResume({
    detail,
  }: CustomEvent<{ readonly kind: ScheduleKind; readonly area: string }>): void {
    void this.attempt(() => this.activeGateway?.resumeSchedule?.(detail.kind, detail.area));
  }

  private onOpenSchedule({ detail }: CustomEvent<ScheduleKind>): void {
    if (!this.store?.house?.plugins.includes("schedules")) return;
    this.scheduleInitialKind = detail;
    this.tab = "schedules";
  }

  private onPluginToggle({ detail }: CustomEvent<PluginKey>): void {
    const house = this.store?.house;
    if (!house) return;
    this.notice = undefined;
    this.store?.edit(togglePlugin(house, detail));
  }

  private onAlarmChange({ detail }: CustomEvent<string | null>): void {
    const house = this.store?.house;
    if (!house) return;
    this.notice = undefined;
    this.store?.edit(setAlarmEntity(house, detail));
  }

  private onAddRoom(): void {
    const house = this.store?.house;
    const current = this.currentViewOption();
    const areas = this.store?.currentSnapshot?.areas ?? [];
    if (!house || !current) return;
    const plan = house.plans.find((p) => p.id === current.target.planId);
    if (!plan) return;
    const placedAreas = new Set(plan.rooms.map((r) => r.area));
    const chosenArea = areas.find((a) => !placedAreas.has(a.id)) ?? areas[0];
    if (!chosenArea) return;
    const bounds = viewBounds(plan, current.target);
    const { house: next, room } = addRoomToPlan(
      house,
      plan.id,
      chosenArea.id,
      current.target.kind === "outdoors",
      bounds,
    );
    this.notice = undefined;
    this.store?.edit(next);
    this.selected = { kind: "area", id: room.area, roomId: room.id };
  }

  private onAddOpening(event: Event): void {
    const kind = (event.currentTarget as HTMLElement).dataset["kind"] as OpeningKind | undefined;
    const house = this.store?.house;
    const current = this.currentViewOption();
    if (!kind || !house || !current) return;
    const plan = house.plans.find((p) => p.id === current.target.planId);
    if (!plan) return;
    const sel = this.selected;
    const targetRoom =
      (sel?.kind === "area"
        ? plan.rooms.find((r) => r.id === sel.roomId || r.area === sel.id)
        : undefined) ??
      plan.rooms.find((r) => !r.is_outdoors) ??
      plan.rooms[0];
    if (!targetRoom) return;
    const defaultName =
      kind === "door"
        ? this.texts.new_door
        : kind === "passage"
          ? this.texts.new_passage
          : this.texts.new_window;
    const added = addOpeningToPlan(house, plan.id, kind, targetRoom.id, defaultName);
    if (!added) return;
    this.notice = undefined;
    this.store?.edit(added.house);
    this.selected = { kind: "opening", id: added.opening.id };
  }

  private onAddLightFromSelect(event: Event): void {
    const select = event.currentTarget as HTMLSelectElement;
    const entity = select.value;
    if (!entity) return;
    select.value = "";
    const house = this.store?.house;
    const current = this.currentViewOption();
    if (!house || !current) return;
    const plan = house.plans.find((p) => p.id === current.target.planId);
    if (!plan) return;
    const sel = this.selected;
    const targetRoom =
      (sel?.kind === "area"
        ? plan.rooms.find((r) => r.id === sel.roomId || r.area === sel.id)
        : undefined) ?? plan.rooms[0];
    const bounds = viewBounds(plan, current.target);
    const x = targetRoom ? targetRoom.x + targetRoom.width / 2 : bounds.x + bounds.width / 2;
    const y = targetRoom ? targetRoom.y + targetRoom.height / 2 : bounds.y + bounds.height / 2;
    this.notice = undefined;
    this.store?.edit(addLightToPlan(house, plan.id, entity, x, y, targetRoom?.area));
    this.selected = { kind: "light", entity };
  }

  private onPlaceLight({
    detail,
  }: CustomEvent<{ readonly entity: string; readonly areaId: string }>): void {
    const house = this.store?.house;
    const current = this.currentViewOption();
    if (!house || !current) return;
    const plan =
      house.plans.find((p) => p.rooms.some((r) => r.area === detail.areaId)) ??
      house.plans.find((p) => p.id === current.target.planId);
    if (!plan) return;
    const room = plan.rooms.find((r) => r.area === detail.areaId);
    const x = room ? room.x + room.width * 0.65 : 10;
    const y = room ? room.y + room.height * 0.5 : 10;
    this.notice = undefined;
    this.store?.edit(addLightToPlan(house, plan.id, detail.entity, x, y, detail.areaId));
    this.mode = "edit";
    this.selected = { kind: "light", entity: detail.entity };
  }

  private onPlaceArea({ detail }: CustomEvent<{ readonly areaId: string }>): void {
    const house = this.store?.house;
    const current = this.currentViewOption();
    if (!house || !current) return;
    const plan = house.plans.find((p) => p.id === current.target.planId);
    if (!plan) return;
    const bounds = viewBounds(plan, current.target);
    const { house: next, room } = addRoomToPlan(
      house,
      plan.id,
      detail.areaId,
      current.target.kind === "outdoors",
      bounds,
    );
    this.notice = undefined;
    this.store?.edit(next);
    this.mode = "edit";
    this.selected = { kind: "area", id: room.area, roomId: room.id };
  }

  private onPlaceOpening({ detail }: CustomEvent<{ readonly openingId: string }>): void {
    const house = this.store?.house;
    const current = this.currentViewOption();
    if (!house || !current) return;
    const placed = placeOpeningOnPlan(house, current.target.planId, detail.openingId);
    if (!placed) return;
    this.notice = undefined;
    this.store?.edit(placed.house);
    this.viewKey = `floor:${placed.planId}`;
    this.mode = "edit";
    this.selected = { kind: "opening", id: detail.openingId };
  }

  private onCreateGroup(): void {
    const house = this.store?.house;
    if (!house) return;
    const { house: next, group } = addAreaGroup(house, this.texts.new_group_name, []);
    this.notice = undefined;
    this.store?.edit(next);
    this.selected = { kind: "group", id: group.id };
  }

  private onAreaRegistryUpdate({
    detail,
  }: CustomEvent<{ readonly areaId: string; readonly changes: AreaRegistryUpdate }>): void {
    void this.attempt(() => this.activeGateway?.updateArea(detail.areaId, detail.changes));
  }

  private onEntityAreaChange({
    detail,
  }: CustomEvent<{ readonly entityId: string; readonly areaId: string | null }>): void {
    void this.attempt(() => this.activeGateway?.setEntityArea(detail.entityId, detail.areaId));
  }

  private onSuggestArea({ detail: areaId }: CustomEvent<string>): void {
    void this.attempt(async () => {
      await this.store?.suggest(areaId);
    });
  }

  private onCoverPosition({
    detail,
  }: CustomEvent<{ readonly entityId: string; readonly position: number }>): void {
    void this.attempt(() => this.activeGateway?.setCoverPosition(detail.entityId, detail.position));
  }

  private undo(): void {
    this.notice = undefined;
    this.store?.undo();
  }

  private discard(): void {
    this.notice = undefined;
    this.pendingLightMove = undefined;
    this.store?.discard();
  }

  private save(): void {
    this.runSave(false);
  }

  private saveOverwrite(): void {
    this.runSave(true);
  }

  private runSave(overwrite: boolean): void {
    this.notice = undefined;
    void this.attempt(async () => {
      const ok = await this.store?.save(overwrite);
      if (ok && !this.store?.hasChanges) {
        this.notice = { kind: "ok", text: this.texts.saved };
      }
    });
  }

  private async attempt(action: () => Promise<unknown> | undefined): Promise<void> {
    try {
      await action();
    } catch (error) {
      this.notice = { kind: "err", text: areasErrorText(this.texts, errorCode(error)) };
    }
  }
}

function isEditableTarget(event: KeyboardEvent): boolean {
  const path = typeof event.composedPath === "function" ? event.composedPath() : [event.target];
  for (const node of path) {
    if (!(node instanceof HTMLElement)) continue;
    if (node.isContentEditable) return true;
    if (node.tagName === "TEXTAREA") return true;
    if (node.tagName === "INPUT") {
      const type = (node as HTMLInputElement).type.toLowerCase();
      if (!["button", "checkbox", "radio", "range", "reset", "submit"].includes(type)) {
        return true;
      }
    }
  }
  return false;
}

declare global {
  interface HTMLElementTagNameMap {
    "room-panels-areas": RoomPanelsAreas;
  }
}
