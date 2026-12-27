import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import {
  type AreaInfo,
  type Box,
  type CornerGrip,
  type House,
  moveOpeningAlongWalls,
  movePlanItem,
  moveRoom,
  nudgeOpening,
  type Plan,
  type PlanRoom,
  type PlanViewTarget,
  type Point,
  planOpenings,
  resizeRoom,
  roomAt,
  viewBounds,
} from "#domain";
import { across, down, type FloorplanSelection, percent, placeBox } from "#floorplan";
import { buttonReset, type Drag, startDrag } from "#ui";
import { type AreasTexts, openingDisplayName } from "./texts";

const ARROW_STEPS: ReadonlyMap<string, Point> = new Map([
  ["ArrowLeft", [-0.5, 0]],
  ["ArrowRight", [0.5, 0]],
  ["ArrowUp", [0, -0.5]],
  ["ArrowDown", [0, 0.5]],
]);

type DragTarget =
  | { readonly kind: "room"; readonly roomId: string }
  | { readonly kind: "corner"; readonly roomId: string; readonly corner: CornerGrip }
  | { readonly kind: "opening"; readonly openingId: string }
  | { readonly kind: "light"; readonly entity: string; readonly startAreaId?: string };

interface ActiveDrag {
  readonly pointer: Drag;
  readonly target: DragTarget;
  readonly startPoint: Point;
  readonly startBounds: Box;
  readonly startHouse: House;
  moved: boolean;
}

export interface EditHouseDetail {
  readonly house: House;
}

export interface LightMovedAreaDetail {
  readonly entity: string;
  readonly fromAreaId: string;
  readonly toAreaId: string;
}

/**
 * Interactive drag, resize, and keyboard-editing overlay mounted inside `<rp-floorplan>`
 * while Edit mode is active. Uses `startDrag()` so pointer math works under CSS `zoom` and touch.
 */
