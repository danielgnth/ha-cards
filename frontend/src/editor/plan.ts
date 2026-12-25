import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import { LIGHT_SHAPES, PLAN_TAPS, SHAPE_KINDS, type ShapeKind } from "#domain";
import type { ChoiceOption } from "./choice";
import { entityField, type Field, field, sliderField, textField } from "./fields";
import type { Hass } from "./hass";
import { LIGHT_DOMAINS, NAME_ICON } from "./items";
import {
  drawnPlan,
  newPlan,
  type PlanPart,
  withLight,
  withoutPart,
  withPart,
  withShape,
} from "./plan-draft";
import {
  DEFAULTS,
  type DraftPlan,
  type DraftPlanLight,
  type DraftShape,
  type RoomConfig,
  TRIGGER_DOMAINS,
} from "./protocol.generated";
import type { EditorTexts } from "./texts";
import "./choice";
import "./fields";
import { partOf } from "./plan-canvas";

const PLAN_FIELDS: readonly Field<keyof DraftPlan>[] = [textField("name", "plan_name")];
const SHAPE_FIELDS: readonly Field<keyof DraftShape>[] = [
  textField("name", "plan_shape_name"),
  field("icon", { icon: {} }),
  entityField("action", { domain: TRIGGER_DOMAINS }, "plan_action"),
];
const LIGHT_FIELDS: readonly Field<keyof DraftPlanLight>[] = [
  { ...entityField("entity", { domain: LIGHT_DOMAINS }, "plan_light"), required: true },
  ...NAME_ICON,
];
const REACH: Field<keyof DraftPlanLight> = sliderField("reach", "", [2, 24, 0.5]);
const BEAM_FIELDS: readonly Field<keyof DraftPlanLight>[] = [
  REACH,
  sliderField("angle", "°", [10, 180, 5]),
  sliderField("direction", "°", [0, 355, 5]),
];

/** Draws the floor plan of a room. Fires `plan-changed`, without one after it was removed. */
@customElement("rp-editor-plan")
export class EditorPlan extends LitElement {
  static override styles = css`
    :host {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px 16px;
    }
    .buttons {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
    }
    p {
      margin: 0;
      color: var(--secondary-text-color);
      font-size: 13px;
    }
  `;

  @property({ attribute: false }) hass!: Hass;
  @property({ attribute: false }) texts!: EditorTexts;
  @property({ attribute: false }) config!: RoomConfig;

  @state() private selected?: PlanPart | undefined;
  private latest?: DraftPlan | undefined;

  protected override willUpdate(): void {
    const { plan } = this.config;
    // Somebody discarded the changes, or it was saved. The numbers may mean other parts now.
    if (plan !== this.latest) this.selected = undefined;
    this.latest = plan;
  }

  protected override render(): TemplateResult {
    const { texts } = this;
    const { plan } = this.config;
    if (!plan) {
      return html`
        <p>${texts.plan_help}</p>
        <div><ha-button appearance="plain" @click=${this.begin}>${texts.plan_begin}</ha-button></div>
      `;
    }
    return html`
      ${this.renderFields(plan, PLAN_FIELDS, this.changePlan)}
      ${this.renderChoice("tap", plan.tap ?? DEFAULTS.DraftPlan.tap, PLAN_TAPS, this.changeTap)}
      <rp-editor-plan-canvas
        .texts=${texts}
        .plan=${plan}
        .drawing=${drawnPlan(plan, (entity) => this.nameOf(entity))}
        .selected=${this.selected}
        @part-selected=${this.select}
        @plan-changed=${this.draw}
      ></rp-editor-plan-canvas>
      ${this.renderPart(plan)}
      <div class="buttons">
        ${SHAPE_KINDS.map(
          (kind) => html`
            <ha-button appearance="plain" data-kind=${kind} @click=${this.addShape}>
              ${texts[`plan_add_${kind}`]}
            </ha-button>
          `,
        )}
      </div>
      ${
        // A new element each time, or the picker would keep showing the last choice.
        keyed(
          plan.lights?.length,
          html`<ha-selector
            .hass=${this.hass}
            .label=${texts.add_light}
            .selector=${{
              entity: {
                filter: { domain: LIGHT_DOMAINS },
                exclude_entities: plan.lights?.map(({ entity }) => entity) ?? [],
              },
            }}
            .required=${false}
            @value-changed=${this.addLight}
          ></ha-selector>`,
        )
      }
      <div>
        <ha-button appearance="plain" variant="danger" @click=${this.removePlan}>
          ${texts.plan_remove}
        </ha-button>
      </div>
    `;
  }

  /** What can be set for whatever is chosen. */
  private renderPart(plan: DraftPlan): TemplateResult {
    const { selected, texts } = this;
    const shape = selected?.list === "shapes" ? plan.shapes?.[selected.index] : undefined;
    const light = selected?.list === "lights" ? plan.lights?.[selected.index] : undefined;
    if (!selected || (!shape && !light)) return html`<p>${texts.plan_choose}</p>`;
    // New fields for each part, which may still report what was typed for the one before.
    return html`
      ${keyed(
        `${selected.list} ${selected.index}`,
        html`${shape ? this.renderShape(shape) : nothing}${light ? this.renderLight(light) : nothing}`,
      )}
      <div>
        <ha-button appearance="plain" variant="danger" class="remove" @click=${this.removePart}>
          ${texts.remove}
        </ha-button>
      </div>
    `;
  }

