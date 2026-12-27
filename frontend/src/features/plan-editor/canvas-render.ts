import { nothing, type SVGTemplateResult, svg } from "lit";
import {
  GROUND_FILLS,
  GROUND_STROKES,
  itemIconPath,
  renderBuildingSilhouetteSvg,
  renderChimneySvg,
  renderGroundSvg,
  renderHoleSvg,
  renderObjectSvg,
  renderOpeningRotated,
  renderWallSvg,
} from "#features/floorplan";
import type {
  AreaInfo,
  EntityStates,
  House,
  Plan,
  PlanItem,
  PlanObject,
  PlanPoint,
  PlanRoom,
  Roof,
  RoomKind,
} from "#shared/domain";
import {
  type Box,
  type BuildingSilhouette,
  buildingCenter,
  chimneysOn,
  detectorConeOutline,
  GROUNDS,
  ITEM_SIZES,
  isIndoorRoom,
  type OpeningGeometry,
  outlinePointsAttr,
  polygonArea,
  polygonLabelPoint,
  type RoomFace,
  resolveRadarTargets,
  roomLabelPlacements,
  rotatedRectCorners,
  type SnapGuide,
  stacked,
  WALL_SIZES,
  wallLength,
} from "#shared/house";
import type { EditorSelection } from "./types";

const GROUND_ORDER: ReadonlyMap<RoomKind, number> = new Map(GROUNDS.map((k, i) => [k, i]));

export interface CanvasRenderContext {
  readonly house: House;
  readonly plan: Plan;
  readonly areasById: ReadonlyMap<string, AreaInfo>;
  readonly states: EntityStates;
  readonly floorBelow?: Plan;
  readonly silhouettes: readonly BuildingSilhouette[];
  readonly openings: readonly OpeningGeometry[];
  readonly unassignedFaces: readonly RoomFace[];
  readonly selection?: EditorSelection;
  readonly viewBox: Box;
  /** World metres per CSS pixel (`1 / scale`). */
  readonly px: number;
}

export interface DrawingGhost {
  readonly kind: "wall" | "rect" | "poly" | "opening" | "object" | "device" | "balcony" | "roof";
  readonly begin?: PlanPoint;
  readonly end?: PlanPoint;
  readonly points?: readonly PlanPoint[];
  readonly opening?: OpeningGeometry;
  readonly object?: PlanObject;
  readonly device?: { readonly x: number; readonly y: number; readonly kind: PlanItem["kind"] };
  readonly balcony?: {
    readonly outline: readonly PlanPoint[];
  };
  readonly roof?: Omit<Roof, "id">;
  readonly guides?: readonly SnapGuide[];
  readonly snapPoint?: PlanPoint;
  readonly typedLength?: string;
}

/** Draws the fine 0.5 m architectural grid with bolder 5 m major lines across the visible viewport. */
export function renderGridSvg(viewBox: Box): SVGTemplateResult {
  const minor = 0.5;
  const major = 5;
  const startX = Math.floor(viewBox.x / minor) * minor;
  const endX = Math.ceil((viewBox.x + viewBox.width) / minor) * minor;
  const startY = Math.floor(viewBox.y / minor) * minor;
  const endY = Math.ceil((viewBox.y + viewBox.height) / minor) * minor;

  const minorParts: string[] = [];
  const majorParts: string[] = [];
  const skipMinor = viewBox.width > 55;

  for (let x = startX; x <= endX + 1e-6; x += minor) {
    const rx = Math.round(x * 10) / 10;
    const isMajor = Math.abs(rx % major) < 1e-4;
    if (isMajor) majorParts.push(`M${rx} ${startY}V${endY}`);
    else if (!skipMinor) minorParts.push(`M${rx} ${startY}V${endY}`);
  }
  for (let y = startY; y <= endY + 1e-6; y += minor) {
    const ry = Math.round(y * 10) / 10;
    const isMajor = Math.abs(ry % major) < 1e-4;
    if (isMajor) majorParts.push(`M${startX} ${ry}H${endX}`);
    else if (!skipMinor) minorParts.push(`M${startX} ${ry}H${endX}`);
  }

  return svg`
    <g class="grid-layer" pointer-events="none">
      ${minorParts.length > 0 ? svg`<path class="grid-minor" d=${minorParts.join("")} vector-effect="non-scaling-stroke"></path>` : nothing}
      ${majorParts.length > 0 ? svg`<path class="grid-major" d=${majorParts.join("")} vector-effect="non-scaling-stroke"></path>` : nothing}
    </g>
  `;
}

