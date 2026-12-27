import {
  mdiAlertCircleOutline,
  mdiClockOutline,
  mdiHome,
  mdiPauseCircleOutline,
  mdiWindowOpenVariant,
} from "@mdi/js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { resolveIcon } from "#features/floorplan";
import { type AreasHass, areasStyles } from "#shared/areas-kit";
import type {
  AreaGroup,
  AreaInfo,
  House,
  ScheduleDay,
  ScheduleKind,
  ScheduleLayer,
  ScheduleNow,
  ThermostatHoldDetail,
} from "#shared/domain";
import { buttonReset, type IconPath } from "#shared/ui";
import { findNextChangeTime } from "./heating";
import { targetDisplayName } from "./logic";
import { formatUntil, summarizeNow } from "./now";
import { formatScheduleText, type ScheduleTexts } from "./texts";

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
  /** Whether this is about a single room. It needs no name then, and there is space to pause. */
  @property({ type: Boolean }) isRoom = false;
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
    const { texts } = this;
    const climateId = this.climateForArea(item.area);
    const { value, color, reason, problem } = summarizeNow(item, this, now);
    const name = this.isRoom
      ? nothing
      : `${targetDisplayName(item.area, this.areas, this.groups, texts)}: `;
    return html`
      <div class="item">
        <div class="item-head" style=${color ? `--row-color:${color}` : ""}>
          <rp-icon class="row-icon" .path=${this.itemIcon(item)}></rp-icon>
          <div class="grow">
            <strong>${name}${value}</strong>
            <small>${reason}</small>
          </div>
          ${this.renderPauseResume(item, climateId)}
        </div>
        ${problem ? this.renderProblem(problem.kind, problem.text) : nothing}
        ${item.reason === "by_hand" && !this.isTrial ? this.renderHoldActions(item, climateId, now) : nothing}
      </div>
    `;
  }

  private itemIcon(item: ScheduleNow): IconPath {
    if (item.reason === "paused") return mdiPauseCircleOutline;
    const area = this.areas.find((a) => a.id === item.area);
    const group = this.groups.find((g) => g.id === item.area);
    return resolveIcon(area?.icon ?? group?.icon, mdiHome);
  }

  private renderPauseResume(
    item: ScheduleNow,
    climateId: string | undefined,
  ): TemplateResult | typeof nothing {
    const isPaused = item.reason === "paused";
    if (!(isPaused || (this.isRoom && item.kind === "heating")) || !climateId || this.isTrial)
      return nothing;
    return html`
      <button
        class="lnk"
        data-entity=${climateId}
        data-area=${item.area}
        data-pause=${String(!isPaused)}
        @click=${this.onPause}
      >
        ${isPaused ? this.texts.sched_now_resume_pause : this.texts.sched_now_pause}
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

  private onPause(event: Event): void {
    if (this.isTrial) return;
    const { entity: entityId, area, pause } = (event.currentTarget as HTMLElement).dataset;
    if (!entityId || !area) return;
    this.dispatchEvent(
      new CustomEvent<ScheduleNowPauseDetail>("schedule-pause", {
        detail: { entityId, area, is_paused: pause === "true" },
      }),
    );
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-schedule-now-card": ScheduleNowCard;
  }
}