  private renderShape(shape: DraftShape): TemplateResult {
    const kind = shape.kind ?? DEFAULTS.DraftShape.kind;
    return html`
      ${this.renderChoice("kind", kind, SHAPE_KINDS, this.changeChoice)}
      <p>${this.texts[`plan_help_${kind}`]}</p>
      ${this.renderFields(shape, SHAPE_FIELDS, this.changePart)}
    `;
  }

  private renderLight(light: DraftPlanLight): TemplateResult {
    const settings = { ...DEFAULTS.DraftPlanLight, ...light };
    const isBeam = settings.shape === "beam";
    return html`
      ${this.renderFields(settings, LIGHT_FIELDS, this.changePart)}
      ${this.renderChoice("shape", settings.shape, LIGHT_SHAPES, this.changeChoice)}
      ${this.renderFields(settings, isBeam ? BEAM_FIELDS : [REACH], this.changePart)}
    `;
  }

  private renderFields(
    data: object,
    fields: readonly Field[],
    onChanged: (event: CustomEvent<object>) => void,
  ): TemplateResult {
    return html`
      <rp-editor-fields
        data-list=${this.selected?.list ?? nothing}
        data-index=${this.selected?.index ?? nothing}
        .hass=${this.hass}
        .texts=${this.texts}
        .data=${data}
        .fields=${fields}
        @fields-changed=${onChanged}
      ></rp-editor-fields>
    `;
  }

  private renderChoice<Value extends string>(
    name: "tap" | "kind" | "shape",
    value: Value,
    values: readonly Value[],
    onChanged: (event: CustomEvent<string>) => void,
  ): TemplateResult {
    const { texts } = this;
    const options = values.map(
      (option): ChoiceOption => ({
        value: option,
        label: texts[`plan_${name}_${option}` as keyof EditorTexts],
      }),
    );
    return html`
      <div class="row">
        <span>${texts[`plan_${name}`]}</span>
        <rp-editor-choice
          data-name=${name}
          data-list=${this.selected?.list ?? nothing}
          data-index=${this.selected?.index ?? nothing}
          .label=${texts[`plan_${name}`]}
          .options=${options}
          .value=${value}
          @choice-changed=${onChanged}
        ></rp-editor-choice>
      </div>
    `;
  }

  private nameOf(entity: string): string {
    return this.hass.states[entity]?.attributes.friendly_name || entity;
  }

  private begin(): void {
    this.announce(newPlan(this.config));
  }

  private select({ detail }: CustomEvent<PlanPart | null>): void {
    this.selected = detail ?? undefined;
  }

  private draw({ detail }: CustomEvent<DraftPlan>): void {
    this.announce(detail);
  }

  private changePlan({ detail }: CustomEvent<Partial<DraftPlan>>): void {
    this.announce({ ...this.config.plan, ...detail });
  }

  private changeTap({ detail }: CustomEvent<string>): void {
    this.announce({ ...this.config.plan, tap: detail as NonNullable<DraftPlan["tap"]> });
  }

  private changePart(event: CustomEvent<Partial<DraftShape & DraftPlanLight>>): void {
    const { detail } = event;
    // Without its entity, a light would be nothing.
    if ("entity" in detail && !detail.entity) return;
    this.replace(event, detail);
  }

  private changeChoice(event: CustomEvent<string>): void {
    const name = (event.currentTarget as HTMLElement).dataset["name"] as "kind" | "shape";
    this.replace(event, { [name]: event.detail });
  }

  /** The part belongs to the element, as another one may be chosen already. */
  private replace(event: Event, changes: Partial<DraftShape & DraftPlanLight>): void {
    const { plan } = this.config;
    if (plan) this.announce(withPart(plan, partOf(event), changes));
  }

  private addShape(event: Event): void {
    const kind = (event.currentTarget as HTMLElement).dataset["kind"] as ShapeKind;
    const { plan = {} } = this.config;
    this.selected = { list: "shapes", index: plan.shapes?.length ?? 0 };
    this.announce(withShape(plan, kind));
  }

  private addLight(event: CustomEvent<{ value?: string }>): void {
    event.stopPropagation();
    const { value: entity } = event.detail;
    const { plan = {} } = this.config;
    if (!entity) return;
    this.selected = { list: "lights", index: plan.lights?.length ?? 0 };
    this.announce(withLight(plan, entity));
  }

  private removePart(): void {
    const { plan } = this.config;
    if (!plan || !this.selected) return;
    const rest = withoutPart(plan, this.selected);
    this.selected = undefined;
    this.announce(rest.shapes?.length || rest.lights?.length ? rest : undefined);
  }

  private removePlan(): void {
    this.selected = undefined;
    this.announce(undefined);
  }

  private announce(detail: DraftPlan | undefined): void {
    this.latest = detail;
    this.dispatchEvent(new CustomEvent("plan-changed", { detail }));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-plan": EditorPlan;
  }
}