/** Faint reference underlay of the floor directly below (for upper floor alignment). */
export function renderUnderlaySvg(
  floorBelow: Plan | undefined,
): SVGTemplateResult | typeof nothing {
  if (!floorBelow) return nothing;
  return svg`
    <g class="underlay-layer" pointer-events="none">
      ${(floorBelow.rooms ?? [])
        .filter(isIndoorRoom)
        .map(
          (room) =>
            svg`<polygon class="underlay-room" points=${outlinePointsAttr(room.outline)}></polygon>`,
        )}
      ${(floorBelow.walls ?? [])
        .filter((w) => w.kind !== "divider")
        .map(
          (w) => svg`<line
            class="underlay-wall"
            x1=${w.begin.x}
            y1=${w.begin.y}
            x2=${w.end.x}
            y2=${w.end.y}
            stroke-width=${WALL_SIZES[w.kind]?.thickness ?? 0.2}
          ></line>`,
        )}
    </g>
  `;
}

export function renderGroundsLayer(
  plan: Plan,
  selection: EditorSelection | undefined,
): SVGTemplateResult {
  const grounds = (plan.rooms ?? [])
    .filter((r) => !isIndoorRoom(r) && r.kind !== "hole")
    .sort((a, b) => (GROUND_ORDER.get(a.kind) ?? 0) - (GROUND_ORDER.get(b.kind) ?? 0));
  return svg`
    <g class="grounds-layer">
      ${grounds.map((room) => {
        const selected = selection?.kind === "room" && selection.id === room.id;
        return svg`
          <g class="hit-ground ${selected ? "selected" : ""}" data-hit="room" data-id=${room.id}>
            ${renderGroundSvg(room, plan)}
          </g>
        `;
      })}
    </g>
  `;
}

export function renderSilhouettesLayer(
  silhouettes: readonly BuildingSilhouette[],
  selection: EditorSelection | undefined,
  px: number,
): SVGTemplateResult | typeof nothing {
  if (silhouettes.length === 0) return nothing;
  return svg`
    <g class="silhouettes-layer">
      ${silhouettes.map((sil) => {
        const selected = selection?.kind === "building" && selection.id === sil.building.id;
        return svg`
          <g class="hit-building ${selected ? "selected" : ""}" data-hit="building" data-id=${sil.building.id}>
            ${renderBuildingSilhouetteSvg(sil)}
            ${
              selected
                ? svg`<rect
                    class="sel-outline"
                    x=${sil.bounds.x - 0.15}
                    y=${sil.bounds.y - 0.15}
                    width=${sil.bounds.width + 0.3}
                    height=${sil.bounds.height + 0.3}
                    rx="0.15"
                    vector-effect="non-scaling-stroke"
                  ></rect>`
                : nothing
            }
            <text
              class="plan-label building-name"
              x=${sil.labelCenter[0]}
              y=${sil.labelCenter[1]}
              font-size=${13 * px}
              text-anchor="middle"
              dominant-baseline="central"
              pointer-events="none"
            >${sil.building.name}</text>
          </g>
        `;
      })}
    </g>
  `;
}

export function renderRoomsAndFacesLayer(ctx: CanvasRenderContext): SVGTemplateResult {
  const { plan, areasById, unassignedFaces, selection, px } = ctx;
  const indoorRooms = (plan.rooms ?? []).filter(isIndoorRoom);
  const labels = new Map(roomLabelPlacements(plan).map(({ roomId, center }) => [roomId, center]));

  return svg`
    <g class="rooms-layer">
      ${indoorRooms.map((room) => {
        const selected = selection?.kind === "room" && selection.id === room.id;
        const center = labels.get(room.id) ?? polygonLabelPoint(room.outline);
        const areaM2 = polygonArea(room.outline);
        const name = (room.area ? areasById.get(room.area)?.name : undefined) ?? room.name ?? "";
        return svg`
          <g data-hit="room" data-id=${room.id}>
            <polygon
              class="ed-room-fill ${selected ? "selected" : ""}"
              points=${outlinePointsAttr(room.outline)}
              vector-effect="non-scaling-stroke"
            ></polygon>
            ${
              name
                ? svg`
                    <text
                      class="plan-label room-title"
                      x=${center[0]}
                      y=${center[1] - 6 * px}
                      font-size=${12.5 * px}
                      text-anchor="middle"
                      dominant-baseline="central"
                      pointer-events="none"
                    >${name}</text>
                    <text
                      class="plan-label room-meta"
                      x=${center[0]}
                      y=${center[1] + 9 * px}
                      font-size=${10.5 * px}
                      text-anchor="middle"
                      dominant-baseline="central"
                      pointer-events="none"
                    >${areaM2.toFixed(1)} m²</text>
                  `
                : nothing
            }
          </g>
        `;
      })}

      ${unassignedFaces.map((face) => {
        const selected = selection?.kind === "face" && selection.faceId === face.id;
        const [cx, cy] = face.labelPoint;
        const r = 13 * px;
        return svg`
          <g data-hit="face" data-id=${face.id}>
            <polygon
              class="unassigned-face ${selected ? "selected" : ""}"
              points=${outlinePointsAttr(face.outline)}
              fill="url(#ed-hatch)"
              vector-effect="non-scaling-stroke"
            ></polygon>
            <g class="face-question" transform="translate(${cx} ${cy})" data-hit="face" data-id=${face.id}>
              <circle class="q-pill ${selected ? "selected" : ""}" r=${r} vector-effect="non-scaling-stroke"></circle>
              <text
                class="q-text"
                font-size=${13 * px}
                text-anchor="middle"
                dominant-baseline="central"
                pointer-events="none"
              >?</text>
            </g>
          </g>
        `;
      })}
    </g>
  `;
}

