import {
  mdiCheck,
  mdiGarage,
  mdiHomeOutline,
  mdiLightbulbOutline,
  mdiMotionSensor,
  mdiRedo,
  mdiThermometer,
  mdiTreeOutline,
  mdiUndo,
  mdiWindowClosedVariant,
} from "@mdi/js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { ALL_LAYERS, type FloorplanLayers, type FloorplanSelection } from "#features/floorplan";
import type { MapResult } from "#features/map-import";
import { type EditorTool, type PlotTurn, roofBuilding, roofPlanId } from "#features/plan-editor";
import type { RoomPlanDetail } from "#features/rooms";
import {
  type AreaRegistryUpdate,
  type AreasHass,
  type AreasTexts,
  areasErrorText,
  areasStyles,
  collectHouseEntityIds,
  createHouseGateway,
  errorCode,
  extractRelevantStates,
  type HouseGateway,
  haTemperatureUnit,
  type RawEntityState,
  textsFor,
} from "#shared/areas-kit";
import type {
  AreaInfo,
  Building,
  EntityStates,
  FloorInfo,
  House,
  HouseHint,
  HouseSnapshot,
  Plan,
  PluginKey,
  RoomSummary,
  ScheduleKind,
  ScheduleState,
  Screen,
} from "#shared/domain";
import {
  addAreaGroup,
  addPlan,
  applyDraftHouse,
  buildingCenter,
  ensureOutdoorsPlan,
  fillAreas,
  hasAreaSettings,
  isOutdoorsPlan,
  type PlanViewTarget,
  roofOf,
  setAlarmEntity,
  togglePlugin,
  turnPlot,
} from "#shared/house";
import { buttonReset, provideIcons, tokens } from "#shared/ui";
import { type HouseStore, sessionHouseStore } from "./house-store";
import "#features/house-overview";
import "#features/drawing-import";
import "#features/map-import";
import "#features/house-overview";
import "#features/plan-editor";
import "#features/plugins";
import "#features/rooms";
import "#features/schedules";

/** How long it says that everything is saved. */
const SAVED_TIME = 4000;

type SectionTab = "plan" | "rooms" | "schedules" | "plugins";
type ViewDimension = "2d" | "3d";

interface Notice {
  /** What is saved is only said until something changes. */
  readonly kind: "saved" | "ok" | "err";
  readonly text: string;
}

const VIEW_DIM_KEY = "rp-areas-view-dimension";

function loadViewDimension(): ViewDimension {
  try {
    return window.localStorage.getItem(VIEW_DIM_KEY) === "3d" ? "3d" : "2d";
  } catch {
    return "2d";
  }
}

function saveViewDimension(dim: ViewDimension): void {
  try {
    window.localStorage.setItem(VIEW_DIM_KEY, dim);
  } catch {
    // Ignore storage quota / private mode failures.
  }
}

