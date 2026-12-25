import { css, html, nothing, type PropertyValues, svg, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import {
  type Box,
  CORNER,
  drawnBox,
  lightsIn,
  type PlanLight,
  type PlanShape,
  planBounds,
  type RoomPlan,
  touchArea,
} from "#domain";
import { RoomElement } from "#session";
import { buttonReset } from "#ui";
import { type Glow, glowOf } from "./glow";
import { placeBox, polygon } from "./place";
import type { RoomSwitched } from "./plan-room";
import "./plan-light";
import "./plan-room";

/** Neither higher than a small display, nor larger than life if there is little on it. */
const MOST_HEIGHT = 0.8;
const FEWEST_CELLS = 12;
/** From a light, a tap counts up to here. Less next to rooms, which want their own taps. */
const TOUCH_RADIUS = 4.5;
const TOUCH_RADIUS_BESIDE_ROOMS = 2.2;

interface DrawnLight {
  readonly light: PlanLight;
  readonly glow: Glow;
  readonly touchArea: string | undefined;
}

/** What only depends on the plan, and takes a moment to work out. */
interface Drawn {
  readonly plan: RoomPlan;
  readonly bounds: Box;
  readonly lights: readonly DrawnLight[];
}

/**
 * The drawing of a floor plan. Everything is in shares of its width, so that nothing is
 * measured, and only its lights are drawn again when their states change.
 *
 * Fires `light-selected` with the entity of a light that was held, and `room-selected` with
 * the index of a shape.
 */
@customElement("rp-plan-view")
export class PlanView extends RoomElement {
  static override styles = [
    buttonReset,
    css`
      :host {
        display: block;
      }
      .plan {
        position: relative;
        z-index: 0;
        margin: 0 auto;
      }
      /* The shapes are inset by this much, so that they end where cards do. */
      .size {
        padding-top: var(--ratio);
      }
      svg {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        overflow: visible;
        pointer-events: none;
      }
      rect {
        fill: rgba(127, 127, 127, 0.09);
        vector-effect: non-scaling-stroke;
      }
      .ground {
        fill: var(--rp-surface);
        stroke: var(--rp-border);
      }
      .buildings {
        z-index: 2;
      }
      .buildings rect {
        fill: var(--rp-background);
        stroke: var(--rp-border);
      }
      .buildings .wall {
        fill: var(--rp-border);
      }
      .action,
      .caption {
        position: absolute;
        z-index: 3;
      }
      .action {
        overflow: hidden;
        border-radius: var(--rp-radius);
      }
      .caption {
        display: flex;
        align-items: flex-start;
        gap: 4px;
        box-sizing: border-box;
        padding: 8px 12px;
        color: var(--rp-text-muted);
        font-size: 12px;
        line-height: 16px;
        pointer-events: none;
        --rp-icon-size: 16px;
      }
      .building {
        align-items: flex-end;
      }
    `,
  ];

  @property({ attribute: false }) plan!: RoomPlan;
  /** What part of the grid to show. As much as is used unless set. */
  @property({ attribute: false }) bounds?: Box;

  private drawn!: Drawn;

  /** Lights and rooms watch their own. */
  protected override entityIds(): readonly string[] {
    return [];
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    const { plan } = this;
    const bounds = this.bounds ?? planBounds(plan);
    if (this.drawn?.plan === plan && !changed.has("bounds")) return;
    const { lights, shapes, tap } = plan;
    const isWhole = tap === "room";
    const inRooms = new Set(isWhole ? shapes.flatMap((shape) => lightsIn(shape, plan)) : []);
    const reach = isWhole ? TOUCH_RADIUS_BESIDE_ROOMS : TOUCH_RADIUS;
    this.drawn = {
      plan,
      bounds,
      lights: lights.map((light) => ({
        light,
        glow: glowOf(light, shapes, bounds),
        touchArea: inRooms.has(light)
          ? undefined
          : polygon(touchArea(light, lights, reach), bounds),
      })),
    };
  }

  /** Shows what comes of switching all lights at once. */
  expect(isOn: boolean, action: Promise<boolean>): void {
    for (const room of this.renderRoot.querySelectorAll("rp-plan-room")) room.expect(isOn, action);
    this.expectLights(this.plan.lights, isOn, action);
  }

  protected override render(): TemplateResult {
    const { bounds, lights } = this.drawn;
    const { shapes } = this.plan;
    const { width, height } = bounds;
    const share = Math.min(1, width / FEWEST_CELLS, (MOST_HEIGHT * width) / height);
    return html`
      <div class="plan" style="width:${share * 100}%">
        <div class="size" style="--ratio:${(height / width) * 100}%"></div>
        ${this.renderShapes(shapes.filter(({ kind }) => kind !== "building"))}
        ${lights.map(
          ({ light, glow, touchArea }) => html`
            <rp-plan-light
              .session=${this.session}
              .light=${light}
              .bounds=${bounds}
              .glow=${glow}
              .touchArea=${touchArea}
              @light-selected=${this.selectLight}
            ></rp-plan-light>
          `,
        )}
        ${this.renderShapes(
          shapes.filter(({ kind }) => kind === "building"),
          "buildings",
        )}
        ${shapes.map((shape, index) => this.renderRoom(shape, index))}
      </div>
    `;
  }

  private renderShapes(shapes: readonly PlanShape[], className = ""): TemplateResult {
    const { x, y, width, height } = this.drawn.bounds;
    return html`
      <svg class=${className} viewBox="${x} ${y} ${width} ${height}" aria-hidden="true">
        ${shapes.map((shape, index) => {
          const box = drawnBox(shape);
          const isGround = shape.kind === "room" || !shapes.slice(0, index).some(liesBelow(shape));
          return svg`<rect
            class=${shape.kind === "building" ? (shape.name ? "" : "wall") : isGround ? "ground" : ""}
            x=${box.x}
            y=${box.y}
            width=${box.width}
            height=${box.height}
            rx=${Math.min(CORNER, box.width / 2, box.height / 2)}
          ></rect>`;
        })}
      </svg>
    `;
  }

  private renderRoom(shape: PlanShape, index: number): TemplateResult | typeof nothing {
    const { plan } = this;
    const place = placeBox(drawnBox(shape), this.drawn.bounds);
    const lights = plan.tap === "room" ? lightsIn(shape, plan) : [];
    if (lights.length > 0 || (plan.tap === "room" && shape.action)) {
      return html`
        <rp-plan-room
          style=${place}
          data-index=${index}
          .session=${this.session}
          .shape=${shape}
          .lights=${lights}
          @room-switched=${this.follow}
          @room-selected=${this.selectRoom}
        ></rp-plan-room>
      `;
    }
    const { action, icon, kind, name } = shape;
    return html`
      ${
        action
          ? html`<button
              class="action"
              style=${place}
              aria-label=${name ?? action}
              data-action=${action}
              @click=${this.run}
            >
              <rp-ripple></rp-ripple>
            </button>`
          : nothing
      }
      ${
        name || icon
          ? html`<span class="caption ${kind}" style=${place} aria-hidden=${Boolean(action)}>
              ${icon ? html`<rp-icon .path=${icon}></rp-icon>` : nothing}${name}
            </span>`
          : nothing
      }
    `;
  }

  private run(event: Event): void {
    const { action } = (event.currentTarget as HTMLElement).dataset;
    if (action) void this.session.actions.activate(action);
  }

  private follow(event: CustomEvent<RoomSwitched>): void {
    const shape = this.plan.shapes[indexOf(event)];
    const { isOn, action } = event.detail;
    if (shape) this.expectLights(lightsIn(shape, this.plan), isOn, action);
  }

  private expectLights(
    lights: readonly PlanLight[],
    isOn: boolean,
    action: Promise<boolean>,
  ): void {
    for (const element of this.renderRoot.querySelectorAll("rp-plan-light")) {
      if (lights.includes(element.light)) element.expect(isOn, action);
    }
  }

  private selectLight(event: Event): void {
    const { light } = event.currentTarget as HTMLElementTagNameMap["rp-plan-light"];
    this.dispatchEvent(new CustomEvent("light-selected", { detail: light.entity }));
  }

  private selectRoom(event: Event): void {
    this.dispatchEvent(new CustomEvent("room-selected", { detail: indexOf(event) }));
  }
}

const indexOf = (event: Event): number =>
  Number((event.currentTarget as HTMLElement).dataset["index"]);

/** Whether the middle of a shape is on another one. */
const liesBelow =
  ({ x, y, width, height }: Box) =>
  (other: Box): boolean =>
    x + width / 2 > other.x &&
    x + width / 2 < other.x + other.width &&
    y + height / 2 > other.y &&
    y + height / 2 < other.y + other.height;

declare global {
  interface HTMLElementTagNameMap {
    "rp-plan-view": PlanView;
  }
}