/** On top of the rooms, whose floor they go through. */
export function renderThroughLayer(
  house: House,
  plan: Plan,
  selection: EditorSelection | undefined,
): SVGTemplateResult {
  const isChosen = (kind: string, id: string): boolean =>
    selection?.kind === kind && "id" in selection && selection.id === id;
  return svg`
    <g class="objects-layer">
      ${plan.rooms
        .filter(({ kind }) => kind === "hole")
        .map(
          (hole) => svg`
            <g class="hit-ground ${isChosen("room", hole.id) ? "selected" : ""}" data-hit="room" data-id=${hole.id}>
              ${renderHoleSvg(hole)}
            </g>
          `,
        )}
      ${chimneysOn(house, plan).map((chimney) => {
        const selected = isChosen("chimney", chimney.id);
        return svg`
          <g class="hit-obj ${selected ? "selected" : ""}" data-hit="chimney" data-id=${chimney.id}>
            ${renderChimneySvg(chimney, false)}
            ${selected ? renderOutline(chimney) : nothing}
          </g>
        `;
      })}
    </g>
  `;
}

type Rect = Pick<PlanObject, "x" | "y" | "width" | "depth" | "angle">;

const renderOutline = ({ x, y, width, depth, angle }: Rect): SVGTemplateResult => svg`
  <rect
    class="sel-outline"
    transform="translate(${x} ${y}) rotate(${angle})"
    x=${-width / 2}
    y=${-depth / 2}
    width=${width}
    height=${depth}
    vector-effect="non-scaling-stroke"
  ></rect>
`;

export function renderObjectsLayer(
  plan: Plan,
  selection: EditorSelection | undefined,
): SVGTemplateResult {
  return svg`
    <g class="objects-layer">
      ${stacked(plan.objects ?? []).map((obj) => {
        const selected = selection?.kind === "object" && selection.id === obj.id;
        return svg`
          <g class="hit-obj ${selected ? "selected" : ""}" data-hit="object" data-id=${obj.id}>
            ${renderObjectSvg(obj, false)}
            ${selected ? renderOutline(obj) : nothing}
          </g>
        `;
      })}
    </g>
  `;
}

export function renderWallsAndOpeningsLayer(ctx: CanvasRenderContext): SVGTemplateResult {
  const { plan, openings, selection, px } = ctx;
  return svg`
    <g class="walls-layer">
      ${(plan.walls ?? []).map((wall) => {
        const selected = selection?.kind === "wall" && selection.id === wall.id;
        const hitW = Math.max(WALL_SIZES[wall.kind]?.thickness ?? 0.15, 16 * px);
        return svg`
          <g class="hit-wall ${selected ? "selected" : ""}" data-hit="wall" data-id=${wall.id}>
            ${renderWallSvg(wall, true)}
            ${
              selected
                ? svg`<line
                    class="wall-sel"
                    x1=${wall.begin.x}
                    y1=${wall.begin.y}
                    x2=${wall.end.x}
                    y2=${wall.end.y}
                    vector-effect="non-scaling-stroke"
                  ></line>`
                : nothing
            }
            <line
              class="hit-stroke"
              x1=${wall.begin.x}
              y1=${wall.begin.y}
              x2=${wall.end.x}
              y2=${wall.end.y}
              stroke-width=${hitW}
            ></line>
          </g>
        `;
      })}
    </g>
    <g class="openings-layer">
      ${openings.map((geom) => {
        const selected = selection?.kind === "opening" && selection.id === geom.opening.id;
        const band = Math.max(geom.wallThickness + 0.25, 22 * px);
        return svg`
          <g class="hit-opening ${selected ? "selected" : ""}" data-hit="opening" data-id=${geom.opening.id}>
            ${renderOpeningRotated(geom, false, true, Boolean(geom.opening.is_alarmed), false)}
            <g transform="translate(${geom.center[0]} ${geom.center[1]}) rotate(${geom.angleDeg})">
              <rect
                class=${selected ? "sel-outline" : "hit-fill"}
                x=${-geom.width / 2 - 0.08}
                y=${-band / 2}
                width=${geom.width + 0.16}
                height=${band}
                rx="0.08"
                vector-effect="non-scaling-stroke"
              ></rect>
            </g>
          </g>
        `;
      })}
    </g>
  `;
}

