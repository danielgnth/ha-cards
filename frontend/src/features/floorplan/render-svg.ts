import { nothing, type SVGTemplateResult, svg } from "lit";
import type { FloorKind, Plan, PlanObject, PlanRoom, RoomKind, Wall } from "#shared/domain";
import {
  type BuildingSilhouette,
  type Chimney,
  hasFloor,
  type OpeningGeometry,
  outlinePointsAttr,
  railingOf,
  railingsOf,
  sashGeometry,
  WALL_SIZES,
} from "#shared/house";
import { symbolOf } from "./object-symbols";

/** Very muted translucent ground fills that look calm in both light and dark themes. */
export const GROUND_FILLS: Readonly<Record<RoomKind, string>> = {
  room: "var(--fp-room, #1c1c1c)",
  balcony: "rgba(150, 140, 126, 0.16)",
  terrace: "rgba(154, 140, 120, 0.18)",
  lawn: "rgba(74, 134, 80, 0.16)",
  path: "rgba(142, 142, 138, 0.18)",
  driveway: "rgba(122, 126, 134, 0.22)",
  flowerbed: "rgba(142, 98, 120, 0.16)",
  gravel: "rgba(150, 144, 132, 0.14)",
  pool: "rgba(56, 136, 184, 0.24)",
  hole: "var(--primary-background-color, #111111)",
};

export const GROUND_STROKES: Readonly<Record<RoomKind, string>> = {
  room: "none",
  balcony: "rgba(150, 140, 126, 0.35)",
  terrace: "rgba(154, 140, 120, 0.32)",
  lawn: "rgba(74, 134, 80, 0.26)",
  path: "rgba(142, 142, 138, 0.3)",
  driveway: "rgba(122, 126, 134, 0.34)",
  flowerbed: "rgba(142, 98, 120, 0.3)",
  gravel: "rgba(150, 144, 132, 0.26)",
  pool: "rgba(56, 136, 184, 0.45)",
  hole: "var(--fp-wall-inner, #707070)",
};

/** Renders a single architectural top-view furniture or garden object inside an SVG. */
export function renderObjectSvg(obj: PlanObject, isMuted = true): SVGTemplateResult {
  const sym = symbolOf(obj);
  const preserve = sym.preserveAspect ? "xMidYMid meet" : "none";
  const cls = isMuted ? "fp-object muted" : "fp-object";
  return svg`
    <g
      class=${cls}
      transform="translate(${obj.x} ${obj.y}) rotate(${obj.angle}) translate(${-obj.width / 2} ${-obj.depth / 2})"
    >
      <svg
        x="0"
        y="0"
        width=${obj.width}
        height=${obj.depth}
        viewBox="0 0 100 100"
        preserveAspectRatio=${preserve}
        overflow="visible"
      >
        <path class="fp-obj-fill" d=${sym.fill} vector-effect="non-scaling-stroke"></path>
        ${
          sym.detail
            ? svg`<path class="fp-obj-detail" d=${sym.detail} vector-effect="non-scaling-stroke"></path>`
            : nothing
        }
      </svg>
    </g>
  `;
}

/** Renders a wall line with thickness and visual style matching its `WallKind`. */
export function renderWallSvg(
  wall: Wall,
  showDividers = false,
): SVGTemplateResult | typeof nothing {
  if (wall.kind === "divider") {
    if (!showDividers) return nothing;
    return svg`<line
      class="wall-divider"
      x1=${wall.begin.x}
      y1=${wall.begin.y}
      x2=${wall.end.x}
      y2=${wall.end.y}
      stroke-width="1.2"
      stroke-dasharray="4 4"
      vector-effect="non-scaling-stroke"
    ></line>`;
  }
  const thickness = WALL_SIZES[wall.kind]?.thickness ?? 0.15;
  // A slanted wall with square ends would stick out at its corners.
  const isStraight = wall.begin.x === wall.end.x || wall.begin.y === wall.end.y;
  const cls = `wall-line wall-${wall.kind} ${isStraight ? "straight" : ""}`;
  return svg`<line
    class=${cls}
    x1=${wall.begin.x}
    y1=${wall.begin.y}
    x2=${wall.end.x}
    y2=${wall.end.y}
    stroke-width=${Math.max(0.05, thickness)}
  ></line>`;
}

