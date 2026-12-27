import { mdiClockOutline, mdiHome, mdiLeaf } from "@mdi/js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import type {
  AreaGroup,
  AreaInfo,
  AreaUse,
  House,
  ScheduleKind,
  ScheduleLayer,
  ScheduleNow,
} from "#domain";
import { resolveIcon } from "#floorplan";
import { buttonReset } from "#ui";
import type { AreasHass } from "./hass";
import { updateAreaSettings } from "./house-edits";
import {
  collectTargetPresets,
  formatShortDateTime,
  presetLabel,
  targetDisplayName,
  valueColor,
  valueLabel,
} from "./schedule-logic";
import { areasStyles } from "./styles";
import { type AreasTexts, formatText } from "./texts";

/**
 * Displays "Right now, and why" from `ScheduleNow[]` (with an "End" action for manual holds).
 */
@customElement("rp-schedule-now-card")
export class ScheduleNowCard extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
    `,
  ];

  @property({ attribute: false }) items: readonly ScheduleNow[] = [];
  @property({ attribute: false }) kind: ScheduleKind = "heating";
  @property({ attribute: false }) layers: readonly ScheduleLayer[] = [];
  @property({ attribute: false }) areas: readonly AreaInfo[] = [];
  @property({ attribute: false }) groups: readonly AreaGroup[] = [];
  @property({ attribute: false }) texts!: AreasTexts;
  @property({ type: String }) language = "en";
  @property({ type: Boolean }) isTrial = false;

  protected override render(): TemplateResult {
    const { texts } = this;
    const matching = this.items.filter((item) => item.kind === this.kind);
    return html`
      <div class="card">
        <h3><rp-icon .path=${mdiClockOutline}></rp-icon>${texts.sched_now_title}</h3>
        ${
          matching.length === 0
            ? html`<p class="note">${texts.sched_now_empty}</p>`
            : matching.map((item) => this.renderItem(item))
        }
      </div>
    `;
  }

  private renderItem(item: ScheduleNow): TemplateResult {
    const { texts } = this;
    const area = this.areas.find((a) => a.id === item.area);
    const group = this.groups.find((g) => g.id === item.area);
    const name = targetDisplayName(item.area, this.areas, this.groups, texts);
    const icon = resolveIcon(area?.icon ?? group?.icon, mdiHome);
    const formattedVal = item.value !== null ? valueLabel(item.kind, item.value, texts) : "—";
    const color =
      item.reason === "by_hand"
        ? "#b07fd0"
        : item.value !== null
          ? valueColor(item.kind, item.value)
          : "";
    const reasonText = this.formatReason(item);

    return html`
      <div class="row" style=${color ? `--row-color:${color}` : ""}>
        <rp-icon class="row-icon" .path=${icon}></rp-icon>
        <div class="grow">
          <strong>${name}: ${formattedVal}</strong>
          <small>${reasonText}</small>
        </div>
        ${
          item.reason === "by_hand" && !this.isTrial
            ? html`
                <button
                  class="lnk"
                  data-kind=${item.kind}
                  data-area=${item.area}
                  @click=${this.onResume}
                >
                  ${texts.sched_now_end}
                </button>
              `
            : nothing
        }
      </div>
    `;
  }

  private formatReason(item: ScheduleNow): string {
    const { texts } = this;
    const until = item.until ? formatUntil(item.until, this.language) : "";
    if (item.reason === "not_in_use") {
      return until
        ? formatText(texts.sched_now_not_in_use_until, { time: until })
        : texts.sched_now_not_in_use;
    }
    if (item.reason === "by_hand") {
      return until
        ? formatText(texts.sched_now_by_hand_until, { time: until })
        : texts.sched_now_by_hand;
    }
    const layer = this.layers.find((l) => l.id === item.layer);
    const layerName = layer ? layer.name : texts.sched_normal;
    return until
      ? `${layerName}, ${formatText(texts.sched_now_until, { time: until })}`
      : layerName;
  }

  private onResume(event: Event): void {
    if (this.isTrial) return;
    const el = event.currentTarget as HTMLElement;
    const kind = el.dataset["kind"] as ScheduleKind | undefined;
    const area = el.dataset["area"];
    if (!kind || !area) return;
    this.dispatchEvent(new CustomEvent("schedule-resume", { detail: { kind, area } }));
  }
}

/**
 * Editable "While not in use" card reachable from the "In use" schedule.
 * Lets users configure heating preset and shutter position for each area or group.
 */
@customElement("rp-schedule-in-use-card")
export class ScheduleInUseCard extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      .use-row {
        flex-wrap: wrap;
        padding: 6px 0;
      }
      .use-controls {
        display: flex;
        flex-wrap: wrap;
        gap: 8px 12px;
        align-items: center;
      }
      .use-item {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        color: var(--ba-sub);
      }
      select.field.use-select {
        width: auto;
        min-width: 118px;
        height: 32px;
        font-size: 12px;
      }
    `,
  ];

  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) areas: readonly AreaInfo[] = [];
  @property({ attribute: false }) groups: readonly AreaGroup[] = [];
  @property({ attribute: false }) texts!: AreasTexts;
  @property({ attribute: false }) source?: AreasHass;

  protected override render(): TemplateResult {
    const { house, texts } = this;
    const targets = [
      ...this.groups.map((g) => ({ id: g.id, name: g.name, icon: g.icon })),
      ...this.areas.map((a) => ({ id: a.id, name: a.name, icon: a.icon })),
    ];
    const hasHeating = house.plugins.includes("heating");
    const hasOpenings = house.plugins.includes("openings");

    return html`
      <div class="card">
        <h3><rp-icon .path=${mdiLeaf}></rp-icon>${texts.in_use_title}</h3>
        <p class="note" style="margin:0 0 8px">${texts.sched_in_use_settings_note}</p>
        ${targets.map((target) => this.renderTargetRow(target, hasHeating, hasOpenings))}
      </div>
    `;
  }

  private renderTargetRow(
    target: { readonly id: string; readonly name: string; readonly icon: string | null },
    hasHeating: boolean,
    hasOpenings: boolean,
  ): TemplateResult {
    const { house, texts } = this;
    const use = house.areas[target.id]?.in_use ?? {};
    const presets = hasHeating
      ? collectTargetPresets(house, target.id, this.source, use.heating ? [use.heating] : [])
      : [];
    const customShutter =
      use.shutters !== undefined &&
      use.shutters !== 0 &&
      use.shutters !== 50 &&
      use.shutters !== 100;
    return html`
      <div class="row use-row">
        <rp-icon class="row-icon" .path=${resolveIcon(target.icon, mdiHome)}></rp-icon>
        <div class="grow">
          <strong>${target.name}</strong>
        </div>
        <div class="use-controls">
          ${
            hasHeating
              ? html`
                  <label class="use-item">
                    <span>${texts.heating}</span>
                    <select
                      class="field use-select"
                      aria-label=${`${target.name} ${texts.in_use_heating}`}
                      data-target=${target.id}
                      .value=${use.heating ?? ""}
                      @change=${this.onHeatingChange}
                    >
                      <option value="">${texts.in_use_keep}</option>
                      ${presets.map(
                        (p) => html`
                          <option value=${p} ?selected=${use.heating === p}>
                            ${presetLabel(p, texts)}
                          </option>
                        `,
                      )}
                    </select>
                  </label>
                `
              : nothing
          }
          ${
            hasOpenings
              ? html`
                  <label class="use-item">
                    <span>${texts.sched_kind_shutters}</span>
                    <select
                      class="field use-select"
                      aria-label=${`${target.name} ${texts.in_use_shutters}`}
                      data-target=${target.id}
                      .value=${use.shutters !== undefined ? String(use.shutters) : ""}
                      @change=${this.onShuttersChange}
                    >
                      <option value="">${texts.in_use_keep}</option>
                      <option value="0" ?selected=${use.shutters === 0}>
                        ${texts.sched_shutter_closed}
                      </option>
                      <option value="50" ?selected=${use.shutters === 50}>50%</option>
                      <option value="100" ?selected=${use.shutters === 100}>
                        ${texts.sched_shutter_open}
                      </option>
                      ${
                        customShutter
                          ? html`<option value=${use.shutters} ?selected=${true}>${use.shutters}%</option>`
                          : nothing
                      }
                    </select>
                  </label>
                `
              : nothing
          }
        </div>
      </div>
    `;
  }

  private emitUse(targetId: string, nextUse: AreaUse): void {
    const cleaned =
      nextUse.heating === undefined && nextUse.shutters === undefined ? undefined : nextUse;
    const nextHouse = updateAreaSettings(this.house, targetId, { in_use: cleaned });
    this.dispatchEvent(new CustomEvent<House>("house-edit", { detail: nextHouse }));
  }

  private onHeatingChange(event: Event): void {
    const select = event.currentTarget as HTMLSelectElement;
    const targetId = select.dataset["target"];
    if (!targetId) return;
    const prev = this.house.areas[targetId]?.in_use ?? {};
    const heating = select.value || undefined;
    const next: AreaUse = {
      ...(heating !== undefined ? { heating } : {}),
      ...(prev.shutters !== undefined ? { shutters: prev.shutters } : {}),
    };
    this.emitUse(targetId, next);
  }

  private onShuttersChange(event: Event): void {
    const select = event.currentTarget as HTMLSelectElement;
    const targetId = select.dataset["target"];
    if (!targetId) return;
    const prev = this.house.areas[targetId]?.in_use ?? {};
    const shutters = select.value === "" ? undefined : Number(select.value);
    const next: AreaUse = {
      ...(prev.heating !== undefined ? { heating: prev.heating } : {}),
      ...(shutters !== undefined ? { shutters } : {}),
    };
    this.emitUse(targetId, next);
  }
}

function formatUntil(iso: string, language: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  const now = new Date();
  const sameDay =
    parsed.getFullYear() === now.getFullYear() &&
    parsed.getMonth() === now.getMonth() &&
    parsed.getDate() === now.getDate();
  if (sameDay) {
    return `${String(parsed.getHours()).padStart(2, "0")}:${String(parsed.getMinutes()).padStart(2, "0")}`;
  }
  return formatShortDateTime(iso, language);
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-schedule-now-card": ScheduleNowCard;
    "rp-schedule-in-use-card": ScheduleInUseCard;
  }
}