function itemHasCone(item: PlanItem): boolean {
  return (
    item.kind === "motion" ||
    item.kind === "presence" ||
    item.kind === "camera" ||
    (item.kind === "light" && item.shape === "beam")
  );
}

function itemHasCircle(item: PlanItem): boolean {
  return item.kind === "bluetooth" || (item.kind === "light" && item.shape !== "beam");
}

function renderItemCoverage(
  item: PlanItem,
  ctx: CanvasRenderContext,
): SVGTemplateResult | typeof nothing {
  const { plan, house, viewBox } = ctx;
  if (itemHasCone(item)) {
    const pts = detectorConeOutline(item, plan, house.openings, viewBox, house);
    const attr = pts.map(([x, y]) => `${x},${y}`).join(" ");
    return svg`<polygon class="ed-cone" points=${attr} vector-effect="non-scaling-stroke"></polygon>`;
  }
  if (itemHasCircle(item)) {
    const reach = item.reach ?? ITEM_SIZES[item.kind].reach ?? 3.5;
    return svg`<circle class="ed-cone" cx=${item.x} cy=${item.y} r=${reach} vector-effect="non-scaling-stroke"></circle>`;
  }
  return nothing;
}

export function renderItemsLayer(ctx: CanvasRenderContext): SVGTemplateResult {
  const { plan, states, selection, px } = ctx;
  const r = 13 * px;
  const iconSize = 15 * px;

  return svg`
    <g class="items-layer">
      ${(plan.items ?? []).map((item) => {
        const selected = selection?.kind === "item" && selection.id === item.id;
        const unbound = !item.entity && !item.panel;
        const dots = item.kind === "presence" ? resolveRadarTargets(item, states) : [];
        const path = itemIconPath(item.kind, undefined, item.entity, item.shape);
        return svg`
          <g>
            ${selected ? renderItemCoverage(item, ctx) : nothing}
            ${dots.map(
              (dot) => svg`<circle
                class="radar-dot"
                cx=${dot.x}
                cy=${dot.y}
                r=${4.5 * px}
                vector-effect="non-scaling-stroke"
              ></circle>`,
            )}
            <g class="hit-item" data-hit="item" data-id=${item.id} transform="translate(${item.x} ${item.y})">
              <circle
                class="item-circle ${unbound ? "unbound" : ""} ${selected ? "selected" : ""}"
                r=${r}
                vector-effect="non-scaling-stroke"
              ></circle>
              <svg
                x=${-iconSize / 2}
                y=${-iconSize / 2}
                width=${iconSize}
                height=${iconSize}
                viewBox="0 0 24 24"
                pointer-events="none"
              >
                <path class="item-icon-path" d=${path}></path>
              </svg>
            </g>
          </g>
        `;
      })}
    </g>
  `;
}

function renderRoofDetail(roof: Roof): SVGTemplateResult | typeof nothing {
  const hw = roof.width / 2;
  const hd = roof.depth / 2;
  if (roof.kind === "gable") {
    return svg`<line class="roof-ridge" x1=${-hw} y1="0" x2=${hw} y2="0" vector-effect="non-scaling-stroke"></line>`;
  }
  if (roof.kind === "hip") {
    const inset = Math.min(hw * 0.6, hd);
    const rx = Math.max(0, hw - inset);
    return svg`
      <line class="roof-ridge" x1=${-rx} y1="0" x2=${rx} y2="0" vector-effect="non-scaling-stroke"></line>
      <line class="roof-ridge" x1=${-hw} y1=${-hd} x2=${-rx} y2="0" vector-effect="non-scaling-stroke"></line>
      <line class="roof-ridge" x1=${-hw} y1=${hd} x2=${-rx} y2="0" vector-effect="non-scaling-stroke"></line>
      <line class="roof-ridge" x1=${hw} y1=${-hd} x2=${rx} y2="0" vector-effect="non-scaling-stroke"></line>
      <line class="roof-ridge" x1=${hw} y1=${hd} x2=${rx} y2="0" vector-effect="non-scaling-stroke"></line>
    `;
  }
  if (roof.kind === "shed") {
    const arrow = Math.min(hd * 0.55, 0.45);
    return svg`<path
      class="roof-ridge"
      d="M0 ${-arrow} V${arrow} M${-arrow * 0.5} ${arrow * 0.4} L0 ${arrow} L${arrow * 0.5} ${arrow * 0.4}"
      vector-effect="non-scaling-stroke"
    ></path>`;
  }
  return nothing;
}

