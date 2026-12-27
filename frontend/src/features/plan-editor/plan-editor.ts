import { css, html, LitElement, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { type AreasHass, type AreasTexts, areasStyles } from "#shared/areas-kit";
import type {
  AreaInfo,
  Building,
  BuildingKind,
  EntityStates,
  FloorInfo,
  House,
  Plan,
  PlanItem,
  PlanObject,
  Roof,
  RoomSummary,
  Screen,
  Surroundings,
} from "#shared/domain";
import {
  addBuilding,
  addItemToPlan,
  addObjectToPlan,
  addPlan,
  addRoofToPlan,
  chimneysOn,
  duplicateGroundPoint,
  duplicateObjectInPlan,
  duplicatePlanItem,
  duplicateRoofInPlan,
  ensureOutdoorsPlan,
  isOutdoorsPlan,
  moveBuildingPlans,
  moveWallInPlan,
  type NewFloor,
  nudgeOpening,
  removeChimneyAt,
  removeGroundPoint,
  removeItemFromPlan,
  removeObjectFromPlan,
  removeRoofFromPlan,
  removeRoomFromPlan,
  removeWallFromPlan,
  roundMm,
  unassignedRoomFaces,
  unplaceOpening,
  updateGroundPoint,
  updateObjectInPlan,
  updateOpening,
  updatePlanItem,
} from "#shared/house";
import { buttonReset } from "#shared/ui";
import type { AreasPlanCanvas } from "./canvas";
import type { AreasEditorToolbar } from "./toolbar";
import {
  DEFAULT_TOOL_STATE,
  type EditorSelection,
  type EditorTool,
  type EditorToolState,
} from "./types";
import "./inspector";
import type { EditorRoof } from "./roof";
import "./compass";
import "./roof";
import "./toolbar";
import "./topbar";
import "./canvas";
import { changeRect, rectOf } from "./canvas-helpers";

type ClipboardEntry =
  | { readonly kind: "object"; readonly data: PlanObject }
  | { readonly kind: "item"; readonly data: PlanItem }
  | { readonly kind: "roof"; readonly data: Roof };

const FLOOR_ONLY_TOOLS = new Set<EditorTool>(["door", "window", "structure", "furniture"]);

const SHORTCUT_TOOLS: Readonly<Record<string, EditorTool>> = {
  v: "select",
  w: "wall",
  d: "door",
  n: "window",
  t: "structure",
  i: "device",
  l: "device",
  f: "furniture",
  o: "outdoors",
  k: "roof",
};

/**
 * Full architectural floor plan editor workspace:
 * Top switcher bar (buildings / floors / outdoors / + / undo / redo / Done),
 * left tool rail with visual flyouts (bottom bar on phones), interactive SVG canvas,
 * and right contextual inspector (bottom sheet on phones).
 */
@customElement("rp-plan-editor")
export class AreasPlanEditor extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        display: flex;
        flex-direction: column;
        width: 100%;
        height: calc(100vh - 108px);
        min-height: 520px;
        border: 1px solid var(--ba-line);
        border-radius: 12px;
        background: var(--ba-bg);
        overflow: hidden;
      }
      .workspace {
        flex: 1;
        min-height: 0;
        display: grid;
        grid-template-columns: 68px minmax(0, 1fr) 312px;
        grid-template-rows: minmax(0, 1fr);
        position: relative;
      }
      .stage {
        position: relative;
        min-width: 0;
        min-height: 0;
        overflow: hidden;
      }
      @media (max-width: 720px) {
        :host {
          height: calc(100vh - 76px);
          min-height: 440px;
          border-radius: 0;
          border-left: 0;
          border-right: 0;
        }
        .workspace {
          display: flex;
          flex-direction: column;
        }
        .stage {
          flex: 1;
          order: 1;
        }
        rp-editor-toolbar {
          order: 2;
          flex: none;
        }
      }
    `,
  ];

  @property({ attribute: false }) surroundings?: Surroundings | null | undefined;
  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) areas: readonly AreaInfo[] = [];
  @property({ attribute: false }) floors: readonly FloorInfo[] = [];
  /** What displays on the walls can show. */
  @property({ attribute: false }) panels: readonly RoomSummary[] = [];
  /** The displays that can be linked to them. */
  @property({ attribute: false }) screens: readonly Screen[] = [];
  @property({ attribute: false }) states: EntityStates = new Map();
  @property({ attribute: false }) planId = "";
  /** The building whose roof is open instead of a floor. */
  @property({ attribute: false }) roofId?: string | undefined;
  @property({ attribute: false }) initialTool?: EditorTool;
  @property({ attribute: false }) bannerHint = "";
  @property({ type: Boolean }) canUndo = false;
  @property({ type: Boolean }) canRedo = false;
  @property({ attribute: false }) source?: AreasHass;
  @property({ attribute: false }) texts!: AreasTexts;

  @state() private toolState: EditorToolState = DEFAULT_TOOL_STATE;
  @state() private selection?: EditorSelection;

  @query("rp-plan-canvas") private canvasEl?: AreasPlanCanvas;
  @query("rp-editor-toolbar") private toolbarEl?: AreasEditorToolbar;

  @query("rp-editor-roof") private roofEl?: EditorRoof;

  private clipboard?: ClipboardEntry;
  /** To be selected once outdoors is open. */
  private nextBuilding?: string | undefined;

  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("keydown", this);
    window.addEventListener("keyup", this);
    window.addEventListener("blur", this);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener("keydown", this);
    window.removeEventListener("keyup", this);
    window.removeEventListener("blur", this);
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("initialTool") && this.initialTool) {
      this.toolState = { ...this.toolState, active: this.initialTool };
    }
    if (changed.has("planId")) {
      const id = this.nextBuilding;
      this.selection = id ? { kind: "building", id } : undefined;
      if (id) this.toolState = { ...this.toolState, active: "select" };
      this.nextBuilding = undefined;
      this.reconcileToolForPlan();
    }
    if (changed.has("house") && this.selection && !this.isThere(this.selection))
      this.selection = undefined;
    if (changed.has("roofId") && this.roofId) {
      this.selection = undefined;
      void import("#features/house3d");
    }
  }

  private get plan(): Plan | undefined {
    return this.house?.plans.find((p) => p.id === this.planId);
  }

  /** Whether what is selected still exists, as it may just have been undone. */
  private isThere(selection: EditorSelection): boolean {
    const { house, plan } = this;
    const has = (list: readonly { readonly id: string }[] | undefined, id: string): boolean =>
      list?.some((entry) => entry.id === id) ?? false;
    switch (selection.kind) {
      case "wall":
        return has(plan?.walls, selection.id);
      case "room":
        return has(plan?.rooms, selection.id);
      case "item":
        return has(plan?.items, selection.id);
      case "object":
        return has(plan?.objects, selection.id);
      case "roof":
        return has(plan?.roofs, selection.id);
      case "chimney":
        return has(plan && chimneysOn(house, plan), selection.id);
      case "ground":
        return has(plan?.ground, selection.id);
      case "building":
        return has(house.buildings, selection.id);
      case "opening":
        return house.openings.some(
          ({ id, place }) => id === selection.id && place?.plan === this.planId,
        );
      case "face":
        return has(plan && unassignedRoomFaces(plan), selection.faceId);
    }
  }

  private reconcileToolForPlan(): void {
    const plan = this.plan;
    if (!plan) return;
    const outdoors = isOutdoorsPlan(plan);
    let next = this.toolState;
    if (outdoors && FLOOR_ONLY_TOOLS.has(next.active)) {
      next = { ...next, active: "select" };
    }
    if (outdoors && next.outdoors.kind === "balcony") {
      next = { ...next, outdoors: { kind: "ground", ground: "lawn", mode: "rect" } };
    }
    if (!outdoors && next.outdoors.kind !== "balcony") {
      next = { ...next, outdoors: { kind: "balcony" } };
    }
    if (outdoors && !["half", "railing", "fence", "hedge"].includes(next.wall)) {
      next = { ...next, wall: "fence" };
    }
    if (next !== this.toolState) this.toolState = next;
  }

  handleEvent(event: Event): void {
    if (event.type === "blur") {
      this.canvasEl?.releaseKeys();
      return;
    }
    if (event.type === "keyup") {
      this.canvasEl?.handleEditorKeyUp(event as KeyboardEvent);
      return;
    }
    if (event.type === "keydown") {
      this.onKeyDown(event as KeyboardEvent);
    }
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (isEditableTarget(event)) return;
    if (this.handleHistoryKey(event)) return;
    if (this.roofId) {
      if (this.roofEl?.handleKey(event)) event.preventDefault();
      return;
    }
    if (this.handleCopyKey(event)) return;
    if (event.key === "Escape") {
      this.handleEscape(event);
      return;
    }
    if (this.canvasEl?.handleEditorKeyDown(event)) {
      event.preventDefault();
      return;
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      if (this.selection) {
        event.preventDefault();
        this.deleteSelection();
      }
      return;
    }
    if (this.handleArrowNudge(event) || this.handleTurn(event)) return;
    this.handleToolShortcut(event);
  }

  private handleHistoryKey(event: KeyboardEvent): boolean {
    if (!event.metaKey && !event.ctrlKey) return false;
    const key = event.key.toLowerCase();
    if (key === "z" && event.shiftKey) {
      event.preventDefault();
      this.emitRedo();
      return true;
    }
    if (key === "y") {
      event.preventDefault();
      this.emitRedo();
      return true;
    }
    if (key === "z") {
      event.preventDefault();
      this.emitUndo();
      return true;
    }
    return false;
  }

  private handleCopyKey(event: KeyboardEvent): boolean {
    if (!event.metaKey && !event.ctrlKey) return false;
    const key = event.key.toLowerCase();
    if (key === "d" && this.selection) {
      event.preventDefault();
      this.duplicateSelection();
      return true;
    }
    if (key === "c" && this.selection) {
      this.copySelection();
      return true;
    }
    if (key === "v" && this.clipboard) {
      event.preventDefault();
      this.pasteClipboard();
      return true;
    }
    return false;
  }

  private handleEscape(event: KeyboardEvent): void {
    event.preventDefault();
    if (this.canvasEl?.cancelActiveDrawing()) return;
    if (this.toolbarEl?.hasOpenFlyout) {
      this.toolbarEl.closeFlyout();
      return;
    }
    if (this.toolState.active !== "select") {
      this.toolState = { ...this.toolState, active: "select" };
      return;
    }
    this.selection = undefined;
  }

  private handleToolShortcut(event: KeyboardEvent): void {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const tool = SHORTCUT_TOOLS[event.key.toLowerCase()];
    if (!tool) return;
    const plan = this.plan;
    if (plan && isOutdoorsPlan(plan) && FLOOR_ONLY_TOOLS.has(tool)) return;
    event.preventDefault();
    this.toolbarEl?.closeFlyout();
    this.canvasEl?.cancelActiveDrawing();
    this.toolState = { ...this.toolState, active: tool };
  }

  /** By a quarter, back with the shift key. */
  private handleTurn(event: KeyboardEvent): boolean {
    const { selection: sel, plan } = this;
    if (event.key.toLowerCase() !== "r" || event.metaKey || event.ctrlKey || !plan) return false;
    if (sel?.kind !== "object" && sel?.kind !== "roof" && sel?.kind !== "chimney") return false;
    const rect = rectOf(this.house, plan.id, sel.kind, sel.id);
    if (!rect) return false;
    event.preventDefault();
    const angle = (rect.angle + (event.shiftKey ? 270 : 90)) % 360;
    this.emitHouse(changeRect(this.house, plan.id, sel.kind, sel.id, { angle }));
    return true;
  }

  private handleArrowNudge(event: KeyboardEvent): boolean {
    const sel = this.selection;
    if (!sel) return false;
    const step = event.shiftKey ? 0.5 : 0.1;
    let dx = 0;
    let dy = 0;
    if (event.key === "ArrowLeft") dx = -step;
    else if (event.key === "ArrowRight") dx = step;
    else if (event.key === "ArrowUp") dy = -step;
    else if (event.key === "ArrowDown") dy = step;
    else return false;

    event.preventDefault();
    const next = this.nudgeSelected(sel, dx, dy, step);
    if (next) this.emitHouse(next);
    return true;
  }

  private nudgeSelected(
    sel: EditorSelection,
    dx: number,
    dy: number,
    step: number,
  ): House | undefined {
    const plan = this.plan;
    if (!plan) return undefined;
    switch (sel.kind) {
      case "wall":
        return moveWallInPlan(this.house, plan.id, sel.id, dx, dy, { snapRadius: 0 });
      case "building":
        return moveBuildingPlans(this.house, sel.id, dx, dy);
      case "item":
        return this.nudgeItem(plan, sel.id, dx, dy);
      case "object":
      case "roof":
      case "chimney": {
        const rect = rectOf(this.house, plan.id, sel.kind, sel.id);
        const place = rect && { x: roundMm(rect.x + dx), y: roundMm(rect.y + dy) };
        return place && changeRect(this.house, plan.id, sel.kind, sel.id, place);
      }
      case "ground":
        return this.nudgeGround(plan, sel.id, dx, dy);
      case "opening":
        return this.nudgeSelectedOpening(plan, sel.id, dx !== 0 ? dx : dy, step);
      default:
        return undefined;
    }
  }

  private nudgeItem(plan: Plan, id: string, dx: number, dy: number): House | undefined {
    const item = plan.items.find((i) => i.id === id);
    return item
      ? updatePlanItem(this.house, plan.id, id, {
          x: roundMm(item.x + dx),
          y: roundMm(item.y + dy),
        })
      : undefined;
  }

  private nudgeGround(plan: Plan, id: string, dx: number, dy: number): House | undefined {
    const point = plan.ground?.find((g) => g.id === id);
    if (!point) return undefined;
    const place = { x: roundMm(point.x + dx), y: roundMm(point.y + dy) };
    return updateGroundPoint(this.house, plan.id, id, place);
  }

  private nudgeSelectedOpening(
    plan: Plan,
    id: string,
    delta: number,
    step: number,
  ): House | undefined {
    const opening = this.house.openings.find((o) => o.id === id);
    if (!opening) return undefined;
    const moved = nudgeOpening(plan, this.house.openings, opening, delta > 0 ? step : -step);
    return moved ? updateOpening(this.house, opening.id, { place: moved }) : undefined;
  }

  private deleteSelection(): void {
    const sel = this.selection;
    if (!sel) return;
    const planId = this.planId;
    let next: House | undefined;
    if (sel.kind === "wall") next = removeWallFromPlan(this.house, planId, sel.id);
    else if (sel.kind === "room") next = removeRoomFromPlan(this.house, planId, sel.id);
    else if (sel.kind === "opening") next = unplaceOpening(this.house, sel.id);
    else if (sel.kind === "item") next = removeItemFromPlan(this.house, planId, sel.id);
    else if (sel.kind === "object") next = removeObjectFromPlan(this.house, planId, sel.id);
    else if (sel.kind === "roof") next = removeRoofFromPlan(this.house, planId, sel.id);
    else if (sel.kind === "chimney") next = removeChimneyAt(this.house, planId, sel.id);
    else if (sel.kind === "ground") next = removeGroundPoint(this.house, planId, sel.id);
    if (next) this.emitHouse(next);
    this.selection = undefined;
  }

  private duplicateSelection(): void {
    const sel = this.selection;
    if (!sel) return;
    if (sel.kind === "object") {
      const res = duplicateObjectInPlan(this.house, this.planId, sel.id);
      if (res) {
        this.emitHouse(res.house);
        this.selection = { kind: "object", id: res.object.id };
      }
    } else if (sel.kind === "item") {
      const res = duplicatePlanItem(this.house, this.planId, sel.id);
      if (res) {
        this.emitHouse(res.house);
        this.selection = { kind: "item", id: res.item.id, justPlaced: true };
      }
    } else if (sel.kind === "roof") {
      const res = duplicateRoofInPlan(this.house, this.planId, sel.id);
      if (res) {
        this.emitHouse(res.house);
        this.selection = { kind: "roof", id: res.roof.id };
      }
    } else if (sel.kind === "ground") {
      const res = duplicateGroundPoint(this.house, this.planId, sel.id);
      if (res) {
        this.emitHouse(res.house);
        this.selection = { kind: "ground", id: res.point.id };
      }
    }
  }

  private copySelection(): void {
    const sel = this.selection;
    const plan = this.plan;
    if (!sel || !plan) return;
    if (sel.kind === "object") {
      const obj = plan.objects.find((o) => o.id === sel.id);
      if (obj) this.clipboard = { kind: "object", data: obj };
    } else if (sel.kind === "item") {
      const item = plan.items.find((i) => i.id === sel.id);
      if (item) this.clipboard = { kind: "item", data: item };
    } else if (sel.kind === "roof") {
      const roof = plan.roofs.find((r) => r.id === sel.id);
      if (roof) this.clipboard = { kind: "roof", data: roof };
    }
  }

  private pasteClipboard(): void {
    const clip = this.clipboard;
    if (!clip) return;
    if (clip.kind === "object") {
      const o = clip.data;
      const res = addObjectToPlan(
        this.house,
        this.planId,
        o.kind,
        roundMm(o.x + 0.5),
        roundMm(o.y + 0.5),
        o.angle,
      );
      const resized = updateObjectInPlan(res.house, this.planId, res.object.id, {
        width: o.width,
        depth: o.depth,
      });
      this.emitHouse(resized);
      this.selection = { kind: "object", id: res.object.id };
    } else if (clip.kind === "item") {
      const i = clip.data;
      const res = addItemToPlan(
        this.house,
        this.planId,
        i.kind,
        roundMm(i.x + 0.5),
        roundMm(i.y + 0.5),
        { shape: i.shape },
      );
      const patched = updatePlanItem(res.house, this.planId, res.item.id, {
        reach: i.reach,
        angle: i.angle,
        direction: i.direction,
        height: i.height,
      });
      this.emitHouse(patched);
      this.selection = { kind: "item", id: res.item.id, justPlaced: true };
    } else if (clip.kind === "roof") {
      const { id: _id, ...rest } = clip.data;
      const res = addRoofToPlan(this.house, this.planId, {
        ...rest,
        x: roundMm(rest.x + 0.5),
        y: roundMm(rest.y + 0.5),
      });
      this.emitHouse(res.house);
      this.selection = { kind: "roof", id: res.roof.id };
    }
  }

  protected override render(): TemplateResult {
    const plan = this.plan;
    const outdoors = plan ? isOutdoorsPlan(plan) : false;
    const building = plan?.building
      ? this.house.buildings.find((b) => b.id === plan.building)
      : undefined;

    return html`
      <rp-editor-topbar
        .house=${this.house}
        .floors=${this.floors}
        .activePlanId=${this.planId}
        .roofId=${this.roofId}
        .canUndo=${this.canUndo}
        .canRedo=${this.canRedo}
        .texts=${this.texts}
        @plan-select=${this.onPlanSelect}
        @add-floor=${this.onAddFloor}
        @add-building=${this.onAddBuilding}
        @editor-undo=${this.emitUndo}
        @editor-redo=${this.emitRedo}
        @editor-done=${this.emitDone}
      ></rp-editor-topbar>

      ${this.roofId ? this.renderRoof(this.roofId) : this.renderWorkspace(outdoors, building)}
    `;
  }

  private renderRoof(building: string): TemplateResult {
    return html`
      <rp-editor-roof
        .house=${this.house}
        .areas=${this.areas}
        .states=${this.states}
        .buildingId=${building}
        .texts=${this.texts}
        @house-edit=${this.forwardHouseEdit}
        @edit-begin=${this.forwardSimple}
        @edit-update=${this.forwardHouseUpdate}
        @edit-end=${this.forwardSimple}
      ></rp-editor-roof>
    `;
  }

  private renderWorkspace(outdoors: boolean, building: Building | undefined): TemplateResult {
    return html`
      <div class="workspace">
        <rp-editor-toolbar
          .toolState=${this.toolState}
          .isOutdoors=${outdoors}
          .buildingKind=${building?.kind ?? null}
          .texts=${this.texts}
          @tool-change=${this.onToolChange}
        ></rp-editor-toolbar>

        <div class="stage">
          <rp-plan-canvas
            .house=${this.house}
            .surroundings=${this.surroundings}
            .areas=${this.areas}
            .states=${this.states}
            .planId=${this.planId}
            .toolState=${this.toolState}
            .selection=${this.selection}
            .bannerHint=${this.bannerHint}
            .texts=${this.texts}
            @house-edit=${this.forwardHouseEdit}
            @edit-begin=${this.forwardSimple}
            @edit-update=${this.forwardHouseUpdate}
            @edit-end=${this.forwardSimple}
            @editor-select=${this.onSelect}
            @canvas-interact=${this.onCanvasInteract}
            @tool-done=${this.onToolDone}
            @editor-undo=${this.emitUndo}
          ></rp-plan-canvas>
          <rp-editor-compass
            .north=${(((this.house.north - (building?.angle ?? 0)) % 360) + 360) % 360}
            .isFixed=${!outdoors}
            .texts=${this.texts}
            @north-begin=${this.beginNorth}
            @north-change=${this.changeNorth}
            @north-end=${this.endNorth}
          ></rp-editor-compass>
        </div>

        <rp-editor-inspector
          .panels=${this.panels}
          .screens=${this.screens}
          .house=${this.house}
          .areas=${this.areas}
          .floors=${this.floors}
          .planId=${this.planId}
          .selection=${this.selection}
          .source=${this.source}
          .texts=${this.texts}
          @house-edit=${this.forwardHouseEdit}
          @editor-select=${this.onSelect}
          @plan-select=${this.onPlanSelect}
          @building-open=${this.onBuildingOpen}
        ></rp-editor-inspector>
      </div>
    `;
  }

  private onPlanSelect({ detail: planId }: CustomEvent<string>): void {
    this.toolbarEl?.closeFlyout();
    if (planId === "__outdoors__") {
      const { house: next, plan } = ensureOutdoorsPlan(this.house, this.texts.view_outdoors);
      if (next !== this.house) this.emitHouse(next);
      this.dispatchEvent(new CustomEvent<string>("plan-change", { detail: plan.id }));
      return;
    }
    this.dispatchEvent(new CustomEvent<string>("plan-change", { detail: planId }));
  }

  private onBuildingOpen({ detail: id }: CustomEvent<string>): void {
    this.nextBuilding = id;
    const { house, plan } = ensureOutdoorsPlan(this.house, this.texts.view_outdoors);
    if (house !== this.house) this.emitHouse(house);
    this.dispatchEvent(new CustomEvent<string>("plan-change", { detail: plan.id }));
  }

  private beginNorth(): void {
    this.dispatchEvent(new CustomEvent("edit-begin"));
  }

  private changeNorth({ detail: north }: CustomEvent<number>): void {
    const detail = { ...this.house, north };
    this.dispatchEvent(new CustomEvent<House>("edit-update", { detail }));
  }

  private endNorth(): void {
    this.dispatchEvent(new CustomEvent("edit-end"));
  }

  private onToolDone(): void {
    this.toolState = { ...this.toolState, active: "select" };
  }

  private onAddFloor({ detail }: CustomEvent<NewFloor>): void {
    const { house: next, plan } = addPlan(this.house, detail);
    this.emitHouse(next);
    // With walls, only what differs is left to draw.
    const active = plan.walls.length > 0 ? "select" : "wall";
    this.toolState = { ...this.toolState, active, wall: "outer" };
    this.dispatchEvent(new CustomEvent<string>("plan-change", { detail: plan.id }));
  }

  private onAddBuilding({
    detail,
  }: CustomEvent<{ readonly name: string; readonly kind: BuildingKind }>): void {
    const { house: next, plan } = addBuilding(
      this.house,
      detail.name,
      detail.kind,
      this.texts.default_floor_name,
    );
    this.emitHouse(next);
    this.toolState = { ...this.toolState, active: "wall", wall: "outer" };
    this.dispatchEvent(new CustomEvent<string>("plan-change", { detail: plan.id }));
  }

  private onToolChange({ detail }: CustomEvent<EditorToolState>): void {
    this.canvasEl?.cancelActiveDrawing();
    this.toolState = detail;
  }

  private onSelect({ detail }: CustomEvent<EditorSelection | undefined>): void {
    this.selection = detail;
  }

  private onCanvasInteract(): void {
    this.toolbarEl?.closeFlyout();
  }

  private emitHouse(house: House): void {
    this.dispatchEvent(new CustomEvent<House>("house-edit", { detail: house }));
  }

  private forwardHouseEdit({ detail }: CustomEvent<House>): void {
    this.emitHouse(detail);
  }

  private forwardHouseUpdate({ detail }: CustomEvent<House>): void {
    this.dispatchEvent(new CustomEvent<House>("edit-update", { detail }));
  }

  private forwardSimple(event: Event): void {
    this.dispatchEvent(new CustomEvent(event.type));
  }

  private emitUndo(): void {
    this.dispatchEvent(new CustomEvent("editor-undo"));
  }

  private emitRedo(): void {
    this.dispatchEvent(new CustomEvent("editor-redo"));
  }

  private emitDone(): void {
    this.toolbarEl?.closeFlyout();
    this.dispatchEvent(new CustomEvent("editor-done"));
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
    "rp-plan-editor": AreasPlanEditor;
  }
}