@customElement("rp-areas-edit-overlay")
export class AreasEditOverlay extends LitElement {
  static override styles = [
    buttonReset,
    css`
      :host {
        position: absolute;
        inset: 0;
        display: block;
        pointer-events: auto;
        touch-action: none;
        user-select: none;
        -webkit-user-select: none;
      }
      .surface {
        position: relative;
        width: 100%;
        height: 100%;
      }
      .drag-room {
        position: absolute;
        z-index: 1;
        cursor: grab;
        border-radius: 4px;
      }
      .drag-room:focus-visible {
        outline: 2px solid #ffffff;
        outline-offset: -2px;
      }
      .drag-opening {
        position: absolute;
        z-index: 2;
        min-width: 40px;
        min-height: 40px;
        transform: translate(-50%, -50%);
        cursor: grab;
        border-radius: 8px;
      }
      .drag-opening:focus-visible {
        outline: 2px solid #ffffff;
      }
      .drag-light {
        position: absolute;
        z-index: 3;
        min-width: 40px;
        min-height: 40px;
        transform: translate(-50%, -50%);
        cursor: grab;
        border-radius: 50%;
      }
      .drag-light:focus-visible {
        outline: 2px solid #ffffff;
      }
      .grip {
        position: absolute;
        z-index: 4;
        box-sizing: border-box;
        width: 14px;
        height: 14px;
        margin: -7px;
        border: 2px solid #009ac7;
        border-radius: 50%;
        background: #ffffff;
        cursor: grab;
      }
      .grip::after {
        content: "";
        position: absolute;
        inset: -14px;
      }
    `,
  ];

  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) areas: readonly AreaInfo[] = [];
  @property({ attribute: false }) view!: PlanViewTarget;
  @property({ attribute: false }) selected?: FloorplanSelection | undefined;
  @property({ attribute: false }) texts?: AreasTexts;

  private drag?: ActiveDrag;

  private get plan(): Plan | undefined {
    return this.house?.plans.find(({ id }) => id === this.view?.planId);
  }

  private get bounds(): Box | undefined {
    const plan = this.plan;
    return plan ? viewBounds(plan, this.view) : undefined;
  }

  protected override render(): TemplateResult | typeof nothing {
    const plan = this.plan;
    const bounds = this.bounds;
    if (!plan || !bounds) return nothing;
    const areaNames = new Map(this.areas.map((a) => [a.id, a.name]));
    const showOutdoors = this.view.kind === "outdoors";
    const rooms = showOutdoors ? plan.rooms : plan.rooms.filter(({ is_outdoors }) => !is_outdoors);
    const openings = planOpenings(plan, this.house.openings);
    const selectedRoom = this.selectedRoom(plan);

    return html`
      <div
        class="surface"
        @pointermove=${this.onMove}
        @pointerup=${this.onEnd}
        @pointercancel=${this.onEnd}
        @lostpointercapture=${this.onEnd}
      >
        ${rooms.map(
          (room) => html`
            <button
              class="drag-room"
              style=${placeBox(room, bounds)}
              aria-label=${areaNames.get(room.area) ?? room.area}
              data-kind="room"
              data-id=${room.id}
              data-area=${room.area}
              @pointerdown=${this.onStartRoom}
              @keydown=${this.onKeyDown}
            ></button>
          `,
        )}
        ${openings.map((geom) => {
          const width = geom.width;
          const style = geom.isHorizontal
            ? `left:${across(geom.center[0], bounds)};top:${down(geom.center[1], bounds)};width:${percent((width + 0.6) / bounds.width)};height:${percent(1.4 / bounds.height)}`
            : `left:${across(geom.center[0], bounds)};top:${down(geom.center[1], bounds)};width:${percent(1.4 / bounds.width)};height:${percent((width + 0.6) / bounds.height)}`;
          return html`
            <button
              class="drag-opening"
              style=${style}
              aria-label=${
                this.texts
                  ? openingDisplayName(geom.opening, this.areas, this.texts)
                  : (geom.opening.name ?? geom.opening.id)
              }
              data-kind="opening"
              data-id=${geom.opening.id}
              @pointerdown=${this.onStartOpening}
              @keydown=${this.onKeyDown}
            ></button>
          `;
        })}
        ${plan.items.map(
          (item) => html`
            <button
              class="drag-light"
              style="left:${across(item.x, bounds)};top:${down(item.y, bounds)}"
              aria-label=${item.entity}
              data-kind="light"
              data-id=${item.entity}
              @pointerdown=${this.onStartLight}
              @keydown=${this.onKeyDown}
            ></button>
          `,
        )}
        ${selectedRoom ? this.renderCornerGrips(selectedRoom, bounds) : nothing}
      </div>
    `;
  }

  private renderCornerGrips(room: PlanRoom, bounds: Box): TemplateResult {
    const corners: readonly (readonly [CornerGrip, Point])[] = [
      ["nw", [room.x, room.y]],
      ["ne", [room.x + room.width, room.y]],
      ["se", [room.x + room.width, room.y + room.height]],
      ["sw", [room.x, room.y + room.height]],
    ];
    return html`
      ${corners.map(
        ([corner, [x, y]]) => html`
          <div
            class="grip"
            style="left:${across(x, bounds)};top:${down(y, bounds)}"
            data-room=${room.id}
            data-corner=${corner}
            @pointerdown=${this.onStartCorner}
          ></div>
        `,
      )}
    `;
  }

  private selectedRoom(plan: Plan): PlanRoom | undefined {
    const sel = this.selected;
    if (sel?.kind !== "area") return undefined;
    if (sel.roomId) {
      return plan.rooms.find(({ id }) => id === sel.roomId);
    }
    return plan.rooms.find(({ area }) => area === sel.id);
  }

  private startPointer(event: PointerEvent, target: DragTarget): void {
    if (this.drag) return;
    const surface = this.renderRoot.querySelector(".surface");
    const bounds = this.bounds;
    if (!surface || !bounds) return;
    event.stopPropagation();
    const pointer = startDrag(event, surface);
    if (!pointer) return;
    const startPoint = toPlanPoint(event, pointer, bounds);
    this.drag = {
      pointer,
      target,
      startPoint,
      startBounds: bounds,
      startHouse: this.house,
      moved: false,
    };
    this.dispatchEvent(new CustomEvent("edit-begin"));
  }

  private onStartRoom(event: PointerEvent): void {
    const el = event.currentTarget as HTMLElement;
    const roomId = el.dataset["id"];
    const areaId = el.dataset["area"];
    if (!roomId || !areaId) return;
    this.dispatchEvent(
      new CustomEvent<FloorplanSelection>("edit-select", {
        detail: { kind: "area", id: areaId, roomId },
      }),
    );
    this.startPointer(event, { kind: "room", roomId });
  }

  private onStartCorner(event: PointerEvent): void {
    const el = event.currentTarget as HTMLElement;
    const roomId = el.dataset["room"];
    const corner = el.dataset["corner"] as CornerGrip | undefined;
    if (!roomId || !corner) return;
    this.startPointer(event, { kind: "corner", roomId, corner });
  }

  private onStartOpening(event: PointerEvent): void {
    const openingId = (event.currentTarget as HTMLElement).dataset["id"];
    if (!openingId) return;
    this.dispatchEvent(
      new CustomEvent<FloorplanSelection>("edit-select", {
        detail: { kind: "opening", id: openingId },
      }),
    );
    this.startPointer(event, { kind: "opening", openingId });
  }

  private onStartLight(event: PointerEvent): void {
    const entity = (event.currentTarget as HTMLElement).dataset["id"];
    if (!entity) return;
    const plan = this.plan;
    const item = plan?.items.find((i) => i.entity === entity);
    const hostRoom = plan && item ? roomAt(plan, [item.x, item.y]) : undefined;
    this.dispatchEvent(
      new CustomEvent<FloorplanSelection>("edit-select", {
        detail: { kind: "light", entity },
      }),
    );
    this.startPointer(event, {
      kind: "light",
      entity,
      ...(hostRoom && { startAreaId: hostRoom.area }),
    });
  }

  private onMove(event: PointerEvent): void {
    const { drag } = this;
    if (!drag || event.pointerId !== drag.pointer.id) return;
    const to = toPlanPoint(event, drag.pointer, drag.startBounds);
    if (!drag.moved && Math.hypot(to[0] - drag.startPoint[0], to[1] - drag.startPoint[1]) < 0.15) {
      return;
    }
    drag.moved = true;
    const next = this.applyDrag(drag, to);
    if (next && next !== this.house) {
      this.dispatchEvent(
        new CustomEvent<EditHouseDetail>("edit-house", { detail: { house: next } }),
      );
    }
  }

  private applyDrag(drag: ActiveDrag, to: Point): House | undefined {
    const { startHouse, target, startPoint } = drag;
    const plan = startHouse.plans.find(({ id }) => id === this.view.planId);
    if (!plan) return undefined;

    if (target.kind === "room") {
      const nextPlan = moveRoom(plan, target.roomId, to[0] - startPoint[0], to[1] - startPoint[1]);
      return replacePlan(startHouse, nextPlan);
    }
    if (target.kind === "corner") {
      const result = resizeRoom(plan, startHouse.openings, target.roomId, target.corner, to);
      return {
        ...replacePlan(startHouse, result.plan),
        openings: result.openings,
      };
    }
    if (target.kind === "opening") {
      const opening = startHouse.openings.find(({ id }) => id === target.openingId);
      if (!opening) return undefined;
      const moved = moveOpeningAlongWalls(plan, opening, to);
      if (!moved) return undefined;
      return {
        ...startHouse,
        openings: startHouse.openings.map((o) =>
          o.id === opening.id ? { ...o, place: moved.place, area: moved.room.area } : o,
        ),
      };
    }
    const { plan: nextPlan } = movePlanItem(plan, target.entity, to);
    return replacePlan(startHouse, nextPlan);
  }

  private onEnd(event: PointerEvent): void {
    const { drag } = this;
    if (!drag || event.pointerId !== drag.pointer.id) return;
    this.drag = undefined;
    this.dispatchEvent(new CustomEvent("edit-end"));

    const target = drag.target;
    if (drag.moved && target.kind === "light") {
      const plan = this.plan;
      const item = plan?.items.find((i) => i.entity === target.entity);
      const endRoom = plan && item ? roomAt(plan, [item.x, item.y]) : undefined;
      const fromArea = target.startAreaId;
      if (endRoom && fromArea && endRoom.area !== fromArea) {
        this.dispatchEvent(
          new CustomEvent<LightMovedAreaDetail>("light-moved-area", {
            detail: { entity: target.entity, fromAreaId: fromArea, toAreaId: endRoom.area },
          }),
        );
      }
    }
  }

  private onKeyDown(event: KeyboardEvent): void {
    const el = event.currentTarget as HTMLElement;
    const kind = el.dataset["kind"];
    const id = el.dataset["id"];
    const areaId = el.dataset["area"];
    const plan = this.plan;
    if (!kind || !id || !plan) return;

    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      this.dispatchDelete(kind, id, areaId);
      return;
    }

    const step = ARROW_STEPS.get(event.key);
    if (!step) return;
    event.preventDefault();
    const nextHouse = this.nudgeByKey(plan, kind, id, step, event.shiftKey);
    if (nextHouse && nextHouse !== this.house) {
      this.dispatchEvent(new CustomEvent("edit-begin"));
      this.dispatchEvent(
        new CustomEvent<EditHouseDetail>("edit-house", { detail: { house: nextHouse } }),
      );
      this.dispatchEvent(new CustomEvent("edit-end"));
    }
  }

  private dispatchDelete(kind: string, id: string, areaId: string | undefined): void {
    const selection: FloorplanSelection =
      kind === "room"
        ? { kind: "area", id: areaId ?? id, roomId: id }
        : kind === "opening"
          ? { kind: "opening", id }
          : { kind: "light", entity: id };
    this.dispatchEvent(new CustomEvent<FloorplanSelection>("edit-delete", { detail: selection }));
  }

  private nudgeByKey(
    plan: Plan,
    kind: string,
    id: string,
    [dx, dy]: Point,
    shiftKey: boolean,
  ): House | undefined {
    if (kind === "room") return this.nudgeRoom(plan, id, dx, dy, shiftKey);
    if (kind === "opening") return this.nudgeOpeningByKey(plan, id, dx, dy);
    if (kind === "light") return this.nudgeLightByKey(plan, id, dx, dy);
    return undefined;
  }

  private nudgeRoom(
    plan: Plan,
    roomId: string,
    dx: number,
    dy: number,
    shiftKey: boolean,
  ): House | undefined {
    if (!shiftKey) return replacePlan(this.house, moveRoom(plan, roomId, dx, dy));
    const room = plan.rooms.find((r) => r.id === roomId);
    if (!room) return undefined;
    const result = resizeRoom(plan, this.house.openings, roomId, "se", [
      room.x + room.width + dx,
      room.y + room.height + dy,
    ]);
    return { ...replacePlan(this.house, result.plan), openings: result.openings };
  }

  private nudgeOpeningByKey(
    plan: Plan,
    openingId: string,
    dx: number,
    dy: number,
  ): House | undefined {
    const opening = this.house.openings.find((o) => o.id === openingId);
    if (!opening?.place) return undefined;
    const delta = opening.place.side === "top" || opening.place.side === "bottom" ? dx : dy;
    const nextPlace = nudgeOpening(plan, opening, delta);
    if (!nextPlace) return undefined;
    return {
      ...this.house,
      openings: this.house.openings.map((o) =>
        o.id === openingId ? { ...o, place: nextPlace } : o,
      ),
    };
  }

  private nudgeLightByKey(plan: Plan, entity: string, dx: number, dy: number): House | undefined {
    const item = plan.items.find((i) => i.entity === entity);
    if (!item) return undefined;
    const beforeRoom = roomAt(plan, [item.x, item.y]);
    const moved = movePlanItem(plan, entity, [item.x + dx, item.y + dy]);
    if (moved.room && beforeRoom && moved.room.area !== beforeRoom.area) {
      this.dispatchEvent(
        new CustomEvent<LightMovedAreaDetail>("light-moved-area", {
          detail: { entity, fromAreaId: beforeRoom.area, toAreaId: moved.room.area },
        }),
      );
    }
    return replacePlan(this.house, moved.plan);
  }
}

function replacePlan(house: House, nextPlan: Plan): House {
  return {
    ...house,
    plans: house.plans.map((p) => (p.id === nextPlan.id ? nextPlan : p)),
  };
}

function toPlanPoint(event: PointerEvent, drag: Drag, bounds: Box): Point {
  const { x, y } = drag.position(event);
  return [bounds.x + x * bounds.width, bounds.y + y * bounds.height];
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-areas-edit-overlay": AreasEditOverlay;
  }
}
