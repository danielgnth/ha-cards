import { css, html, LitElement, nothing, svg, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { type Box, drawnBox, PLAN_GRID, type RoomPlan } from "#domain";
import { type Drag, startDrag, tokens } from "#ui";
import {
  dragged,
  type Grip,
  gripsOf,
  isUnchanged,
  type PlanPart,
  type Point,
  partAt,
} from "./plan-draft";
import type { DraftPlan } from "./protocol.generated";
import type { EditorTexts } from "./texts";

const { width: WIDTH, height: HEIGHT } = PLAN_GRID;
const across = (x: number): string => `${(x / WIDTH) * 100}%`;
const down = (y: number): string => `${(y / HEIGHT) * 100}%`;

interface Named extends Box {
  readonly name: string | null;
}

/** A step of the grid. */
const WAYS: ReadonlyMap<string, Point> = new Map([
  ["ArrowLeft", [-0.5, 0]],
  ["ArrowRight", [0.5, 0]],
  ["ArrowUp", [0, -0.5]],
  ["ArrowDown", [0, 0.5]],
]);

/**
 * The floor plan to draw on. Fires `part-selected` with what is touched, if anything, and
 * `plan-changed` with the new plan while something is dragged.
 */
@customElement("rp-editor-plan-canvas")
export class EditorPlanCanvas extends LitElement {
  static override styles = [
    // Again, for the colors below to count.
    tokens,
    css`
      /* Looks like a display, whatever the theme of Home Assistant is. */
      :host {
        display: block;
        padding: 10px;
        border-radius: 12px;
        background: #111111;
        --primary-background-color: #111111;
        --ha-card-background: #1c1c1c;
        --card-background-color: #1c1c1c;
        --ha-card-border-color: #333333;
        --primary-text-color: #e1e1e1;
        --secondary-text-color: #9b9b9b;
        color: #e1e1e1;
      }
      .surface {
        position: relative;
        cursor: grab;
        touch-action: none;
        user-select: none;
        -webkit-user-select: none;
      }
      svg {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        pointer-events: none;
        fill: none;
        stroke: var(--primary-color);
      }
      path {
        stroke-opacity: 0.5;
        vector-effect: non-scaling-stroke;
      }
      rect {
        stroke-width: 2px;
        vector-effect: non-scaling-stroke;
      }
      .light {
        position: absolute;
        box-sizing: border-box;
        width: 48px;
        height: 48px;
        margin: -24px;
        border: 2px solid var(--primary-color);
        border-radius: 50%;
        pointer-events: none;
      }
      .part {
        position: absolute;
        padding: 0;
        border: 0;
        border-radius: 12px;
        background: none;
        outline-offset: 2px;
        pointer-events: none;
      }
      .part:focus-visible {
        outline: 2px solid #ffffff;
      }
      .grip {
        position: absolute;
        box-sizing: border-box;
        width: 14px;
        height: 14px;
        margin: -7px;
        border: 2px solid var(--primary-color);
        border-radius: 50%;
        background: #ffffff;
      }
      /* Larger than it looks, for fingers. */
      .grip::after {
        content: "";
        position: absolute;
        inset: -12px;
      }
    `,
  ];

  @property({ attribute: false }) texts!: EditorTexts;
  @property({ attribute: false }) plan!: DraftPlan;
  /** The same plan, as it is drawn. */
  @property({ attribute: false }) drawing!: RoomPlan;
  @property({ attribute: false }) selected?: PlanPart | undefined;

  private drag?:
    | {
        readonly pointer: Drag;
        readonly plan: DraftPlan;
        readonly part: PlanPart;
        readonly grip: Grip;
        readonly from: Point;
      }
    | undefined;

  protected override render(): TemplateResult {
    return html`
      <div
        class="surface"
        @pointerdown=${this.start}
        @pointermove=${this.move}
        @pointerup=${this.end}
        @pointercancel=${this.end}
        @lostpointercapture=${this.end}
      >
        <rp-plan-drawing .plan=${this.drawing}></rp-plan-drawing>
        ${this.drawing.shapes.map((shape, index) => this.renderPart(shape, { list: "shapes", index }))}
        ${this.drawing.lights.map((light, index) =>
          this.renderPart({ ...light, width: 0, height: 0 }, { list: "lights", index }),
        )}
        ${this.selected ? this.renderSelection(this.selected) : nothing}
      </div>
    `;
  }

  /** For keyboards and screen readers. Fingers and mice reach for whatever is nearest. */
  private renderPart(
    { x, y, width, height, name }: Named,
    { list, index }: PlanPart,
  ): TemplateResult {
    const { selected } = this;
    return html`
      <button
        class="part"
        style="left:${across(x)};top:${down(y)};width:${across(width)};height:${down(height)}"
        aria-label=${name ?? this.texts.plan_shape_unnamed}
        aria-pressed=${selected?.list === list && selected.index === index}
        data-list=${list}
        data-index=${index}
        @click=${this.choose}
        @keydown=${this.push}
      ></button>
    `;
  }

  private choose(event: Event): void {
    this.dispatchEvent(new CustomEvent("part-selected", { detail: partOf(event) }));
  }

  private push(event: KeyboardEvent): void {
    const way = WAYS.get(event.key);
    if (!way) return;
    event.preventDefault();
    this.announce(dragged(this.plan, partOf(event), "all", [0, 0], way), partOf(event));
  }

  private renderSelection(part: PlanPart): TemplateResult {
    const grips = gripsOf(this.plan, part);
    const shape = part.list === "shapes" ? this.drawing.shapes[part.index] : undefined;
    const light = part.list === "lights" ? this.drawing.lights[part.index] : undefined;
    const box = shape && drawnBox(shape);
    const beam = light && grips.map(([, [x, y]]) => `M${light.x} ${light.y}L${x} ${y}`).join("");
    return html`
      <svg viewBox="0 0 ${WIDTH} ${HEIGHT}">
        ${
          box
            ? svg`<rect x=${box.x} y=${box.y} width=${box.width} height=${box.height} rx="0.6"></rect>`
            : svg`<path d=${beam ?? ""}></path>`
        }
      </svg>
      ${
        light
          ? html`<div class="light" style="left:${across(light.x)};top:${down(light.y)}"></div>`
          : nothing
      }
      ${grips.map(
        ([grip, [x, y]]) => html`
          <div class="grip" data-grip=${grip} style="left:${across(x)};top:${down(y)}"></div>
        `,
      )}
    `;
  }

  private start(event: PointerEvent): void {
    if (this.drag) return;
    const pointer = startDrag(event, event.currentTarget as Element);
    if (!pointer) return;
    const from = pointAt(event, pointer);
    const grip = (event.target as HTMLElement).dataset["grip"] as Grip | undefined;
    const part = grip ? this.selected : partAt(this.plan, from);
    if (!grip) this.dispatchEvent(new CustomEvent("part-selected", { detail: part }));
    this.drag = part && { pointer, plan: this.plan, part, grip: grip ?? "all", from };
  }

  private move(event: PointerEvent): void {
    const { drag } = this;
    if (event.pointerId !== drag?.pointer.id) return;
    const { plan, part, grip, from } = drag;
    this.announce(dragged(plan, part, grip, from, pointAt(event, drag.pointer)), part);
  }

  /** Not for a finger that trembles, or everything would be worked out again. */
  private announce(detail: DraftPlan, part: PlanPart): void {
    if (isUnchanged(this.plan, detail, part)) return;
    this.dispatchEvent(new CustomEvent("plan-changed", { detail }));
  }

  private end(event: PointerEvent): void {
    if (event.pointerId === this.drag?.pointer.id) this.drag = undefined;
  }
}

/** For an element that says in `data-list` and `data-index` what it is for. */
export function partOf(event: Event): PlanPart {
  const { list, index } = (event.currentTarget as HTMLElement).dataset;
  return { list: list as PlanPart["list"], index: Number(index) };
}

function pointAt(event: PointerEvent, { position }: Drag): Point {
  const { x, y } = position(event);
  return [x * WIDTH, y * HEIGHT];
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-plan-canvas": EditorPlanCanvas;
  }
}