/** Draws roofs as dashed transparent architectural overlays (edit mode only). */
export function renderRoofsLayer(
  plan: Plan,
  selection: EditorSelection | undefined,
): SVGTemplateResult | typeof nothing {
  const roofs = plan.roofs ?? [];
  if (roofs.length === 0) return nothing;
  return svg`
    <g class="roofs-layer">
      ${roofs.map((roof) => {
        const selected = selection?.kind === "roof" && selection.id === roof.id;
        return svg`
          <g
            class="hit-roof ${selected ? "selected" : ""}"
            data-hit="roof"
            data-id=${roof.id}
            transform="translate(${roof.x} ${roof.y}) rotate(${roof.angle})"
          >
            <rect
              class="roof-rect ${selected ? "selected" : ""}"
              x=${-roof.width / 2}
              y=${-roof.depth / 2}
              width=${roof.width}
              height=${roof.depth}
              vector-effect="non-scaling-stroke"
            ></rect>
            ${renderRoofDetail(roof)}
          </g>
        `;
      })}
    </g>
  `;
}

function renderGripCircle(
  x: number,
  y: number,
  px: number,
  gripKind: string,
  extra: string,
  cls = "grip-dot",
): SVGTemplateResult {
  return svg`
    <g class="grip-wrap" data-grip=${gripKind} data-extra=${extra}>
      <circle class="grip-hit" cx=${x} cy=${y} r=${15 * px}></circle>
      <circle class=${cls} cx=${x} cy=${y} r=${5.5 * px} vector-effect="non-scaling-stroke"></circle>
    </g>
  `;
}

function renderRectGrips(rect: Rect, px: number): SVGTemplateResult {
  const corners = rotatedRectCorners(rect);
  const names = ["nw", "ne", "se", "sw"] as const;
  const rad = (rect.angle * Math.PI) / 180;
  const rotDist = rect.depth / 2 + 24 * px;
  const rotX = rect.x + Math.sin(rad) * rotDist;
  const rotY = rect.y - Math.cos(rad) * rotDist;
  const edgeX = rect.x + Math.sin(rad) * (rect.depth / 2);
  const edgeY = rect.y - Math.cos(rad) * (rect.depth / 2);

  return svg`
    <g class="grips-layer">
      <line class="rot-stem" x1=${edgeX} y1=${edgeY} x2=${rotX} y2=${rotY} vector-effect="non-scaling-stroke"></line>
      ${renderGripCircle(rotX, rotY, px, "rect-rotate", "rot", "grip-dot rot")}
      ${corners.map(([cx, cy], i) => renderGripCircle(cx, cy, px, "rect-resize", names[i] ?? "se"))}
    </g>
  `;
}

function renderItemGrips(item: PlanItem, px: number): SVGTemplateResult | typeof nothing {
  if (itemHasCone(item)) {
    const reach = item.reach ?? ITEM_SIZES[item.kind].reach ?? 5;
    const angle = item.angle ?? ITEM_SIZES[item.kind].angle ?? 90;
    const dir = ((item.direction ?? 0) * Math.PI) / 180;
    const half = ((angle / 2) * Math.PI) / 180;
    const tipX = item.x + Math.cos(dir) * reach;
    const tipY = item.y + Math.sin(dir) * reach;
    const sideR = reach * 0.72;
    const leftX = item.x + Math.cos(dir - half) * sideR;
    const leftY = item.y + Math.sin(dir - half) * sideR;
    const rightX = item.x + Math.cos(dir + half) * sideR;
    const rightY = item.y + Math.sin(dir + half) * sideR;
    return svg`
      <g class="grips-layer">
        ${renderGripCircle(tipX, tipY, px, "cone-reach", "tip", "grip-dot rot")}
        ${renderGripCircle(leftX, leftY, px, "cone-angle", "left")}
        ${renderGripCircle(rightX, rightY, px, "cone-angle", "right")}
      </g>
    `;
  }
  if (itemHasCircle(item)) {
    const reach = item.reach ?? ITEM_SIZES[item.kind].reach ?? 3.5;
    return svg`
      <g class="grips-layer">
        ${renderGripCircle(item.x + reach, item.y, px, "circle-reach", "reach", "grip-dot rot")}
      </g>
    `;
  }
  return nothing;
}

