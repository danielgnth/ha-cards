import { mdiFloorPlan, mdiHomePlusOutline, mdiOpenInNew } from "@mdi/js";
import { css, html, LitElement, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { AreaInfo } from "#domain";
import { buttonReset } from "#ui";
import { areasStyles } from "./styles";
import type { AreasTexts } from "./texts";

/** Friendly starting view when the house has no floor plans yet. */
@customElement("rp-areas-start")
export class AreasPlanStart extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        display: block;
        max-width: 560px;
        margin: 24px auto;
      }
      .start-card {
        padding: 24px;
      }
      .start-desc {
        margin: 10px 0 18px;
        color: var(--ba-sub);
        font-size: 14px;
        line-height: 1.5;
      }
      .start-actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 10px 14px;
      }
    `,
  ];

  @property({ attribute: false }) areas: readonly AreaInfo[] = [];
  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) texts!: AreasTexts;

  protected override render(): TemplateResult {
    const { texts } = this;
    if (this.areas.length === 0) {
      return html`
        <div class="card start-card">
          <h2>
            <rp-icon .path=${mdiHomePlusOutline}></rp-icon>
            ${texts.start_no_areas_title}
          </h2>
          <p class="start-desc">${texts.start_no_areas_desc}</p>
          <div class="start-actions">
            <a class="btn-primary" href="/config/areas/dashboard">
              ${texts.start_open_ha_areas}
              <rp-icon .path=${mdiOpenInNew}></rp-icon>
            </a>
          </div>
        </div>
      `;
    }
    return html`
      <div class="card start-card">
        <h2>
          <rp-icon .path=${mdiFloorPlan}></rp-icon>
          ${texts.start_title}
        </h2>
        <p class="start-desc">${texts.start_desc}</p>
        <div class="start-actions">
          <button class="btn-primary" ?disabled=${this.busy} @click=${this.startDraft}>
            ${texts.start_with_areas}
          </button>
          <button class="lnk" ?disabled=${this.busy} @click=${this.startEmpty}>
            ${texts.start_empty_floor}
          </button>
          <button class="lnk" ?disabled=${this.busy} @click=${this.openMap}>
            ${texts.map_open}
          </button>
        </div>
      </div>
    `;
  }

  private startDraft(): void {
    this.dispatchEvent(new CustomEvent("start-draft"));
  }

  private openMap(): void {
    this.dispatchEvent(new CustomEvent("map-open"));
  }

  private startEmpty(): void {
    this.dispatchEvent(new CustomEvent("start-empty"));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-areas-start": AreasPlanStart;
  }
}
