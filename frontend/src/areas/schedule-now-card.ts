import {
  mdiAlertCircleOutline,
  mdiClockOutline,
  mdiHome,
  mdiPauseCircleOutline,
  mdiWindowOpenVariant,
} from "@mdi/js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import type {
  AreaGroup,
  AreaInfo,
  House,
  ScheduleDay,
  ScheduleKind,
  ScheduleLayer,
  ScheduleNow,
} from "#domain";
import { resolveIcon } from "#floorplan";
import {
  formatHeatingValue,
  formatProblemText,
  heatingValueColor,
  type ThermostatHoldDetail,
  thermostatTextsFor,
} from "#thermostat";
import { buttonReset } from "#ui";
import { type AreasHass, haTemperatureUnit } from "./hass";
import {
  detectClimateProblem,
  findNextChangeTime,
  resolveAreaPresetTemperature,
} from "./schedule-heating";
import { formatShortDateTime, targetDisplayName, valueColor, valueLabel } from "./schedule-logic";
import { formatScheduleText, type ScheduleTexts } from "./schedule-texts";
import { areasStyles } from "./styles";

export interface ScheduleNowHoldDetail {
  readonly entityId: string;
  readonly area: string;
  readonly hold: ThermostatHoldDetail;
}

export interface ScheduleNowPauseDetail {
  readonly entityId: string;
  readonly area: string;
  readonly is_paused: boolean;
}

export interface ScheduleNowResumeDetail {
  readonly kind: ScheduleKind;
  readonly area: string;
  readonly entityId?: string;
}

const EXTEND_BUTTONS: readonly (readonly [minutes: number, label: string])[] = [
  [30, "+30 min"],
  [60, "+1 h"],
  [120, "+2 h"],
];

