import { mdiFitToScreenOutline, mdiMinus, mdiPlus } from "@mdi/js";
import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { type AreasTexts, areasStyles } from "#shared/areas-kit";
import type {
  AreaInfo,
  EntityStates,
  House,
  ObjectKind,
  Plan,
  PlanPoint,
  Surroundings,
  WallKind,
} from "#shared/domain";
import {
  addBalconyToPlan,
  addChimney,
  addGroundPoint,
  addGroundToPlan,
  addItemToPlan,
  addObjectToPlan,
  addRoofToPlan,
  addWallRectToPlan,
  addWallToPlan,
  type Box,
  buildingCenter,
  buildingSilhouettes,
  clamp,
  connectWallsInPlan,
  distPlan,
  findOpeningPlacement,
  type Ground,
  type GroundBox,
  groundOf,
  insertGroundVertex,
  isIndoorRoom,
  isOutdoorsPlan,
  LEVEL,
  neighborFloor,
  onLot,
  type Point,
  placeNewOpeningOnPlan,
  planOpenings,
  type RoomFace,
  roundMm,
  snapBalconyToWall,
  snapGrid,
  snapWallPoint,
  unassignedRoomFaces,
  viewBounds,
} from "#shared/house";
import { buttonReset } from "#shared/ui";
import {
  applyCanvasDrag,
  buildPlacedRoof,
  buildPlacementGhost,
  type Camera,
  coord,
  type DragMode,
  placeOfObject,
  type RectTarget,
  rectOf,
} from "./canvas-helpers";
import {
  type CanvasRenderContext,
  type DrawingGhost,
  niceScaleBar,
  renderGhostLayer,
  renderGridSvg,
  renderGroundsLayer,
  renderItemsLayer,
  renderObjectsLayer,
  renderPicture,
  renderRoofsLayer,
  renderRoomsAndFacesLayer,
  renderSelectionGrips,
  renderSilhouettesLayer,
  renderThroughLayer,
  renderUnderlaySvg,
  renderWallsAndOpeningsLayer,
} from "./canvas-render";
import { renderContours, renderGroundPoints } from "./ground";
import {
  type EditorSelection,
  type EditorToolState,
  itemKindOfDevice,
  openingKindOfDoor,
  type StructureVariant,
} from "./types";

const MIN_SCALE = 14;
const MAX_SCALE = 260;
const BASE_SCALE = 56;

/**
 * Interactive architectural floor plan canvas for Edit mode.
 * Supports fine 0.5 m / 5 m grid, wheel/pinch/button zoom, pan, wall chaining & rectangles,
 * exact length typing, snapping guides, unassigned face buttons, and direct manipulation grips.
 */
