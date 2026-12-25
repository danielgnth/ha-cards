import { css, html, LitElement, nothing, svg, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { drawnBox, PLAN_GRID, type RoomPlan } from "#domain";
import { type Drag, startDrag, tokens } from "#ui";
import { dragged, type Grip, gripsOf, type PlanPart, type Point, partAt } from "./plan-draft";
import type { DraftPlan } from "./protocol.generated";

const { width: WIDTH, height: HEIGHT } = PLAN_GRID;
const across = (x: number): string => `${(x / WIDTH) * 100}%`;
const down = (y: number): string => `${(y / HEIGHT) * 100}%`;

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
        ${this.selected ? this.renderSelection(this.selected) : nothing}
      </div>
    `;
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
    const detail = dragged(plan, part, grip, from, pointAt(event, drag.pointer));
    this.dispatchEvent(new CustomEvent("plan-changed", { detail }));
  }

  private end(event: PointerEvent): void {
    if (event.pointerId === this.drag?.pointer.id) this.drag = undefined;
  }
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
