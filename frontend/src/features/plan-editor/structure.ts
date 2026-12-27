import { mdiSelectionOff } from "@mdi/js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { type AreasTexts, areasStyles, formatText } from "#shared/areas-kit";
import type { House, Plan, PlanObject, RoofPart } from "#shared/domain";
import {
  addGroundToPlan,
  chimneySize,
  OBJECT_SIZES,
  pointInPolygon,
  rotatedRectCorners,
  roundMm,
  STAIRS,
  updateChimney,
  updateObjectInPlan,
} from "#shared/house";
import { buttonReset } from "#shared/ui";
import { type EditorSelection, numberIn } from "./types";

/** What stairs and chimneys have on top of other objects. Fires `house-edit`. */
@customElement("rp-editor-structure")
export class EditorStructure extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        display: block;
      }
      .row {
        min-height: 40px;
      }
      .num {
        width: 76px;
      }
    `,
  ];

  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) planId = "";
  @property({ attribute: false }) selection?: EditorSelection | undefined;
  @property({ attribute: false }) texts!: AreasTexts;

  private get plan(): Plan | undefined {
    return this.house.plans.find(({ id }) => id === this.planId);
  }

  protected override render(): TemplateResult | typeof nothing {
    const { plan, selection, chosenObject } = this;
    if (plan && selection?.kind === "chimney") return this.renderChimney(plan, selection.id);
    return chosenObject ? this.renderStairs(chosenObject) : nothing;
  }

  private emitHouse(house: House): void {
    this.dispatchEvent(new CustomEvent<House>("house-edit", { detail: house }));
  }

  /** They go through all floors, so it does not matter on which one they are changed. */
  private renderChimney(plan: Plan, id: string): TemplateResult | typeof nothing {
    const { texts, house } = this;
    const building = house.buildings.find((b) => b.id === plan.building);
    const part = building?.roof?.parts?.find((p) => p.id === id);
    if (!part) return nothing;
    const { width, depth } = chimneySize(part);
    const floors = house.plans
      .filter((p) => p.building === plan.building)
      .sort((a, b) => a.level - b.level);
    const field = (
      prop: string,
      label: string,
      value: number,
      limits: readonly [number, number, number],
    ) => html`
      <div class="row">
        <div class="grow">${label}</div>
        <input class="field num" type="number" min=${limits[0]} max=${limits[1]} step=${limits[2]} data-prop=${prop} aria-label=${label} .value=${String(value)} @change=${this.onChimneyField} />
      </div>
    `;
    return html`
      <p class="note">${texts.ed_chimney_note}</p>
      <div class="block">
        ${field("width", texts.ed_width_m, width, [0.2, 4, 0.05])}
        ${field("depth", texts.ed_depth_m, depth, [0.2, 4, 0.05])}
        ${field("angle", texts.ed_angle_deg, part.angle ?? 0, [0, 359, 15])}
        ${field("height", texts.ed_chimney_height, part.height ?? 0.9, [0.2, 5, 0.1])}
        <div class="row">
          <div class="grow">${texts.ed_chimney_from}</div>
          <select class="field" aria-label=${texts.ed_chimney_from} @change=${this.onChimneyFloor}>
            <option value="">${texts.ed_chimney_lowest}</option>
            ${floors.slice(1).map(({ level, name }) => html`<option value=${level} ?selected=${level === part.level}>${name}</option>`)}
          </select>
        </div>
      </div>
    `;
  }

  private changeChimney(patch: Partial<RoofPart>): void {
    const building = this.plan?.building;
    if (building && this.selection?.kind === "chimney")
      this.emitHouse(updateChimney(this.house, building, this.selection.id, patch));
  }

  private onChimneyField(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    const value = numberIn(input);
    const prop = input.dataset["prop"] ?? "";
    if (value !== undefined)
      this.changeChimney({ [prop]: prop === "angle" ? Math.round(value) : value });
  }

  private onChimneyFloor(event: Event): void {
    const { value } = event.currentTarget as HTMLSelectElement;
    this.changeChimney({ level: value === "" ? undefined : Number(value) } as Partial<RoofPart>);
  }

  /** What stairs have on top of all other objects. */
  private renderStairs(obj: PlanObject): TemplateResult {
    const { texts } = this;
    const above = this.floorAbove;
    return html`
      <div class="block">
        <div class="row">
          <div class="grow">${texts.ed_stairs_shape}</div>
          <select class="field" aria-label=${texts.ed_stairs_shape} .value=${obj.kind} @change=${this.onStairsShape}>
            ${STAIRS.map((kind) => html`<option value=${kind} ?selected=${kind === obj.kind}>${texts[`obj_${kind}`]}</option>`)}
          </select>
        </div>
        ${
          obj.kind === "stairs" || obj.kind === "spiral_stairs"
            ? nothing
            : html`
                <div class="row">
                  <div class="grow">${texts.ed_mirrored}</div>
                  <button class="sw" role="switch" aria-label=${texts.ed_mirrored} aria-checked=${Boolean(obj.is_mirrored)} @click=${this.onMirror}></button>
                </div>
              `
        }
        ${
          above && !this.isOpenAbove(above, obj)
            ? html`
                <button class="lnk" @click=${this.cutAbove}>
                  <rp-icon .path=${mdiSelectionOff}></rp-icon>${formatText(texts.ed_cut_above, { floor: above.name })}
                </button>
              `
            : nothing
        }
      </div>
    `;
  }

  private get floorAbove(): Plan | undefined {
    const { plan } = this;
    return this.house.plans
      .filter((p) => plan?.building && p.building === plan.building && p.level > plan.level)
      .sort((a, b) => a.level - b.level)[0];
  }

  private isOpenAbove(above: Plan, { x, y }: PlanObject): boolean {
    return above.rooms.some(
      ({ kind, outline }) => kind === "hole" && pointInPolygon([x, y], outline),
    );
  }

  private get chosenObject(): PlanObject | undefined {
    const { selection, plan } = this;
    return selection?.kind === "object"
      ? plan?.objects.find(({ id }) => id === selection.id)
      : undefined;
  }

  private cutAbove(): void {
    const { chosenObject: stairs, floorAbove } = this;
    if (!stairs || !floorAbove) return;
    const outline = rotatedRectCorners(stairs).map(([x, y]) => ({ x: roundMm(x), y: roundMm(y) }));
    this.emitHouse(addGroundToPlan(this.house, floorAbove.id, "hole", outline).house);
  }

  private onMirror(): void {
    const { chosenObject: stairs } = this;
    if (!stairs) return;
    const patch = { is_mirrored: !stairs.is_mirrored };
    this.emitHouse(updateObjectInPlan(this.house, this.planId, stairs.id, patch));
  }

  private onStairsShape(event: Event): void {
    const { chosenObject: stairs } = this;
    const kind = (event.currentTarget as HTMLSelectElement).value as (typeof STAIRS)[number];
    if (!stairs) return;
    // Another shape needs another space.
    const { width, depth } = OBJECT_SIZES[kind];
    this.emitHouse(updateObjectInPlan(this.house, this.planId, stairs.id, { kind, width, depth }));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-structure": EditorStructure;
  }
}
