import {
  mdiClockOutline,
  mdiDownloadOutline,
  mdiEyeOffOutline,
  mdiEyeOutline,
  mdiPlus,
} from "@mdi/js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { type AreasHass, areasStyles } from "#shared/areas-kit";
import type { AreaGroup, AreaInfo, ScheduleLayer } from "#shared/domain";
import { buttonReset } from "#shared/ui";
import { formatCondition } from "./logic";
import { formatScheduleText, type ScheduleTexts } from "./texts";

/**
 * Left column of the Schedules page: "What happens", drag-reorderable overrides with real switches
 * for manual overrides, active badges for automatic overrides, and a separate preview toggle,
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
        min-width: 0;
      }
      .lay-controls {
        display: flex;
        align-items: center;
        gap: 6px;
        flex: none;
      }
      .state-badge {
        padding: 2px 7px;
        border-radius: 9px;
        font-size: 11px;
        font-weight: 500;
        white-space: nowrap;
      }
      .state-badge.on {
        background: rgba(76, 175, 122, 0.18);
        color: var(--ba-ok);
      }
      .state-badge.off {
        background: var(--ba-soft);
        color: var(--ba-sub);
      }
      .state-badge.warn {
        background: rgba(230, 154, 46, 0.16);
        color: var(--ba-warn);
      }
      .preview-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 28px;
        height: 28px;
        border-radius: 50%;
        color: var(--ba-sub);
        opacity: 0.7;
        --rp-icon-size: 16px;
      }
      .preview-btn:hover {
        opacity: 1;
        background: var(--ba-soft);
      }
      .preview-btn[aria-pressed="true"] {
        opacity: 1;
        background: rgba(0, 154, 199, 0.16);
        color: var(--ba-pri);
      }
      .preview-btn.trial-off {
        opacity: 1;
        background: var(--ba-soft);
        color: var(--ba-fg);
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
  /** Saved manual layer IDs on the server; undefined treats all manual layers as saved. */
  @property({ attribute: false }) savedManualLayerIds?: readonly string[];
  /** Short-lived optimistic toggle states while a manual activation call is in flight. */
  @property({ attribute: false }) pendingManual?: ReadonlyMap<string, boolean>;
  @property({ type: Boolean }) isTrialMode = false;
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
    isTrialIncluded: boolean,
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
    const isPreviewOn = this.isTrialMode && isTrialIncluded;
    const isPreviewOff = this.isTrialMode && !isTrialIncluded && isLiveActive;

    return html`
      <div
        class="row lay ${isSelected ? "cur" : ""} ${layer.is_enabled ? "" : "off-layer"} ${isDropTarget ? "drop-target" : ""}"
        draggable="true"
        data-layer=${layer.id}
        data-idx=${idx}
        @dragstart=${this.onLayerDragStart}
        @dragover=${this.onLayerDragOver}
        @drop=${this.onLayerDrop}
        @dragend=${this.onLayerDragEnd}
      >
        <div
          class="lay-main"
          role="button"
          tabindex="0"
          data-select-layer=${layer.id}
          data-idx=${idx}
          @click=${this.onSelectLayer}
          @keydown=${this.onLayerRowKeyDown}
        >
          <i class="dot" style="background:${layer.color ?? "#7fc49a"}"></i>
          <div class="grow">
            <div class="lay-title">
              <strong>${layer.name}</strong>
            </div>
            <small>${when}</small>
          </div>
        </div>
        <div class="lay-controls">
          ${this.renderPrimaryControl(layer, isLiveActive)}
          <button
            class="preview-btn ${isPreviewOff ? "trial-off" : ""}"
            aria-label=${formatScheduleText(texts.sched_preview_layer, { name: layer.name })}
            aria-pressed=${isPreviewOn}
            title=${texts.sched_preview}
            data-trial-layer=${layer.id}
            @click=${this.onToggleTrial}
          >
            <rp-icon .path=${isPreviewOff ? mdiEyeOffOutline : mdiEyeOutline}></rp-icon>
          </button>
        </div>
      </div>
    `;
  }

  private renderPrimaryControl(layer: ScheduleLayer, isLiveActive: boolean): TemplateResult {
    const { texts } = this;
    if (!layer.is_enabled) {
      return html`<span class="state-badge off">${texts.sched_disabled}</span>`;
    }
    if (layer.condition?.kind === "manual") {
      const isSaved =
        this.savedManualLayerIds === undefined || this.savedManualLayerIds.includes(layer.id);
      if (!isSaved) {
        return html`<span class="state-badge warn">${texts.sched_save_first}</span>`;
      }
      const isChecked = this.pendingManual?.get(layer.id) ?? isLiveActive;
      return html`
        <button
          class="sw"
          role="switch"
          aria-label=${layer.name}
          aria-checked=${isChecked}
          data-manual-layer=${layer.id}
          data-next-enabled=${String(!isChecked)}
          @click=${this.onToggleManual}
        ></button>
      `;
    }
    return html`
      <span class="state-badge ${isLiveActive ? "on" : "off"}">
        ${isLiveActive ? texts.sched_active_now : texts.sched_inactive_now}
      </span>
    `;
  }

  private onSelectLayer(event: Event): void {
    const el = event.currentTarget as HTMLElement;
    const id = el.dataset["selectLayer"] ?? el.dataset["layer"] ?? "";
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

  private onToggleManual(event: Event): void {
    event.stopPropagation();
    const el = event.currentTarget as HTMLElement;
    const layerId = el.dataset["manualLayer"];
    const enabled = el.dataset["nextEnabled"] === "true";
    if (layerId) {
      this.dispatchEvent(new CustomEvent("sched-layer-activate", { detail: { layerId, enabled } }));
    }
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
