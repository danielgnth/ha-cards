import { mdiArrowDown, mdiArrowUp, mdiClockOutline, mdiTrashCanOutline } from "@mdi/js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { AreaGroup, AreaInfo, House, ScheduleCondition, ScheduleLayer } from "#domain";
import { buttonReset } from "#ui";
import { type AreasHass, listDomainEntities } from "./hass";
import { LAYER_COLORS } from "./schedule-logic";
import { areasStyles } from "./styles";
import { type AreasTexts, formatText } from "./texts";

type ConditionGroup = "dates" | "season" | "calendar" | "manual" | "if" | "unknown";

const IF_KINDS = new Set(["state", "occupied", "unoccupied", "in_use", "nobody_home"]);
const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/**
 * Detail card for a schedule layer: Normal explanation, or override name, color, enabled switch,
 * reorder/remove with in-page confirmation, and full condition editor.
 */
@customElement("rp-schedule-layer-card")
export class ScheduleLayerCard extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      .dot {
        width: 10px;
        height: 10px;
        border-radius: 50%;
        flex: none;
      }
      .swatches {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      .swatch {
        width: 24px;
        height: 24px;
        border-radius: 50%;
        border: 2px solid transparent;
      }
      .swatch[aria-pressed="true"] {
        border-color: var(--ba-fg);
      }
      .cond-chips {
        margin: 8px 0 10px;
      }
      .season-pair {
        display: flex;
        gap: 6px;
        width: 56%;
      }
      .season-pair select {
        flex: 1;
        width: auto;
      }
      .layer-footer {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 12px;
        margin-top: 10px;
        padding-top: 8px;
        border-top: 1px solid var(--ba-line);
      }
      .confirm-box {
        margin-top: 10px;
      }
      .btn-danger {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        height: 32px;
        padding: 0 12px;
        border-radius: 16px;
        background: var(--ba-danger);
        color: #ffffff;
        font-size: 13px;
        font-weight: 500;
      }
    `,
  ];

  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) layer!: ScheduleLayer;
  @property({ type: Number }) layerIndex = 0;
  @property({ type: Number }) overrideCount = 0;
  @property({ attribute: false }) areas: readonly AreaInfo[] = [];
  @property({ attribute: false }) groups: readonly AreaGroup[] = [];
  @property({ attribute: false }) texts!: AreasTexts;
  @property({ attribute: false }) source?: AreasHass;

  @state() private confirmingRemove = false;

  private editingText = false;
  private nameBeforeEdit?: string;

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.editingText) this.endTextEdit();
  }

  protected override render(): TemplateResult {
    const { layer, texts } = this;
    if (layer.condition === null) {
      return html`
        <div class="card">
          <h3><rp-icon .path=${mdiClockOutline}></rp-icon>${layer.name || texts.sched_normal}</h3>
          <p class="note">${texts.sched_normal_note}</p>
        </div>
      `;
    }

    const cond = layer.condition;
    const group = conditionGroup(cond.kind);
    const color = layer.color ?? "#7fc49a";

    return html`
      <div class="card">
        <h3>
          <i class="dot" style="background:${color}"></i>
          ${formatText(texts.sched_when_applies, { name: layer.name })}
        </h3>
        <div class="chips cond-chips">
          ${(["dates", "season", "calendar", "manual", "if"] as const).map(
            (key) => html`
              <button
                class="chip"
                aria-pressed=${group === key}
                data-cond-group=${key}
                @click=${this.onConditionGroup}
              >
                ${texts[`sched_cond_${key}`]}
              </button>
            `,
          )}
        </div>
        ${this.renderConditionBody(cond, group)}

        <div class="row" style="margin-top:10px;border-top:1px solid var(--ba-line)">
          <div class="grow">${texts.name}</div>
          <input
            class="field"
            type="text"
            aria-label=${texts.name}
            .value=${layer.name}
            @focus=${this.onNameFocus}
            @input=${this.onNameInput}
            @blur=${this.onNameBlur}
          />
        </div>
        <div class="row">
          <div class="grow">${texts.sched_color}</div>
          <div class="swatches">
            ${LAYER_COLORS.map(
              (swatch) => html`
                <button
                  class="swatch"
                  style="background:${swatch}"
                  aria-label=${swatch}
                  aria-pressed=${color === swatch}
                  data-color=${swatch}
                  @click=${this.onColorChange}
                ></button>
              `,
            )}
          </div>
        </div>
        <div class="row">
          <div class="grow">${texts.sched_enabled}</div>
          <button
            class="sw"
            role="switch"
            aria-label=${texts.sched_enabled}
            aria-checked=${layer.is_enabled}
            @click=${this.onEnabledToggle}
          ></button>
        </div>

        <div class="layer-footer">
          <button
            class="lnk"
            ?disabled=${this.layerIndex <= 0}
            data-dir="-1"
            @click=${this.onMove}
          >
            <rp-icon .path=${mdiArrowUp}></rp-icon>${texts.sched_move_up}
          </button>
          <button
            class="lnk"
            ?disabled=${this.layerIndex >= this.overrideCount - 1}
            data-dir="1"
            @click=${this.onMove}
          >
            <rp-icon .path=${mdiArrowDown}></rp-icon>${texts.sched_move_down}
          </button>
          <button class="lnk del" @click=${this.askRemove}>
            <rp-icon .path=${mdiTrashCanOutline}></rp-icon>${texts.sched_remove_layer}
          </button>
        </div>

        ${
          this.confirmingRemove
            ? html`
                <div class="banner warn-box confirm-box" role="alert">
                  <span>${formatText(texts.sched_remove_layer_confirm, { name: layer.name })}</span>
                  <div class="banner-actions">
                    <button class="btn-ghost" @click=${this.cancelRemove}>${texts.cancel}</button>
                    <button class="btn-danger" @click=${this.confirmRemove}>
                      ${texts.confirm_remove}
                    </button>
                  </div>
                </div>
              `
            : nothing
        }
      </div>
    `;
  }

  private renderConditionBody(cond: ScheduleCondition, group: ConditionGroup): TemplateResult {
    const { texts } = this;
    if (group === "dates") return this.renderDatesEditor(cond);
    if (group === "season") return this.renderSeasonEditor(cond);
    if (group === "calendar") return this.renderCalendarEditor(cond);
    if (group === "manual") return html`<p class="note">${texts.sched_manual_note}</p>`;
    if (group === "if") return this.renderIfEditor(cond);
    return html`
      <div>
        <strong>${formatText(texts.sched_cond_unknown, { kind: cond.kind })}</strong>
        ${Object.entries(cond.options).map(
          ([k, v]) => html`
            <div class="row">
              <div class="grow">${k}</div>
              <small>${v ?? ""}</small>
            </div>
          `,
        )}
        <p class="note">${texts.sched_cond_unknown_note}</p>
      </div>
    `;
  }

  private renderDatesEditor(cond: ScheduleCondition): TemplateResult {
    const { texts } = this;
    return html`
      <div class="row">
        <div class="grow">${texts.sched_from}</div>
        <input
          class="field"
          type="datetime-local"
          aria-label=${texts.sched_from}
          data-opt="from"
          .value=${(cond.options["from"] ?? "").slice(0, 16)}
          @change=${this.onOptionChange}
        />
      </div>
      <div class="row">
        <div class="grow">${texts.sched_to}</div>
        <input
          class="field"
          type="datetime-local"
          aria-label=${texts.sched_to}
          data-opt="to"
          .value=${(cond.options["to"] ?? "").slice(0, 16)}
          @change=${this.onOptionChange}
        />
      </div>
    `;
  }

  private renderSeasonEditor(cond: ScheduleCondition): TemplateResult {
    const { texts } = this;
    return html`
      ${this.renderMonthDayRow("from", texts.sched_from, cond.options["from"] ?? "11-01")}
      ${this.renderMonthDayRow("to", texts.sched_to, cond.options["to"] ?? "03-31")}
      <p class="note">${texts.sched_every_year}</p>
    `;
  }

  private renderMonthDayRow(key: "from" | "to", label: string, mmdd: string): TemplateResult {
    const [mRaw, dRaw] = mmdd.split("-").map(Number);
    const month = mRaw && mRaw >= 1 && mRaw <= 12 ? mRaw : 1;
    const maxDay = DAYS_IN_MONTH[month - 1] ?? 31;
    const day = dRaw && dRaw >= 1 && dRaw <= maxDay ? dRaw : 1;
    const lang = this.source?.locale.language ?? "en";
    const monthName = (m: number): string => {
      try {
        return new Intl.DateTimeFormat(lang, { month: "short" }).format(new Date(2000, m - 1, 1));
      } catch {
        return String(m);
      }
    };
    return html`
      <div class="row">
        <div class="grow">${label}</div>
        <div class="season-pair">
          <select
            class="field"
            aria-label=${`${label} month`}
            data-season-key=${key}
            data-season-part="month"
            .value=${String(month)}
            @change=${this.onSeasonChange}
          >
            ${MONTHS.map(
              (m) => html`<option value=${m} ?selected=${m === month}>${monthName(m)}</option>`,
            )}
          </select>
          <select
            class="field"
            aria-label=${`${label} day`}
            data-season-key=${key}
            data-season-part="day"
            .value=${String(day)}
            @change=${this.onSeasonChange}
          >
            ${Array.from({ length: maxDay }, (_, i) => i + 1).map(
              (d) => html`<option value=${d} ?selected=${d === day}>${d}</option>`,
            )}
          </select>
        </div>
      </div>
    `;
  }

  private renderCalendarEditor(cond: ScheduleCondition): TemplateResult {
    const { texts } = this;
    const calendars = listDomainEntities(this.source, ["calendar"]);
    const current = cond.options["entity"] ?? "";
    return html`
      <div class="row">
        <div class="grow">${texts.sched_calendar_entity}</div>
        <select
          class="field"
          aria-label=${texts.sched_calendar_entity}
          data-opt="entity"
          .value=${current}
          @change=${this.onOptionChange}
        >
          <option value="">${texts.choose}</option>
          ${
            current && !calendars.some((c) => c.id === current)
              ? html`<option value=${current} ?selected=${true}>${current}</option>`
              : nothing
          }
          ${calendars.map(
            (cal) => html`
              <option value=${cal.id} ?selected=${cal.id === current}>${cal.name}</option>
            `,
          )}
        </select>
      </div>
      <div class="row">
        <div class="grow">${texts.sched_calendar_contains}</div>
        <input
          class="field"
          type="text"
          placeholder=${texts.sched_calendar_anything}
          aria-label=${texts.sched_calendar_contains}
          data-opt="contains"
          data-optional="1"
          .value=${cond.options["contains"] ?? ""}
          @focus=${this.onTextFocus}
          @input=${this.onOptionInput}
          @blur=${this.onOptionBlur}
        />
      </div>
    `;
  }

  private renderIfEditor(cond: ScheduleCondition): TemplateResult {
    const { texts } = this;
    const kind = cond.kind;
    const ifOptions: readonly (readonly [string, string])[] = [
      ["state", texts.sched_if_state],
      ...(this.house.plugins.includes("presence") || kind === "occupied" || kind === "unoccupied"
        ? ([
            ["occupied", texts.sched_if_occupied],
            ["unoccupied", texts.sched_if_unoccupied],
          ] as const)
        : []),
      ...(this.house.plugins.includes("in_use") || kind === "in_use"
        ? ([["in_use", texts.sched_if_in_use]] as const)
        : []),
      ["nobody_home", texts.sched_if_nobody_home],
    ];
    const allEntities = this.source
      ? Object.keys(this.source.states)
          .sort()
          .map((id) => ({
            id,
            name: String(this.source?.states[id]?.attributes["friendly_name"] || id),
          }))
      : [];
    const areaTargets = [
      ...this.areas.map((a) => ({ id: a.id, name: a.name })),
      ...this.groups.map((g) => ({ id: g.id, name: g.name })),
    ];

    return html`
      <div class="row">
        <div class="grow">${texts.sched_if_kind}</div>
        <select
          class="field"
          aria-label=${texts.sched_if_kind}
          .value=${kind}
          @change=${this.onIfKindChange}
        >
          ${ifOptions.map(
            ([k, label]) => html`<option value=${k} ?selected=${k === kind}>${label}</option>`,
          )}
        </select>
      </div>
      ${
        kind === "state"
          ? html`
              <div class="row">
                <div class="grow">${texts.sched_if_entity}</div>
                ${
                  allEntities.length > 0
                    ? html`
                        <select
                          class="field"
                          aria-label=${texts.sched_if_entity}
                          data-opt="entity"
                          .value=${cond.options["entity"] ?? ""}
                          @change=${this.onOptionChange}
                        >
                          <option value="">${texts.choose}</option>
                          ${allEntities.map(
                            (e) => html`
                              <option value=${e.id} ?selected=${e.id === cond.options["entity"]}>
                                ${e.name}
                              </option>
                            `,
                          )}
                        </select>
                      `
                    : html`
                        <input
                          class="field"
                          type="text"
                          aria-label=${texts.sched_if_entity}
                          data-opt="entity"
                          .value=${cond.options["entity"] ?? ""}
                          @focus=${this.onTextFocus}
                          @input=${this.onOptionInput}
                          @blur=${this.onOptionBlur}
                        />
                      `
                }
              </div>
              <div class="row">
                <div class="grow">${texts.sched_if_state_val}</div>
                <input
                  class="field"
                  type="text"
                  aria-label=${texts.sched_if_state_val}
                  data-opt="state"
                  .value=${cond.options["state"] ?? ""}
                  @focus=${this.onTextFocus}
                  @input=${this.onOptionInput}
                  @blur=${this.onOptionBlur}
                />
              </div>
            `
          : kind === "occupied" || kind === "unoccupied" || kind === "in_use"
            ? html`
                <div class="row">
                  <div class="grow">${texts.sched_if_area}</div>
                  <select
                    class="field"
                    aria-label=${texts.sched_if_area}
                    data-opt="area"
                    .value=${cond.options["area"] ?? ""}
                    @change=${this.onOptionChange}
                  >
                    <option value="">${texts.choose}</option>
                    ${areaTargets.map(
                      (t) => html`
                        <option value=${t.id} ?selected=${t.id === cond.options["area"]}>
                          ${t.name}
                        </option>
                      `,
                    )}
                  </select>
                </div>
              `
            : nothing
      }
    `;
  }

  private emitPatch(patch: Partial<ScheduleLayer>, isTransaction = false): void {
    this.dispatchEvent(
      new CustomEvent("sched-layer-patch", {
        detail: { layerId: this.layer.id, patch, isTransaction },
      }),
    );
  }

  private beginTextEdit(): void {
    if (this.editingText) return;
    this.editingText = true;
    this.dispatchEvent(new CustomEvent("sched-text-begin"));
  }

  private endTextEdit(): void {
    if (!this.editingText) return;
    this.editingText = false;
    this.nameBeforeEdit = undefined;
    this.dispatchEvent(new CustomEvent("sched-text-end"));
  }

  private onTextFocus(): void {
    this.beginTextEdit();
  }

  private onNameFocus(): void {
    this.nameBeforeEdit = this.layer.name;
    this.beginTextEdit();
  }

  private onNameInput(event: Event): void {
    this.beginTextEdit();
    const name = (event.currentTarget as HTMLInputElement).value;
    if (name !== this.layer.name) this.emitPatch({ name }, true);
  }

  private onNameBlur(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    const trimmed = input.value.trim();
    if (!trimmed) {
      const fallback = this.nameBeforeEdit || this.texts.sched_new_override;
      input.value = fallback;
      if (this.layer.name !== fallback) this.emitPatch({ name: fallback }, true);
    } else if (trimmed !== this.layer.name) {
      input.value = trimmed;
      this.emitPatch({ name: trimmed }, true);
    }
    this.endTextEdit();
  }

  private onConditionGroup(event: Event): void {
    const target = (event.currentTarget as HTMLElement).dataset["condGroup"] as
      | Exclude<ConditionGroup, "unknown">
      | undefined;
    if (!target || (this.layer.condition && conditionGroup(this.layer.condition.kind) === target)) {
      return;
    }
    const firstArea = this.areas[0]?.id ?? "";
    const firstCalendar = listDomainEntities(this.source, ["calendar"])[0]?.id ?? "";
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
    const next = new Date(now.getTime() + 3 * 86400_000);
    const endStr = `${next.getFullYear()}-${pad2(next.getMonth() + 1)}-${pad2(next.getDate())}`;

    let condition: ScheduleCondition;
    if (target === "dates") {
      condition = { kind: "dates", options: { from: `${todayStr}T15:00`, to: `${endStr}T11:00` } };
    } else if (target === "season") {
      condition = { kind: "season", options: { from: "11-01", to: "03-31" } };
    } else if (target === "calendar") {
      condition = { kind: "calendar", options: { entity: firstCalendar } };
    } else if (target === "manual") {
      condition = { kind: "manual", options: {} };
    } else {
      condition = this.house.plugins.includes("in_use")
        ? { kind: "in_use", options: { area: firstArea } }
        : { kind: "nobody_home", options: {} };
    }
    this.emitPatch({ condition });
  }

  private onIfKindChange(event: Event): void {
    const kind = (event.currentTarget as HTMLSelectElement).value;
    const firstArea = this.areas[0]?.id ?? "";
    let options: Record<string, string> = {};
    if (kind === "state") options = { entity: "", state: "on" };
    else if (kind === "occupied" || kind === "unoccupied" || kind === "in_use") {
      options = { area: firstArea };
    }
    this.emitPatch({ condition: { kind, options } });
  }

  private onOptionChange(event: Event): void {
    this.applyOptionValue(event.currentTarget as HTMLInputElement | HTMLSelectElement, true, false);
  }

  private onOptionInput(event: Event): void {
    this.beginTextEdit();
    this.applyOptionValue(event.currentTarget as HTMLInputElement, false, true);
  }

  private onOptionBlur(event: Event): void {
    this.applyOptionValue(event.currentTarget as HTMLInputElement, true, true);
    this.endTextEdit();
  }

  private applyOptionValue(
    input: HTMLInputElement | HTMLSelectElement,
    trim: boolean,
    isTransaction: boolean,
  ): void {
    const cond = this.layer.condition;
    const key = input.dataset["opt"];
    if (!cond || !key) return;
    const isOptional = input.dataset["optional"] === "1";
    const value = trim ? input.value.trim() : input.value;
    if (trim && input.value !== value) input.value = value;
    const nextValue = isOptional && !value ? undefined : value;
    if (cond.options[key] === nextValue) return;
    const nextOptions = withUpdatedOption(cond.options, key, nextValue);
    this.emitPatch({ condition: { kind: cond.kind, options: nextOptions } }, isTransaction);
  }

  private onSeasonChange(event: Event): void {
    const cond = this.layer.condition;
    if (!cond) return;
    const select = event.currentTarget as HTMLSelectElement;
    const key = select.dataset["seasonKey"] as "from" | "to";
    const part = select.dataset["seasonPart"] as "month" | "day";
    const current = cond.options[key] ?? "01-01";
    const [mRaw, dRaw] = current.split("-").map(Number);
    let month = mRaw || 1;
    let day = dRaw || 1;
    if (part === "month") {
      month = Number(select.value) || 1;
      day = Math.min(day, DAYS_IN_MONTH[month - 1] ?? 31);
    } else {
      day = Number(select.value) || 1;
    }
    const nextOptions: Record<string, string> = {
      from: cond.options["from"] ?? "11-01",
      to: cond.options["to"] ?? "03-31",
      [key]: `${pad2(month)}-${pad2(day)}`,
    };
    this.emitPatch({ condition: { kind: "season", options: nextOptions } });
  }

  private onColorChange(event: Event): void {
    const color = (event.currentTarget as HTMLElement).dataset["color"];
    if (color) this.emitPatch({ color });
  }

  private onEnabledToggle(): void {
    this.emitPatch({ is_enabled: !this.layer.is_enabled });
  }

  private onMove(event: Event): void {
    const dir = Number((event.currentTarget as HTMLElement).dataset["dir"]);
    if (!dir) return;
    this.dispatchEvent(
      new CustomEvent("sched-layer-move", {
        detail: { fromIndex: this.layerIndex, toIndex: this.layerIndex + dir },
      }),
    );
  }

  private askRemove(): void {
    this.confirmingRemove = true;
  }

  private cancelRemove(): void {
    this.confirmingRemove = false;
  }

  private confirmRemove(): void {
    this.confirmingRemove = false;
    this.dispatchEvent(
      new CustomEvent("sched-layer-remove", { detail: { layerId: this.layer.id } }),
    );
  }
}

function withUpdatedOption(
  options: ScheduleCondition["options"],
  key: string,
  value: string | undefined,
): Record<string, string> {
  const next: Record<string, string> = {};
  for (const [k, v] of Object.entries(options)) {
    if (v !== undefined) next[k] = v;
  }
  if (value === undefined) delete next[key];
  else next[key] = value;
  return next;
}

function conditionGroup(kind: string): ConditionGroup {
  if (kind === "dates" || kind === "season" || kind === "calendar" || kind === "manual") {
    return kind;
  }
  if (IF_KINDS.has(kind)) return "if";
  return "unknown";
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-schedule-layer-card": ScheduleLayerCard;
  }
}