/**
 * The Better Areas sidebar page (`room-panels-areas`).
 * Hosts Live (2D floorplan + on-demand 3D view + area overview/details),
 * Edit (wall-based architectural floor plan editor), Schedules, and Plugins.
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
        max-width: 1440px;
        margin: 0 auto;
        padding: 0 16px 32px;
      }
      .shell.editing {
        max-width: 100%;
        padding: 0 12px 12px;
      }
      header {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 20px;
        min-height: var(--header-height, 56px);
        margin-bottom: 12px;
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
      .done {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        min-height: 36px;
        color: var(--ba-ok);
        font-size: 13px;
        font-weight: 500;
        --rp-icon-size: 18px;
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
      .bar-left,
      .bar-right {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
      }
      .bld-group {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 2px;
        border-radius: 18px;
        background: var(--ba-soft);
      }
      .bld-tag {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 0 6px 0 10px;
        color: var(--ba-sub);
        font-size: 12px;
        font-weight: 500;
        --rp-icon-size: 15px;
      }
      .bld-sep {
        color: var(--ba-sub);
        opacity: 0.45;
      }
      .plan-pill {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        height: 30px;
        padding: 0 12px;
        border-radius: 15px;
        color: var(--ba-sub);
        font-size: 13px;
        font-weight: 500;
        white-space: nowrap;
        --rp-icon-size: 15px;
      }
      .plan-pill.standalone {
        background: var(--ba-soft);
      }
      .plan-pill[aria-pressed="true"] {
        background: var(--ba-pri);
        color: #ffffff;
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
        .plan-layout > .bar {
          grid-column: 1 / -1;
        }
        .info-grid {
          grid-template-columns: 1fr;
          margin-top: 0;
        }
      }
      @media (max-width: 720px) {
        .shell.editing {
          padding: 0;
        }
      }
      .room-map {
        --rp-3d-height: 260px;
      }
      .loading {
        padding: 40px 16px;
        color: var(--ba-sub);
        text-align: center;
      }
    `,
  ];

  @property({ type: Boolean }) narrow = false;
  /** Optional injected gateway (used in tests and previews). */
  @property({ attribute: false }) gateway?: HouseGateway;

  @state() private tab: SectionTab = "plan";
  /** The area that is open under rooms. */
  @state() private roomId?: string | undefined;
  @state() private mode: "live" | "edit" = "live";
  @state() private dimension: ViewDimension = loadViewDimension();
  @state() private house3dLoaded = false;
  @state() private activePlanId = "";
  @state() private isMapOpen = false;
  /** The floor that a drawing is taken over for. */
  @state() private drawingFor?: string | undefined;
  /** The building whose roof is open, on top of the floor that was. */
  @state() private roofId?: string | undefined;
  @state() private initialEditorTool?: EditorTool;
  @state() private editorHint = "";
  @state() private layers: FloorplanLayers = ALL_LAYERS;
  @state() private selected?: FloorplanSelection;
  @state() private notice?: Notice;
  @state() private drafting = false;
  @state() private scheduleState?: ScheduleState;
  @state() private scheduleInitialKind?: ScheduleKind;

  /** What displays on the walls can show. */
  @state() private panels: readonly RoomSummary[] = [];
  @state() private screens: readonly Screen[] = [];

  private source?: AreasHass;
  private store?: HouseStore;
  private activeGateway?: HouseGateway;
  private storeKey?: object;
  private unsubscribeSchedules?: () => void;
  private scheduleConnectToken = 0;
  private relevantStates: EntityStates = new Map();
  private relevantRaw: ReadonlyMap<string, RawEntityState | undefined> = new Map();

  set hass(source: AreasHass) {
    const before = this.source;
    this.source = source;
    if (!this.gateway && before?.connection !== source.connection) {
      this.connectGateway(this.gatewayTo(source), source.connection);
    }
    const languageChanged = before?.locale.language !== source.locale.language;
    const statesChanged = this.syncRelevantStates();
    if (languageChanged || statesChanged) this.requestUpdate();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("keydown", this);
    if (location.hash === "#schedules") this.tab = "schedules";
    if (location.hash === "#rooms") this.tab = "rooms";
    if (this.dimension === "3d") this.ensureHouse3dLoaded();
    if (this.gateway && this.activeGateway !== this.gateway) {
      this.connectGateway(this.gateway, this.gateway);
    } else if (this.store) {
      this.attachStoreListener();
      if (!this.store.isConnected) this.reconnectStore();
    } else if (!this.gateway && this.source) {
      this.connectGateway(this.gatewayTo(this.source), this.source.connection);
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
    if (event.type !== "keydown" || (this.tab === "plan" && this.mode === "edit")) return;
    const key = event as KeyboardEvent;
    if (!(key.metaKey || key.ctrlKey) || isEditableTarget(key)) return;
    const lower = key.key.toLowerCase();
    if (lower === "z" && key.shiftKey && this.store?.canRedo) {
      key.preventDefault();
      this.store.redo();
    } else if (lower === "y" && this.store?.canRedo) {
      key.preventDefault();
      this.store.redo();
    } else if (lower === "z" && !key.shiftKey && this.store?.canUndo) {
      key.preventDefault();
      this.store.undo();
    }
  }

  private ensureHouse3dLoaded(): void {
    if (this.house3dLoaded) return;
    void import("#features/house3d").then(() => {
      this.house3dLoaded = true;
    });
  }

  private attachStoreListener(): void {
    this.store?.attach(this, () => {
      this.ensureValidPlan();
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

  private gatewayTo({ connection }: AreasHass): HouseGateway {
    provideIcons((icons) =>
      connection.sendMessagePromise<Record<string, string>>({ type: "room_panels/icons", icons }),
    );
    return createHouseGateway(connection, (path, init) => this.source?.fetchWithAuth?.(path, init));
  }

  private connectGateway(gateway: HouseGateway, key: object): void {
    if (this.storeKey !== key) this.store?.release(this);
    this.disconnectSchedules();
    this.activeGateway = gateway;
    this.storeKey = key;
    this.store = sessionHouseStore(key, gateway);
    this.attachStoreListener();
    this.ensureValidPlan();
    this.syncRelevantStates();
    this.reconnectStore();
  }

  private reconnectStore(): void {
    if (!this.store) return;
    void this.store.connect().catch((error) => {
      this.notice = { kind: "err", text: areasErrorText(this.texts, errorCode(error)) };
    });
    this.connectSchedules();
    void this.loadPanels();
  }

  private async loadPanels(): Promise<void> {
    // Without them, everything else about the house still works.
    const { activeGateway: gateway } = this;
    this.panels = (await gateway?.panels?.().catch(() => undefined)) ?? this.panels;
    this.screens = (await gateway?.screens?.().catch(() => undefined)) ?? this.screens;
  }

  private connectSchedules(): void {
    this.disconnectSchedules();
    const gateway = this.activeGateway;
    if (!gateway?.subscribeSchedules) return;
    const token = ++this.scheduleConnectToken;
    void gateway
      .subscribeSchedules((scheduleState) => {
        if (token === this.scheduleConnectToken) this.scheduleState = scheduleState;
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

  private ensureValidPlan(): void {
    const plans = this.store?.house?.plans ?? [];
    if (!this.store?.house?.buildings.some((b) => b.id === this.roofId && roofOf(b)))
      this.roofId = undefined;
    if (plans.length === 0) return;
    if (plans.some((p) => p.id === this.activePlanId)) return;
    const firstIndoor = plans.find((p) => !isOutdoorsPlan(p)) ?? plans[0];
    if (firstIndoor) this.activePlanId = firstIndoor.id;
  }

  private activePlan(): Plan | undefined {
    const plans = this.store?.house?.plans ?? [];
    return plans.find((p) => p.id === this.activePlanId) ?? plans[0];
  }

  protected override render(): TemplateResult {
    const { store } = this;
    const snapshot = store?.currentSnapshot;
    const house = store?.house;
    const isEditing = this.tab === "plan" && this.mode === "edit" && (house?.plans.length ?? 0) > 0;
    return html`
      <div class="shell ${isEditing ? "editing" : ""}">
        ${this.renderHeader()}
        ${store?.hasConflict ? this.renderConflictBanner() : nothing}
        ${this.notice?.kind === "err" ? html`<div class="banner err-box" role="alert">${this.notice.text}</div>` : nothing}
        ${snapshot && house ? this.renderTab(house, snapshot) : html`<div class="loading">…</div>`}
      </div>
    `;
  }

  private renderTab(house: House, { areas, floors, hints }: HouseSnapshot): TemplateResult {
    switch (this.tab) {
      case "plan":
        return this.renderPlanTab(house, areas, floors, hints);
      case "rooms":
        return this.renderRooms(house, areas, floors);
      case "schedules":
        return this.renderSchedules(house, areas);
      case "plugins":
        return this.renderPlugins(house);
    }
  }

  private renderPlugins(house: House): TemplateResult {
    return html`
      <rp-areas-plugins
        .house=${house}
        .texts=${this.texts}
        .source=${this.source}
        @plugin-toggle=${this.onPluginToggle}
        @alarm-change=${this.onAlarmChange}
        @house-edit=${this.onDetailHouseEdit}
      ></rp-areas-plugins>
    `;
  }

  private savedManualLayerIds(): readonly string[] {
    const saved = this.store?.currentSnapshot?.house.schedules ?? [];
    return saved.filter((l) => l.condition?.kind === "manual").map((l) => l.id);
  }

  private renderSchedules(house: House, areas: readonly AreaInfo[]): TemplateResult {
    return html`
      <rp-areas-schedules
        .house=${house}
        .areas=${areas}
        .texts=${this.texts}
        .source=${this.source}
        .gateway=${this.activeGateway}
        .scheduleState=${this.scheduleState}
        .savedManualLayerIds=${this.savedManualLayerIds()}
        .hasUnsavedChanges=${Boolean(this.store?.hasChanges)}
        .initialKind=${this.scheduleInitialKind}
        @house-edit=${this.onDetailHouseEdit}
        @schedule-drag-begin=${this.onEditBegin}
        @schedule-drag-update=${this.onHouseUpdate}
        @schedule-drag-end=${this.onEditEnd}
        @schedule-resume=${this.onScheduleResume}
        @schedule-failed=${this.onScheduleFailed}
      ></rp-areas-schedules>
    `;
  }

  private renderHeader(): TemplateResult {
    const { texts, store } = this;
    const showSchedules = Boolean(store?.house?.plugins.includes("schedules"));
    return html`
      <header>
        <div class="brand">
          <ha-menu-button .hass=${this.source} .narrow=${this.narrow}></ha-menu-button>
          <span>${texts.title}</span>
        </div>
        <nav class="tabs" aria-label=${texts.title}>
          <button class="tab" aria-pressed=${this.tab === "plan"} data-tab="plan" @click=${this.selectTab}>
            ${texts.tab_plan}
          </button>
          <button class="tab" aria-pressed=${this.tab === "rooms"} data-tab="rooms" @click=${this.selectTab}>
            ${texts.tab_rooms}
          </button>
          ${
            showSchedules
              ? html`
                  <button class="tab" aria-pressed=${this.tab === "schedules"} data-tab="schedules" @click=${this.selectTab}>
                    ${texts.tab_schedules}
                  </button>
                `
              : nothing
          }
          <button class="tab" aria-pressed=${this.tab === "plugins"} data-tab="plugins" @click=${this.selectTab}>
            ${texts.tab_plugins}
          </button>
        </nav>
        <div class="header-actions">
          ${this.renderState()} ${this.renderHistory()} ${this.renderSave()}
        </div>
      </header>
    `;
  }

  /** Said where one has just pressed the button, so that nothing on the page moves. */
  private renderState(): TemplateResult {
    const { notice, store, texts } = this;
    const isDone = notice?.kind === "ok" || (notice?.kind === "saved" && !store?.hasChanges);
    // It is always there, as screen readers only read out what changes in it.
    return html`
      <span class="done" role="status">
        ${isDone ? html`<rp-icon .path=${mdiCheck}></rp-icon>${notice.text}` : nothing}
      </span>
      ${store?.hasChanges && !isDone ? html`<span class="unsaved-dot">${texts.unsaved}</span>` : nothing}
    `;
  }

  private renderHistory(): TemplateResult | typeof nothing {
    const { store, texts } = this;
    // The bar above the drawing has these buttons as well.
    const isDrawing = this.tab === "plan" && this.mode === "edit";
    if (isDrawing || !store?.hasUndoHistory) return nothing;
    return html`
      <button class="btn-ghost" ?disabled=${!store.canUndo} @click=${this.undo}>
        <rp-icon .path=${mdiUndo}></rp-icon>${texts.undo}
      </button>
      <button
        class="btn-ghost"
        ?disabled=${!store.canRedo}
        aria-label=${texts.ed_redo}
        @click=${this.redo}
      >
        <rp-icon .path=${mdiRedo}></rp-icon>
      </button>
    `;
  }

  private renderSave(): TemplateResult | typeof nothing {
    const { store, texts } = this;
    if (!store?.hasChanges) return nothing;
    return html`
      <button class="btn-ghost" ?disabled=${store.isSaving} @click=${this.discard}>
        ${texts.discard}
      </button>
      <button class="btn-primary" ?disabled=${store.isSaving} @click=${this.save}>
        ${texts.save}
      </button>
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

  private renderRooms(
    house: House,
    areas: readonly AreaInfo[],
    floors: readonly FloorInfo[],
  ): TemplateResult {
    const { roomId, dimension } = this;
    const plan = house.plans.find(({ rooms }) => rooms.some(({ area }) => area === roomId));
    return html`
      <rp-areas-rooms
        .house=${house}
        .areas=${areas}
        .floors=${floors}
        .states=${this.relevantStates}
        .panels=${this.panels}
        .scheduleState=${this.scheduleState}
        .savedManualLayerIds=${this.savedManualLayerIds()}
        .source=${this.source}
        .gateway=${this.activeGateway}
        .roomId=${roomId}
        .dimension=${dimension}
        @room-open=${this.onRoomOpen}
        @room-dimension=${this.onRoomDimension}
        @room-plan=${this.onRoomPlan}
        @room-setup=${this.onRoomSetup}
        @place-area=${this.onPlaceRoom}
        @light-toggle=${this.onLightToggle}
        @cover-position=${this.onCoverPosition}
        @house-edit=${this.onDetailHouseEdit}
        @schedule-drag-begin=${this.onEditBegin}
        @schedule-drag-update=${this.onHouseUpdate}
        @schedule-drag-end=${this.onEditEnd}
        @schedule-resume=${this.onScheduleResume}
        @schedule-failed=${this.onScheduleFailed}
      >
        ${plan && roomId ? this.renderRoomMap(house, areas, plan, roomId) : nothing}
      </rp-areas-rooms>
    `;
  }

  private renderRoomMap(
    house: House,
    areas: readonly AreaInfo[],
    plan: Plan,
    areaId: string,
  ): TemplateResult {
    return html`
      <div class="room-map" slot="map">
        ${
          this.dimension === "3d"
            ? this.render3d(house, areas, isOutdoorsPlan(plan) ? null : plan.id, {
                areaId,
                isPlain: true,
              })
            : html`
                <rp-floorplan
                  .panels=${this.panels}
                  .house=${house}
                  .areas=${areas}
                  .states=${this.relevantStates}
                  .view=${{ kind: "area", planId: plan.id, areaId } satisfies PlanViewTarget}
                  .layers=${ALL_LAYERS}
                  .temperatureUnit=${haTemperatureUnit(this.source)}
                ></rp-floorplan>
              `
        }
      </div>
    `;
  }

  private onRoomOpen({ detail }: CustomEvent<string | null>): void {
    this.roomId = detail ?? undefined;
    this.tab = "rooms";
    window.scrollTo({ top: 0 });
  }

  private onRoomDimension({ detail }: CustomEvent<ViewDimension>): void {
    this.setDimension(detail);
  }

  private onRoomPlan({ detail }: CustomEvent<RoomPlanDetail>): void {
    this.setDimension(detail.dimension);
    this.showOnPlan(detail.area);
  }

  private onRoomSetup({ detail }: CustomEvent<string>): void {
    this.showOnPlan(detail);
  }

  private showOnPlan(area: string): void {
    this.selected = { kind: "area", id: area };
    this.switchPlanForSelection(this.selected);
    this.mode = "live";
    this.tab = "plan";
  }

  private onPlaceRoom(): void {
    this.tab = "plan";
    this.onEnterEditForRoom();
  }

  private renderPlanTab(
    house: House,
    areas: readonly AreaInfo[],
    floors: readonly FloorInfo[],
    hints: readonly HouseHint[],
  ): TemplateResult {
    const { texts, store } = this;
    if (this.isMapOpen) return this.renderMap(house, floors);
    const drawn = house.plans.find(({ id }) => id === this.drawingFor);
    if (drawn) return this.renderDrawing(house, drawn);
    if (house.plans.length === 0) {
      return html`
        <rp-areas-start
          .areas=${areas}
          .busy=${this.drafting}
          .texts=${texts}
          @start-draft=${this.onStartDraft}
          @start-empty=${this.onStartEmpty}
          @map-open=${this.openMap}
        ></rp-areas-start>
      `;
    }

    const plan = this.activePlan();
    if (!plan) return html``;

    if (this.mode === "edit") {
      return html`
        <rp-plan-editor
          .house=${house}
          .surroundings=${this.store?.surroundings}
          .areas=${areas}
          .floors=${floors}
          .panels=${this.panels}
          .screens=${this.screens}
          .states=${this.relevantStates}
          .planId=${plan.id}
          .roofId=${this.roofId}
          .initialTool=${this.initialEditorTool}
          .bannerHint=${this.editorHint}
          .canUndo=${Boolean(store?.canUndo)}
          .canRedo=${Boolean(store?.canRedo)}
          .source=${this.source}
          .texts=${texts}
          @house-edit=${this.onDetailHouseEdit}
          @edit-begin=${this.onEditBegin}
          @edit-update=${this.onHouseUpdate}
          @edit-end=${this.onEditEnd}
          @plan-change=${this.onEditorPlanChange}
          @editor-undo=${this.undo}
          @editor-redo=${this.redo}
          @editor-done=${this.onEditorDone}
          @map-open=${this.openMap}
          @plot-turn=${this.turnPlot}
          @drawing-open=${this.openDrawing}
        ></rp-plan-editor>
      `;
    }

    const outdoors = isOutdoorsPlan(plan);
    const is3d = this.dimension === "3d" || this.roofId !== undefined;
    const target: PlanViewTarget = { kind: outdoors ? "outdoors" : "floor", planId: plan.id };
    const viewName = outdoors ? texts.view_outdoors : plan.name;

    return html`
      <section class="plan-layout">
        <div class="bar">
          <div class="bar-left">${this.renderLivePlanSwitcher(house, plan)}</div>
          <div class="bar-right">
            <span class="seg" role="group" aria-label="2D / 3D">
              <button aria-pressed=${!is3d} data-dim="2d" @click=${this.selectDimension}>
                ${texts.ed_view_2d}
              </button>
              <button aria-pressed=${is3d} data-dim="3d" @click=${this.selectDimension}>
                ${texts.ed_view_3d}
              </button>
            </span>
            <span class="seg" role="group">
              <button aria-pressed="true" data-mode="live" @click=${this.selectMode}>
                ${texts.mode_live}
              </button>
              <button aria-pressed="false" data-mode="edit" @click=${this.selectMode}>
                ${texts.mode_edit}
              </button>
            </span>
          </div>
        </div>

        <div class="plan-left">
          ${
            is3d
              ? this.render3d(house, areas, outdoors || this.roofId ? null : plan.id, {
                  ...(this.selected?.kind === "area" && { areaId: this.selected.id }),
                })
              : html`
                  <rp-floorplan
                    .panels=${this.panels}
                    .house=${house}
                    .areas=${areas}
                    .states=${this.relevantStates}
                    .view=${target}
                    .layers=${this.layers}
                    .selected=${this.selected}
                    .temperatureUnit=${haTemperatureUnit(this.source)}
                    @light-toggle=${this.onLightToggle}
                    @item-select=${this.onItemSelect}
                    @room-select=${this.onRoomSelect}
                    @opening-select=${this.onOpeningSelect}
                    @plan-background-tap=${this.clearSelection}
                  ></rp-floorplan>
                  ${this.renderLayerChips(house)}
                `
          }
        </div>

        <div class="info-grid">
          ${
            this.selected
              ? html`
                  <rp-areas-detail
                    .screens=${this.screens}
                    @button-press=${this.onButtonPress}
                    .panels=${this.panels}
                    .house=${house}
                    .areas=${areas}
                    .states=${this.relevantStates}
                    .planId=${plan.id}
                    .selected=${this.selected}
                    .texts=${texts}
                    .source=${this.source}
                    .hasOccupancy=${Boolean(store?.currentSnapshot?.has_occupancy)}
                    @select-item=${this.onSelectItem}
                    @house-edit=${this.onDetailHouseEdit}
                    @house-edit-update=${this.onHouseUpdate}
                    @edit-begin=${this.onEditBegin}
                    @edit-end=${this.onEditEnd}
                    @area-registry-update=${this.onAreaRegistryUpdate}
                    @entity-area-change=${this.onEntityAreaChange}
                    @room-open=${this.onRoomOpen}
                    @suggest-area=${this.onSuggestArea}
                    @place-light=${this.onEnterEditForPlacement}
                    @place-opening=${this.onEnterEditForOpening}
                    @cover-position=${this.onCoverPosition}
                    @open-schedule=${this.onOpenSchedule}
                  ></rp-areas-detail>
                `
              : html`
                  <rp-areas-overview
                    .house=${house}
                    .areas=${areas}
                    .hints=${hints}
                    .states=${this.relevantStates}
                    .view=${target}
                    .viewName=${viewName}
                    .texts=${texts}
                    .source=${this.source}
                    @select-item=${this.onSelectItem}
                    @areas-fill=${this.onFillAreas}
                    @create-group=${this.onCreateGroup}
                    @entity-area-change=${this.onEntityAreaChange}
                    @place-area=${this.onEnterEditForRoom}
                    @place-opening=${this.onEnterEditForOpening}
                    @open-schedule=${this.onOpenSchedule}
                  ></rp-areas-overview>
                `
          }
        </div>
      </section>
    `;
  }

  private renderMap(house: House, floors: readonly FloorInfo[]): TemplateResult {
    return html`
      <rp-map-import
        .house=${house}
        .floors=${floors}
        .surroundings=${this.store?.surroundings}
        .gateway=${this.activeGateway}
        .latitude=${this.source?.config?.latitude}
        .longitude=${this.source?.config?.longitude}
        .texts=${this.texts}
        @map-apply=${this.applyMap}
        @map-close=${this.closeMap}
        @surroundings-forget=${this.forgetSurroundings}
      ></rp-map-import>
    `;
  }

  private renderDrawing(house: House, plan: Plan): TemplateResult {
    return html`
      <rp-drawing-import
        .house=${house}
        .plan=${plan}
        .gateway=${this.activeGateway}
        .source=${this.source}
        .texts=${this.texts}
        @drawing-apply=${this.applyDrawing}
        @drawing-close=${this.closeDrawing}
      ></rp-drawing-import>
    `;
  }

  private openDrawing(): void {
    this.drawingFor = this.activePlanId;
    this.notice = undefined;
  }

  private closeDrawing(): void {
    this.drawingFor = undefined;
  }

  private applyDrawing({ detail }: CustomEvent<House>): void {
    this.store?.edit(detail);
    this.drawingFor = undefined;
    this.initialEditorTool = "select";
    this.editorHint = "";
  }

  private openMap(): void {
    this.isMapOpen = true;
    this.notice = undefined;
  }

  private turnPlot({ detail }: CustomEvent<PlotTurn>): void {
    const { store } = this;
    const house = store?.house;
    if (!store || !house) return;
    this.notice = undefined;
    const building = detail.building ?? house.buildings[0]?.id ?? "";
    const center = buildingCenter(house, building) ?? { x: 0, y: 0 };
    const plot = turnPlot({ house, surroundings: store.surroundings }, detail.degrees, center);
    // Without anything from a map, there is nothing to store about it either.
    store.edit(plot.house, plot.surroundings ?? undefined);
  }

  private closeMap(): void {
    this.isMapOpen = false;
  }

  private applyMap({ detail }: CustomEvent<MapResult>): void {
    this.store?.edit(detail.house, detail.surroundings);
    this.fillNewHouse();
    this.isMapOpen = false;
    this.roofId = undefined;
    this.selected = undefined;
    this.ensureValidPlan();
    const outdoors = detail.house.plans.find(({ building }) => building === null);
    if (outdoors) this.activePlanId = outdoors.id;
    this.mode = "live";
    this.dimension = "3d";
    this.ensureHouse3dLoaded();
    this.notice = { kind: "ok", text: this.texts.map_applied };
  }

  private forgetSurroundings(): void {
    this.isMapOpen = false;
    const house = this.store?.house;
    if (house) this.store?.edit({ ...house }, null);
  }

  /** One floor, or everything from outside. */
  private render3d(
    house: House,
    areas: readonly AreaInfo[],
    planId: string | null,
    { areaId, isPlain = false }: { readonly areaId?: string; readonly isPlain?: boolean } = {},
  ) {
    if (!this.house3dLoaded) return html`<div class="loading">…</div>`;
    return html`
      <rp-areas-3d
        .panels=${this.panels}
        .house=${house}
        .areas=${areas}
        .states=${this.relevantStates}
        .planId=${planId}
        .areaId=${areaId}
        .isPlain=${isPlain}
        .surroundings=${this.store?.surroundings}
        .texts=${this.texts}
        .source=${this.source}
        @light-toggle=${this.onLightToggle}
        @item-select=${this.onItemSelect}
      ></rp-areas-3d>
    `;
  }

  private renderLivePlanSwitcher(house: House, active: Plan): TemplateResult {
    const buildings = house.buildings ?? [];
    const outdoorsPlan = house.plans.find((p) => isOutdoorsPlan(p));
    const orphanPlans = house.plans.filter(
      (p) => !isOutdoorsPlan(p) && !buildings.some((b) => b.id === p.building),
    );
    return html`
      ${buildings.map((building) => this.renderBuildingPills(house, building, active.id))}
      ${
        orphanPlans.length > 0
          ? html`
              <span class="seg" role="group">
                ${orphanPlans.map(
                  (plan) => html`
                    <button
                      aria-pressed=${plan.id === active.id}
                      data-plan=${plan.id}
                      @click=${this.selectLivePlan}
                    >
                      ${plan.name}
                    </button>
                  `,
                )}
              </span>
            `
          : nothing
      }
      ${
        outdoorsPlan
          ? html`
              <button
                class="plan-pill standalone"
                aria-pressed=${!this.roofId && outdoorsPlan.id === active.id}
                data-plan=${outdoorsPlan.id}
                @click=${this.selectLivePlan}
              >
                <rp-icon .path=${mdiTreeOutline}></rp-icon>
                ${this.texts.view_outdoors}
              </button>
            `
          : nothing
      }
    `;
  }

  private renderBuildingPills(
    house: House,
    building: Building,
    activeId: string,
  ): TemplateResult | typeof nothing {
    const plans = house.plans
      .filter((p) => p.building === building.id)
      .sort((a, b) => a.level - b.level);
    if (plans.length === 0) return nothing;
    const icon = building.kind === "garage" ? mdiGarage : mdiHomeOutline;
    const showName = (house.buildings?.length ?? 0) > 1;
    return html`
      <div class="bld-group" role="group" aria-label=${building.name}>
        ${
          showName
            ? html`
                <span class="bld-tag">
                  <rp-icon .path=${icon}></rp-icon>
                  <span>${building.name}</span>
                  <span class="bld-sep" aria-hidden="true">›</span>
                </span>
              `
            : nothing
        }
        ${plans.map(
          (plan) => html`
            <button
              class="plan-pill"
              aria-pressed=${!this.roofId && plan.id === activeId}
              data-plan=${plan.id}
              @click=${this.selectLivePlan}
            >
              ${plan.name}
            </button>
          `,
        )}
        ${
          roofOf(building)
            ? html`
                <button
                  class="plan-pill"
                  aria-pressed=${building.id === this.roofId}
                  data-plan=${roofPlanId(building.id)}
                  @click=${this.selectLivePlan}
                >
                  ${this.texts.ed_tool_roof}
                </button>
              `
            : nothing
        }
      </div>
    `;
  }

  private renderLayerChips(house: House): TemplateResult {
    const { texts } = this;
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
    // Once more goes back to all of them.
    if (tab === "rooms" && this.tab === "rooms") this.roomId = undefined;
    this.tab = tab;
    this.notice = undefined;
  }

  private selectLivePlan(event: Event): void {
    const planId = (event.currentTarget as HTMLElement).dataset["plan"];
    if (!planId) return;
    this.openPlan(planId);
  }

  private openPlan(id: string): void {
    this.roofId = roofBuilding(id);
    if (this.roofId) this.ensureHouse3dLoaded();
    else this.activePlanId = id;
    this.selected = undefined;
  }

  private selectDimension(event: Event): void {
    const dim = (event.currentTarget as HTMLElement).dataset["dim"] as ViewDimension | undefined;
    if (dim) this.setDimension(dim);
  }

  private setDimension(dim: ViewDimension): void {
    this.dimension = dim;
    // A roof can only be seen from outside.
    if (dim === "2d") this.roofId = undefined;
    saveViewDimension(dim);
    if (dim === "3d") this.ensureHouse3dLoaded();
  }

  private selectMode(event: Event): void {
    const mode = (event.currentTarget as HTMLElement).dataset["mode"] as
      | "live"
      | "edit"
      | undefined;
    if (!mode) return;
    this.mode = mode;
    if (mode === "edit") {
      const plan = this.activePlan();
      this.initialEditorTool = plan && (plan.walls ?? []).length === 0 ? "wall" : "select";
      this.editorHint =
        plan && (plan.walls ?? []).length === 0 ? this.texts.ed_empty_wall_hint : "";
    } else {
      this.editorHint = "";
    }
  }

  private onEditorDone(): void {
    this.mode = "live";
    this.editorHint = "";
    this.selected = undefined;
  }

  private onEditorPlanChange({ detail: planId }: CustomEvent<string>): void {
    this.openPlan(planId);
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
        this.ensureValidPlan();
        this.initialEditorTool = "wall";
        this.editorHint = this.texts.ed_empty_wall_hint;
        this.mode = "edit";
        this.selected = undefined;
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
    const { house: next, plan } = addPlan(house, {
      name: first?.name ?? this.texts.default_floor_name,
      floor: first?.id ?? null,
    });
    this.notice = undefined;
    this.store?.edit(next);
    this.fillNewHouse();
    this.activePlanId = plan.id;
    this.roofId = undefined;
    this.initialEditorTool = "wall";
    this.editorHint = this.texts.ed_empty_wall_hint;
    this.mode = "edit";
    this.selected = undefined;
  }

  /** Whatever one starts with, Home Assistant already knows what is in the areas. */
  private fillNewHouse(): void {
    void this.attempt(async () => {
      const drafted = await this.activeGateway?.draft();
      const house = this.store?.house;
      if (drafted && house && !hasAreaSettings(house)) this.store?.edit(fillAreas(house, drafted));
    });
  }

  /** Because somebody asked for it, also if some of it is there already. */
  private onFillAreas(): void {
    void this.attempt(async () => {
      const drafted = await this.activeGateway?.draft();
      const house = this.store?.house;
      if (!drafted || !house) return;
      const filled = fillAreas(house, drafted);
      const isNew =
        filled.openings.length > house.openings.length ||
        JSON.stringify(filled.areas) !== JSON.stringify(house.areas);
      if (isNew) this.store?.edit(filled);
      const { fill_done, fill_nothing } = this.texts;
      this.notice = { kind: "ok", text: isNew ? fill_done : fill_nothing };
    });
  }

  private onEnterEditForRoom(): void {
    this.roofId = undefined;
    this.initialEditorTool = "select";
    this.editorHint = "";
    this.mode = "edit";
  }

  private onEnterEditForOpening({ detail }: CustomEvent<{ readonly openingId: string }>): void {
    this.roofId = undefined;
    const opening = this.store?.house?.openings.find((o) => o.id === detail.openingId);
    this.initialEditorTool =
      opening?.kind === "door" || opening?.kind === "garage" || opening?.kind === "passage"
        ? "door"
        : "window";
    this.editorHint = "";
    this.mode = "edit";
  }

  private onEnterEditForPlacement(): void {
    this.roofId = undefined;
    this.initialEditorTool = "device";
    this.editorHint = "";
    this.mode = "edit";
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

  private onItemSelect({
    detail,
  }: CustomEvent<{ readonly itemId?: string; readonly entity?: string }>): void {
    if (detail.itemId) {
      this.selected = { kind: "item", id: detail.itemId };
    } else if (detail.entity) {
      this.selected = { kind: "light", entity: detail.entity };
    }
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
    if (detail) this.switchPlanForSelection(detail);
  }

  private switchPlanForSelection(selection: FloorplanSelection): void {
    const house = this.store?.house;
    if (!house) return;
    let plan: Plan | undefined;
    if (selection.kind === "area") {
      plan = house.plans.find((p) => p.rooms.some((r) => r.area === selection.id));
    } else if (selection.kind === "opening") {
      const opening = house.openings.find((o) => o.id === selection.id);
      if (opening?.place) {
        plan = house.plans.find((p) => p.id === opening.place?.plan);
      }
    } else if (selection.kind === "light") {
      plan = house.plans.find((p) => p.items.some((i) => i.entity === selection.entity));
    } else if (selection.kind === "item") {
      plan = house.plans.find((p) => p.items.some((i) => i.id === selection.id));
    } else if (selection.kind === "group") {
      const group = house.groups.find((g) => g.id === selection.id);
      if (group) {
        plan = house.plans.find((p) =>
          p.rooms.some((r) => r.area !== null && group.areas.includes(r.area)),
        );
      }
    }
    if (plan) {
      this.activePlanId = plan.id;
      this.roofId = undefined;
    }
  }

  private onEditBegin(): void {
    this.notice = undefined;
    this.store?.beginTransaction();
  }

  private onHouseUpdate({ detail }: CustomEvent<House>): void {
    this.store?.updateTransaction(detail);
  }

  private onEditEnd(): void {
    this.store?.endTransaction();
  }

  private onDetailHouseEdit({ detail }: CustomEvent<House>): void {
    this.notice = undefined;
    this.store?.edit(detail);
  }

  private onScheduleFailed({ detail }: CustomEvent<unknown>): void {
    this.notice = { kind: "err", text: areasErrorText(this.texts, errorCode(detail)) };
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

  private onButtonPress({ detail }: CustomEvent<string>): void {
    void this.attempt(() => this.activeGateway?.pressButton?.(detail));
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

  private redo(): void {
    this.notice = undefined;
    this.store?.redo();
  }

  private discard(): void {
    this.notice = undefined;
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
        const notice: Notice = { kind: "saved", text: this.texts.saved };
        this.notice = notice;
        window.setTimeout(() => {
          if (this.notice === notice) this.notice = undefined;
        }, SAVED_TIME);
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

  /** Ensures an outdoors plan exists when invoked programmatically. */
  ensureOutdoors(): Plan | undefined {
    const house = this.store?.house;
    if (!house) return undefined;
    const { house: next, plan } = ensureOutdoorsPlan(house, this.texts.view_outdoors);
    if (next !== house) this.store?.edit(next);
    return plan;
  }
}

function isEditableTarget(event: KeyboardEvent): boolean {
  const path = typeof event.composedPath === "function" ? event.composedPath() : [event.target];
  for (const node of path) {
    if (!(node instanceof HTMLElement)) continue;
    if (node.isContentEditable) return true;
    if (node.tagName === "TEXTAREA" || node.tagName === "SELECT") return true;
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