const FLOOR_FILLS: Readonly<Record<FloorKind, string>> = {
  stone: GROUND_FILLS.balcony,
  wood: "rgba(176, 128, 72, 0.3)",
  tiles: "rgba(190, 176, 158, 0.34)",
};

/** Renders a balcony or a part of the garden, with the railing where there is no wall. */
export function renderGroundSvg(room: PlanRoom, plan: Plan): SVGTemplateResult | typeof nothing {
  if ((room.outline?.length ?? 0) < 3) return nothing;
  const railing = railingOf(room);
  return svg`<polygon
      class="ground-poly ground-${room.kind}"
      points=${outlinePointsAttr(room.outline)}
      fill=${room.floor && hasFloor(room) ? FLOOR_FILLS[room.floor] : GROUND_FILLS[room.kind]}
      stroke=${GROUND_STROKES[room.kind]}
      stroke-width="1"
      vector-effect="non-scaling-stroke"
    ></polygon>
    ${railingsOf(plan, room).map(
      ([a, b]) => svg`<line
        class="wall-line wall-railing"
        x1=${a.x}
        y1=${a.y}
        x2=${b.x}
        y2=${b.y}
        stroke-width=${railing === "solid" ? 0.14 : 0.05}
        opacity=${railing === "glass" ? 0.5 : 1}
      ></line>`,
    )}`;
}

/** Where a floor is missing: dashed and crossed out, as architects draw it. */
export function renderHoleSvg({ outline }: PlanRoom): SVGTemplateResult | typeof nothing {
  if (outline.length < 3) return nothing;
  const [a, b, c, d] = outline;
  const cross =
    a && b && c && d && outline.length === 4
      ? ([
          [a, c],
          [b, d],
        ] as const)
      : [];
  return svg`
    <g class="floor-hole" fill=${GROUND_FILLS.hole} stroke=${GROUND_STROKES.hole} stroke-width="1" stroke-dasharray="4 3">
      <polygon points=${outlinePointsAttr(outline)} vector-effect="non-scaling-stroke"></polygon>
      ${cross.map(
        ([from, to]) =>
          svg`<line x1=${from.x} y1=${from.y} x2=${to.x} y2=${to.y} opacity="0.5" vector-effect="non-scaling-stroke"></line>`,
      )}
    </g>
  `;
}

/** A chimney, which every floor shows that it goes through. */
export const renderChimneySvg = (chimney: Chimney, isMuted = true): SVGTemplateResult =>
  renderObjectSvg({ ...chimney, kind: "chimney" }, isMuted);

/** Renders a building's ground-floor silhouette on the Outdoors view. */
export function renderBuildingSilhouetteSvg(sil: BuildingSilhouette): SVGTemplateResult {
  return svg`
    <g class="building-silhouette" data-building=${sil.building.id}>
      ${sil.rooms.map(
        (room) => svg`<polygon
          class="silhouette-fill"
          points=${outlinePointsAttr(room.outline)}
        ></polygon>`,
      )}
      ${sil.outerWalls.map((wall) => renderWallSvg(wall, false))}
      ${sil.openings.map((geom) => renderOpeningRotated(geom, false, false, false, false))}
    </g>
  `;
}

function openingLineColor(
  opening: OpeningGeometry["opening"],
  open: boolean,
  showOpenings: boolean,
  isAlarmed: boolean,
  armed: boolean,
  isInterior: boolean,
): string {
  if (isAlarmed && armed) return open ? "#e0564a" : "#5fc27e";
  if (opening.kind === "window" || (opening.kind === "door" && opening.shutter)) return "#7fa9bd";
  if (opening.kind === "garage") return open && showOpenings ? "#e69a2e" : "#8a8a8a";
  return showOpenings && !isInterior ? "#8a8a8a" : "#707070";
}

