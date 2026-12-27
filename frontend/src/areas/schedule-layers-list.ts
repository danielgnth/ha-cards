import { mdiClockOutline, mdiDownloadOutline, mdiPlus } from "@mdi/js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { AreaGroup, AreaInfo, ScheduleLayer } from "#domain";
import { buttonReset } from "#ui";
import type { AreasHass } from "./hass";
import { formatCondition } from "./schedule-logic";
import type { ScheduleTexts } from "./schedule-texts";
import { areasStyles } from "./styles";

/**
 * Left column of the Schedules page: "What happens", drag-reorderable overrides with trial switches,
 * "Normal", "+ Add override", and optional Chauffage import button.
 */
@customElement("rp-schedule-layers-list")
export class ScheduleLayersList extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      .lay {
        cursor: pointer;
        min-height: 52px;
        margin: 0 -8px;
        padding: 4px 8px;
        width: auto;
        border-radius: 10px;
      }
      /* The lines between rows would follow the round corners. */
      .row.lay {
        border-top: 0;
      }
      .lay.cur {
        background: rgba(3, 155, 229, 0.13);
      }
      .lay.off-layer {
        opacity: 0.6;
      }
      .lay.drop-target {
        outline: 2px solid var(--ba-pri);
        outline-offset: -2px;
      }
      .lay-main {
        display: flex;
        align-items: center;
        gap: 10px;
        flex: 1;
        min-width: 0;
      }
      .lay-main > .grow {
        flex: 1;
        min-width: 0;
      }
      .lay-title {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .active-pill {
        display: inline-block;
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: var(--ba-ok);
        flex: none;
      }
      .disabled-tag {
        font-size: 11px;
        color: var(--ba-sub);
        font-weight: 400;
      }
      .dot {
        width: 10px;
        height: 10px;
        border-radius: 50%;
        flex: none;
      }
      .left-actions {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 2px;
        margin-top: 4px;
      }
    `,
  ];

  @property({ attribute: false }) layers: readonly ScheduleLayer[] = [];
  @property({ attribute: false }) selectedLayerId: string | null = null;
  @property({ attribute: false }) liveLayerIds: readonly string[] = [];
  @property({ attribute: false }) trialLayerIds: readonly string[] = [];
  @property({ attribute: false }) areas: readonly AreaInfo[] = [];
  @property({ attribute: false }) groups: readonly AreaGroup[] = [];
  @property({ attribute: false }) source?: AreasHass;
  @property({ attribute: false }) texts!: ScheduleTexts;
  @property({ type: String }) language = "en";
  @property({ type: Boolean }) canImportChauffage = false;

  @state() private dragLayerIndex?: number;
  @state() private dropLayerIndex?: number;

  protected override render(): TemplateResult {
    const { texts, layers } = this;
    const liveSet = new Set(this.liveLayerIds);
    const trialSet = new Set(this.trialLayerIds);
    const overrides = layers.filter((l) => l.condition !== null);
    const normal = layers.find((l) => l.condition === null);
    const hasAnyRows = layers.some((l) =>
      Object.values(l.rows).some((list) => (list?.length ?? 0) > 0),
    );

    return html`
      <div class="card">
        <div
          class="row lay ${this.selectedLayerId === null ? "cur" : ""}"
          role="button"
          tabindex="0"
          data-layer=""
          @click=${this.onSelectLayer}
          @keydown=${this.onLayerRowKeyDown}
        >
          <div class="lay-main">
            <rp-icon class="row-icon" .path=${mdiClockOutline}></rp-icon>
            <div class="grow">
              <strong>${texts.sched_what_happens}</strong>
              <small>${texts.sched_all_together}</small>
            </div>
          </div>
        </div>

        ${overrides.map((layer, idx) =>
          this.renderOverrideRow(layer, idx, liveSet.has(layer.id), trialSet.has(layer.id)),
        )}

        ${
          normal
            ? html`
                <div
                  class="row lay ${this.selectedLayerId === normal.id ? "cur" : ""}"
                  role="button"
                  tabindex="0"
                  data-layer=${normal.id}
                  @click=${this.onSelectLayer}
                  @keydown=${this.onLayerRowKeyDown}
                >
                  <div class="lay-main">
                    <i class="dot" style="background:#8d8d8d"></i>
                    <div class="grow">
                      <strong>${normal.name || texts.sched_normal}</strong>
                      <small>${texts.sched_normal_when}</small>
                    </div>
                  </div>
                </div>
              `
            : nothing
        }

        <div class="left-actions">
          <button class="lnk" @click=${this.onAddOverride}>
            <rp-icon .path=${mdiPlus}></rp-icon>${texts.sched_add_override}
          </button>
          ${
            this.canImportChauffage && hasAnyRows
              ? html`
                  <button class="lnk" @click=${this.onImport}>
                    <rp-icon .path=${mdiDownloadOutline}></rp-icon>${texts.sched_import_btn}
                  </button>
                `
              : nothing
          }
        </div>
        <p class="note">${texts.sched_layers_note}</p>
      </div>
    `;
  }

  private renderOverrideRow(
    layer: ScheduleLayer,
    idx: number,
    isLiveActive: boolean,
    isTrialChecked: boolean,
  ): TemplateResult {
    const { texts } = this;
    const when = formatCondition(
      layer.condition,
      this.areas,
      this.groups,
      this.source,
      texts,
      this.language,
    );
    const isSelected = this.selectedLayerId === layer.id;
    const isDropTarget = this.dropLayerIndex === idx && this.dragLayerIndex !== idx;

    return html`
      <div
        class="row lay ${isSelected ? "cur" : ""} ${layer.is_enabled ? "" : "off-layer"} ${isDropTarget ? "drop-target" : ""}"
        role="button"
        tabindex="0"
        draggable="true"
        data-layer=${layer.id}
        data-idx=${idx}
        @click=${this.onSelectLayer}
        @keydown=${this.onLayerRowKeyDown}
        @dragstart=${this.onLayerDragStart}
        @dragover=${this.onLayerDragOver}
        @drop=${this.onLayerDrop}
        @dragend=${this.onLayerDragEnd}
      >
        <div class="lay-main">
          <i class="dot" style="background:${layer.color ?? "#7fc49a"}"></i>
          <div class="grow">
            <div class="lay-title">
              <strong>${layer.name}</strong>
              ${
                isLiveActive
                  ? html`<i class="active-pill" title=${texts.sched_active_now}></i>`
                  : nothing
              }
              ${
                !layer.is_enabled
                  ? html`<span class="disabled-tag">${texts.sched_disabled}</span>`
                  : nothing
              }
            </div>
            <small>${when}</small>
          </div>
        </div>
        <button
          class="sw"
          role="switch"
          aria-label=${layer.name}
          aria-checked=${isTrialChecked}
          data-trial-layer=${layer.id}
          @click=${this.onToggleTrial}
        ></button>
      </div>
    `;
  }

  private onSelectLayer(event: Event): void {
    const id = (event.currentTarget as HTMLElement).dataset["layer"] ?? "";
    this.dispatchEvent(new CustomEvent("sched-layer-select", { detail: { layerId: id || null } }));
  }

  private onLayerRowKeyDown(event: KeyboardEvent): void {
    const el = event.currentTarget as HTMLElement;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      this.onSelectLayer(event);
      return;
    }
    if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      const idx = Number(el.dataset["idx"]);
      if (Number.isNaN(idx)) return;
      event.preventDefault();
      const dir = event.key === "ArrowUp" ? -1 : 1;
      this.dispatchEvent(
        new CustomEvent("sched-layer-move", { detail: { fromIndex: idx, toIndex: idx + dir } }),
      );
    }
  }

  private onLayerDragStart(event: DragEvent): void {
    const idx = Number((event.currentTarget as HTMLElement).dataset["idx"]);
    if (Number.isNaN(idx)) return;
    this.dragLayerIndex = idx;
    event.dataTransfer?.setData("text/plain", String(idx));
  }

  private onLayerDragOver(event: DragEvent): void {
    if (this.dragLayerIndex === undefined) return;
    event.preventDefault();
    const idx = Number((event.currentTarget as HTMLElement).dataset["idx"]);
    if (!Number.isNaN(idx)) this.dropLayerIndex = idx;
  }

  private onLayerDrop(event: DragEvent): void {
    event.preventDefault();
    const from = this.dragLayerIndex;
    const to = Number((event.currentTarget as HTMLElement).dataset["idx"]);
    this.dragLayerIndex = undefined;
    this.dropLayerIndex = undefined;
    if (from === undefined || Number.isNaN(to) || from === to) return;
    this.dispatchEvent(
      new CustomEvent("sched-layer-move", { detail: { fromIndex: from, toIndex: to } }),
    );
  }

  private onLayerDragEnd(): void {
    this.dragLayerIndex = undefined;
    this.dropLayerIndex = undefined;
  }

  private onToggleTrial(event: Event): void {
    event.stopPropagation();
    const layerId = (event.currentTarget as HTMLElement).dataset["trialLayer"];
    if (layerId) {
      this.dispatchEvent(new CustomEvent("sched-layer-trial", { detail: { layerId } }));
    }
  }

  private onAddOverride(): void {
    this.dispatchEvent(new CustomEvent("sched-layer-add"));
  }

  private onImport(): void {
    this.dispatchEvent(new CustomEvent("sched-layer-import"));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-schedule-layers-list": ScheduleLayersList;
  }
}