@customElement("rp-plan-canvas")
export class AreasPlanCanvas extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        position: relative;
        display: block;
        width: 100%;
        height: 100%;
        min-height: 360px;
        overflow: hidden;
        background: var(--ba-bg);
        user-select: none;
        -webkit-user-select: none;
      }
      .canvas-svg {
        display: block;
        width: 100%;
        height: 100%;
        touch-action: none;
        cursor: crosshair;
      }
      .canvas-svg.select-cursor {
        cursor: default;
      }
      .canvas-svg.pan-cursor {
        cursor: grab;
      }
      .canvas-svg.panning {
        cursor: grabbing;
      }
      .grid-minor {
        stroke: var(--ba-line);
        stroke-opacity: 0.45;
        stroke-width: 0.8;
        fill: none;
      }
      .grid-major {
        stroke: var(--ba-line);
        stroke-opacity: 0.95;
        stroke-width: 1.1;
        fill: none;
      }
      .underlay-room {
        fill: rgba(127, 127, 127, 0.05);
      }
      .underlay-wall {
        stroke: rgba(127, 127, 127, 0.24);
        stroke-linecap: round;
      }
      .ed-room-fill {
        fill: var(--ba-card);
        stroke: transparent;
        stroke-width: 1.5;
      }
      .ed-room-fill.selected {
        stroke: var(--ba-pri);
        stroke-width: 2;
      }
      .unassigned-face {
        stroke: rgba(127, 127, 127, 0.22);
        stroke-width: 1;
        cursor: pointer;
      }
      .unassigned-face.selected {
        stroke: var(--ba-pri);
        stroke-width: 2;
      }
      .q-pill {
        fill: var(--ba-card);
        stroke: var(--ba-line);
        stroke-width: 1.4;
        cursor: pointer;
      }
      .q-pill.selected,
      .face-question:hover .q-pill {
        stroke: var(--ba-pri);
        fill: rgba(3, 155, 229, 0.14);
      }
      .q-text {
        fill: var(--ba-pri);
        font-weight: 600;
      }
      .plan-label {
        fill: var(--ba-fg);
        font-weight: 500;
      }
      .room-meta {
        fill: var(--ba-sub);
        font-weight: 400;
      }
      .building-name {
        fill: var(--ba-sub);
      }
      .silhouette-fill {
        fill: var(--ba-card);
        fill-opacity: 0.78;
      }
      .hit-building {
        cursor: grab;
      }
      .fp-obj-fill {
        fill: rgba(127, 127, 127, 0.1);
        stroke: var(--ba-sub);
        stroke-opacity: 0.65;
        stroke-width: 1.1;
        stroke-linejoin: round;
        stroke-linecap: round;
      }
      .fp-obj-detail {
        fill: none;
        stroke: var(--ba-sub);
        stroke-opacity: 0.55;
        stroke-width: 1;
        stroke-linejoin: round;
        stroke-linecap: round;
      }
      .wall-line {
        stroke: #8f939b;
        stroke-linecap: round;
      }
      .wall-line.straight {
        stroke-linecap: square;
      }
      .wall-outer {
        stroke: #6d7179;
      }
      .wall-inner {
        stroke: #858991;
      }
      .wall-hedge {
        stroke: #5f8f63;
      }
      .wall-divider {
        stroke: var(--ba-pri);
        stroke-opacity: 0.65;
      }
      .wall-sel {
        stroke: var(--ba-pri);
        stroke-width: 2.4;
        stroke-linecap: round;
      }
      .hit-stroke {
        stroke: transparent;
        fill: none;
        cursor: pointer;
      }
      .hit-fill {
        fill: transparent;
        stroke: none;
        cursor: pointer;
      }
      .opening-gap {
        fill: var(--ba-card);
      }
      .sash-leaf {
        stroke-width: 0.06;
        stroke-linecap: round;
        fill: none;
      }
      .sash-arc {
        stroke-width: 0.03;
        stroke-opacity: 0.45;
        fill: none;
      }
      .item-circle {
        fill: var(--ba-card);
        stroke: var(--ba-fg);
        stroke-opacity: 0.65;
        stroke-width: 1.6;
        cursor: pointer;
      }
      .item-circle.unbound {
        stroke-dasharray: 4 3;
        stroke: var(--ba-pri);
        stroke-opacity: 0.9;
      }
      .item-circle.selected {
        stroke: var(--ba-pri);
        stroke-width: 2.2;
        fill: rgba(3, 155, 229, 0.14);
      }
      .item-icon-path {
        fill: var(--ba-fg);
      }
      .ed-cone {
        fill: var(--ba-pri);
        fill-opacity: 0.12;
        stroke: var(--ba-pri);
        stroke-opacity: 0.55;
        stroke-width: 1.3;
        pointer-events: none;
      }
      .radar-dot {
        fill: #4caf7a;
        stroke: #ffffff;
        stroke-width: 1.4;
      }
      .roof-rect {
        fill: rgba(127, 127, 127, 0.08);
        stroke: var(--ba-sub);
        stroke-width: 1.4;
        stroke-dasharray: 6 4;
        cursor: pointer;
      }
      .roof-rect.selected {
        stroke: var(--ba-pri);
        fill: rgba(3, 155, 229, 0.1);
      }
      .contour {
        fill: none;
        stroke: var(--ba-sub);
        stroke-width: 1;
        opacity: 0.45;
      }
      .contour-text {
        fill: var(--ba-sub);
        opacity: 0.8;
      }
      .ground-point {
        cursor: move;
      }
      .ground-hit {
        fill: transparent;
      }
      .ground-mark {
        fill: var(--ba-card);
        stroke: var(--ba-fg);
        stroke-width: 1.5;
      }
      .ground-point.selected .ground-mark {
        fill: var(--ba-pri);
        stroke: var(--ba-pri);
      }
      .ground-reach {
        fill: rgba(3, 155, 229, 0.06);
        stroke: var(--ba-pri);
        stroke-width: 1.2;
        stroke-dasharray: 4 4;
        pointer-events: none;
      }
      .ground-text {
        fill: var(--ba-fg);
        font-weight: 500;
      }
      .roof-ridge {
        stroke: var(--ba-sub);
        stroke-width: 1.1;
        stroke-dasharray: 4 3;
        fill: none;
        pointer-events: none;
      }
      .sel-outline {
        fill: none;
        stroke: var(--ba-pri);
        stroke-width: 1.8;
        cursor: pointer;
      }
      .grip-hit {
        fill: transparent;
        cursor: grab;
      }
      .grip-dot {
        fill: #ffffff;
        stroke: var(--ba-pri);
        stroke-width: 2;
        pointer-events: none;
      }
      .grip-dot.rot {
        fill: var(--ba-pri);
        stroke: #ffffff;
      }
      .grip-dot.insert {
        fill: var(--ba-card);
        stroke: var(--ba-pri);
        stroke-opacity: 0.7;
        stroke-dasharray: 2 2;
      }
      .rot-stem {
        stroke: var(--ba-pri);
        stroke-width: 1.3;
        pointer-events: none;
      }
      .ghost-line {
        stroke: var(--ba-pri);
        stroke-width: 2.2;
        stroke-linecap: round;
        fill: none;
      }
      .ghost-rect {
        fill: rgba(3, 155, 229, 0.08);
        stroke: var(--ba-pri);
        stroke-width: 2;
      }
      .snap-guide {
        stroke: var(--ba-pri);
        stroke-opacity: 0.55;
        stroke-width: 1;
        stroke-dasharray: 4 4;
      }
      .snap-ring {
        fill: none;
        stroke: var(--ba-pri);
        stroke-width: 1.8;
      }
      .dim-pill {
        fill: var(--ba-pri);
      }
      .dim-text {
        fill: #fff;
        font-weight: 500;
      }
      .hint-pill {
        position: absolute;
        top: 10px;
        left: 50%;
        transform: translateX(-50%);
        max-width: calc(100% - 24px);
        padding: 5px 12px;
        border: 1px solid var(--ba-line);
        border-radius: 16px;
        background: var(--ba-card);
        color: var(--ba-sub);
        font-size: 12px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        pointer-events: none;
      }
      .scale-bar {
        position: absolute;
        left: 12px;
        bottom: 12px;
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 3px;
        pointer-events: none;
        color: var(--ba-sub);
        font-size: 11px;
        font-weight: 500;
      }
      .scale-line {
        height: 5px;
        border-left: 1.5px solid var(--ba-sub);
        border-right: 1.5px solid var(--ba-sub);
        border-bottom: 1.5px solid var(--ba-sub);
        box-sizing: border-box;
      }
      .zoom-bar {
        position: absolute;
        right: 12px;
        bottom: 12px;
        display: inline-flex;
        align-items: center;
        gap: 2px;
        padding: 3px;
        border: 1px solid var(--ba-line);
        border-radius: 18px;
        background: var(--ba-card);
      }
      .zoom-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 30px;
        height: 28px;
        padding: 0 6px;
        border-radius: 14px;
        color: var(--ba-fg);
        font-size: 12px;
        font-weight: 500;
        --rp-icon-size: 16px;
      }
      .zoom-btn:hover {
        background: var(--ba-soft);
      }
    `,
  ];

  @property({ attribute: false }) surroundings?: Surroundings | null | undefined;
  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) areas: readonly AreaInfo[] = [];
  @property({ attribute: false }) states: EntityStates = new Map();
  @property({ attribute: false }) planId = "";
  @property({ attribute: false }) toolState!: EditorToolState;
  @property({ attribute: false }) selection?: EditorSelection;
  @property({ attribute: false }) texts!: AreasTexts;
  @property({ type: String }) bannerHint = "";

  @state() private cam: Camera = { cx: 5, cy: 4, scale: BASE_SCALE };
  @state() private viewportW = 800;
  @state() private viewportH = 600;
  @state() private ghost?: DrawingGhost;
  @state() private spaceHeld = false;
  /** What there was when the first finger came down. */
  private beforeTouch?:
    | {
        readonly house: House;
        readonly anchor: PlanPoint | undefined;
        readonly points: readonly PlanPoint[];
      }
    | undefined;
  @state() private isPanning = false;

  @query(".canvas-svg") private svgEl?: SVGSVGElement;

  private chainAnchor?: PlanPoint;
  private polyPoints: PlanPoint[] = [];
  private typedLength = "";
  private lastHoverWorld?: Point;
  private drag?: DragMode;
  private dragMoved = false;
  private activePointers = new Map<number, Point>();
  private pinchStart?: { readonly dist: number; readonly mid: Point; readonly cam: Camera };
  private fittedPlanId = "";
  private resizeObs?: ResizeObserver;

  override connectedCallback(): void {
    super.connectedCallback();
    this.resizeObs = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width < 10 || rect.height < 10) return;
      this.viewportW = rect.width;
      this.viewportH = rect.height;
      if (this.fittedPlanId !== this.planId) {
        this.fitToView();
      }
    });
    this.resizeObs.observe(this);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.resizeObs?.disconnect();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("house") || changed.has("surroundings"))
      this.ground = groundOf(onLot(this.house), this.surroundings);
    if (changed.has("planId") && this.planId !== this.fittedPlanId) {
      this.cancelActiveDrawing();
      this.fitToView();
    }
    if (changed.has("toolState")) {
      const prev = changed.get("toolState") as EditorToolState | undefined;
      if (prev && (prev.active !== this.toolState.active || prev.wall !== this.toolState.wall)) {
        this.cancelActiveDrawing();
      }
    }
  }

  private ground: Ground = LEVEL;

  private get plan(): Plan | undefined {
    return this.house?.plans.find((p) => p.id === this.planId);
  }

  /** A little more than what has been drawn. */
  private groundBox(plan: Plan): GroundBox {
    const view = { kind: "outdoors", planId: plan.id } as const;
    const { x, y, width, height } = viewBounds(plan, view, this.house, true);
    return { x0: x - 10, y0: y - 10, x1: x + width + 10, y1: y + height + 10 };
  }

  private get viewBox(): Box {
    const w = this.viewportW / this.cam.scale;
    const h = this.viewportH / this.cam.scale;
    return { x: this.cam.cx - w / 2, y: this.cam.cy - h / 2, width: w, height: h };
  }

  fitToView(): void {
    const plan = this.plan;
    if (!plan || this.viewportW < 20 || this.viewportH < 20) return;
    const bounds = viewBounds(
      plan,
      { kind: isOutdoorsPlan(plan) ? "outdoors" : "floor", planId: plan.id },
      this.house,
      true,
    );
    const scaleX = (this.viewportW * 0.88) / bounds.width;
    const scaleY = (this.viewportH * 0.88) / bounds.height;
    const scale = clamp(Math.min(scaleX, scaleY), MIN_SCALE, 110);
    this.cam = {
      cx: bounds.x + bounds.width / 2,
      cy: bounds.y + bounds.height / 2,
      scale,
    };
    this.fittedPlanId = plan.id;
  }

  zoomBy(factor: number, anchorClient?: Point): void {
    const nextScale = clamp(this.cam.scale * factor, MIN_SCALE, MAX_SCALE);
    if (!anchorClient || !this.svgEl) {
      this.cam = { ...this.cam, scale: nextScale };
      return;
    }
    const before = this.clientToWorld(anchorClient);
    const rect = this.svgEl.getBoundingClientRect();
    const dx = anchorClient[0] - (rect.left + rect.width / 2);
    const dy = anchorClient[1] - (rect.top + rect.height / 2);
    this.cam = {
      cx: before[0] - dx / nextScale,
      cy: before[1] - dy / nextScale,
      scale: nextScale,
    };
  }

  cancelActiveDrawing(): boolean {
    const had = Boolean(
      this.chainAnchor || this.polyPoints.length > 0 || this.typedLength || this.drag,
    );
    this.abortDrag();
    this.chainAnchor = undefined;
    this.polyPoints = [];
    this.typedLength = "";
    this.drag = undefined;
    this.ghost = undefined;
    return had;
  }

  /** Puts back what is being pulled. */
  private abortDrag(): void {
    const { drag } = this;
    this.drag = undefined;
    this.isPanning = false;
    if (!drag || !("startHouse" in drag)) return;
    if (this.house !== drag.startHouse) this.dispatchEvent(new CustomEvent("editor-undo"));
    this.dispatchEvent(new CustomEvent("edit-end"));
  }

  /** Another window gets the keys, and will not tell when they are released. */
  releaseKeys(): void {
    this.spaceHeld = false;
  }

  /** Handles keyboard events forwarded from the editor (Space pan, Enter, numeric length entry). */
  handleEditorKeyDown(event: KeyboardEvent): boolean {
    if (event.code === "Space") {
      this.spaceHeld = true;
      return true;
    }
    if (event.key === "Enter") return this.handleEnterKey();
    if (this.chainAnchor && this.toolState.active === "wall") {
      return this.handleTypedLengthKey(event);
    }
    return false;
  }

  private handleEnterKey(): boolean {
    if (this.typedLength && this.chainAnchor) {
      this.commitTypedWallLength();
      return true;
    }
    if (this.polyPoints.length >= 3) {
      this.commitGroundPolygon();
      return true;
    }
    if (this.chainAnchor) {
      this.cancelActiveDrawing();
      return true;
    }
    return false;
  }

  private handleTypedLengthKey(event: KeyboardEvent): boolean {
    if (/^[0-9.,]$/.test(event.key)) {
      const ch = event.key === "," ? "." : event.key;
      if (ch === "." && this.typedLength.includes(".")) return true;
      this.typedLength += ch;
      this.refreshWallGhost(isFree(event));
      return true;
    }
    if (event.key === "Backspace" && this.typedLength.length > 0) {
      this.typedLength = this.typedLength.slice(0, -1);
      this.refreshWallGhost(isFree(event));
      return true;
    }
    return false;
  }

  handleEditorKeyUp(event: KeyboardEvent): void {
    if (event.code === "Space") {
      this.spaceHeld = false;
    }
  }

  protected override render(): TemplateResult {
    const plan = this.plan;
    if (!plan) return html``;

    const vb = this.viewBox;
    const px = 1 / this.cam.scale;
    const areasById = new Map(this.areas.map((a) => [a.id, a]));
    const ctx: CanvasRenderContext = {
      house: this.house,
      plan,
      areasById,
      states: this.states,
      floorBelow: neighborFloor(this.house, plan),
      silhouettes: isOutdoorsPlan(plan) ? buildingSilhouettes(this.house) : [],
      openings: planOpenings(plan, this.house.openings),
      unassignedFaces: isOutdoorsPlan(plan) ? [] : unassignedRoomFaces(plan),
      selection: this.selection,
      viewBox: vb,
      px,
    };

    const cursorClass = this.isPanning
      ? "panning"
      : this.spaceHeld
        ? "pan-cursor"
        : this.toolState.active === "select"
          ? "select-cursor"
          : "";
    const scaleBar = niceScaleBar(this.cam.scale);
    const zoomPct = Math.round((this.cam.scale / BASE_SCALE) * 100);
    const hint = this.activeHintText(plan);
    const hatchStep = 10 * px;

    return html`
      <svg
        class="canvas-svg ${cursorClass}"
        viewBox="${vb.x} ${vb.y} ${vb.width} ${vb.height}"
        @pointerdown=${this.onPointerDown}
        @pointermove=${this.onPointerMove}
        @pointerup=${this.onPointerUp}
        @pointercancel=${this.onPointerUp}
        @dblclick=${this.onDoubleClick}
        @wheel=${this.onWheel}
        @contextmenu=${this.preventContext}
      >
        <defs>
          <pattern
            id="ed-hatch"
            width=${hatchStep}
            height=${hatchStep}
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <line
              x1="0"
              y1="0"
              x2="0"
              y2=${hatchStep}
              stroke="rgba(127, 127, 127, 0.2)"
              stroke-width=${1.5 * px}
            ></line>
          </pattern>
        </defs>
        ${renderGridSvg(vb)}
        ${renderPicture(plan)}
        ${renderUnderlaySvg(ctx.floorBelow)}
        ${renderGroundsLayer(plan, this.selection)}
        ${isOutdoorsPlan(plan) ? renderContours(this.ground, this.groundBox(plan), px) : nothing}
        ${renderSilhouettesLayer(ctx.silhouettes, this.selection, px)}
        ${renderRoomsAndFacesLayer(ctx)}
        ${renderRoofsLayer(plan, this.selection)}
        ${renderThroughLayer(this.house, plan, this.selection)}
        ${renderObjectsLayer(plan, this.selection)}
        ${renderWallsAndOpeningsLayer(ctx)}
        ${renderItemsLayer(ctx)}
        ${renderGroundPoints(plan, this.selection, px)}
        ${renderSelectionGrips(ctx)}
        ${renderGhostLayer(this.ghost, px)}
      </svg>

      ${hint ? html`<div class="hint-pill">${hint}</div>` : nothing}

      <div class="scale-bar" aria-hidden="true">
        <span>${scaleBar.metres} m</span>
        <div class="scale-line" style="width:${scaleBar.widthPx}px"></div>
      </div>

      <div class="zoom-bar">
        <button class="zoom-btn" aria-label=${this.texts.ed_zoom_out} @click=${this.onZoomOut}>
          <rp-icon .path=${mdiMinus}></rp-icon>
        </button>
        <button class="zoom-btn" aria-label="100%" @click=${this.onZoomReset}>${zoomPct}%</button>
        <button class="zoom-btn" aria-label=${this.texts.ed_zoom_in} @click=${this.onZoomIn}>
          <rp-icon .path=${mdiPlus}></rp-icon>
        </button>
        <button
          class="zoom-btn"
          title=${this.texts.ed_zoom_fit}
          aria-label=${this.texts.ed_zoom_fit}
          @click=${this.fitToView}
        >
          <rp-icon .path=${mdiFitToScreenOutline}></rp-icon>
        </button>
      </div>
    `;
  }

  private activeHintText(plan: Plan): string {
    const { texts, toolState } = this;
    if (this.typedLength) return `${this.typedLength} m ↵`;
    if (this.bannerHint && !isOutdoorsPlan(plan) && (plan.walls ?? []).length === 0)
      return this.bannerHint;
    if (toolState.active === "wall") {
      return toolState.wall === "outer_rect" ? texts.ed_rect_draw_hint : texts.ed_wall_draw_hint;
    }
    if (
      toolState.active === "outdoors" &&
      toolState.outdoors.kind === "ground" &&
      toolState.outdoors.mode === "poly"
    ) {
      return texts.ed_poly_draw_hint;
    }
    return "";
  }

  private clientToWorld([clientX, clientY]: Point): Point {
    const rect = this.svgEl?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return [0, 0];
    const vb = this.viewBox;
    return [
      vb.x + ((clientX - rect.left) / rect.width) * vb.width,
      vb.y + ((clientY - rect.top) / rect.height) * vb.height,
    ];
  }

  private onWheel(event: WheelEvent): void {
    event.preventDefault();
    const factor = Math.exp(-event.deltaY * 0.0018);
    this.zoomBy(factor, [event.clientX, event.clientY]);
  }

  private onZoomIn(): void {
    this.zoomBy(1.25);
  }

  private onZoomOut(): void {
    this.zoomBy(0.8);
  }

  private onZoomReset(): void {
    this.cam = { ...this.cam, scale: BASE_SCALE };
  }

  private preventContext(event: Event): void {
    event.preventDefault();
  }

  private onPointerDown(event: PointerEvent): void {
    this.dispatchEvent(new CustomEvent("canvas-interact"));
    // Or the next key would still go into the field that was used last.
    leaveField();
    const client: Point = [event.clientX, event.clientY];
    this.activePointers.set(event.pointerId, client);
    this.svgEl?.setPointerCapture(event.pointerId);

    if (this.activePointers.size === 2) {
      this.startPinch();
      return;
    }
    if (event.button === 1 || this.spaceHeld) {
      this.startPan(client);
      return;
    }
    if (event.button !== 0) return;

    const world = this.clientToWorld(client);
    this.lastHoverWorld = world;
    this.dragMoved = false;
    this.beforeTouch = { house: this.house, anchor: this.chainAnchor, points: this.polyPoints };

    const target = event.target instanceof Element ? event.target : null;
    const gripEl = target?.closest<SVGElement>("[data-grip]");
    if (gripEl && this.selection) {
      this.startGripDrag(gripEl, isFree(event));
      return;
    }
    this.dispatchToolDown(target, world, client, isFree(event));
  }

  private dispatchToolDown(
    target: Element | null,
    world: Point,
    client: Point,
    free: boolean,
  ): void {
    switch (this.toolState.active) {
      case "select":
        this.handleSelectDown(target, world, client);
        break;
      case "wall":
        this.handleWallDown(world, free);
        break;
      case "door":
      case "window":
        this.placeOpeningAt(world, free);
        break;
      case "structure":
        this.placeStructure(world, this.toolState.structure, free);
        break;
      case "device":
        this.placeDeviceAt(world, free);
        break;
      case "furniture":
        this.placeObjectAt(world, this.toolState.furniture, free);
        break;
      case "outdoors":
        this.handleOutdoorsDown(world, free);
        break;
      case "roof":
        this.placeRoofAt(world, free);
        break;
    }
  }

  private startPinch(): void {
    const pts = [...this.activePointers.values()];
    const a = pts[0];
    const b = pts[1];
    if (!a || !b) return;
    this.takeBackTouch();
    this.pinchStart = {
      dist: Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
      mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
      cam: { ...this.cam },
    };
  }

  /** The first of two fingers has already placed or taken something, but only wanted to zoom. */
  private takeBackTouch(): void {
    const { beforeTouch } = this;
    const isDragging = this.drag !== undefined && "startHouse" in this.drag;
    this.abortDrag();
    if (!beforeTouch) return;
    if (!isDragging && this.house !== beforeTouch.house)
      this.dispatchEvent(new CustomEvent("editor-undo"));
    this.chainAnchor = beforeTouch.anchor;
    this.polyPoints = [...beforeTouch.points];
    this.ghost = undefined;
    this.beforeTouch = undefined;
  }

  private startPan(client: Point): void {
    this.isPanning = true;
    this.drag = { kind: "pan", startClient: client, startCam: { ...this.cam } };
  }

  private handleSelectDown(target: Element | null, world: Point, client: Point): void {
    const hitEl = target?.closest<SVGElement>("[data-hit]");
    if (!hitEl) {
      this.emitSelect(undefined);
      this.startPan(client);
      return;
    }
    const kind = hitEl.dataset["hit"];
    const id = hitEl.dataset["id"];
    if (!kind || !id) return;

    switch (kind) {
      case "face":
        this.selectUnassignedFace(id);
        break;
      case "room":
        this.selectRoom(id, world);
        break;
      case "wall":
        this.emitSelect({ kind: "wall", id });
        this.beginDrag({ kind: "move-wall", id, startWorld: world, startHouse: this.house });
        break;
      case "opening":
        this.emitSelect({ kind: "opening", id });
        this.beginDrag({ kind: "move-opening", id, startHouse: this.house });
        break;
      case "item":
        this.emitSelect({ kind: "item", id });
        this.beginDrag({ kind: "move-item", id, startHouse: this.house });
        break;
      case "object":
        this.selectAndDragRect("object", id, world);
        break;
      case "roof":
      case "chimney":
        this.selectAndDragRect(kind, id, world);
        break;
      case "ground":
        this.emitSelect({ kind: "ground", id });
        this.beginDrag({ kind: "move-ground", id, startHouse: this.house });
        break;
      case "building":
        this.emitSelect({ kind: "building", id });
        this.beginDrag({ kind: "move-building", id, startWorld: world, startHouse: this.house });
        break;
    }
  }

  /** What lies outside only moves once it is selected, or it would be pulled along by accident. */
  private selectRoom(id: string, world: Point): void {
    const isSelected = this.selection?.kind === "room" && this.selection.id === id;
    const room = this.plan?.rooms.find((r) => r.id === id);
    this.emitSelect({ kind: "room", id });
    if (isSelected && room && !isIndoorRoom(room))
      this.beginDrag({ kind: "move-room", id, startWorld: world, startHouse: this.house });
  }

  private selectUnassignedFace(id: string): void {
    const face = this.findUnassignedFace(id);
    if (face) {
      this.emitSelect({ kind: "face", faceId: face.id, outline: face.outline, area: face.area });
    }
  }

  private selectAndDragRect(target: RectTarget, id: string, world: Point): void {
    const item = rectOf(this.house, this.planId, target, id);
    this.emitSelect({ kind: target, id });
    if (!item) return;
    const offset: Point = [world[0] - item.x, world[1] - item.y];
    this.beginDrag({ kind: "move-rect", target, id, offset, startHouse: this.house });
  }

  private findUnassignedFace(faceId: string): RoomFace | undefined {
    const plan = this.plan;
    return plan ? unassignedRoomFaces(plan).find((f) => f.id === faceId) : undefined;
  }

  private beginDrag(mode: DragMode): void {
    this.drag = mode;
    this.dispatchEvent(new CustomEvent("edit-begin"));
  }

  private startGripDrag(gripEl: SVGElement, free: boolean): void {
    const grip = gripEl.dataset["grip"];
    const extra = gripEl.dataset["extra"] ?? "";
    const sel = this.selection;
    const plan = this.plan;
    if (!grip || !sel || !plan) return;

    if (grip === "poly-edge" && sel.kind === "room" && free) {
      this.startPolyInsertDrag(plan, sel.id, Number(extra));
      return;
    }
    const drag =
      sel.kind === "building" ? this.turningMode(sel.id) : this.buildGripDragMode(grip, extra, sel);
    if (drag) this.beginDrag(drag);
  }

  private buildGripDragMode(
    grip: string,
    extra: string,
    sel: EditorSelection,
  ): DragMode | undefined {
    const startHouse = this.house;
    const end = extra === "begin" ? "begin" : "end";
    switch (sel.kind) {
      case "wall":
        return { kind: "wall-end", id: sel.id, end, startHouse };
      case "opening":
        return { kind: "opening-end", id: sel.id, end, startHouse };
      case "room":
        return {
          kind: grip === "poly-edge" ? "poly-edge" : "poly-vertex",
          roomId: sel.id,
          index: Number(extra),
          startHouse,
        };
      case "object":
      case "roof":
      case "chimney":
        return grip === "rect-rotate"
          ? { kind: "rect-rotate", target: sel.kind, id: sel.id, startHouse }
          : { kind: "rect-resize", target: sel.kind, id: sel.id, corner: extra, startHouse };
      case "ground":
        return { kind: "ground-reach", id: sel.id, startHouse };
      case "item":
        return grip === "cone-reach" || grip === "cone-angle" || grip === "circle-reach"
          ? { kind: grip, id: sel.id, startHouse }
          : undefined;
      default:
        return undefined;
    }
  }

  private turningMode(id: string): DragMode | undefined {
    const center = buildingCenter(this.house, id);
    return center && { kind: "turn-building", id, center, startHouse: this.house };
  }

  private addCorner(roomId: string, index: number): void {
    const outline = this.plan?.rooms.find(({ id }) => id === roomId)?.outline ?? [];
    const [a, b] = [outline[index], outline[(index + 1) % outline.length]];
    if (!a || !b) return;
    const middle = { x: roundMm((a.x + b.x) / 2), y: roundMm((a.y + b.y) / 2) };
    this.emitHouse(insertGroundVertex(this.house, this.planId, roomId, index, middle));
  }

  private startPolyInsertDrag(plan: Plan, roomId: string, idx: number): void {
    const room = plan.rooms.find((r) => r.id === roomId);
    const a = room?.outline[idx];
    const b = room?.outline[(idx + 1) % (room?.outline.length ?? 1)];
    if (!a || !b) return;
    const mid: PlanPoint = { x: roundMm((a.x + b.x) / 2), y: roundMm((a.y + b.y) / 2) };
    const inserted = insertGroundVertex(this.house, plan.id, roomId, idx, mid);
    this.emitHouse(inserted);
    this.beginDrag({ kind: "poly-vertex", roomId, index: idx + 1, startHouse: inserted });
  }

  /** While something is pulled, it snaps to what was there before. */
  private snapForWall(
    world: Point,
    free: boolean,
    anchor?: PlanPoint,
    excluded?: ReadonlySet<string>,
    plan = this.plan,
  ) {
    if (!plan) return { point: { x: roundMm(world[0]), y: roundMm(world[1]) }, guides: [] };
    const below = neighborFloor(this.house, plan);
    return snapWallPoint(plan, world, {
      anchor,
      free,
      referenceWalls: below?.walls,
      excludeWallIds: excluded,
      snapRadius: Math.max(0.18, 12 / this.cam.scale),
    });
  }

  private handleWallDown(world: Point, free: boolean): void {
    const variant = this.toolState.wall;
    if (variant === "outer_rect") {
      const snapped = this.snapForWall(world, free);
      this.drag = { kind: "rect-drag", begin: snapped.point, target: "wall" };
      this.ghost = {
        kind: "rect",
        begin: snapped.point,
        end: snapped.point,
        guides: snapped.guides,
      };
      return;
    }

    const snapped = this.snapForWall(world, free, this.chainAnchor);
    if (!this.chainAnchor) {
      this.chainAnchor = snapped.point;
      this.drag = { kind: "wall-drag", begin: snapped.point };
      this.ghost = {
        kind: "wall",
        begin: snapped.point,
        end: snapped.point,
        snapPoint: snapped.point,
      };
      return;
    }

    const distToAnchor = distPlan(this.chainAnchor, snapped.point);
    if (distToAnchor < 0.08) {
      this.cancelActiveDrawing();
      return;
    }

    const wallKind: WallKind = variant;
    const { house: next } = addWallToPlan(
      this.house,
      this.planId,
      wallKind,
      this.chainAnchor,
      snapped.point,
    );
    this.emitHouse(next);
    this.typedLength = "";

    // Closing back onto an existing vertex/loop ends chain if endpoint already had walls meeting it.
    const closesLoop = (this.plan?.walls ?? []).some(
      (w) => distPlan(w.begin, snapped.point) < 0.03 || distPlan(w.end, snapped.point) < 0.03,
    );
    if (closesLoop) {
      this.cancelActiveDrawing();
    } else {
      this.chainAnchor = snapped.point;
      this.ghost = { kind: "wall", begin: snapped.point, end: snapped.point };
    }
  }

  private commitTypedWallLength(): void {
    const len = Number(this.typedLength);
    const anchor = this.chainAnchor;
    if (!anchor || !Number.isFinite(len) || len < 0.1) return;
    const target = this.lastHoverWorld ?? [anchor.x + 1, anchor.y];
    const snapped = this.snapForWall(target, false, anchor);
    const dx = snapped.point.x - anchor.x;
    const dy = snapped.point.y - anchor.y;
    const rawLen = Math.hypot(dx, dy);
    const ux = rawLen > 1e-4 ? dx / rawLen : 1;
    const uy = rawLen > 1e-4 ? dy / rawLen : 0;
    const end: PlanPoint = { x: roundMm(anchor.x + ux * len), y: roundMm(anchor.y + uy * len) };
    const wallKind: WallKind = this.toolState.wall === "outer_rect" ? "outer" : this.toolState.wall;
    const { house: next } = addWallToPlan(this.house, this.planId, wallKind, anchor, end);
    this.emitHouse(next);
    this.chainAnchor = end;
    this.typedLength = "";
    this.ghost = { kind: "wall", begin: end, end };
  }

  private refreshWallGhost(free: boolean): void {
    if (!this.chainAnchor || !this.lastHoverWorld) return;
    const snapped = this.snapForWall(this.lastHoverWorld, free, this.chainAnchor);
    let end = snapped.point;
    const len = Number(this.typedLength);
    if (this.typedLength && Number.isFinite(len) && len > 0) {
      const dx = end.x - this.chainAnchor.x;
      const dy = end.y - this.chainAnchor.y;
      const d = Math.hypot(dx, dy);
      const ux = d > 1e-4 ? dx / d : 1;
      const uy = d > 1e-4 ? dy / d : 0;
      end = {
        x: roundMm(this.chainAnchor.x + ux * len),
        y: roundMm(this.chainAnchor.y + uy * len),
      };
    }
    this.ghost = {
      kind: "wall",
      begin: this.chainAnchor,
      end,
      guides: snapped.guides,
      snapPoint: snapped.point,
      typedLength: this.typedLength || undefined,
    };
  }

  private placeOpeningAt(world: Point, free: boolean): void {
    const plan = this.plan;
    if (!plan) return;
    const spec =
      this.toolState.active === "door"
        ? openingKindOfDoor(this.toolState.door)
        : { kind: "window" as const, is_double: this.toolState.window === "double" };
    const candidate = findOpeningPlacement(plan, this.house.openings, spec.kind, world, { free });
    if (!candidate) return;
    const { house: next, opening } = placeNewOpeningOnPlan(
      this.house,
      spec.kind,
      candidate.place,
      candidate.area,
      { is_double: spec.is_double },
    );
    this.emitHouse(next);
    this.emitSelect({ kind: "opening", id: opening.id, justPlaced: true });
  }

  private placeDeviceAt(world: Point, free: boolean): void {
    const { kind, shape } = itemKindOfDevice(this.toolState.device);
    const x = free ? roundMm(world[0]) : snapGrid(world[0]);
    const y = free ? roundMm(world[1]) : snapGrid(world[1]);
    const { house: next, item } = addItemToPlan(this.house, this.planId, kind, x, y, { shape });
    this.emitHouse(next);
    this.emitSelect({ kind: "item", id: item.id, justPlaced: true });
  }

  private placeObjectAt(world: Point, kind: ObjectKind, free: boolean): void {
    const plan = this.plan;
    if (!plan) return;
    const { x, y, angle } = placeOfObject(plan, kind, world, free);
    const { house, object } = addObjectToPlan(this.house, plan.id, kind, x, y, angle);
    this.emitHouse(house);
    this.emitSelect({ kind: "object", id: object.id });
  }

  private placeStructure(world: Point, variant: StructureVariant, free: boolean): void {
    const plan = this.plan;
    if (!plan?.building) return;
    if (variant === "hole") {
      const begin = { x: coord(world[0], free), y: coord(world[1], free) };
      this.drag = { kind: "rect-drag", begin, target: "hole" };
      this.ghost = { kind: "rect", begin, end: begin };
      return;
    }
    if (variant !== "chimney") {
      this.placeObjectAt(world, variant, free);
      return;
    }
    const place = placeOfObject(plan, variant, world, free);
    const { house, id } = addChimney(this.house, plan.building, place);
    if (house !== this.house) this.emitHouse(house);
    this.emitSelect({ kind: "chimney", id });
  }

  private handleOutdoorsDown(world: Point, free: boolean): void {
    const plan = this.plan;
    if (!plan) return;
    const variant = this.toolState.outdoors;
    if (variant.kind === "object") {
      this.placeObjectAt(world, variant.object, free);
      return;
    }
    if (variant.kind === "height") {
      this.placeGroundPoint(world, free);
      return;
    }
    if (variant.kind === "balcony") {
      const balc = snapBalconyToWall(plan, world);
      if (!balc) return;
      const { house: next, room } = addBalconyToPlan(this.house, plan.id, balc.outline);
      this.emitHouse(next);
      this.emitSelect({ kind: "room", id: room.id });
      return;
    }

    const pt: PlanPoint = {
      x: free ? roundMm(world[0]) : snapGrid(world[0]),
      y: free ? roundMm(world[1]) : snapGrid(world[1]),
    };
    if (variant.mode === "rect") {
      this.drag = { kind: "rect-drag", begin: pt, target: "ground" };
      this.ghost = { kind: "rect", begin: pt, end: pt };
      return;
    }
    if (
      this.polyPoints.length >= 3 &&
      this.polyPoints[0] &&
      distPlan(pt, this.polyPoints[0]) < 0.35
    ) {
      this.commitGroundPolygon();
      return;
    }
    this.polyPoints = [...this.polyPoints, pt];
    this.ghost = { kind: "poly", points: this.polyPoints, end: pt };
  }

  private placeGroundPoint(world: Point, free: boolean): void {
    const x = free ? roundMm(world[0]) : snapGrid(world[0]);
    const y = free ? roundMm(world[1]) : snapGrid(world[1]);
    const height = this.ground.at(x, y);
    const { house, point } = addGroundPoint(this.house, this.planId, { x, y, height });
    this.emitHouse(house);
    this.emitSelect({ kind: "ground", id: point.id });
  }

  private commitGroundPolygon(): void {
    const variant = this.toolState.outdoors;
    if (variant.kind !== "ground" || this.polyPoints.length < 3) return;
    const { house: next, room } = addGroundToPlan(
      this.house,
      this.planId,
      variant.ground,
      this.polyPoints,
    );
    this.polyPoints = [];
    this.ghost = undefined;
    this.emitHouse(next);
    this.emitSelect({ kind: "room", id: room.id });
  }

  private placeRoofAt(world: Point, free: boolean): void {
    const plan = this.plan;
    if (!plan) return;
    const roof = buildPlacedRoof(plan, this.house, this.toolState.roof, world, free);
    const { house: next, roof: created } = addRoofToPlan(this.house, plan.id, roof);
    this.emitHouse(next);
    this.emitSelect({ kind: "roof", id: created.id });
    this.dispatchEvent(new CustomEvent("tool-done"));
  }

  private onPointerMove(event: PointerEvent): void {
    const client: Point = [event.clientX, event.clientY];
    if (this.activePointers.has(event.pointerId)) {
      this.activePointers.set(event.pointerId, client);
    }
    if (this.pinchStart && this.activePointers.size === 2) {
      this.updatePinch();
      return;
    }
    const world = this.clientToWorld(client);
    this.lastHoverWorld = world;

    if (this.drag) {
      this.updateDrag(client, world, isFree(event));
      return;
    }
    this.updateHoverGhost(world, isFree(event));
  }

  private updatePinch(): void {
    const start = this.pinchStart;
    const pts = [...this.activePointers.values()];
    const a = pts[0];
    const b = pts[1];
    if (!start || !a || !b) return;
    const curDist = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const curMid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const nextScale = clamp(start.cam.scale * (curDist / start.dist), MIN_SCALE, MAX_SCALE);
    const dx = curMid[0] - start.mid[0];
    const dy = curMid[1] - start.mid[1];
    this.cam = {
      cx: start.cam.cx - dx / nextScale,
      cy: start.cam.cy - dy / nextScale,
      scale: nextScale,
    };
  }

  private updateDrag(client: Point, world: Point, free: boolean): void {
    const drag = this.drag;
    if (!drag) return;
    if (drag.kind === "pan") {
      this.updatePanDrag(drag, client);
      return;
    }
    if (drag.kind === "wall-drag") {
      this.updateWallDrag(drag.begin, world, free);
      return;
    }
    if (drag.kind === "rect-drag") {
      this.updateRectDrag(drag, world, free);
      return;
    }
    this.dragMoved = true;
    const plan = this.plan;
    const below = plan && neighborFloor(this.house, plan);
    const next = applyCanvasDrag(
      drag,
      this.planId,
      world,
      free,
      (at, isFree, anchor, excluded) =>
        this.snapForWall(at, isFree, anchor, excluded, startOf(drag, this.planId)),
      { free, referenceWalls: below?.walls ?? [], snapRadius: Math.max(0.12, 8 / this.cam.scale) },
    );
    if (next && next !== this.house) {
      this.dispatchEvent(new CustomEvent<House>("edit-update", { detail: next }));
    }
  }

  private updatePanDrag(drag: Extract<DragMode, { readonly kind: "pan" }>, client: Point): void {
    const dx = client[0] - drag.startClient[0];
    const dy = client[1] - drag.startClient[1];
    this.cam = {
      ...drag.startCam,
      cx: drag.startCam.cx - dx / drag.startCam.scale,
      cy: drag.startCam.cy - dy / drag.startCam.scale,
    };
  }

  private updateWallDrag(begin: PlanPoint, world: Point, free: boolean): void {
    const snapped = this.snapForWall(world, free, begin);
    if (distPlan(begin, snapped.point) > 0.15) this.dragMoved = true;
    this.ghost = {
      kind: "wall",
      begin,
      end: snapped.point,
      guides: snapped.guides,
      snapPoint: snapped.point,
    };
  }

  private updateRectDrag(
    drag: Extract<DragMode, { readonly kind: "rect-drag" }>,
    world: Point,
    free: boolean,
  ): void {
    const snapped =
      drag.target === "wall"
        ? this.snapForWall(world, free)
        : {
            point: {
              x: free ? roundMm(world[0]) : snapGrid(world[0]),
              y: free ? roundMm(world[1]) : snapGrid(world[1]),
            },
            guides: [],
          };
    if (distPlan(drag.begin, snapped.point) > 0.15) this.dragMoved = true;
    this.ghost = { kind: "rect", begin: drag.begin, end: snapped.point, guides: snapped.guides };
  }

  private updateHoverGhost(world: Point, free: boolean): void {
    const plan = this.plan;
    if (!plan) return;
    if (this.toolState.active === "wall") {
      if (this.chainAnchor) {
        this.refreshWallGhost(free);
      } else {
        const snapped = this.snapForWall(world, free);
        this.ghost = { kind: "wall", snapPoint: snapped.point, guides: snapped.guides };
      }
      return;
    }
    this.ghost = buildPlacementGhost(
      this.house,
      plan,
      this.toolState,
      world,
      free,
      this.polyPoints,
    );
  }

  private onPointerUp(event: PointerEvent): void {
    this.activePointers.delete(event.pointerId);
    if (this.activePointers.size < 2) this.pinchStart = undefined;

    const drag = this.drag;
    if (!drag) return;
    this.drag = undefined;
    this.isPanning = false;

    if (drag.kind === "pan") return;
    // Fingers have no key for it, so a tap on the middle of a side adds a corner.
    if (drag.kind === "poly-edge" && !this.dragMoved && event.pointerType === "touch") {
      this.dispatchEvent(new CustomEvent("edit-end"));
      this.addCorner(drag.roomId, drag.index);
      return;
    }
    if (drag.kind === "wall-drag") {
      this.finishWallDrag(drag.begin);
      return;
    }
    if (drag.kind === "rect-drag") {
      this.finishRectDrag(drag);
      return;
    }
    if (drag.kind === "move-wall" || drag.kind === "wall-end") {
      const detail = connectWallsInPlan(this.house, this.planId);
      if (detail !== this.house)
        this.dispatchEvent(new CustomEvent<House>("edit-update", { detail }));
    }
    this.dispatchEvent(new CustomEvent("edit-end"));
  }

  private finishWallDrag(begin: PlanPoint): void {
    if (!this.dragMoved || !this.ghost?.end || distPlan(begin, this.ghost.end) < 0.1) return;
    const wallKind: WallKind = this.toolState.wall === "outer_rect" ? "outer" : this.toolState.wall;
    const { house: next } = addWallToPlan(this.house, this.planId, wallKind, begin, this.ghost.end);
    this.emitHouse(next);
    this.chainAnchor = undefined;
    this.ghost = undefined;
  }

  private finishRectDrag(drag: Extract<DragMode, { readonly kind: "rect-drag" }>): void {
    const end = this.ghost?.end;
    this.ghost = undefined;
    if (!end || Math.abs(end.x - drag.begin.x) < 0.2 || Math.abs(end.y - drag.begin.y) < 0.2) {
      return;
    }
    if (drag.target === "wall") {
      const { house: next } = addWallRectToPlan(this.house, this.planId, "outer", drag.begin, end);
      this.emitHouse(next);
      return;
    }
    const { outdoors } = this.toolState;
    const kind = drag.target === "hole" ? "hole" : outdoors.kind === "ground" && outdoors.ground;
    if (!kind) return;
    const x0 = Math.min(drag.begin.x, end.x);
    const y0 = Math.min(drag.begin.y, end.y);
    const x1 = Math.max(drag.begin.x, end.x);
    const y1 = Math.max(drag.begin.y, end.y);
    const outline: PlanPoint[] = [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ];
    const { house: next, room } = addGroundToPlan(this.house, this.planId, kind, outline);
    this.emitHouse(next);
    this.emitSelect({ kind: "room", id: room.id });
  }

  private onDoubleClick(): void {
    if (this.chainAnchor) {
      this.cancelActiveDrawing();
    } else if (this.polyPoints.length >= 3) {
      this.commitGroundPolygon();
    }
  }

  private emitHouse(house: House): void {
    this.dispatchEvent(new CustomEvent<House>("house-edit", { detail: house }));
  }

  private emitSelect(selection: EditorSelection | undefined): void {
    this.dispatchEvent(
      new CustomEvent<EditorSelection | undefined>("editor-select", { detail: selection }),
    );
  }
}

function leaveField(): void {
  let focused = document.activeElement;
  while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
  if (focused instanceof HTMLElement) focused.blur();
}

/** Keys that switch off all snapping. */
const isFree = (event: MouseEvent | KeyboardEvent): boolean =>
  event.altKey || event.metaKey || event.ctrlKey;

const startOf = (drag: DragMode, planId: string): Plan | undefined =>
  "startHouse" in drag ? drag.startHouse.plans.find(({ id }) => id === planId) : undefined;

declare global {
  interface HTMLElementTagNameMap {
    "rp-plan-canvas": AreasPlanCanvas;
  }
}
