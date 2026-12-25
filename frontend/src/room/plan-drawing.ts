import { html, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { type EntityState, PLAN_GRID, type RoomPlan } from "#domain";
import { localizerFor } from "#i18n";
import { EntityStore, LiveElement, type RoomSession } from "#session";
import "#features";

/** In warm white. */
const LIT: EntityState = {
  state: "on",
  attributes: { rgb_color: [255, 206, 138] },
  changedAt: 0,
};

/**
 * A floor plan as displays show it, with all of its lights on and the whole grid, for the
 * editor to draw on. Belongs to no room yet, and nothing in it can be tapped.
 */
@customElement("rp-plan-drawing")
export class PlanDrawing extends LiveElement {
  @property({ attribute: false }) plan!: RoomPlan;

  private readonly entities = new EntityStore();

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    this.entities.replace(new Map(this.plan.lights.map(({ entity }) => [entity, LIT])));
  }

  protected override render(): TemplateResult {
    // The rest of a session is only for what is tapped.
    const session: Pick<RoomSession, "entities" | "localize"> = {
      entities: this.entities,
      localize: localizerFor(navigator.language),
    };
    return html`
      <rp-plan-view
        inert
        style="pointer-events:none"
        .session=${session}
        .plan=${this.plan}
        .bounds=${PLAN_GRID}
      ></rp-plan-view>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-plan-drawing": PlanDrawing;
  }
}
