import { mdiFloorPlan } from "@mdi/js";
import { css, html, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { lightsIn, lightView, type PlanLight, type RoomPlan } from "#domain";
import { compactPopup, LazyPopup, RoomElement } from "#session";
import type { LightTile } from "../light-tile";
import { lightTiles, powerButtons, renderLightTiles } from "../light-tiles";
import "./plan-view";

/** The section with the floor plan of a room, and what opens from there. */
@customElement("rp-light-plan")
export class LightPlan extends RoomElement {
  static override styles = [
    lightTiles,
    css`
      :host {
        display: block;
      }
      /* The shapes end a little before the plan does. */
      rp-plan-view {
        margin: -4px;
      }
    `,
  ];

  @property({ attribute: false }) plan!: RoomPlan;

  private readonly popup = new LazyPopup<string>(
    this,
    () => import("../dialog/light-dialog"),
    (id) => this.find(id) !== undefined,
  );
  /** The lights of a room. */
  private readonly list = new LazyPopup<string>(
    this,
    () => import("#popup"),
    (id) => this.indexOf(id) >= 0,
  );

  protected override entityIds(): readonly string[] {
    return [];
  }

  protected override render(): TemplateResult {
    const { plan, session } = this;
    const { localize } = session;
    const title = plan.name ?? localize.text("plan.title");
    const { subject: opened } = this.list;
    const index = opened === undefined ? -1 : this.indexOf(opened);
    const selected = this.find(this.popup.subject);
    return html`
      <rp-section .icon=${mdiFloorPlan} .heading=${title}>
        <rp-button-bar
          slot="actions"
          .buttons=${plan.lights.length > 1 ? powerButtons(localize, plan.lights.length) : []}
          @button-pressed=${this.switchAll}
        ></rp-button-bar>
        <rp-plan-view
          .session=${session}
          .plan=${plan}
          @light-selected=${this.openLight}
          @room-selected=${this.openRoom}
        ></rp-plan-view>
      </rp-section>
      ${
        index < 0
          ? nothing
          : compactPopup(
              this.list,
              plan.shapes[index]?.name ?? title,
              localize.text("popup.close"),
              renderLightTiles(session, this.lightsOf(index), this.openTile),
            )
      }
      ${
        selected
          ? html`<rp-light-dialog
              .session=${session}
              .light=${selected}
              @closed=${this.popup}
            ></rp-light-dialog>`
          : nothing
      }
    `;
  }

  private switchAll({ detail }: CustomEvent<string>): void {
    const isOn = detail === "on";
    const ids = this.plan.lights.map(({ entity }) => entity);
    const action = this.session.actions.setPower(ids, isOn);
    this.renderRoot.querySelector("rp-plan-view")?.expect(isOn, action);
  }

  private openLight({ detail }: CustomEvent<string>): void {
    void this.popup.open(detail);
  }

  private openTile(event: Event): void {
    void this.popup.open((event.currentTarget as LightTile).light.entity);
  }

  /** A single light needs no list to choose it from, unless that is the only way to switch it. */
  private openRoom({ detail }: CustomEvent<number>): void {
    const [first, ...others] = this.lightsOf(detail);
    const isAlone = others.length === 0 && !this.plan.shapes[detail]?.action;
    if (first && isAlone && lightView(this.entity(first.entity)).adjustable) {
      void this.popup.open(first.entity);
    } else {
      void this.list.open(this.idOf(detail));
    }
  }

  /** What makes a room the same after the plan was changed, or another one took its place. */
  private idOf(index: number): string {
    const lights = this.lightsOf(index).map(({ entity }) => entity);
    return [this.session.room.slug, this.plan.tap, index, ...lights].join();
  }

  private indexOf(id: string): number {
    return this.plan.shapes.findIndex((_, index) => this.idOf(index) === id);
  }

  private lightsOf(index: number): readonly PlanLight[] {
    const shape = this.plan.shapes[index];
    return shape ? lightsIn(shape, this.plan) : [];
  }

  private find(id: string | undefined): PlanLight | undefined {
    return this.plan.lights.find(({ entity }) => entity === id);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-light-plan": LightPlan;
  }
}
