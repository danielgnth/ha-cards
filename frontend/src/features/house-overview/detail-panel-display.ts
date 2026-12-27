import {
  mdiMonitor,
  mdiMonitorOff,
  mdiOpenInNew,
  mdiTabletDashboard,
  mdiTrashCanOutline,
} from "@mdi/js";
import { html, nothing, type TemplateResult } from "lit";
import type { AreasTexts } from "#shared/areas-kit";
import type { AreaInfo, Plan, PlanItem, RoomSummary, Screen } from "#shared/domain";
import { roomAt } from "#shared/house";
import type { DetailItemCallbacks } from "./detail-panel-items";

/** A display on the wall, with a way to what it shows. */
export function renderDisplayDetail(
  plan: Plan,
  areas: readonly AreaInfo[],
  item: PlanItem,
  panels: readonly RoomSummary[],
  screens: readonly Screen[],
  texts: AreasTexts,
  cb: DetailItemCallbacks,
): TemplateResult {
  const panel = panels.find(({ slug }) => slug === item.panel);
  const screen = screens.find(({ id }) => id === item.screen);
  const area = roomAt(plan, [item.x, item.y])?.area;
  return html`
    <div class="col">
      ${cb.renderBack()}
      <div class="card">
        <h2>
          <rp-icon .path=${mdiTabletDashboard}></rp-icon>
          ${panel?.name ?? texts.ed_dev_panel}
          <small>${areas.find(({ id }) => id === area)?.name ?? nothing}</small>
        </h2>
        ${
          panel
            ? html`<a class="lnk" href="/wall/${panel.slug}" target="_blank" rel="noopener">
                <rp-icon .path=${mdiOpenInNew}></rp-icon>${texts.panel_open}
              </a>`
            : html`<p class="note">${texts.panel_missing}</p>`
        }
        ${
          screen
            ? html`
                <p class="note">${screen.area ? `${screen.area} · ${screen.name}` : screen.name}</p>
                <button class="lnk" data-button=${screen.turn_on} @click=${cb.onButton}>
                  <rp-icon .path=${mdiMonitor}></rp-icon>${texts.screen_on}
                </button>
                <button class="lnk" data-button=${screen.turn_off} @click=${cb.onButton}>
                  <rp-icon .path=${mdiMonitorOff}></rp-icon>${texts.screen_off}
                </button>
              `
            : nothing
        }
        <button class="lnk del" @click=${cb.onRemoveItem}>
          <rp-icon .path=${mdiTrashCanOutline}></rp-icon>${texts.remove_from_plan}
        </button>
      </div>
    </div>
  `;
}
