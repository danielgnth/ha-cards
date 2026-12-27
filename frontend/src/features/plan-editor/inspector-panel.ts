import { mdiContentCopy, mdiTrashCanOutline } from "@mdi/js";
import { html, nothing, type TemplateResult } from "lit";
import type { AreasTexts } from "#shared/areas-kit";
import type { PlanItem, RoomSummary } from "#shared/domain";
import { ITEM_SIZES } from "#shared/house";
import type { InspectorCallbacks } from "./inspector-items";

interface PanelCallbacks extends InspectorCallbacks {
  readonly onPanel: (event: Event) => void;
}

/** A display on the wall. What it shows is chosen from Room Panels, not from devices. */
export function renderPanelInspector(
  { panel, height }: PlanItem,
  panels: readonly RoomSummary[],
  texts: AreasTexts,
  cb: PanelCallbacks,
): TemplateResult {
  const isGone = panel !== undefined && !panels.some(({ slug }) => slug === panel);
  return html`
    <div class="block">
      ${
        panels.length === 0
          ? html`<p class="note">${texts.ed_no_panels}</p>`
          : html`
              <div class="row">
                <div class="grow">${texts.ed_which_panel}</div>
                <select class="field" aria-label=${texts.ed_which_panel} @change=${cb.onPanel}>
                  <option value="" disabled ?selected=${!panel || isGone}>${texts.ed_choose_panel}</option>
                  ${panels.map(
                    ({ slug, name }) =>
                      html`<option value=${slug} ?selected=${slug === panel}>${name}</option>`,
                  )}
                </select>
              </div>
            `
      }
      ${isGone ? html`<p class="note">${texts.panel_missing}</p>` : nothing}
    </div>

    <details class="custom-details">
      <summary>${texts.ed_customize}</summary>
      <div class="row">
        <div class="grow">${texts.ed_height_m}</div>
        <input class="field num" type="number" min="0" max="30" step="0.1" data-prop="height" .value=${String(height ?? ITEM_SIZES.panel.height)} @change=${cb.onItemField} />
      </div>
    </details>

    <div class="action-row">
      <button class="lnk" @click=${cb.onDuplicate}>
        <rp-icon .path=${mdiContentCopy}></rp-icon>${texts.ed_duplicate}
      </button>
      <button class="lnk del" @click=${cb.onDelete}>
        <rp-icon .path=${mdiTrashCanOutline}></rp-icon>${texts.remove_from_plan}
      </button>
    </div>
  `;
}
