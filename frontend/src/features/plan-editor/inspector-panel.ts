import { mdiContentCopy, mdiTrashCanOutline } from "@mdi/js";
import { html, nothing, type TemplateResult } from "lit";
import type { AreasTexts } from "#shared/areas-kit";
import type { PlanItem, RoomSummary, Screen } from "#shared/domain";
import { ITEM_SIZES } from "#shared/house";
import type { InspectorCallbacks } from "./inspector-items";

interface PanelCallbacks extends InspectorCallbacks {
  readonly onPanel: (event: Event) => void;
  readonly onScreen: (event: Event) => void;
}

export interface ScreenChoice {
  readonly screens: readonly Screen[];
  /** Those of other places on the plans. Each of them only hangs once. */
  readonly used: ReadonlySet<string>;
  /** The name of the area that this place is in. */
  readonly area: string | undefined;
}

function renderScreens(
  chosen: string | undefined,
  { screens, used, area }: ScreenChoice,
  texts: AreasTexts,
  onScreen: (event: Event) => void,
): TemplateResult | typeof nothing {
  if (screens.length === 0 && !chosen) return nothing;
  const option = ({ id, name, area: where }: Screen): TemplateResult => {
    const label = where ? `${where} · ${name}` : name;
    return html`
      <option value=${id} ?selected=${id === chosen} ?disabled=${used.has(id)}>
        ${used.has(id) ? `${label} (${texts.ed_screen_used})` : label}
      </option>
    `;
  };
  const here = screens.filter((screen) => area !== undefined && screen.area === area);
  const others = screens.filter((screen) => !here.includes(screen));
  return html`
    <div class="row">
      <div class="grow">${texts.ed_which_screen}</div>
      <select class="field" aria-label=${texts.ed_which_screen} @change=${onScreen}>
        <option value="" ?selected=${!screens.some(({ id }) => id === chosen)}>${texts.ed_no_screen}</option>
        ${here.length > 0 ? html`<optgroup label=${texts.ed_screens_here}>${here.map(option)}</optgroup>` : nothing}
        ${
          others.length > 0
            ? html`<optgroup label=${texts.ed_screens_elsewhere}>${others.map(option)}</optgroup>`
            : nothing
        }
      </select>
    </div>
    <p class="note">${texts.ed_screen_note}</p>
  `;
}

/** A display on the wall. What it shows is chosen from Room Panels, not from devices. */
export function renderPanelInspector(
  { panel, screen, height }: PlanItem,
  panels: readonly RoomSummary[],
  choice: ScreenChoice,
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
      ${renderScreens(screen, choice, texts, cb.onScreen)}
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