function openingSashColor(
  opening: OpeningGeometry["opening"],
  isInterior: boolean,
  isArmedAlert: boolean,
): string {
  if (isInterior && !opening.contact && !opening.second_contact) return "#6b6b6b";
  return isArmedAlert ? "#e0564a" : "#e69a2e";
}

function openingBodyHeight(opening: OpeningGeometry["opening"]): number {
  if (opening.kind === "garage") return 0.14;
  if (opening.kind === "window" || opening.shutter) return 0.08;
  return 0.11;
}

function renderOpeningSash(
  sash: NonNullable<OpeningGeometry["sash"]>,
  sashColor: string,
  showSash: boolean,
): SVGTemplateResult {
  return svg`<g class="sash" opacity=${showSash ? 1 : 0}>
    <path
      class="sash-leaf"
      stroke=${sashColor}
      d="M${sash.openTip[0]} ${sash.openTip[1]}L${sash.hinge[0]} ${sash.hinge[1]}"
    ></path>
    <path
      class="sash-arc"
      stroke=${sashColor}
      d="M${sash.openTip[0]} ${sash.openTip[1]}A${sash.length} ${sash.length} 0 0 ${sash.sweep} ${sash.closedTip[0]} ${sash.closedTip[1]}"
    ></path>
  </g>`;
}

function shouldShowSash(geom: OpeningGeometry, open: boolean, showOpenings: boolean): boolean {
  if (!geom.sash) return false;
  if (open && showOpenings) return true;
  return (
    geom.isInterior &&
    !geom.opening.contact &&
    !geom.opening.second_contact &&
    geom.opening.kind === "door"
  );
}

function secondSash({ opening, center, outward, width }: OpeningGeometry) {
  return (
    opening.second_contact &&
    sashGeometry(
      { ...opening, hinge: opening.hinge === "right" ? "left" : "right" },
      center,
      outward,
      width,
    )
  );
}

/** Renders an opening (gap, frame, mullion, sash & arc) at any wall angle. */
export function renderOpeningRotated(
  geom: OpeningGeometry,
  firstOpen: boolean,
  showOpenings: boolean,
  isAlarmed: boolean,
  armed: boolean,
  secondOpen = false,
): SVGTemplateResult {
  const open = firstOpen || secondOpen;
  const { opening, center, angleDeg, wallThickness, isInterior, sash, width } = geom;
  const lineColor = openingLineColor(opening, open, showOpenings, isAlarmed, armed, isInterior);
  const sashColor = openingSashColor(opening, isInterior, isAlarmed && armed && open);
  const showSash = shouldShowSash(geom, firstOpen, showOpenings);
  const other = secondSash(geom);
  const half = width / 2;
  const gapH = wallThickness + 0.04;
  const bodyH = openingBodyHeight(opening);
  const isGarageOpen = opening.kind === "garage" && open && showOpenings;
  const showBody =
    opening.kind !== "passage" &&
    (opening.kind !== "door" ||
      Boolean(opening.shutter) ||
      !shouldShowSash(geom, open, showOpenings));
  const showMullion =
    Boolean(opening.is_double) && opening.kind !== "garage" && opening.kind !== "passage";

  return svg`
    <g>
      <g transform="translate(${center[0]} ${center[1]}) rotate(${angleDeg})">
        <rect class="opening-gap" x=${-half} y=${-gapH / 2} width=${width} height=${gapH}></rect>
        ${
          showBody
            ? svg`<rect
                x=${-half}
                y=${-bodyH / 2}
                width=${width}
                height=${bodyH}
                fill=${lineColor}
                opacity=${isGarageOpen ? 0.55 : 1}
                stroke-dasharray=${isGarageOpen ? "0.2" : ""}
              ></rect>`
            : nothing
        }
        ${
          showMullion
            ? svg`<rect x="-0.035" y=${-wallThickness / 2} width="0.07" height=${wallThickness} fill=${lineColor}></rect>`
            : nothing
        }
      </g>
      ${sash ? renderOpeningSash(sash, sashColor, showSash) : nothing}
      ${other ? renderOpeningSash(other, sashColor, secondOpen && showOpenings) : nothing}
    </g>
  `;
}
