import {
  mdiClose,
  mdiContentCopy,
  mdiFileUploadOutline,
  mdiFloorPlan,
  mdiGrid,
  mdiMapSearchOutline,
  mdiRotateRight,
  mdiTrashCanOutline,
} from "@mdi/js";
import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import type {
  AreaInfo,
  Building,
  BuildingKind,
  FloorInfo,
  FloorKind,
  GlowShape,
  Hinge,
  House,
  Opening,
  OpeningKind,
  Plan,
  PlanItem,
  PlanObject,
  PlanRoom,
  RailingKind,
  Roof,
  RoofColor,
  RoofKind,
  RoomKind,
  RoomSummary,
  Screen,
  Wall,
  WallKind,
} from "#shared/domain";
import {
  isIndoorRoom,
  isOutdoorsPlan,
  isStairs,
  offGrid,
  polygonArea,
  railingOf,
  turnBuilding,
  turnOfBuilding,
  USUAL_SLOPE,
  unassignedRoomFaces,
  updateGroundPoint,
  wallLength,
} from "#shared/house";
import { buttonReset } from "#shared/ui";
import { renderGroundPoint } from "./ground";
import {
  type InspectorCallbacks,
  renderDeviceInspector,
  renderOpeningInspector,
} from "./inspector-items";
import { renderPanelInspector, type ScreenChoice } from "./inspector-panel";
import "./roof-colors";
import "./structure";
import {
  type AreasHass,
  type AreasTexts,
  areasStyles,
  type EntitySelect,
  formatText,
} from "#shared/areas-kit";
import {
  assignFaceToRoom,
  assignItemEntity,
  attachExistingOpeningToPlan,
  duplicateObjectInPlan,
  duplicatePlanItem,
  duplicateRoofInPlan,
  linkScreen,
  removeBuilding,
  removeChimneyAt,
  removeItemFromPlan,
  removeObjectFromPlan,
  removeOpening,
  removePlan,
  removeRoofFromPlan,
  removeRoomFromPlan,
  removeWallFromPlan,
  resizeWallLengthInPlan,
  roomAt,
  unplaceOpening,
  updateBuilding,
  updateObjectInPlan,
  updateOpening,
  updatePlan,
  updatePlanItem,
  updatePlanMeta,
  updateRoofInPlan,
  updateRoomInPlan,
  updateWallInPlan,
} from "#shared/house";
import { type EditorSelection, type GroundKind, numberIn, type PlotTurn } from "./types";
import "#shared/areas-kit";

const WALL_KINDS: readonly WallKind[] = [
  "outer",
  "inner",
  "half",
  "railing",
  "fence",
  "hedge",
  "divider",
];
const GROUND_KINDS: readonly GroundKind[] = [
  "lawn",
  "terrace",
  "path",
  "driveway",
  "flowerbed",
  "gravel",
  "pool",
];
const RAILINGS: readonly RailingKind[] = ["bars", "glass", "solid", "none"];
const FLOOR_KINDS: readonly FloorKind[] = ["stone", "wood", "tiles"];
const ROOF_KINDS: readonly RoofKind[] = ["flat", "shed", "gable", "hip"];

/**
 * Right contextual inspector for the floor plan editor (bottom sheet on phones).
 * Shows ONLY properties belonging to the active selection, or calm next-step hints when nothing is selected.
 */
