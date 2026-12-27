import { mdiContentCopy, mdiTrashCanOutline } from "@mdi/js";
import { html, nothing, type SVGTemplateResult, svg, type TemplateResult } from "lit";
import type { AreasTexts } from "#shared/areas-kit";
import type { GroundPoint, Plan } from "#shared/domain";
import { type Contour, contoursOf, type Ground, type GroundBox } from "#shared/house";
import type { EditorSelection } from "./types";

/** With its sign, as heights are above or below the ground floor. */
export const formatHeight = (height: number): string =>
  `${height > 0 ? "+" : height < 0 ? "−" : "±"}${Math.abs(height).toFixed(2)}`;

const known = new WeakMap<Ground, { readonly key: string; readonly contours: Contour[] }>();

/** The same lines as long as the ground stays the same, or moving a chair would find them again. */
function contoursIn(ground: Ground, box: GroundBox): readonly Contour[] {
  const key = [box.x0, box.y0, box.x1, box.y1].map(Math.round).join();
  const before = known.get(ground);
  if (before?.key === key) return before.contours;
  const contours = contoursOf(ground, box);
  known.set(ground, { key, contours });
  return contours;
}

/** Lines of the same height, each with its height somewhere along it. */
export function renderContours(
  ground: Ground,
  box: GroundBox,
  px: number,
): SVGTemplateResult | typeof nothing {
  if (ground.isLevel) return nothing;
  return svg`
    <g class="contours" pointer-events="none">
      ${contoursIn(ground, box).map(({ height, lines }, i) => {
        const path = lines.map(([a, b]) => `M${a.x} ${a.y}L${b.x} ${b.y}`).join("");
        // Not next to those of the other lines.
        const label = lines[Math.floor(((i * 0.37) % 1) * lines.length)]?.[0];
        return svg`
          <path class="contour" d=${path} vector-effect="non-scaling-stroke"></path>
          ${label ? svg`<text class="contour-text" x=${label.x} y=${label.y} font-size=${10 * px}>${formatHeight(height)}</text>` : nothing}
        `;
      })}
    </g>
  `;
}

export function renderGroundPoints(
  plan: Plan,
  selection: EditorSelection | undefined,
  px: number,
): SVGTemplateResult | typeof nothing {
  if (!plan.ground?.length) return nothing;
  return svg`
    <g class="ground-points">
      ${plan.ground.map((point) => {
        const isSelected = selection?.kind === "ground" && selection.id === point.id;
        const size = 6 * px;
        return svg`
          <g data-hit="ground" data-id=${point.id} class="ground-point ${isSelected ? "selected" : ""}" transform="translate(${point.x} ${point.y})">
            ${isSelected ? svg`<circle class="ground-reach" r=${point.reach} vector-effect="non-scaling-stroke"></circle>` : nothing}
            <circle class="ground-hit" r=${16 * px}></circle>
            <path class="ground-mark" d="M0 ${-size}L${size} ${size * 0.8}H${-size}Z" vector-effect="non-scaling-stroke"></path>
            <text class="ground-text" y=${20 * px} font-size=${11.5 * px} text-anchor="middle">${formatHeight(point.height)}</text>
          </g>
        `;
      })}
    </g>
  `;
}

export interface GroundCallbacks {
  readonly onField: (event: Event) => void;
  readonly onDuplicate: () => void;
  readonly onDelete: () => void;
}

export function renderGroundPoint(
  point: GroundPoint,
  texts: AreasTexts,
  { onField, onDuplicate, onDelete }: GroundCallbacks,
): TemplateResult {
  return html`
    <p class="note" style="margin-top:0;margin-bottom:10px">${texts.ed_ground_note}</p>
    <div class="block">
      <div class="row">
        <div class="grow">${texts.ed_height_m}</div>
        <input class="field num" type="number" min="-50" max="50" step="0.05" data-prop="height" aria-label=${texts.ed_height_m} .value=${String(point.height)} @change=${onField} />
      </div>
      <div class="row">
        <div class="grow">${texts.ed_ground_reach}</div>
        <input class="field num" type="number" min="1" max="200" step="0.5" data-prop="reach" aria-label=${texts.ed_ground_reach} .value=${String(point.reach)} @change=${onField} />
      </div>
    </div>
    <div class="action-row">
      <button class="lnk" @click=${onDuplicate}>
        <rp-icon .path=${mdiContentCopy}></rp-icon>${texts.ed_duplicate}
      </button>
      <button class="lnk del" @click=${onDelete}>
        <rp-icon .path=${mdiTrashCanOutline}></rp-icon>${texts.ed_delete}
      </button>
    </div>
  `;
}