/** Corners and sides. A side moves as a whole, or gets a new corner with the key for freedom. */
function renderGroundGrips(room: PlanRoom, px: number): SVGTemplateResult | typeof nothing {
  if (isIndoorRoom(room)) return nothing;
  const pts = room.outline;
  return svg`
    <g class="grips-layer">
      ${pts.map((pt, i) => {
        const next = pts[(i + 1) % pts.length] ?? pt;
        const [mx, my] = [(pt.x + next.x) / 2, (pt.y + next.y) / 2];
        return svg`
          ${renderGripCircle(mx, my, px, "poly-edge", String(i), "grip-dot insert")}
          ${renderGripCircle(pt.x, pt.y, px, "poly-vertex", String(i))}
        `;
      })}
    </g>
  `;
}

function renderOpeningGrips(
  { openings, px }: CanvasRenderContext,
  id: string,
): SVGTemplateResult | typeof nothing {
  const shown = openings.find(({ opening }) => opening.id === id);
  if (!shown) return nothing;
  const { start, end, center, outward, width } = shown;
  const away = 26 * px;
  return svg`
    <g class="grips-layer">
      ${renderGripCircle(start[0], start[1], px, "opening-end", "begin")}
      ${renderGripCircle(end[0], end[1], px, "opening-end", "end")}
      ${renderDimensionTag(center[0] + outward[0] * away, center[1] + outward[1] * away, `${width.toFixed(2)} m`, px)}
    </g>
  `;
}

/** Renders direct-manipulation canvas handles for the currently selected element. */
export function renderSelectionGrips(ctx: CanvasRenderContext): SVGTemplateResult | typeof nothing {
  const { plan, selection, px } = ctx;
  if (!selection) return nothing;
  switch (selection.kind) {
    case "wall":
      return renderWallGrips(plan, selection.id, px);
    case "object":
      return renderSelectedObjectGrips(plan, selection.id, px);
    case "roof":
      return renderSelectedRoofGrips(plan, selection.id, px);
    case "chimney": {
      const chimney = chimneysOn(ctx.house, plan).find(({ id }) => id === selection.id);
      return chimney ? renderRectGrips(chimney, px) : nothing;
    }
    case "ground":
      return renderGroundGrip(plan, selection.id, px);
    case "building":
      return renderBuildingGrips(ctx, selection.id);
    case "opening":
      return renderOpeningGrips(ctx, selection.id);
    case "item":
      return renderSelectedItemGrips(plan, selection.id, px);
    case "room":
      return renderSelectedRoomGrips(plan, selection.id, px);
    default:
      return nothing;
  }
}

/** On the edge of what a point changes around it. */
function renderGroundGrip(plan: Plan, id: string, px: number): SVGTemplateResult | typeof nothing {
  const point = plan.ground?.find((g) => g.id === id);
  if (!point) return nothing;
  const { x, y, reach } = point;
  return svg`
    <g class="grips-layer">
      ${renderGripCircle(x + reach, y, px, "ground-reach", "")}
      ${renderDimensionTag(x + reach, y - 18 * px, `${reach} m`, px)}
    </g>
  `;
}

/** A handle to turn it, which points where its front has turned to. */
function renderBuildingGrips(
  { house, silhouettes, px }: CanvasRenderContext,
  id: string,
): SVGTemplateResult | typeof nothing {
  const shown = silhouettes.find(({ building }) => building.id === id);
  const center = buildingCenter(house, id);
  if (!shown || !center) return nothing;
  const angle = shown.building.angle ?? 0;
  const radians = (angle * Math.PI) / 180;
  const { x, y, width, height } = shown.bounds;
  const [sin, cos] = [Math.sin(radians), Math.cos(radians)];
  // Until it is out of the outline around the building.
  const reach =
    Math.min(
      ((sin > 0 ? center.x - x : x + width - center.x) + 0.15) / (Math.abs(sin) || 1e-9),
      ((cos > 0 ? y + height - center.y : center.y - y) + 0.15) / (Math.abs(cos) || 1e-9),
    ) +
    30 * px;
  const [gx, gy] = [center.x - sin * reach, center.y + cos * reach];
  return svg`
    <g class="grips-layer">
      <line class="rot-stem" x1=${center.x} y1=${center.y} x2=${gx} y2=${gy} vector-effect="non-scaling-stroke"></line>
      ${renderGripCircle(gx, gy, px, "building-turn", "", "grip-dot rot")}
      ${angle ? renderDimensionTag(center.x, center.y + 22 * px, `${angle}°`, px) : nothing}
    </g>
  `;
}