@customElement("rp-editor-inspector")
export class AreasEditorInspector extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        display: block;
        width: 312px;
        height: 100%;
        box-sizing: border-box;
        border-left: 1px solid var(--ba-line);
        background: var(--ba-card);
        overflow-y: auto;
      }
      .wrap {
        padding: 12px 14px 20px;
      }
      .head {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-bottom: 10px;
        padding-bottom: 8px;
        border-bottom: 1px solid var(--ba-line);
      }
      .head-title {
        flex: 1;
        min-width: 0;
        font-size: 15px;
        font-weight: 500;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .head-meta {
        color: var(--ba-sub);
        font-size: 12px;
        flex: none;
      }
      .close-btn {
        display: none;
        align-items: center;
        justify-content: center;
        width: 30px;
        height: 30px;
        border-radius: 50%;
        background: var(--ba-soft);
        --rp-icon-size: 18px;
      }
      .block {
        margin-bottom: 12px;
      }
      .block-title {
        margin-bottom: 6px;
        color: var(--ba-sub);
        font-size: 11.5px;
        font-weight: 600;
        letter-spacing: 0.02em;
      }
      .pick-list {
        display: grid;
        gap: 4px;
      }
      .pick-btn {
        display: flex;
        flex-direction: column;
        gap: 1px;
        width: 100%;
        padding: 8px 10px;
        box-sizing: border-box;
        border: 1px solid var(--ba-line);
        border-radius: 8px;
        background: var(--ba-bg);
        text-align: left;
      }
      .pick-btn:hover {
        border-color: var(--ba-pri);
      }
      .pick-btn strong {
        font-size: 13px;
        font-weight: 500;
      }
      .pick-btn small {
        color: var(--ba-sub);
        font-size: 11px;
      }
      .pick-btn.muted strong {
        color: var(--ba-pri);
      }
      .custom-name-row {
        display: flex;
        gap: 6px;
      }
      .custom-name-row .field {
        flex: 1;
        width: auto;
      }
      .field.num {
        width: 96px;
        text-align: right;
      }
      .custom-details {
        margin: 10px 0;
        padding-top: 8px;
        border-top: 1px solid var(--ba-line);
      }
      .custom-details summary {
        cursor: pointer;
        color: var(--ba-sub);
        font-size: 12.5px;
        font-weight: 500;
        padding: 4px 0;
      }
      .sub-block {
        margin-top: 8px;
      }
      .target-pair {
        display: grid;
        grid-template-columns: 1fr 1fr auto;
        gap: 4px;
        align-items: center;
        margin-bottom: 6px;
      }
      .target-pair .field {
        width: 100%;
        font-size: 12px;
      }
      .action-row {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 14px;
        margin-top: 10px;
        padding-top: 8px;
        border-top: 1px solid var(--ba-line);
      }
      .link-note {
        margin: 0 0 10px;
        padding: 7px 10px;
        border-radius: 8px;
        background: rgba(76, 175, 122, 0.14);
        color: var(--ba-ok);
        font-size: 12px;
      }
      .hint-box {
        padding: 12px;
        border: 1px solid var(--ba-line);
        border-radius: 10px;
        background: var(--ba-bg);
        margin-bottom: 12px;
      }
      .hint-box p {
        margin: 4px 0 0;
        color: var(--ba-sub);
        font-size: 12.5px;
        line-height: 1.45;
      }
      .cover-btn {
        width: 100%;
        margin-bottom: 10px;
      }
      .btn-danger {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        height: 32px;
        padding: 0 12px;
        border-radius: 16px;
        background: var(--ba-danger);
        color: #ffffff;
        font-size: 13px;
        font-weight: 500;
      }
      @media (max-width: 720px) {
        :host {
          position: fixed;
          left: 0;
          right: 0;
          bottom: 56px;
          width: auto;
          height: auto;
          max-height: 52vh;
          z-index: 25;
          border-left: 0;
          border-top: 1px solid var(--ba-line);
          border-radius: 14px 14px 0 0;
        }
        :host([data-empty="true"]) {
          display: none;
        }
        .close-btn {
          display: inline-flex;
        }
      }
    `,
  ];

  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) areas: readonly AreaInfo[] = [];
  @property({ attribute: false }) floors: readonly FloorInfo[] = [];
  @property({ attribute: false }) panels: readonly RoomSummary[] = [];
  @property({ attribute: false }) screens: readonly Screen[] = [];
  @property({ attribute: false }) planId = "";
  @property({ attribute: false }) selection?: EditorSelection;
  @property({ attribute: false }) source?: AreasHass;
  @property({ attribute: false }) texts!: AreasTexts;

  @state() private customRoomName = "";
  @state() private showEntityPicker = false;
  @state() private linkNote = "";
  @state() private confirmDeleteOpening = false;
  @state() private confirmDeletePlan = false;
  @state() private confirmDeleteBuilding = false;

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("selection")) {
      this.customRoomName = "";
      this.showEntityPicker = false;
      this.linkNote = "";
      this.confirmDeleteOpening = false;
      this.confirmDeletePlan = false;
      this.confirmDeleteBuilding = false;
    }
    this.dataset["empty"] = this.selection ? "false" : "true";
  }

  private get plan(): Plan | undefined {
    return this.house?.plans.find((p) => p.id === this.planId);
  }

  private get callbacks(): InspectorCallbacks {
    return {
      onOpeningField: (e) => this.onOpeningField(e),
      onOpeningEntity: (e) => this.onOpeningEntity(e),
      onOpeningToggle: (e) => this.onOpeningToggle(e),
      onOpeningPickExisting: (e) => this.onOpeningPickExisting(e),
      onOpeningKeepNew: () => this.onOpeningKeepNew(),
      onOpeningUnplace: () => this.onOpeningUnplace(),
      onOpeningAskDelete: () => {
        this.confirmDeleteOpening = true;
      },
      onOpeningConfirmDelete: () => this.onOpeningConfirmDelete(),
      onOpeningCancelDelete: () => {
        this.confirmDeleteOpening = false;
      },
      onEntityPick: (e) => this.onEntityPick(e),
      onToggleEntityPicker: () => {
        this.showEntityPicker = !this.showEntityPicker;
      },
      onItemField: (e) => this.onItemField(e),
      onItemShape: (e) => this.onItemShape(e),
      onRadarAddTarget: (e) => this.onRadarAddTarget(e),
      onRadarTargetChange: (e) => this.onRadarTargetChange(e),
      onRadarTargetRemove: (e) => this.onRadarTargetRemove(e),
      onDuplicate: () => this.onDuplicateSelected(),
      onDelete: () => this.onDeleteSelected(),
    };
  }

  protected override render(): TemplateResult {
    const plan = this.plan;
    if (!plan) return html``;
    const sel = this.selection;

    return html`
      <div class="wrap">
        ${sel ? this.renderSelected(plan, sel) : this.renderNothingSelected(plan)}
      </div>
    `;
  }

  private renderHeader(title: string, meta = ""): TemplateResult {
    return html`
      <div class="head">
        <span class="head-title">${title}</span>
        ${meta ? html`<span class="head-meta">${meta}</span>` : nothing}
        <button class="close-btn" aria-label=${this.texts.ed_close_inspector} @click=${this.clearSelection}>
          <rp-icon .path=${mdiClose}></rp-icon>
        </button>
      </div>
    `;
  }

  private nextStepHint(plan: Plan): string {
    const { texts } = this;
    if (isOutdoorsPlan(plan)) return texts.ed_hint_outdoors;
    if ((plan.walls ?? []).length === 0) return texts.ed_hint_draw_walls;
    if (unassignedRoomFaces(plan).length > 0) return texts.ed_hint_assign_rooms;
    return texts.ed_hint_add_items;
  }

  private renderFloorDeleteControls(plan: Plan): TemplateResult | typeof nothing {
    const canRemove = this.house.plans.filter((p) => p.building !== null).length > 1;
    if (!canRemove) return nothing;
    const { texts } = this;
    return html`
      <div class="action-row">
        <button class="lnk del" @click=${this.askDeletePlan}>
          <rp-icon .path=${mdiTrashCanOutline}></rp-icon>${texts.remove_floor}
        </button>
      </div>
      ${
        this.confirmDeletePlan
          ? html`
              <div class="banner warn-box" role="alert">
                <span>${formatText(texts.remove_floor_confirm, { name: plan.name })}</span>
                <div class="banner-actions">
                  <button class="btn-ghost" @click=${this.cancelDeletePlan}>${texts.cancel}</button>
                  <button class="btn-danger" @click=${this.confirmRemovePlan}>${texts.confirm_remove}</button>
                </div>
              </div>
            `
          : nothing
      }
    `;
  }

  private renderNothingSelected(plan: Plan): TemplateResult {
    const { texts } = this;
    const outdoors = isOutdoorsPlan(plan);
    return html`
      <div class="hint-box">
        <div class="block-title">${texts.ed_hint_next_step}</div>
        <p>${this.nextStepHint(plan)}</p>
        <p>${texts.ed_free_hint}</p>
      </div>

      <div class="block">
        <div class="block-title">${plan.name}</div>
        ${
          !outdoors
            ? html`
                <div class="row">
                  <div class="grow">${texts.name}</div>
                  <input class="field" type="text" aria-label=${texts.name} .value=${plan.name} @change=${this.onPlanName} />
                </div>
                <div class="row">
                  <div class="grow">${texts.ed_floor_ha}</div>
                  <select class="field" aria-label=${texts.ed_floor_ha} .value=${plan.floor ?? ""} @change=${this.onPlanFloor}>
                    <option value="">${texts.none}</option>
                    ${this.floors.map((f) => html`<option value=${f.id} ?selected=${f.id === plan.floor}>${f.name}</option>`)}
                  </select>
                </div>
                <div class="row">
                  <div class="grow">${texts.ed_floor_height}</div>
                  <input class="field num" type="number" min="1.8" max="6" step="0.1" aria-label=${texts.ed_floor_height} .value=${String(plan.height || 2.6)} @change=${this.onPlanHeight} />
                </div>
                <button class="lnk" data-building=${plan.building} @click=${this.openBuilding}>
                  <rp-icon .path=${mdiRotateRight}></rp-icon>${texts.ed_turn_building}
                </button>
                <button class="lnk" @click=${this.openDrawing}>
                  <rp-icon .path=${mdiFileUploadOutline}></rp-icon>${texts.scan_open}
                </button>
                ${
                  plan.picture
                    ? html`
                        <div class="row">
                          <div class="grow">${texts.scan_picture}</div>
                          <button class="lnk del" @click=${this.removePicture}>${texts.scan_picture_remove}</button>
                        </div>
                      `
                    : nothing
                }
                ${this.renderFloorDeleteControls(plan)}
              `
            : html`
                <div class="row">
                  <div class="grow">${texts.ed_north_deg}</div>
                  <input class="field num" type="number" min="0" max="359" step="5" aria-label=${texts.ed_north_deg} .value=${String(this.house.north)} @change=${this.onNorth} />
                </div>
                ${this.renderGrid()}
                <button class="lnk" @click=${this.openMap}>
                  <rp-icon .path=${mdiMapSearchOutline}></rp-icon>${texts.map_open}
                </button>
              `
        }
      </div>
    `;
  }

  /** The same plot can lie differently on the grid, whichever makes it easier to draw. */
  private renderGrid(): TemplateResult {
    const { house, texts } = this;
    const turns = new Map<number, Building>();
    for (const building of house.buildings) {
      const off = turnOfBuilding(house, building.id);
      if (off && !turns.has(off)) turns.set(off, building);
    }
    return html`
      <div class="row">
        <div class="grow">${texts.ed_grid_deg}</div>
        <input class="field num" type="number" min="-44" max="45" step="1" aria-label=${texts.ed_grid_deg} .value=${live(String(-offGrid(house.north) || 0))} @change=${this.onGrid} />
      </div>
      ${[...turns.values()].map(
        ({ id, name }) => html`
          <button class="lnk" data-building=${id} @click=${this.alignGrid}>
            <rp-icon .path=${mdiGrid}></rp-icon>${formatText(texts.ed_grid_align, { name })}
          </button>
        `,
      )}
    `;
  }

  private onGrid(event: Event): void {
    const degrees = Math.round((event.currentTarget as HTMLInputElement).valueAsNumber);
    // After a quarter turn, a grid looks the same, so it never has to turn further than half of that.
    const by = offGrid(-offGrid(this.house.north) - degrees);
    if (by) this.turnPlot(by);
    // Shows again what it was if that was no number.
    else this.requestUpdate();
  }

  private alignGrid(event: Event): void {
    const { building } = (event.currentTarget as HTMLElement).dataset;
    this.turnPlot(-(turnOfBuilding(this.house, building ?? "") ?? 0), building);
  }

  /** What maps know has to turn as well, which only the page has. */
  private turnPlot(degrees: number, building?: string): void {
    const detail: PlotTurn = { degrees, building };
    this.dispatchEvent(
      new CustomEvent<PlotTurn>("plot-turn", { detail, bubbles: true, composed: true }),
    );
  }

  private openDrawing(): void {
    this.dispatchEvent(new CustomEvent("drawing-open", { bubbles: true, composed: true }));
  }

  private removePicture(): void {
    const next = updatePlan(this.house, this.planId, ({ picture: _picture, ...plan }) => plan);
    this.emitHouse(next);
  }

  private openMap(): void {
    this.dispatchEvent(new CustomEvent("map-open", { bubbles: true, composed: true }));
  }

  private renderSelected(plan: Plan, sel: EditorSelection): TemplateResult {
    switch (sel.kind) {
      case "wall":
        return this.renderSelectedWall(plan, sel.id);
      case "face":
        return this.renderFaceAssignment(plan, sel);
      case "room":
        return this.renderSelectedRoom(plan, sel.id);
      case "opening":
        return this.renderSelectedOpening(plan, sel.id, Boolean(sel.justPlaced));
      case "item":
        return this.renderSelectedItem(plan, sel.id);
      case "object":
        return this.renderSelectedObject(plan, sel.id);
      case "roof":
        return this.renderSelectedRoof(plan, sel.id);
      case "chimney":
        return html`
          ${this.renderHeader(this.texts.obj_chimney)} ${this.renderStructure()} ${this.renderDelete()}
        `;
      case "ground":
        return this.renderSelectedGround(plan, sel.id);
      case "building":
        return this.renderBuilding(sel.id);
    }
  }

  private renderSelectedWall(plan: Plan, id: string): TemplateResult {
    const wall = plan.walls.find((w) => w.id === id);
    return wall ? this.renderWall(wall) : this.renderNothingSelected(plan);
  }

  private renderSelectedRoom(plan: Plan, id: string): TemplateResult {
    const room = plan.rooms.find((r) => r.id === id);
    return room ? this.renderRoom(room) : this.renderNothingSelected(plan);
  }

  private renderSelectedOpening(plan: Plan, id: string, justPlaced: boolean): TemplateResult {
    const opening = this.house.openings.find((o) => o.id === id);
    if (!opening) return this.renderNothingSelected(plan);
    return html`
      ${this.renderHeader(this.texts[`kind_${opening.kind}`])}
      ${renderOpeningInspector(
        this.house,
        plan,
        this.areas,
        opening,
        justPlaced,
        this.confirmDeleteOpening,
        this.source,
        this.texts,
        this.callbacks,
      )}
    `;
  }

  private renderSelectedItem(plan: Plan, id: string): TemplateResult {
    const item = plan.items.find((i) => i.id === id);
    if (!item) return this.renderNothingSelected(plan);
    if (item.kind === "panel") {
      return html`
        ${this.renderHeader(this.texts.ed_dev_panel)}
        ${renderPanelInspector(item, this.panels, this.screensFor(plan, item), this.texts, {
          ...this.callbacks,
          onPanel: (event) => this.onPanel(event),
          onScreen: (event) => this.onScreen(event),
        })}
      `;
    }
    return html`
      ${this.renderHeader(this.texts[`ed_dev_${item.kind}`])}
      ${renderDeviceInspector(
        this.house,
        plan,
        this.areas,
        item,
        this.showEntityPicker,
        this.linkNote,
        this.source,
        this.texts,
        this.callbacks,
      )}
    `;
  }

  private renderSelectedObject(plan: Plan, id: string): TemplateResult {
    const obj = plan.objects.find((o) => o.id === id);
    return obj ? this.renderObject(obj) : this.renderNothingSelected(plan);
  }

  private renderSelectedRoof(plan: Plan, id: string): TemplateResult {
    const roof = plan.roofs.find((r) => r.id === id);
    return roof ? this.renderRoof(roof) : this.renderNothingSelected(plan);
  }

  private renderSelectedGround(plan: Plan, id: string): TemplateResult {
    const point = plan.ground?.find((g) => g.id === id);
    if (!point) return this.renderNothingSelected(plan);
    return html`
      ${this.renderHeader(this.texts.ed_ground_height)}
      ${renderGroundPoint(point, this.texts, {
        onField: (event) => this.onGroundField(event),
        onDuplicate: () => this.onDuplicateSelected(),
        onDelete: () => this.onDeleteSelected(),
      })}
    `;
  }

  private onGroundField(event: Event): void {
    if (this.selection?.kind !== "ground") return;
    const value = readNumber(event);
    const prop = (event.currentTarget as HTMLElement).dataset["prop"];
    if (value === undefined || !prop) return;
    const patch = { [prop]: value };
    this.emitHouse(updateGroundPoint(this.house, this.planId, this.selection.id, patch));
  }

  private renderWall(wall: Wall): TemplateResult {
    const { texts } = this;
    const len = wallLength(wall);
    return html`
      ${this.renderHeader(texts.ed_tool_wall, `${len.toFixed(2)} m`)}
      <div class="block">
        <div class="row">
          <div class="grow">${texts.kind}</div>
          <select class="field" aria-label=${texts.kind} .value=${wall.kind} @change=${this.onWallKind}>
            ${WALL_KINDS.map((k) => html`<option value=${k} ?selected=${k === wall.kind}>${texts[`ed_wall_${k}`]}</option>`)}
          </select>
        </div>
        <div class="row">
          <div class="grow">${texts.ed_length_m}</div>
          <input
            class="field num"
            type="number"
            min="0.1"
            max="50"
            step="0.05"
            aria-label=${texts.ed_length_m}
            .value=${len.toFixed(2)}
            @change=${this.onWallLength}
          />
        </div>
      </div>
      <details class="custom-details">
        <summary>${texts.ed_customize}</summary>
        <div class="row">
          <div class="grow">${texts.ed_height_m}</div>
          <input
            class="field num"
            type="number"
            min="0"
            max="8"
            step="0.1"
            placeholder="Auto"
            .value=${wall.height !== undefined ? String(wall.height) : ""}
            @change=${this.onWallHeight}
          />
        </div>
      </details>
      <div class="action-row">
        <button class="lnk del" @click=${this.onDeleteSelected}>
          <rp-icon .path=${mdiTrashCanOutline}></rp-icon>${texts.ed_delete}
        </button>
      </div>
    `;
  }

  private renderFaceAssignment(
    plan: Plan,
    face: Extract<EditorSelection, { readonly kind: "face" }>,
  ): TemplateResult {
    const { texts } = this;
    const usedAreas = new Set(
      this.house.plans.flatMap((p) => p.rooms.map((r) => r.area)).filter(Boolean),
    );
    const unusedOnFloor = this.areas.filter(
      (a) => !usedAreas.has(a.id) && plan.floor !== null && a.floor === plan.floor,
    );
    const unusedOther = this.areas.filter(
      (a) => !usedAreas.has(a.id) && !(plan.floor !== null && a.floor === plan.floor),
    );
    const alreadyUsed = this.areas.filter((a) => usedAreas.has(a.id));

    return html`
      ${this.renderHeader(texts.ed_assign_room_title, `${face.area.toFixed(1)} m²`)}
      ${this.renderAreaPickGroup(texts.ed_assign_floor_areas, unusedOnFloor)}
      ${this.renderAreaPickGroup(texts.ed_assign_other_areas, unusedOther)}
      ${this.renderAreaPickGroup(texts.ed_assign_used_areas, alreadyUsed)}

      <div class="block">
        <div class="block-title">${texts.ed_assign_custom_name}</div>
        <div class="custom-name-row">
          <input
            class="field"
            type="text"
            placeholder=${texts.ed_assign_custom_placeholder}
            aria-label=${texts.ed_assign_custom_name}
            .value=${this.customRoomName}
            @input=${this.onCustomRoomInput}
            @keydown=${this.onCustomRoomKey}
          />
          <button
            class="btn-primary"
            ?disabled=${!this.customRoomName.trim()}
            @click=${this.assignCustomRoomName}
          >
            ${texts.add}
          </button>
        </div>
      </div>
    `;
  }

  private renderAreaPickGroup(
    title: string,
    items: readonly AreaInfo[],
  ): TemplateResult | typeof nothing {
    if (items.length === 0) return nothing;
    return html`
      <div class="block">
        <div class="block-title">${title}</div>
        <div class="pick-list">
          ${items.map(
            (area) => html`
              <button class="pick-btn" data-area=${area.id} @click=${this.assignFaceArea}>
                <strong>${area.name}</strong>
              </button>
            `,
          )}
        </div>
      </div>
    `;
  }

  private renderRoom(room: PlanRoom): TemplateResult {
    const { texts } = this;
    if (room.kind === "hole") {
      return html`
        ${this.renderHeader(texts.ed_hole, `${polygonArea(room.outline).toFixed(1)} m²`)}
        <p class="note">${texts.ed_hole_note}</p>
        ${this.renderDelete()}
      `;
    }
    const indoor = isIndoorRoom(room);
    const areaM2 = polygonArea(room.outline);
    const title = indoor
      ? (this.areas.find((a) => a.id === room.area)?.name ?? room.name ?? texts.ed_room)
      : texts[`ed_ground_${room.kind as GroundKind | "balcony"}`];

    return html`
      ${this.renderHeader(title, `${areaM2.toFixed(1)} m²`)}
      <div class="block">
        ${
          !indoor && room.kind !== "balcony"
            ? html`
                <div class="row">
                  <div class="grow">${texts.kind}</div>
                  <select class="field" aria-label=${texts.kind} .value=${room.kind} @change=${this.onRoomKind}>
                    ${GROUND_KINDS.map((k) => html`<option value=${k} ?selected=${k === room.kind}>${texts[`ed_ground_${k}`]}</option>`)}
                  </select>
                </div>
              `
            : nothing
        }
        ${room.kind === "balcony" ? this.renderChoice("railing", RAILINGS, railingOf(room)) : nothing}
        ${
          room.kind === "balcony" || room.kind === "terrace"
            ? this.renderChoice("floor", FLOOR_KINDS, room.floor ?? "stone")
            : nothing
        }
        ${!indoor && room.kind !== "balcony" ? this.renderRoomHeight(room) : nothing}
        <div class="row">
          <div class="grow">${texts.room_area}</div>
          <select class="field" aria-label=${texts.room_area} .value=${room.area ?? ""} @change=${this.onRoomArea}>
            <option value="">${texts.none}</option>
            ${this.areas.map((a) => html`<option value=${a.id} ?selected=${a.id === room.area}>${a.name}</option>`)}
          </select>
        </div>
        ${
          room.area === null
            ? html`
                <div class="row">
                  <div class="grow">${texts.name}</div>
                  <input class="field" type="text" aria-label=${texts.name} .value=${room.name ?? ""} @change=${this.onRoomName} />
                </div>
              `
            : nothing
        }
      </div>
      <div class="action-row">
        <button class="lnk del" @click=${this.onDeleteSelected}>
          <rp-icon .path=${mdiTrashCanOutline}></rp-icon>
          ${indoor ? texts.ed_unassign_room : texts.ed_delete}
        </button>
      </div>
    `;
  }

  /** Terraces and pools are level. All others follow the ground until they get a height. */
  private renderRoomHeight(room: PlanRoom): TemplateResult {
    const { texts } = this;
    const placeholder = room.kind === "terrace" ? "0" : texts.ed_ground_follows;
    return html`
      <div class="row">
        <div class="grow">${texts.ed_height_m}</div>
        <input class="field num wide" type="number" min="-50" max="50" step="0.05" data-prop="elevation" placeholder=${placeholder} aria-label=${texts.ed_height_m} .value=${room.elevation === undefined ? "" : String(room.elevation)} @change=${this.onRoomHeight} />
      </div>
      ${
        room.elevation === undefined
          ? nothing
          : html`
              <div class="row">
                <div class="grow">${texts.ed_ground_slope}</div>
                <input class="field num" type="number" min="0" max="50" step="0.1" data-prop="slope" aria-label=${texts.ed_ground_slope} .value=${String(room.slope ?? (room.kind === "terrace" ? 1 : USUAL_SLOPE))} @change=${this.onRoomHeight} />
              </div>
            `
      }
    `;
  }

  private onRoomHeight(event: Event): void {
    if (this.selection?.kind !== "room") return;
    const input = event.currentTarget as HTMLInputElement;
    const prop = input.dataset["prop"] ?? "";
    const value = readNumber(event);
    if (value === undefined && input.value) return;
    const patch = { [prop]: value };
    this.emitHouse(updateRoomInPlan(this.house, this.planId, this.selection.id, patch));
  }

  private renderChoice<K extends "railing" | "floor">(
    key: K,
    kinds: readonly NonNullable<PlanRoom[K]>[],
    chosen: NonNullable<PlanRoom[K]>,
  ): TemplateResult {
    const { texts } = this;
    return html`
      <div class="row">
        <div class="grow">${texts[`ed_${key}`]}</div>
        <select class="field" aria-label=${texts[`ed_${key}`]} data-prop=${key} .value=${chosen} @change=${this.onRoomLook}>
          ${kinds.map((kind) => html`<option value=${kind} ?selected=${kind === chosen}>${texts[`ed_${key}_${kind}` as keyof AreasTexts]}</option>`)}
        </select>
      </div>
    `;
  }

  private onRoomLook(event: Event): void {
    if (this.selection?.kind !== "room") return;
    const { value, dataset } = event.currentTarget as HTMLSelectElement;
    const patch = { [dataset["prop"] ?? ""]: value };
    this.emitHouse(updateRoomInPlan(this.house, this.planId, this.selection.id, patch));
  }

  /** Stairs and chimneys have settings of their own. */
  private renderStructure(): TemplateResult {
    return html`
      <rp-editor-structure
        .house=${this.house}
        .planId=${this.planId}
        .selection=${this.selection}
        .texts=${this.texts}
        @house-edit=${this.forwardEdit}
      ></rp-editor-structure>
    `;
  }

  private forwardEdit({ detail }: CustomEvent<House>): void {
    this.emitHouse(detail);
  }

  private renderDelete(): TemplateResult {
    return html`
      <div class="action-row">
        <button class="lnk del" @click=${this.onDeleteSelected}>
          <rp-icon .path=${mdiTrashCanOutline}></rp-icon>${this.texts.ed_delete}
        </button>
      </div>
    `;
  }

  private renderObject(obj: PlanObject): TemplateResult {
    const { texts } = this;
    const isUp = isStairs(obj.kind);
    const plan = this.house.plans.find(({ id }) => id === this.planId);
    return html`
      ${this.renderHeader(isUp ? texts.ed_tool_structure : texts[`obj_${obj.kind}`])}
      ${isUp ? this.renderStructure() : nothing}
      <div class="block">
        <div class="row">
          <div class="grow">${texts.ed_width_m}</div>
          <input class="field num" type="number" min="0.1" max="20" step="0.05" data-prop="width" .value=${obj.width.toFixed(2)} @change=${this.onObjectField} />
        </div>
        <div class="row">
          <div class="grow">${texts.ed_depth_m}</div>
          <input class="field num" type="number" min="0.1" max="20" step="0.05" data-prop="depth" .value=${obj.depth.toFixed(2)} @change=${this.onObjectField} />
        </div>
        <div class="row">
          <div class="grow">${texts.ed_angle_deg}</div>
          <input class="field num" type="number" min="0" max="359" step="15" data-prop="angle" .value=${String(obj.angle)} @change=${this.onObjectField} />
        </div>
      </div>
      <details class="custom-details">
        <summary>${texts.ed_customize}</summary>
        <div class="row">
          <div class="grow">${texts.ed_height_m}</div>
          <input class="field num" type="number" min="0.02" max="15" step="0.1" data-prop="height" .value=${String(obj.height ?? (isUp ? (plan?.height ?? 2.6) : 1))} @change=${this.onObjectField} />
        </div>
      </details>
      <div class="action-row">
        <button class="lnk" @click=${this.onDuplicateSelected}>
          <rp-icon .path=${mdiContentCopy}></rp-icon>${texts.ed_duplicate}
        </button>
        <button class="lnk del" @click=${this.onDeleteSelected}>
          <rp-icon .path=${mdiTrashCanOutline}></rp-icon>${texts.ed_delete}
        </button>
      </div>
    `;
  }

  private renderRoof(roof: Roof): TemplateResult {
    const { texts } = this;
    return html`
      ${this.renderHeader(texts.ed_canopy)}
      <div class="block">
        <div class="row">
          <div class="grow">${texts.kind}</div>
          <select class="field" aria-label=${texts.kind} data-prop="kind" .value=${roof.kind} @change=${this.onRoofField}>
            ${ROOF_KINDS.map((k) => html`<option value=${k} ?selected=${k === roof.kind}>${texts[`ed_roof_${k}`]}</option>`)}
          </select>
        </div>
        <div class="row">
          <div class="grow">${texts.ed_width_m}</div>
          <input class="field num" type="number" min="0.4" max="60" step="0.1" data-prop="width" .value=${roof.width.toFixed(2)} @change=${this.onRoofField} />
        </div>
        <div class="row">
          <div class="grow">${texts.ed_depth_m}</div>
          <input class="field num" type="number" min="0.4" max="60" step="0.1" data-prop="depth" .value=${roof.depth.toFixed(2)} @change=${this.onRoofField} />
        </div>
        <div class="row">
          <div class="grow">${texts.ed_angle_deg}</div>
          <input class="field num" type="number" min="0" max="359" step="15" data-prop="angle" .value=${String(roof.angle)} @change=${this.onRoofField} />
        </div>
        <div class="row">
          <div class="grow">${texts.ed_roof_base}</div>
          <input class="field num" type="number" min="0" max="10" step="0.1" data-prop="base" .value=${roof.base.toFixed(2)} @change=${this.onRoofField} />
        </div>
        <div class="row">
          <div class="grow">${texts.ed_roof_rise}</div>
          <input class="field num" type="number" min="0.1" max="10" step="0.1" data-prop="rise" .value=${roof.rise.toFixed(2)} @change=${this.onRoofField} />
        </div>
        <div class="row">
          <div class="grow">${texts.color}</div>
          <rp-roof-colors .color=${roof.color ?? (roof.kind === "flat" ? "gray" : "brown")} .texts=${texts} @color-change=${this.onRoofColor}></rp-roof-colors>
        </div>
        <div class="row">
          <div class="grow">${texts.ed_roof_posts}</div>
          <button
            class="sw"
            role="switch"
            aria-label=${texts.ed_roof_posts}
            aria-checked=${Boolean(roof.has_posts)}
            @click=${this.onRoofPostsToggle}
          ></button>
        </div>
      </div>
      <div class="action-row">
        <button class="lnk" @click=${this.onDuplicateSelected}>
          <rp-icon .path=${mdiContentCopy}></rp-icon>${texts.ed_duplicate}
        </button>
        <button class="lnk del" @click=${this.onDeleteSelected}>
          <rp-icon .path=${mdiTrashCanOutline}></rp-icon>${texts.ed_delete}
        </button>
      </div>
    `;
  }

  private onBuildingHeight(event: Event): void {
    const elevation = readNumber(event);
    const id = (event.currentTarget as HTMLElement).dataset["building"];
    if (elevation === undefined || !id) return;
    this.emitHouse(updateBuilding(this.house, id, { elevation }));
  }

  private renderBuilding(buildingId: string): TemplateResult {
    const { texts } = this;
    const bld = this.house.buildings.find((b) => b.id === buildingId);
    if (!bld) return html``;
    const kinds: readonly (readonly [BuildingKind, string])[] = [
      ["house", texts.ed_building_house],
      ["garage", texts.ed_building_garage],
      ["shed", texts.ed_building_shed],
      ["apartment", texts.ed_building_apartment],
    ];
    const canDelete = this.house.buildings.length > 1;
    return html`
      ${this.renderHeader(bld.name)}
      <p class="note" style="margin-top:0;margin-bottom:10px">${texts.ed_drag_building_hint}</p>
      <div class="block">
        <div class="row">
          <div class="grow">${texts.ed_building_name}</div>
          <input class="field" type="text" .value=${bld.name} @change=${this.onBuildingName} />
        </div>
        <div class="row">
          <div class="grow">${texts.ed_building_kind}</div>
          <select class="field" .value=${bld.kind} @change=${this.onBuildingKind}>
            ${kinds.map(([k, label]) => html`<option value=${k} ?selected=${k === bld.kind}>${label}</option>`)}
          </select>
        </div>
        <div class="row">
          <div class="grow">${texts.ed_angle_deg}</div>
          <input class="field num" type="number" min="-360" max="360" step="5" aria-label=${texts.ed_angle_deg} .value=${String(bld.angle ?? 0)} @change=${this.onBuildingAngle} />
        </div>
        <div class="row">
          <div class="grow">${texts.ed_building_height}</div>
          <input class="field num" type="number" min="-50" max="50" step="0.05" data-building=${bld.id} aria-label=${texts.ed_building_height} .value=${String(bld.elevation ?? 0)} @change=${this.onBuildingHeight} />
        </div>
      </div>
      <button class="btn-ghost cover-btn" data-building=${bld.id} @click=${this.onOpenBuildingGround}>
        <rp-icon .path=${mdiFloorPlan}></rp-icon>${texts.ed_open_floor}
      </button>
      ${
        canDelete
          ? html`
              <div class="action-row">
                <button class="lnk del" @click=${this.askDeleteBuilding}>
                  <rp-icon .path=${mdiTrashCanOutline}></rp-icon>${texts.ed_remove_building}
                </button>
              </div>
              ${
                this.confirmDeleteBuilding
                  ? html`
                      <div class="banner warn-box" role="alert">
                        <span>${formatText(texts.ed_remove_building_confirm, { name: bld.name })}</span>
                        <div class="banner-actions">
                          <button class="btn-ghost" @click=${this.cancelDeleteBuilding}>${texts.cancel}</button>
                          <button class="btn-danger" @click=${this.confirmRemoveBuilding}>${texts.confirm_remove}</button>
                        </div>
                      </div>
                    `
                  : nothing
              }
            `
          : nothing
      }
    `;
  }

  private emitHouse(house: House): void {
    this.dispatchEvent(new CustomEvent<House>("house-edit", { detail: house }));
  }

  private emitSelect(selection: EditorSelection | undefined): void {
    this.dispatchEvent(
      new CustomEvent<EditorSelection | undefined>("editor-select", { detail: selection }),
    );
  }

  private clearSelection(): void {
    this.emitSelect(undefined);
  }

  private onNorth(event: Event): void {
    const degrees = Math.round((event.currentTarget as HTMLInputElement).valueAsNumber);
    if (Number.isFinite(degrees))
      this.emitHouse({ ...this.house, north: ((degrees % 360) + 360) % 360 });
  }

  private onPlanName(event: Event): void {
    const name = (event.currentTarget as HTMLInputElement).value.trim();
    if (name) this.emitHouse(updatePlanMeta(this.house, this.planId, { name }));
  }

  private onPlanFloor(event: Event): void {
    const floor = (event.currentTarget as HTMLSelectElement).value || null;
    this.emitHouse(updatePlanMeta(this.house, this.planId, { floor }));
  }

  private onPlanHeight(event: Event): void {
    const val = Number((event.currentTarget as HTMLInputElement).value);
    if (Number.isFinite(val) && val >= 1.5) {
      this.emitHouse(updatePlanMeta(this.house, this.planId, { height: val }));
    }
  }

  private askDeletePlan(): void {
    this.confirmDeletePlan = true;
  }

  private cancelDeletePlan(): void {
    this.confirmDeletePlan = false;
  }

  private confirmRemovePlan(): void {
    this.confirmDeletePlan = false;
    this.emitHouse(removePlan(this.house, this.planId));
    this.clearSelection();
  }

  private onWallKind(event: Event): void {
    if (this.selection?.kind !== "wall") return;
    const kind = (event.currentTarget as HTMLSelectElement).value as WallKind;
    this.emitHouse(updateWallInPlan(this.house, this.planId, this.selection.id, { kind }));
  }

  private onWallLength(event: Event): void {
    if (this.selection?.kind !== "wall") return;
    const len = Number((event.currentTarget as HTMLInputElement).value);
    if (Number.isFinite(len) && len >= 0.1) {
      this.emitHouse(resizeWallLengthInPlan(this.house, this.planId, this.selection.id, len));
    }
  }

  private onWallHeight(event: Event): void {
    if (this.selection?.kind !== "wall") return;
    const raw = (event.currentTarget as HTMLInputElement).value.trim();
    const height = raw === "" ? undefined : Number(raw);
    if (height !== undefined && !(height > 0 && height <= 20)) {
      this.requestUpdate();
      return;
    }
    this.emitHouse(updateWallInPlan(this.house, this.planId, this.selection.id, { height }));
  }

  private assignFaceArea(event: Event): void {
    if (this.selection?.kind !== "face") return;
    const areaId = (event.currentTarget as HTMLElement).dataset["area"];
    if (!areaId) return;
    const { house, room } = assignFaceToRoom(this.house, this.planId, this.selection.outline, {
      area: areaId,
    });
    this.emitHouse(house);
    this.emitSelect({ kind: "room", id: room.id });
  }

  private onCustomRoomInput(event: Event): void {
    this.customRoomName = (event.currentTarget as HTMLInputElement).value;
  }

  private onCustomRoomKey(event: KeyboardEvent): void {
    if (event.key === "Enter") {
      event.preventDefault();
      this.assignCustomRoomName();
    }
  }

  private assignCustomRoomName(): void {
    if (this.selection?.kind !== "face") return;
    const name = this.customRoomName.trim();
    if (!name) return;
    const { house, room } = assignFaceToRoom(this.house, this.planId, this.selection.outline, {
      area: null,
      name,
    });
    this.customRoomName = "";
    this.emitHouse(house);
    this.emitSelect({ kind: "room", id: room.id });
  }

  private onRoomKind(event: Event): void {
    if (this.selection?.kind !== "room") return;
    const kind = (event.currentTarget as HTMLSelectElement).value as RoomKind;
    this.emitHouse(updateRoomInPlan(this.house, this.planId, this.selection.id, { kind }));
  }

  private onRoomArea(event: Event): void {
    if (this.selection?.kind !== "room") return;
    const area = (event.currentTarget as HTMLSelectElement).value || null;
    this.emitHouse(updateRoomInPlan(this.house, this.planId, this.selection.id, { area }));
  }

  private onRoomName(event: Event): void {
    if (this.selection?.kind !== "room") return;
    const name = (event.currentTarget as HTMLInputElement).value.trim() || undefined;
    this.emitHouse(updateRoomInPlan(this.house, this.planId, this.selection.id, { name }));
  }

  private onOpeningField(event: Event): void {
    const sel = this.selection;
    if (sel?.kind !== "opening") return;
    const el = event.currentTarget as HTMLInputElement | HTMLSelectElement;
    const prop = el.dataset["prop"];
    const opening = this.house.openings.find((o) => o.id === sel.id);
    if (!prop || !opening) return;
    const patch = openingFieldPatch(opening, prop, el.value);
    if (patch) this.emitHouse(updateOpening(this.house, opening.id, patch));
  }

  private onOpeningEntity(event: Event): void {
    if (this.selection?.kind !== "opening") return;
    const select = event.currentTarget as HTMLSelectElement;
    const field = select.dataset["field"] as "contact" | "second_contact" | "shutter" | undefined;
    if (field) {
      this.emitHouse(
        updateOpening(this.house, this.selection.id, { [field]: select.value || undefined }),
      );
    }
  }

  private onOpeningToggle(event: Event): void {
    if (this.selection?.kind !== "opening") return;
    const el = event.currentTarget as HTMLElement;
    const toggle = el.dataset["toggle"];
    const val = el.dataset["val"];
    if (!toggle || val === undefined) return;
    if (toggle === "double") {
      this.emitHouse(updateOpening(this.house, this.selection.id, { is_double: val === "1" }));
    } else if (toggle === "outwards") {
      this.emitHouse(updateOpening(this.house, this.selection.id, { opens_outwards: val === "1" }));
    } else if (toggle === "hinge") {
      this.emitHouse(updateOpening(this.house, this.selection.id, { hinge: val as Hinge }));
    } else if (toggle === "is_alarmed" || toggle === "stays_shut") {
      this.emitHouse(updateOpening(this.house, this.selection.id, { [toggle]: val === "1" }));
    }
  }

  private onOpeningPickExisting(event: Event): void {
    const sel = this.selection;
    if (sel?.kind !== "opening") return;
    const existingId = (event.currentTarget as HTMLElement).dataset["existing"];
    const current = this.house.openings.find((o) => o.id === sel.id);
    if (!existingId || !current?.place) return;
    let next = removeOpening(this.house, current.id);
    next = attachExistingOpeningToPlan(next, existingId, current.place, current.area);
    this.emitHouse(next);
    this.emitSelect({ kind: "opening", id: existingId });
  }

  private onOpeningKeepNew(): void {
    if (this.selection?.kind === "opening") {
      this.emitSelect({ kind: "opening", id: this.selection.id });
    }
  }

  private onOpeningUnplace(): void {
    if (this.selection?.kind !== "opening") return;
    this.emitHouse(unplaceOpening(this.house, this.selection.id));
    this.clearSelection();
  }

  private onOpeningConfirmDelete(): void {
    if (this.selection?.kind !== "opening") return;
    this.confirmDeleteOpening = false;
    this.emitHouse(removeOpening(this.house, this.selection.id));
    this.clearSelection();
  }

  private onEntityPick({ detail: entity }: CustomEvent<string>): void {
    if (this.selection?.kind !== "item") return;
    const res = assignItemEntity(this.house, this.planId, this.selection.id, entity);
    this.emitHouse(res.house);
    this.showEntityPicker = false;
    if (res.autoLinked && res.areaId) {
      const areaName = this.areas.find((a) => a.id === res.areaId)?.name ?? res.areaId;
      const key =
        res.autoLinked === "lights"
          ? "ed_linked_light"
          : res.autoLinked === "presence"
            ? "ed_linked_presence"
            : "ed_linked_heating";
      this.linkNote = formatText(this.texts[key], { area: areaName });
    } else {
      this.linkNote = "";
    }
  }

  private screensFor(plan: Plan, item: PlanItem): ScreenChoice {
    const area = roomAt(plan, [item.x, item.y])?.area;
    const others = this.house.plans
      .flatMap(({ items }) => items)
      .filter(({ id }) => id !== item.id);
    return {
      screens: this.screens,
      used: new Set(others.flatMap(({ screen }) => screen ?? [])),
      area: this.areas.find(({ id }) => id === area)?.name,
    };
  }

  private onScreen(event: Event): void {
    if (this.selection?.kind !== "item") return;
    const { id } = this.selection;
    const screen = this.screens.find(
      (one) => one.id === (event.currentTarget as HTMLSelectElement).value,
    );
    const house = linkScreen(this.house, this.planId, id, screen?.id);
    const item = this.plan?.items.find((one) => one.id === id);
    // It may be known already what it shows.
    const panel = item?.panel ?? screen?.panel;
    this.emitHouse(panel ? updatePlanItem(house, this.planId, id, { panel }) : house);
  }

  private onPanel(event: Event): void {
    if (this.selection?.kind !== "item") return;
    const panel = (event.currentTarget as HTMLSelectElement).value;
    if (panel)
      this.emitHouse(updatePlanItem(this.house, this.planId, this.selection.id, { panel }));
  }

  private onItemShape(event: Event): void {
    if (this.selection?.kind !== "item") return;
    const shape = (event.currentTarget as HTMLElement).dataset["shape"] as GlowShape | undefined;
    if (shape)
      this.emitHouse(updatePlanItem(this.house, this.planId, this.selection.id, { shape }));
  }

  private onItemField(event: Event): void {
    if (this.selection?.kind !== "item") return;
    const input = event.currentTarget as HTMLInputElement;
    const prop = input.dataset["prop"] as "reach" | "angle" | "direction" | "height" | undefined;
    const val = Number(input.value);
    if (!prop || !input.value || !Number.isFinite(val) || !input.reportValidity()) return;
    this.emitHouse(updatePlanItem(this.house, this.planId, this.selection.id, { [prop]: val }));
  }

  /** Radars name both sensors of a target alike, so the second one is mostly known. */
  private onRadarAddTarget(event: Event): void {
    const sel = this.selection;
    if (sel?.kind !== "item") return;
    const item = this.plan?.items.find((i) => i.id === sel.id);
    if (!item) return;
    const select = event.currentTarget as EntitySelect;
    const x = select.value;
    select.value = "";
    if (!x) return;
    const guess = x.replace(/x(?=[^x]*$)/, "y");
    const y = this.source?.states[guess] ? guess : x;
    const targets = [...(item.targets ?? []), { x, y }];
    this.emitHouse(updatePlanItem(this.house, this.planId, item.id, { targets }));
  }

  private onRadarTargetChange(event: Event): void {
    const sel = this.selection;
    if (sel?.kind !== "item") return;
    const select = event.currentTarget as EntitySelect;
    const idx = Number(select.dataset["idx"]);
    const axis = select.dataset["axis"] as "x" | "y" | undefined;
    const item = this.plan?.items.find((i) => i.id === sel.id);
    if (!item || !axis || !select.value) return;
    const targets = (item.targets ?? []).map((t, i) =>
      i === idx ? { ...t, [axis]: select.value } : t,
    );
    this.emitHouse(updatePlanItem(this.house, this.planId, item.id, { targets }));
  }

  private onRadarTargetRemove(event: Event): void {
    const sel = this.selection;
    if (sel?.kind !== "item") return;
    const idx = Number((event.currentTarget as HTMLElement).dataset["idx"]);
    const item = this.plan?.items.find((i) => i.id === sel.id);
    if (!item) return;
    const targets = (item.targets ?? []).filter((_, i) => i !== idx);
    this.emitHouse(
      updatePlanItem(this.house, this.planId, item.id, {
        targets: targets.length > 0 ? targets : undefined,
      }),
    );
  }

  private onObjectField(event: Event): void {
    if (this.selection?.kind !== "object") return;
    const input = event.currentTarget as HTMLInputElement;
    const prop = input.dataset["prop"] as "width" | "depth" | "angle" | "height" | undefined;
    const val = numberIn(input);
    if (!prop || val === undefined) return;
    this.emitHouse(updateObjectInPlan(this.house, this.planId, this.selection.id, { [prop]: val }));
  }

  private onRoofField(event: Event): void {
    if (this.selection?.kind !== "roof") return;
    const el = event.currentTarget as HTMLInputElement | HTMLSelectElement;
    const prop = el.dataset["prop"];
    if (!prop) return;
    if (prop === "kind") {
      this.emitHouse(
        updateRoofInPlan(this.house, this.planId, this.selection.id, {
          kind: el.value as RoofKind,
        }),
      );
      return;
    }
    const val = numberIn(el as HTMLInputElement);
    if (val !== undefined) {
      this.emitHouse(updateRoofInPlan(this.house, this.planId, this.selection.id, { [prop]: val }));
    }
  }

  private onRoofColor({ detail: color }: CustomEvent<RoofColor>): void {
    if (this.selection?.kind !== "roof") return;
    this.emitHouse(updateRoofInPlan(this.house, this.planId, this.selection.id, { color }));
  }

  private onRoofPostsToggle(): void {
    const sel = this.selection;
    if (sel?.kind !== "roof") return;
    const roof = this.plan?.roofs.find((r) => r.id === sel.id);
    if (!roof) return;
    this.emitHouse(
      updateRoofInPlan(this.house, this.planId, roof.id, { has_posts: !roof.has_posts }),
    );
  }

  private onBuildingAngle(event: Event): void {
    if (this.selection?.kind !== "building") return;
    const angle = Number((event.currentTarget as HTMLInputElement).value);
    if (Number.isFinite(angle)) this.emitHouse(turnBuilding(this.house, this.selection.id, angle));
  }

  private openBuilding(event: Event): void {
    const id = (event.currentTarget as HTMLElement).dataset["building"];
    if (id) this.dispatchEvent(new CustomEvent<string>("building-open", { detail: id }));
  }

  private onBuildingName(event: Event): void {
    if (this.selection?.kind !== "building") return;
    const name = (event.currentTarget as HTMLInputElement).value.trim();
    if (name) this.emitHouse(updateBuilding(this.house, this.selection.id, { name }));
  }

  private onBuildingKind(event: Event): void {
    if (this.selection?.kind !== "building") return;
    const kind = (event.currentTarget as HTMLSelectElement).value as BuildingKind;
    this.emitHouse(updateBuilding(this.house, this.selection.id, { kind }));
  }

  private onOpenBuildingGround(event: Event): void {
    const id = (event.currentTarget as HTMLElement).dataset["building"];
    if (!id) return;
    const plans = this.house.plans.filter((p) => p.building === id);
    const ground = plans.find((p) => p.level === 0) ?? plans[0];
    if (ground) {
      this.dispatchEvent(new CustomEvent<string>("plan-select", { detail: ground.id }));
    }
  }

  private askDeleteBuilding(): void {
    this.confirmDeleteBuilding = true;
  }

  private cancelDeleteBuilding(): void {
    this.confirmDeleteBuilding = false;
  }

  private confirmRemoveBuilding(): void {
    if (this.selection?.kind !== "building") return;
    this.confirmDeleteBuilding = false;
    this.emitHouse(removeBuilding(this.house, this.selection.id));
    this.clearSelection();
  }

  private onDuplicateSelected(): void {
    const sel = this.selection;
    if (!sel) return;
    if (sel.kind === "object") {
      const res = duplicateObjectInPlan(this.house, this.planId, sel.id);
      if (res) {
        this.emitHouse(res.house);
        this.emitSelect({ kind: "object", id: res.object.id });
      }
    } else if (sel.kind === "item") {
      const res = duplicatePlanItem(this.house, this.planId, sel.id);
      if (res) {
        this.emitHouse(res.house);
        this.emitSelect({ kind: "item", id: res.item.id, justPlaced: true });
      }
    } else if (sel.kind === "roof") {
      const res = duplicateRoofInPlan(this.house, this.planId, sel.id);
      if (res) {
        this.emitHouse(res.house);
        this.emitSelect({ kind: "roof", id: res.roof.id });
      }
    }
  }

  private onDeleteSelected(): void {
    const sel = this.selection;
    if (!sel) return;
    if (sel.kind === "wall") this.emitHouse(removeWallFromPlan(this.house, this.planId, sel.id));
    else if (sel.kind === "room")
      this.emitHouse(removeRoomFromPlan(this.house, this.planId, sel.id));
    else if (sel.kind === "item")
      this.emitHouse(removeItemFromPlan(this.house, this.planId, sel.id));
    else if (sel.kind === "object")
      this.emitHouse(removeObjectFromPlan(this.house, this.planId, sel.id));
    else if (sel.kind === "roof")
      this.emitHouse(removeRoofFromPlan(this.house, this.planId, sel.id));
    else if (sel.kind === "chimney")
      this.emitHouse(removeChimneyAt(this.house, this.planId, sel.id));
    this.clearSelection();
  }
}

function openingFieldPatch(
  opening: Opening,
  prop: string,
  value: string,
): Partial<Opening> | undefined {
  if (prop === "name") return { name: value.trim() || undefined };
  if (prop === "kind") {
    const kind = value as OpeningKind;
    return kind === "passage"
      ? { kind, contact: undefined, shutter: undefined, is_alarmed: undefined }
      : { kind };
  }
  if (prop === "width" && opening.place) {
    const width = Math.max(0.3, Number(value) || opening.place.width);
    return { place: { ...opening.place, width } };
  }
  const num = Number(value);
  if (prop === "sill" && num >= 0) return { sill: num };
  if (prop === "height" && num > 0) return { height: num };
  return undefined;
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-inspector": AreasEditorInspector;
  }
}

/** What somebody has entered, unless it is empty or out of range. */
function readNumber(event: Event): number | undefined {
  const input = event.currentTarget as HTMLInputElement;
  const value = Number(input.value);
  if (!input.value || !Number.isFinite(value) || !input.reportValidity()) return undefined;
  return value;
}