/**
 * Displays "Right now, and why" from `ScheduleNow[]` with manual-hold extend & release controls,
 * paused status, and plain-word thermostat problems.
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
      .item {
        padding: 10px 0;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .item + .item {
        border-top: 1px solid var(--ba-line);
      }
      .item-head {
        display: flex;
        align-items: center;
        gap: 12px;
        min-width: 0;
      }
      .item-head > .grow {
        flex: 1;
        min-width: 0;
      }
      .item-head strong {
        display: block;
        font-weight: 500;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .item-head small {
        display: block;
        color: var(--ba-sub);
        font-size: 12px;
      }
      .problem-line {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        margin-left: 32px;
        padding: 4px 9px;
        border-radius: 7px;
        border: 1px solid rgba(230, 154, 46, 0.35);
        background: rgba(230, 154, 46, 0.1);
        color: var(--ba-fg);
        font-size: 12px;
        align-self: flex-start;
        --rp-icon-size: 15px;
      }
      .problem-line rp-icon {
        color: var(--ba-warn);
        flex: none;
      }
      .hold-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-left: 32px;
      }
      .act-pill {
        display: inline-flex;
        align-items: center;
        height: 30px;
        padding: 0 11px;
        border-radius: 15px;
        border: 1px solid var(--ba-line);
        background: var(--ba-soft);
        color: var(--ba-fg);
        font-size: 12px;
        font-weight: 500;
        white-space: nowrap;
      }
      .act-pill.danger {
        border-color: rgba(219, 68, 55, 0.45);
        color: var(--ba-danger);
        background: rgba(219, 68, 55, 0.08);
      }
      @media (max-width: 520px) {
        .problem-line,
        .hold-actions {
          margin-left: 0;
        }
      }
    `,
  ];

  @property({ attribute: false }) house?: House;
  @property({ attribute: false }) items: readonly ScheduleNow[] = [];
  @property({ attribute: false }) today: readonly ScheduleDay[] = [];
  @property({ attribute: false }) kind: ScheduleKind = "heating";
  @property({ attribute: false }) layers: readonly ScheduleLayer[] = [];
  @property({ attribute: false }) areas: readonly AreaInfo[] = [];
  @property({ attribute: false }) groups: readonly AreaGroup[] = [];
  @property({ attribute: false }) source?: AreasHass;
  @property({ attribute: false }) texts!: ScheduleTexts;
  @property({ type: String }) language = "en";
  @property({ type: Boolean }) isTrial = false;
  @property({ attribute: false }) now?: Date;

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
    const now = this.now ?? new Date();
    const { texts, language } = this;
    const name = targetDisplayName(item.area, this.areas, this.groups, texts);
    const icon = this.itemIcon(item);
    const climateId = this.climateForArea(item.area);
    const tTexts = thermostatTextsFor(language);
    const { formattedVal, color } = this.itemAppearance(item, tTexts);
    const reasonText = this.formatReason(item, now);
    const detected =
      item.kind === "heating" && climateId
        ? detectClimateProblem(this.source?.states[climateId])
        : null;
    const problemText = detected
      ? formatProblemText(detected.problem, detected.until, tTexts, now)
      : null;

    return html`
      <div class="item">
        <div class="item-head" style=${color ? `--row-color:${color}` : ""}>
          <rp-icon class="row-icon" .path=${icon}></rp-icon>
          <div class="grow">
            <strong>${name}: ${formattedVal}</strong>
            <small>${reasonText}</small>
          </div>
          ${this.renderPauseResume(item, climateId)}
        </div>
        ${problemText && detected ? this.renderProblem(detected.problem, problemText) : nothing}
        ${item.reason === "by_hand" && !this.isTrial ? this.renderHoldActions(item, climateId, now) : nothing}
      </div>
    `;
  }

  private itemIcon(item: ScheduleNow): string {
    if (item.reason === "paused") return mdiPauseCircleOutline;
    const area = this.areas.find((a) => a.id === item.area);
    const group = this.groups.find((g) => g.id === item.area);
    return resolveIcon(area?.icon ?? group?.icon, mdiHome);
  }

  private itemAppearance(
    item: ScheduleNow,
    tTexts: ReturnType<typeof thermostatTextsFor>,
  ): { readonly formattedVal: string; readonly color: string } {
    const { texts, language } = this;
    const unit = haTemperatureUnit(this.source);
    const temp =
      item.temperature ??
      (item.kind === "heating" && item.value && this.house
        ? resolveAreaPresetTemperature(this.house, item.area, item.value, this.source)
        : null);
    const formattedVal =
      item.value === null
        ? "—"
        : item.kind === "heating"
          ? formatHeatingValue(item.value, temp, tTexts, language)
          : valueLabel(item.kind, item.value, texts, language);
    if (item.reason === "paused") return { formattedVal, color: "var(--ba-sub)" };
    if (item.reason === "by_hand") return { formattedVal, color: "var(--ba-pri)" };
    if (item.value === null) return { formattedVal, color: "" };
    const color =
      item.kind === "heating"
        ? heatingValueColor(item.value, temp, unit)
        : valueColor(item.kind, item.value);
    return { formattedVal, color };
  }

  private renderPauseResume(
    item: ScheduleNow,
    climateId: string | undefined,
  ): TemplateResult | typeof nothing {
    if (item.reason !== "paused" || !climateId || this.isTrial) return nothing;
    return html`
      <button
        class="lnk"
        data-entity=${climateId}
        data-area=${item.area}
        @click=${this.onResumePause}
      >
        ${this.texts.sched_now_resume_pause}
      </button>
    `;
  }

  private renderProblem(problem: string, text: string): TemplateResult {
    return html`
      <div class="problem-line" role="status">
        <rp-icon .path=${problem === "window_open" ? mdiWindowOpenVariant : mdiAlertCircleOutline}></rp-icon>
        <span>${text}</span>
      </div>
    `;
  }

  private renderHoldActions(
    item: ScheduleNow,
    climateId: string | undefined,
    now: Date,
  ): TemplateResult {
    const { texts } = this;
    const day = this.today.find((d) => d.kind === item.kind && d.area === item.area);
    const nextChange = findNextChangeTime(day?.segments, now);
    const untilTime = item.until ? formatUntil(item.until, this.language, now) : "";
    const showNext = Boolean(nextChange && nextChange.label !== untilTime && climateId);

    return html`
      <div class="hold-actions">
        ${
          climateId
            ? EXTEND_BUTTONS.map(
                ([minutes, label]) => html`
                  <button
                    class="act-pill"
                    data-entity=${climateId}
                    data-area=${item.area}
                    data-minutes=${minutes}
                    @click=${this.onExtendHold}
                  >
                    ${label}
                  </button>
                `,
              )
            : nothing
        }
        ${
          showNext && nextChange && climateId
            ? html`
                <button
                  class="act-pill"
                  data-entity=${climateId}
                  data-area=${item.area}
                  data-end="next"
                  @click=${this.onHoldNext}
                >
                  ${formatScheduleText(texts.sched_now_until_next, { time: nextChange.label })}
                </button>
              `
            : nothing
        }
        <button
          class="act-pill danger"
          data-kind=${item.kind}
          data-area=${item.area}
          data-entity=${climateId ?? ""}
          @click=${this.onResume}
        >
          ${texts.sched_now_back}
        </button>
      </div>
    `;
  }

  private climateForArea(areaId: string): string | undefined {
    return this.house?.areas[areaId]?.heating?.climate;
  }

  private formatReason(item: ScheduleNow, now: Date): string {
    const { texts } = this;
    const until = item.until ? formatUntil(item.until, this.language, now) : "";
    if (item.reason === "paused") {
      return texts.sched_now_paused;
    }
    if (item.reason === "by_hand") {
      return until
        ? formatScheduleText(texts.sched_now_by_hand_until, { time: until })
        : texts.sched_now_by_hand;
    }
    const layer = this.layers.find((l) => l.id === item.layer);
    const layerName = layer ? layer.name : texts.sched_normal;
    return until
      ? `${layerName}, ${formatScheduleText(texts.sched_now_until, { time: until })}`
      : layerName;
  }

  private onExtendHold(event: Event): void {
    const el = event.currentTarget as HTMLElement;
    const entityId = el.dataset["entity"];
    const area = el.dataset["area"];
    const minutes = Number(el.dataset["minutes"]);
    if (!entityId || !area || !Number.isFinite(minutes)) return;
    this.dispatchEvent(
      new CustomEvent<ScheduleNowHoldDetail>("schedule-hold", {
        detail: { entityId, area, hold: { minutes } },
      }),
    );
  }

  private onHoldNext(event: Event): void {
    const el = event.currentTarget as HTMLElement;
    const entityId = el.dataset["entity"];
    const area = el.dataset["area"];
    if (!entityId || !area) return;
    this.dispatchEvent(
      new CustomEvent<ScheduleNowHoldDetail>("schedule-hold", {
        detail: { entityId, area, hold: { end: "next" } },
      }),
    );
  }

  private onResume(event: Event): void {
    if (this.isTrial) return;
    const el = event.currentTarget as HTMLElement;
    const kind = el.dataset["kind"] as ScheduleKind | undefined;
    const area = el.dataset["area"];
    const entityId = el.dataset["entity"] || undefined;
    if (!kind || !area) return;
    this.dispatchEvent(
      new CustomEvent<ScheduleNowResumeDetail>("schedule-resume", {
        detail: { kind, area, ...(entityId ? { entityId } : {}) },
      }),
    );
  }

  private onResumePause(event: Event): void {
    if (this.isTrial) return;
    const el = event.currentTarget as HTMLElement;
    const entityId = el.dataset["entity"];
    const area = el.dataset["area"];
    if (!entityId || !area) return;
    this.dispatchEvent(
      new CustomEvent<ScheduleNowPauseDetail>("schedule-pause", {
        detail: { entityId, area, is_paused: false },
      }),
    );
  }
}

function formatUntil(iso: string, language: string, now: Date): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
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
  }
}