function renderWallGrips(
  plan: Plan,
  wallId: string,
  px: number,
): SVGTemplateResult | typeof nothing {
  const wall = (plan.walls ?? []).find((w) => w.id === wallId);
  if (!wall) return nothing;
  const midX = (wall.begin.x + wall.end.x) / 2;
  const midY = (wall.begin.y + wall.end.y) / 2;
  return svg`
    <g class="grips-layer">
      ${renderGripCircle(wall.begin.x, wall.begin.y, px, "wall-end", "begin")}
      ${renderGripCircle(wall.end.x, wall.end.y, px, "wall-end", "end")}
      ${renderDimensionTag(midX, midY - 14 * px, `${wallLength(wall).toFixed(2)} m`, px)}
    </g>
  `;
}

function renderSelectedObjectGrips(
  plan: Plan,
  id: string,
  px: number,
): SVGTemplateResult | typeof nothing {
  const obj = (plan.objects ?? []).find((o) => o.id === id);
  return obj ? renderRectGrips(obj, px) : nothing;
}

function renderSelectedRoofGrips(
  plan: Plan,
  id: string,
  px: number,
): SVGTemplateResult | typeof nothing {
  const roof = (plan.roofs ?? []).find((r) => r.id === id);
  return roof ? renderRectGrips(roof, px) : nothing;
}

function renderSelectedItemGrips(
  plan: Plan,
  id: string,
  px: number,
): SVGTemplateResult | typeof nothing {
  const item = (plan.items ?? []).find((i) => i.id === id);
  return item ? renderItemGrips(item, px) : nothing;
}

function renderSelectedRoomGrips(
  plan: Plan,
  id: string,
  px: number,
): SVGTemplateResult | typeof nothing {
  const room = (plan.rooms ?? []).find((r) => r.id === id);
  return room ? renderGroundGrips(room, px) : nothing;
}

function renderDimensionTag(x: number, y: number, label: string, px: number): SVGTemplateResult {
  const w = Math.max(46, label.length * 7.2 + 14) * px;
  const h = 20 * px;
  return svg`
    <g pointer-events="none" transform="translate(${x} ${y})">
      <rect class="dim-pill" x=${-w / 2} y=${-h / 2} width=${w} height=${h} rx=${6 * px}></rect>
      <text class="dim-text" font-size=${11.5 * px} text-anchor="middle" dominant-baseline="central">${label}</text>
    </g>
  `;
}

function renderGuides(
  guides: readonly SnapGuide[] | undefined,
  snapPoint: PlanPoint | undefined,
  px: number,
): SVGTemplateResult {
  return svg`
    ${(guides ?? []).map(
      (g) => svg`<line
        class="snap-guide"
        x1=${g.from[0]}
        y1=${g.from[1]}
        x2=${g.to[0]}
        y2=${g.to[1]}
        vector-effect="non-scaling-stroke"
      ></line>`,
    )}
    ${
      snapPoint
        ? svg`<circle
            class="snap-ring"
            cx=${snapPoint.x}
            cy=${snapPoint.y}
            r=${5 * px}
            vector-effect="non-scaling-stroke"
          ></circle>`
        : nothing
    }
  `;
}

/** Renders live drawing / placement previews and snap alignment guides. */
export function renderGhostLayer(
  ghost: DrawingGhost | undefined,
  px: number,
): SVGTemplateResult | typeof nothing {
  if (!ghost) return nothing;
  return svg`
    <g class="ghost-layer" pointer-events="none">
      ${renderGuides(ghost.guides, ghost.snapPoint, px)}
      ${renderGhostShape(ghost, px)}
    </g>
  `;
}

function renderWallGhost(ghost: DrawingGhost, px: number): SVGTemplateResult | typeof nothing {
  if (!ghost.begin || !ghost.end) return nothing;
  const len = Math.hypot(ghost.end.x - ghost.begin.x, ghost.end.y - ghost.begin.y);
  const label = ghost.typedLength ? `${ghost.typedLength} m ↵` : `${len.toFixed(2)} m`;
  const mx = (ghost.begin.x + ghost.end.x) / 2;
  const my = (ghost.begin.y + ghost.end.y) / 2;
  return svg`
    <line
      class="ghost-line"
      x1=${ghost.begin.x}
      y1=${ghost.begin.y}
      x2=${ghost.end.x}
      y2=${ghost.end.y}
      vector-effect="non-scaling-stroke"
    ></line>
    ${len > 0.05 || ghost.typedLength ? renderDimensionTag(mx, my - 16 * px, label, px) : nothing}
  `;
}

