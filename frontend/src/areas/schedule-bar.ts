import { mdiWhiteBalanceSunny } from "@mdi/js";
import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { ScheduleKind, SchedulePart, ScheduleSegment } from "#domain";
import { buttonReset, type Drag, startDrag, trackPointer } from "#ui";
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
} from "./schedule-logic";
import { areasStyles } from "./styles";
import type { AreasTexts } from "./texts";

export interface BarSelectDetail {
  readonly target: string | null;
  readonly begin: number;
  readonly end: number;
  readonly partIndex: number | null;
}

export interface BarPartsChangeDetail {
  readonly target: string | null;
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

/** A press on a part. It only moves once the finger does, so a tap still selects it. */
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
 * Renders one 24-hour schedule row: label on the left, track on the right.
 * Supports read-only resolved segments (with origin underline) and interactive editing
 * (ghost lower layers, clickable parts & gaps, 5-minute drag/touch/keyboard handles).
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
      .track-wrap {
        position: relative;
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
      @media (max-width: 520px) {
        .label {
          font-size: 12px;
        }
        .st {
          padding: 0 4px;
          font-size: 11px;
        }
      }
    `,
  ];

  @property({ type: String }) label = "";
  @property({ attribute: false }) target: string | null = null;
  @property({ attribute: false }) kind: ScheduleKind = "heating";
  @property({ type: Boolean }) editable = false;
  @property({ attribute: false }) parts: readonly SchedulePart[] = [];
  @property({ attribute: false }) ghost: readonly GhostSegment[] = [];
  @property({ attribute: false }) segments: readonly ScheduleSegment[] = [];
  @property({ attribute: false }) layerColors: ReadonlyMap<string, string> = new Map();
  @property({ attribute: false }) selectedBegin?: number;
  @property({ attribute: false }) texts!: AreasTexts;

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
        <span class="label" title=${this.label}>${this.label}</span>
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
    `;
  }

  private renderResolvedTrack(): TemplateResult {
    const { kind, texts, layerColors } = this;
    return html`
      ${this.segments.map((seg) => {
        const bg = valueColor(kind, seg.value);
        const origin = seg.layer ? (layerColors.get(seg.layer) ?? "#8d8d8d") : "#d8d8d8";
        return html`
          <button
            class="st editable"
            style="left:${pct(seg.begin)};width:${pct(seg.end - seg.begin)};background:${bg}"
            data-layer=${seg.layer ?? ""}
            data-row=${seg.row ?? ""}
            data-begin=${seg.begin}
            data-end=${seg.end}
            aria-label="${this.label}: ${formatMinute(seg.begin)}–${formatMinute(seg.end)} ${valueLabel(kind, seg.value, texts)}"
            @click=${this.onSegmentClick}
          >
            <b>${formatMinute(seg.begin)}</b>
            <span>${valueLabel(kind, seg.value, texts)}</span>
            <i class="org" style="background:${origin}"></i>
          </button>
        `;
      })}
    `;
  }

  private renderEditableTrack(): TemplateResult {
    const { kind, texts, parts, ghost } = this;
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
                      style="left:${pct(seg.begin)};width:${pct(seg.end - seg.begin)};background:${valueColor(kind, seg.value)}"
                    >
                      <b>${formatMinute(seg.begin)}</b>
                      <span>${valueLabel(kind, seg.value, texts)}</span>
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
    const { kind, texts } = this;
    const isSelected = this.selectedBegin !== undefined && this.selectedBegin === span.begin;
    const part = span.part;
    const bg = part ? valueColor(kind, part.value) : "";
    const aria = part
      ? `${this.label}: ${formatMinute(span.begin)}–${formatMinute(span.end)} ${valueLabel(kind, part.value, texts)}`
      : `${this.label}: ${formatMinute(span.begin)}–${formatMinute(span.end)} ${texts.sched_as_below}`;
    const isMovable = span.partIndex !== null && moveRange(this.parts, span.partIndex);
    const style = `left:${pct(span.begin)};width:${pct(span.end - span.begin)};${bg ? `background:${bg}` : ""}`;
    return html`
      <button
        class="st editable ${part ? "" : "thru"} ${isSelected ? "on" : ""} ${isMovable ? "movable" : ""}"
        style=${style}
        data-begin=${span.begin}
        data-end=${span.end}
        data-part=${span.partIndex ?? ""}
        aria-label=${aria}
        @click=${this.onSpanClick}
        @keydown=${this.onSpanKeyDown}
      >
        ${
          part
            ? html`
                ${part.begin.sun ? html`<rp-icon .path=${mdiWhiteBalanceSunny}></rp-icon>` : nothing}
                <b>${formatMinute(span.begin)}</b>
                <span>${valueLabel(kind, part.value, texts)}</span>
              `
            : nothing
        }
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
        detail: { target: this.target, begin, end, partIndex },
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
        detail: { target: this.target, parts, focusMinute },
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
    this.activeDrag = {
      pointer,
      handle,
      startParts: this.parts,
    };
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
    const { x } = drag.pointer.position(event);
    const rawMinute = x * DAY_MINUTES;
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
        detail: { target: this.target, parts: nextParts, focusMinute },
      }),
    );
  }

  private onPointerEnd(event: PointerEvent): void {
    if (this.press?.id === event.pointerId) {
      const press = this.press;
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
              begin: press.begin,
              end: press.end,
              partIndex: press.partIndex,
            },
          }),
        );
      }
      return;
    }
    const drag = this.activeDrag;
    if (!drag || event.pointerId !== drag.pointer.id) return;
    this.activeDrag = undefined;
    this.dragMinute = undefined;
    this.dispatchEvent(new CustomEvent("bar-drag-end"));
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
        detail: { target: this.target, parts: nextParts, focusMinute: targetMinute },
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
