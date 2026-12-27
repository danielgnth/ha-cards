import { mdiWhiteBalanceSunny } from "@mdi/js";
import { css, html, LitElement, nothing, type PropertyValues, svg, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { formatDegreeRange } from "#features/thermostat";
import { areasStyles } from "#shared/areas-kit";
import type { ScheduleKind, SchedulePart, ScheduleSegment } from "#shared/domain";
import { buttonReset, type Drag, startDrag, trackPointer } from "#shared/ui";
import { type DayTemperatureTrace, traceToSvgPath } from "./history";
import {
  type BarHandle,
  barHandles,
  DAY_MINUTES,
  formatMinute,
  type GhostSegment,
  moveHandle,
  movePart,
  moveRange,
  partsToSpans,
  STEP_MINUTES,
  valueColor,
  valueLabel,
} from "./logic";
import type { ScheduleTexts } from "./texts";

export interface BarSelectDetail {
  readonly target: string | null;
  readonly groupIndex?: number;
  readonly begin: number;
  readonly end: number;
  readonly partIndex: number | null;
}

export interface BarPartsChangeDetail {
  readonly target: string | null;
  readonly groupIndex?: number;
  readonly parts: readonly SchedulePart[];
  readonly focusMinute: number;
}

export interface BarOpenDetail {
  readonly area: string | null;
  readonly layer: string | null;
  readonly row: string | null;
  readonly begin: number;
  readonly end: number;
}

interface PartPress {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly partIndex: number;
  readonly begin: number;
  readonly end: number;
  readonly startParts: readonly SchedulePart[];
  readonly position: ReturnType<typeof trackPointer>;
  readonly from: number;
  isMoving: boolean;
}

const MOVE_THRESHOLD_PX = 4;

interface ActiveHandleDrag {
  readonly pointer: Drag;
  readonly handle: BarHandle;
  readonly startParts: readonly SchedulePart[];
}

/**
 * Renders one 24-hour schedule row: label on the left, track on the right, and an optional
 * thin measured temperature history sparkline directly underneath.
 */
@customElement("rp-schedule-bar")
export class ScheduleBar extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      .sl {
        display: grid;
        grid-template-columns: var(--sched-label-w, 104px) minmax(0, 1fr);
        align-items: center;
        gap: 10px;
      }
      .label {
        font-weight: 500;
        font-size: 13px;
        text-align: right;
        color: var(--ba-sub);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .label-btn {
        justify-self: end;
        max-width: 100%;
        padding: 4px 8px;
        margin-right: -4px;
        border-radius: 8px;
        color: var(--ba-fg);
        font-weight: 500;
        font-size: 13px;
        text-align: right;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .label-btn:hover {
        background: var(--ba-soft);
      }
      .label-btn[aria-expanded="true"] {
        background: rgba(3, 155, 229, 0.16);
        color: var(--ba-pri);
      }
      .track-col {
        min-width: 0;
      }
      .track-wrap {
        position: relative;
      }
      .now {
        position: absolute;
        top: -3px;
        bottom: -3px;
        width: 2px;
        margin-left: -1px;
        border-radius: 1px;
        background: var(--ba-fg);
        pointer-events: none;
        z-index: 4;
      }
      .tr {
        position: relative;
        height: 30px;
        border-radius: 8px;
        overflow: hidden;
        background: var(--ba-soft);
        touch-action: pan-y;
      }
      .ghost {
        position: absolute;
        inset: 0;
        opacity: 0.3;
        pointer-events: none;
      }
      .st {
        position: absolute;
        top: 0;
        bottom: 0;
        display: flex;
        align-items: center;
        gap: 4px;
        padding: 0 7px;
        color: #ffffff;
        font-size: 12px;
        overflow: hidden;
        white-space: nowrap;
        box-sizing: border-box;
        --rp-icon-size: 13px;
      }
      .st b {
        font-weight: 600;
        flex: none;
      }
      .st-lbl {
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .st.editable {
        cursor: pointer;
      }
      .st.movable {
        cursor: grab;
      }
      .st.on {
        outline: 2px solid var(--ba-fg);
        outline-offset: -2px;
        border-radius: 6px;
        z-index: 2;
      }
      .st.thru {
        background: transparent;
      }
      .st.thru:hover {
        background: rgba(255, 255, 255, 0.06);
      }
      .org {
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        height: 3px;
        pointer-events: none;
      }
      .gr {
        position: absolute;
        top: 4px;
        bottom: 4px;
        width: 4px;
        margin-left: -2px;
        border-radius: 2px;
        background: #ffffff;
        cursor: ew-resize;
        touch-action: none;
        z-index: 3;
      }
      .gr::after {
        content: "";
        position: absolute;
        inset: -6px -10px;
      }
      .gr:focus-visible {
        outline: 2px solid var(--ba-pri);
        outline-offset: 2px;
      }
      .drag-tip {
        position: absolute;
        bottom: calc(100% + 4px);
        transform: translateX(-50%);
        padding: 2px 7px;
        border-radius: 6px;
        background: var(--ba-fg);
        color: var(--ba-bg);
        font-size: 11px;
        font-weight: 600;
        white-space: nowrap;
        pointer-events: none;
        z-index: 10;
      }
      .hist-row {
        display: grid;
        grid-template-columns: var(--sched-label-w, 104px) minmax(0, 1fr);
        align-items: center;
        gap: 10px;
        margin-top: 2px;
      }
      .hist-range {
        font-size: 10px;
        color: var(--ba-sub);
        text-align: right;
        white-space: nowrap;
      }
      .hist-svg {
        display: block;
        width: 100%;
        height: 18px;
        border-radius: 4px;
        background: rgba(127, 127, 127, 0.07);
      }
      .hist-path {
        fill: none;
        stroke: var(--ba-pri);
        stroke-width: 1.75;
        vector-effect: non-scaling-stroke;
        stroke-linecap: round;
        stroke-linejoin: round;
      }
      @media (max-width: 520px) {
        .label,
        .label-btn {
          font-size: 12px;
        }
        .st {
          padding: 0 4px;
          font-size: 11px;
        }
        .st-time,
        .st-narrow {
          display: none;
        }
      }
    `,
  ];

  @property({ type: String }) label = "";
  @property({ type: Boolean }) labelInteractive = false;
  @property({ type: Boolean }) labelExpanded = false;
  @property({ attribute: false }) target: string | null = null;
  @property({ attribute: false }) groupIndex?: number;
  @property({ attribute: false }) kind: ScheduleKind = "heating";
  @property({ type: Boolean }) editable = false;
  @property({ attribute: false }) parts: readonly SchedulePart[] = [];
  @property({ attribute: false }) ghost: readonly GhostSegment[] = [];
  @property({ attribute: false }) segments: readonly ScheduleSegment[] = [];
  @property({ attribute: false }) layerColors: ReadonlyMap<string, string> = new Map();
  @property({ attribute: false }) colorForValue?: (value: string) => string;
  @property({ attribute: false }) historyTrace?: DayTemperatureTrace | null;
  @property({ attribute: false }) selectedBegin?: number;
  /** Where the day is right now, if this is about today. */
  @property({ attribute: false }) nowMinute?: number | undefined;
  @property({ attribute: false }) texts!: ScheduleTexts;
  @property({ type: String }) language = "en";

  @state() private dragMinute?: number;
  @state() private dragText = "";

  private activeDrag?: ActiveHandleDrag;
  private press?: PartPress;
  private skipNextClick = false;

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.press || this.activeDrag) {
      this.press = undefined;
      this.activeDrag = undefined;
      this.dragMinute = undefined;
      this.dragText = "";
      this.dispatchEvent(new CustomEvent("bar-drag-end"));
    }
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    if (
      changed.has("parts") &&
      this.press &&
      !this.press.isMoving &&
      this.parts !== this.press.startParts
    ) {
      this.cancelPress();
    }
  }

  protected override render(): TemplateResult {
    return html`
      <div class="sl">
        ${
          this.labelInteractive
            ? html`
                <button
                  class="label-btn"
                  aria-expanded=${this.labelExpanded}
                  title=${this.label}
                  @click=${this.onLabelClick}
                >
                  ${this.label}
                </button>
              `
            : html`<span class="label" title=${this.label}>${this.label}</span>`
        }
        <div class="track-col">
          <div
            class="track-wrap"
            @pointerdown=${this.onPointerDown}
            @pointermove=${this.onPointerMove}
            @pointerup=${this.onPointerEnd}
            @pointercancel=${this.onPointerEnd}
            @lostpointercapture=${this.onPointerEnd}
          >
            <div class="tr">
              ${this.editable ? this.renderEditableTrack() : this.renderResolvedTrack()}
            </div>
            ${
              this.nowMinute === undefined
                ? nothing
                : html`<i class="now" style="left:${pct(this.nowMinute)}"></i>`
            }
            ${
              this.dragMinute !== undefined
                ? html`
                    <span class="drag-tip" style="left:${pct(this.dragMinute)}">
                      ${this.dragText || formatMinute(this.dragMinute)}
                    </span>
                  `
                : nothing
            }
          </div>
        </div>
      </div>
      ${this.historyTrace ? this.renderHistoryStrip(this.historyTrace) : nothing}
    `;
  }

  private renderHistoryStrip(trace: DayTemperatureTrace): TemplateResult {
    const path = traceToSvgPath(trace, DAY_MINUTES, 18, 2.5);
    const range = formatDegreeRange([trace.min, trace.max], this.language);
    return html`
      <div class="hist-row" aria-label=${`${this.texts.history_toggle}: ${range}`}>
        <span class="hist-range">${range}</span>
        <svg class="hist-svg" viewBox="0 0 1440 18" preserveAspectRatio="none" aria-hidden="true">
          ${svg`<path class="hist-path" d=${path} />`}
        </svg>
      </div>
    `;
  }

  private resolveColor(value: string): string {
    return this.colorForValue ? this.colorForValue(value) : valueColor(this.kind, value);
  }

  private renderSegmentContent(
    begin: number,
    end: number,
    value: string,
    hasSun: boolean,
  ): TemplateResult | typeof nothing {
    const duration = end - begin;
    const label = valueLabel(this.kind, value, this.texts, this.language);
    const fullMin = (6 + label.length) * 16 + 32;
    const labelMin = label.length * 16 + 32;
    const narrowClass = duration < label.length * 36 + 60 ? "st-lbl st-narrow" : "st-lbl";
    if (duration >= fullMin) {
      return html`
        ${hasSun ? html`<rp-icon .path=${mdiWhiteBalanceSunny}></rp-icon>` : nothing}
        <b class="st-time">${formatMinute(begin)}</b>
        <span class=${narrowClass}>${label}</span>
      `;
    }
    if (duration >= labelMin) {
      return html`
        ${hasSun ? html`<rp-icon .path=${mdiWhiteBalanceSunny}></rp-icon>` : nothing}
        <b class=${narrowClass}>${label}</b>
      `;
    }
    return hasSun ? html`<rp-icon .path=${mdiWhiteBalanceSunny}></rp-icon>` : nothing;
  }

  private renderResolvedTrack(): TemplateResult {
    const { kind, texts, layerColors, language } = this;
    return html`
      ${this.segments.map((seg) => {
        const bg = this.resolveColor(seg.value);
        const origin = seg.layer ? (layerColors.get(seg.layer) ?? "#8d8d8d") : "#d8d8d8";
        const label = valueLabel(kind, seg.value, texts, language);
        return html`
          <button
            class="st editable"
            style="left:${pct(seg.begin)};width:${pct(seg.end - seg.begin)};background:${bg}"
            data-layer=${seg.layer ?? ""}
            data-row=${seg.row ?? ""}
            data-begin=${seg.begin}
            data-end=${seg.end}
            title="${formatMinute(seg.begin)}–${formatMinute(seg.end)} · ${label}"
            aria-label="${this.label}: ${formatMinute(seg.begin)}–${formatMinute(seg.end)} ${label}"
            @click=${this.onSegmentClick}
          >
            ${this.renderSegmentContent(seg.begin, seg.end, seg.value, false)}
            <i class="org" style="background:${origin}"></i>
          </button>
        `;
      })}
    `;
  }

  private renderEditableTrack(): TemplateResult {
    const { parts, ghost } = this;
    const spans = partsToSpans(parts);
    const handles = barHandles(spans);
    return html`
      ${
        ghost.length > 0
          ? html`
              <div class="ghost" aria-hidden="true">
                ${ghost.map(
                  (seg) => html`
                    <div
                      class="st"
                      style="left:${pct(seg.begin)};width:${pct(seg.end - seg.begin)};background:${this.resolveColor(seg.value)}"
                    >
                      ${this.renderSegmentContent(seg.begin, seg.end, seg.value, false)}
                    </div>
                  `,
                )}
              </div>
            `
          : nothing
      }
      ${spans.map((span) => this.renderEditableSpan(span))}
      ${handles.map((handle, idx) => this.renderHandle(handle, idx))}
    `;
  }

  private renderEditableSpan(span: ReturnType<typeof partsToSpans>[number]): TemplateResult {
    const { kind, texts, language } = this;
    const isSelected = this.selectedBegin !== undefined && this.selectedBegin === span.begin;
    const part = span.part;
    const bg = part ? this.resolveColor(part.value) : "";
    const textLabel = part ? valueLabel(kind, part.value, texts, language) : texts.sched_as_below;
    const aria = `${this.label}: ${formatMinute(span.begin)}–${formatMinute(span.end)} ${textLabel}`;
    const isMovable = span.partIndex !== null && moveRange(this.parts, span.partIndex);
    const style = `left:${pct(span.begin)};width:${pct(span.end - span.begin)};${bg ? `background:${bg}` : ""}`;
    return html`
      <button
        class="st editable ${part ? "" : "thru"} ${isSelected ? "on" : ""} ${isMovable ? "movable" : ""}"
        style=${style}
        data-begin=${span.begin}
        data-end=${span.end}
        data-part=${span.partIndex ?? ""}
        title="${formatMinute(span.begin)}–${formatMinute(span.end)} · ${textLabel}"
        aria-label=${aria}
        @click=${this.onSpanClick}
        @keydown=${this.onSpanKeyDown}
      >
        ${part ? this.renderSegmentContent(span.begin, span.end, part.value, Boolean(part.begin.sun)) : nothing}
      </button>
    `;
  }

  private renderHandle(handle: BarHandle, idx: number): TemplateResult {
    return html`
      <div
        class="gr"
        role="slider"
        tabindex="0"
        aria-label=${`${this.label} ${formatMinute(handle.minute)}`}
        aria-valuemin=${handle.min}
        aria-valuemax=${handle.max}
        aria-valuenow=${handle.minute}
        aria-valuetext=${formatMinute(handle.minute)}
        style="left:${pct(handle.minute)}"
        data-handle=${idx}
        @pointerdown=${this.onHandlePointerDown}
        @keydown=${this.onHandleKeyDown}
      ></div>
    `;
  }

  private onLabelClick(): void {
    this.dispatchEvent(
      new CustomEvent("bar-label-click", {
        detail: { target: this.target, groupIndex: this.groupIndex },
      }),
    );
  }

  private onSpanClick(event: Event): void {
    if (this.skipNextClick) {
      this.skipNextClick = false;
      return;
    }
    const el = event.currentTarget as HTMLElement;
    const begin = Number(el.dataset["begin"]);
    const end = Number(el.dataset["end"]);
    const rawPart = el.dataset["part"];
    const partIndex = rawPart !== undefined && rawPart !== "" ? Number(rawPart) : null;
    this.dispatchEvent(
      new CustomEvent<BarSelectDetail>("bar-select", {
        detail: { target: this.target, groupIndex: this.groupIndex, begin, end, partIndex },
      }),
    );
  }

  private onSegmentClick(event: Event): void {
    const { layer, row, begin, end } = (event.currentTarget as HTMLElement).dataset;
    this.dispatchEvent(
      new CustomEvent<BarOpenDetail>("bar-open", {
        detail: {
          area: this.target,
          layer: layer || null,
          row: row || null,
          begin: Number(begin),
          end: Number(end),
        },
      }),
    );
  }

  private onSpanKeyDown(event: KeyboardEvent): void {
    const way = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    const part = (event.currentTarget as HTMLElement).dataset["part"];
    if (!way || !part) return;
    event.preventDefault();
    const delta = way * (event.shiftKey ? 3 : 1) * STEP_MINUTES;
    const moved = movePart(this.parts, Number(part), delta);
    this.dispatchEvent(new CustomEvent("bar-drag-begin"));
    this.announceMove(moved, Number(part));
    this.dispatchEvent(new CustomEvent("bar-drag-end"));
  }

  private onPointerDown(event: PointerEvent): void {
    const track = this.renderRoot.querySelector(".tr");
    const button = (event.target as Element).closest<HTMLElement>("[data-part]");
    const part = button?.dataset["part"];
    if (!button || !part || !track || !event.isPrimary || event.button !== 0) return;
    const partIndex = Number(part);
    if (!moveRange(this.parts, partIndex)) return;
    const wrap = event.currentTarget as Element;
    if (typeof wrap.setPointerCapture === "function") {
      wrap.setPointerCapture(event.pointerId);
    }
    const position = trackPointer(track);
    this.press = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      partIndex,
      begin: Number(button.dataset["begin"]),
      end: Number(button.dataset["end"]),
      startParts: this.parts,
      position,
      from: position(event).x,
      isMoving: false,
    };
    this.dispatchEvent(new CustomEvent("bar-drag-begin"));
  }

  private cancelPress(): void {
    const press = this.press;
    if (!press) return;
    this.press = undefined;
    this.dragMinute = undefined;
    this.dragText = "";
    const wrap = this.renderRoot.querySelector(".track-wrap");
    if (wrap && typeof wrap.hasPointerCapture === "function" && wrap.hasPointerCapture(press.id)) {
      wrap.releasePointerCapture(press.id);
    }
    this.dispatchEvent(new CustomEvent("bar-drag-end"));
  }

  private movePress(press: PartPress, event: PointerEvent): void {
    if (event.buttons === 0) {
      this.cancelPress();
      return;
    }
    if (!press.isMoving) {
      if (this.parts !== press.startParts) {
        this.cancelPress();
        return;
      }
      if (Math.abs(event.clientX - press.x) < MOVE_THRESHOLD_PX) return;
      press.isMoving = true;
    }
    const delta = (press.position(event).x - press.from) * DAY_MINUTES;
    const moved = movePart(press.startParts, press.partIndex, delta);
    const { begin, end } = moved[press.partIndex] ?? {};
    if (!begin || !end) return;
    this.dragMinute = (begin.at + end.at) / 2;
    this.dragText = `${formatMinute(begin.at)}–${formatMinute(end.at)}`;
    this.announceMove(moved, press.partIndex);
  }

  private announceMove(parts: readonly SchedulePart[], partIndex: number): void {
    const focusMinute = parts[partIndex]?.begin.at ?? 0;
    this.dispatchEvent(
      new CustomEvent<BarPartsChangeDetail>("bar-parts-change", {
        detail: { target: this.target, groupIndex: this.groupIndex, parts, focusMinute },
      }),
    );
  }

  private onHandlePointerDown(event: PointerEvent): void {
    const idx = Number((event.currentTarget as HTMLElement).dataset["handle"]);
    const handles = barHandles(partsToSpans(this.parts));
    const handle = handles[idx];
    const track = this.renderRoot.querySelector(".tr");
    if (!handle || !track) return;
    event.stopPropagation();
    const pointer = startDrag(event, track);
    if (!pointer) return;
    this.activeDrag = { pointer, handle, startParts: this.parts };
    this.dragMinute = handle.minute;
    this.dispatchEvent(new CustomEvent("bar-drag-begin"));
  }

  private onPointerMove(event: PointerEvent): void {
    if (this.press?.id === event.pointerId) {
      this.movePress(this.press, event);
      return;
    }
    const drag = this.activeDrag;
    if (!drag || event.pointerId !== drag.pointer.id) return;
    if (event.buttons === 0) {
      this.activeDrag = undefined;
      this.dragMinute = undefined;
      this.dispatchEvent(new CustomEvent("bar-drag-end"));
      return;
    }
    const rawMinute = drag.pointer.position(event).x * DAY_MINUTES;
    const nextParts = moveHandle(drag.startParts, drag.handle, rawMinute);
    const clamped = Math.max(
      drag.handle.min,
      Math.min(drag.handle.max, Math.round(rawMinute / STEP_MINUTES) * STEP_MINUTES),
    );
    this.dragMinute = clamped;
    const focusMinute =
      drag.handle.rightPartIndex !== null
        ? clamped
        : (drag.startParts[drag.handle.leftPartIndex ?? -1]?.begin.at ?? clamped);
    this.dispatchEvent(
      new CustomEvent<BarPartsChangeDetail>("bar-parts-change", {
        detail: { target: this.target, groupIndex: this.groupIndex, parts: nextParts, focusMinute },
      }),
    );
  }

  private onPointerEnd(event: PointerEvent): void {
    if (this.press?.id === event.pointerId) {
      this.finishPress(this.press, event);
      return;
    }
    const drag = this.activeDrag;
    if (!drag || event.pointerId !== drag.pointer.id) return;
    this.activeDrag = undefined;
    this.dragMinute = undefined;
    this.dispatchEvent(new CustomEvent("bar-drag-end"));
  }

  private finishPress(press: PartPress, event: PointerEvent): void {
    this.press = undefined;
    this.dragMinute = undefined;
    this.dragText = "";
    const wrap = event.currentTarget as Element;
    if (typeof wrap.hasPointerCapture === "function" && wrap.hasPointerCapture(press.id)) {
      wrap.releasePointerCapture(press.id);
    }
    this.dispatchEvent(new CustomEvent("bar-drag-end"));
    const isTap =
      !press.isMoving &&
      event.type === "pointerup" &&
      Math.hypot(event.clientX - press.x, event.clientY - press.y) < MOVE_THRESHOLD_PX;
    if (press.isMoving || isTap) {
      this.skipNextClick = true;
      queueMicrotask(() => {
        this.skipNextClick = false;
      });
    }
    if (isTap) {
      this.dispatchEvent(
        new CustomEvent<BarSelectDetail>("bar-select", {
          detail: {
            target: this.target,
            groupIndex: this.groupIndex,
            begin: press.begin,
            end: press.end,
            partIndex: press.partIndex,
          },
        }),
      );
    }
  }

  private onHandleKeyDown(event: KeyboardEvent): void {
    const delta =
      event.key === "ArrowLeft"
        ? -(event.shiftKey ? 15 : STEP_MINUTES)
        : event.key === "ArrowRight"
          ? event.shiftKey
            ? 15
            : STEP_MINUTES
          : 0;
    if (!delta) return;
    const idx = Number((event.currentTarget as HTMLElement).dataset["handle"]);
    const handles = barHandles(partsToSpans(this.parts));
    const handle = handles[idx];
    if (!handle) return;
    event.preventDefault();
    const targetMinute = Math.max(handle.min, Math.min(handle.max, handle.minute + delta));
    if (targetMinute === handle.minute) return;
    const nextParts = moveHandle(this.parts, handle, targetMinute);
    this.dispatchEvent(new CustomEvent("bar-drag-begin"));
    this.dispatchEvent(
      new CustomEvent<BarPartsChangeDetail>("bar-parts-change", {
        detail: {
          target: this.target,
          groupIndex: this.groupIndex,
          parts: nextParts,
          focusMinute: targetMinute,
        },
      }),
    );
    this.dispatchEvent(new CustomEvent("bar-drag-end"));
  }
}

function pct(minutes: number): string {
  return `${((minutes / DAY_MINUTES) * 100).toFixed(4)}%`;
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-schedule-bar": ScheduleBar;
  }
}