function renderRectGhost(ghost: DrawingGhost, px: number): SVGTemplateResult | typeof nothing {
  if (!ghost.begin || !ghost.end) return nothing;
  const x = Math.min(ghost.begin.x, ghost.end.x);
  const y = Math.min(ghost.begin.y, ghost.end.y);
  const w = Math.abs(ghost.end.x - ghost.begin.x);
  const h = Math.abs(ghost.end.y - ghost.begin.y);
  return svg`
    <rect class="ghost-rect" x=${x} y=${y} width=${w} height=${h} vector-effect="non-scaling-stroke"></rect>
    ${w > 0.1 && h > 0.1 ? renderDimensionTag(x + w / 2, y - 14 * px, `${w.toFixed(1)} × ${h.toFixed(1)} m`, px) : nothing}
  `;
}

function renderPolyGhost(ghost: DrawingGhost, px: number): SVGTemplateResult | typeof nothing {
  if (!ghost.points || ghost.points.length === 0) return nothing;
  const pts = ghost.end ? [...ghost.points, ghost.end] : ghost.points;
  const first = ghost.points[0];
  return svg`
    <polyline
      class="ghost-line"
      points=${outlinePointsAttr(pts)}
      fill="rgba(3, 155, 229, 0.08)"
      vector-effect="non-scaling-stroke"
    ></polyline>
    ${first ? svg`<circle class="snap-ring" cx=${first.x} cy=${first.y} r=${6 * px} vector-effect="non-scaling-stroke"></circle>` : nothing}
  `;
}

function renderGhostShape(ghost: DrawingGhost, px: number): SVGTemplateResult | typeof nothing {
  switch (ghost.kind) {
    case "wall":
      return renderWallGhost(ghost, px);
    case "rect":
      return renderRectGhost(ghost, px);
    case "poly":
      return renderPolyGhost(ghost, px);
    case "opening":
      return ghost.opening
        ? svg`<g opacity="0.72">${renderOpeningRotated(ghost.opening, false, true, false, false)}</g>`
        : nothing;
    case "object":
      return ghost.object
        ? svg`<g opacity="0.65">${renderObjectSvg(ghost.object, false)}</g>`
        : nothing;
    case "device":
      return ghost.device
        ? svg`<circle class="item-circle unbound" cx=${ghost.device.x} cy=${ghost.device.y} r=${13 * px} opacity="0.75" vector-effect="non-scaling-stroke"></circle>`
        : nothing;
    case "balcony":
      return ghost.balcony
        ? svg`<polygon points=${outlinePointsAttr(ghost.balcony.outline)} fill=${GROUND_FILLS.balcony} stroke=${GROUND_STROKES.balcony} stroke-width="1.5" stroke-dasharray="4 3" vector-effect="non-scaling-stroke"></polygon>`
        : nothing;
    case "roof":
      return ghost.roof
        ? svg`<rect class="roof-rect selected" transform="translate(${ghost.roof.x} ${ghost.roof.y}) rotate(${ghost.roof.angle})" x=${-ghost.roof.width / 2} y=${-ghost.roof.depth / 2} width=${ghost.roof.width} height=${ghost.roof.depth} opacity="0.75" vector-effect="non-scaling-stroke"></rect>`
        : nothing;
  }
}

/** Picks a clean architectural scale bar length in metres for the current zoom level. */
export function niceScaleBar(scalePxPerMetre: number): {
  readonly metres: number;
  readonly widthPx: number;
} {
  const candidates = [0.5, 1, 2, 5, 10, 20];
  for (const metres of candidates) {
    const px = metres * scalePxPerMetre;
    if (px >= 48 && px <= 120) return { metres, widthPx: Math.round(px) };
  }
  const fallback = scalePxPerMetre > 120 ? 0.5 : 20;
  return {
    metres: fallback,
    widthPx: Math.round(Math.max(36, Math.min(140, fallback * scalePxPerMetre))),
  };
}

/** The drawing that a floor was made from, to trace what is still missing. */
export function renderPicture({ picture }: Plan): SVGTemplateResult | typeof nothing {
  if (!picture) return nothing;
  const { image, x, y, width, height } = picture;
  return svg`<image
    href=${`/api/image/serve/${image}/original`}
    x=${x} y=${y} width=${width} height=${height}
    opacity="0.4"
    preserveAspectRatio="none"
    pointer-events="none"
  ></image>`;
}
