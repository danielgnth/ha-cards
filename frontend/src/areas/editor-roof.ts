import {
  mdiClose,
  mdiContentCopy,
  mdiFireplace,
  mdiRotateRight,
  mdiSolarPanelLarge,
  mdiTrashCanOutline,
  mdiWindowClosedVariant,
} from "@mdi/js";
import { css, html, LitElement, nothing, type PropertyValues, svg, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  type AreaInfo,
  type Building,
  type BuildingRoof,
  buildingRoofs,
  type EntityStates,
  type House,
  newRoofPart,
  OVERHANG,
  type RoofColor,
  type RoofPart,
  type RoofPartKind,
  type RoofSpot,
  roofOf,
  spotOfPart,
} from "#domain";
import type { RoofTouch } from "#house3d";
import { buttonReset } from "#ui";
import { makeId, updateBuilding } from "./house-edits";
import "./roof-colors";
import { areasStyles } from "./styles";
import type { AreasTexts } from "./texts";

type RoofKind = BuildingRoof["kind"];

/** From the side. */
const SHAPES: Readonly<Record<RoofKind, string>> = {
  gable: "M4 21 L24 6 L44 21 M9 18 V30 H39 V18",
  hip: "M4 21 L16 8 H32 L44 21 Z M9 21 V30 H39 V21",
  shed: "M4 21 L44 8 M9 20 V30 H39 V10",
  flat: "M6 14 H42 M9 14 V30 H39 V14",
};
const PITCHES: readonly number[] = [20, 35, 48];
const PARTS: Readonly<Record<RoofPartKind, string>> = {
  solar: mdiSolarPanelLarge,
  chimney: mdiFireplace,
  skylight: mdiWindowClosedVariant,
};
const nearest = (value: number): number => Math.round(value * 10) / 10;

/**
 * The roof of a building, with its settings next to it. Things are placed on it and pulled around in
 * the picture. Fires `house-edit`, and `edit-begin`, `edit-update` and `edit-end` while pulling.
 */
@customElement("rp-editor-roof")
export class EditorRoof extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        display: grid;
        grid-template-columns: minmax(0, 1fr) 312px;
        min-height: 0;
        flex: 1;
      }
      .picture {
        position: relative;
        min-height: 0;
      }
      rp-house-3d {
        position: absolute;
        inset: 0;
      }
      .placing {
        cursor: crosshair;
      }
      .hint {
        position: absolute;
        top: 12px;
        left: 50%;
        transform: translateX(-50%);
        padding: 6px 14px;
        border-radius: 16px;
        background: var(--ba-pri);
        color: #ffffff;
        font-size: 13px;
        font-weight: 500;
        pointer-events: none;
      }
      aside {
        display: flex;
        flex-direction: column;
        gap: 12px;
        padding: 14px;
        border-left: 1px solid var(--ba-line);
        background: var(--ba-card);
        overflow-y: auto;
      }
      h3 {
        display: flex;
        align-items: center;
        margin: 0;
        font-size: 15px;
        font-weight: 500;
      }
      h3 button {
        margin-left: auto;
      }
      .tiles {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
      }
      .tiles.parts {
        grid-template-columns: repeat(3, 1fr);
      }
      .tiles button {
        position: relative;
        overflow: hidden;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 4px;
        padding: 10px 4px 8px;
        border: 1px solid var(--ba-line);
        border-radius: 10px;
        color: var(--ba-sub);
        font-size: 13px;
        font-weight: 500;
        text-align: center;
        --rp-icon-size: 24px;
      }
      .tiles svg {
        width: 48px;
        height: 34px;
      }
      .tiles [aria-pressed="true"] {
        border-color: var(--ba-pri);
        color: var(--ba-pri);
      }
      .field.num {
        width: 64px;
        min-width: 0;
      }
      .grow {
        flex: 1;
      }
      @media (max-width: 720px) {
        :host {
          grid-template-columns: minmax(0, 1fr);
          grid-template-rows: minmax(0, 1fr) minmax(0, 1fr);
        }
        aside {
          border-left: 0;
          border-top: 1px solid var(--ba-line);
        }
      }
    `,
  ];

  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) areas: readonly AreaInfo[] = [];
  @property({ attribute: false }) states: EntityStates = new Map();
  @property({ attribute: false }) buildingId = "";
  @property({ attribute: false }) texts!: AreasTexts;
  @state() private placing?: RoofPartKind | undefined;
  @state() private chosenId?: string | undefined;
  /** From the middle of what is pulled to where one has touched it. */
  private grip?: { readonly x: number; readonly y: number } | undefined;
  private isPulling = false;

  private get building(): Building | undefined {
    return this.house.buildings.find(({ id }) => id === this.buildingId);
  }
  private get roof(): BuildingRoof | null {
    return this.building ? roofOf(this.building) : null;
  }
  private get chosen(): RoofPart | undefined {
    return this.roof?.parts?.find(({ id }) => id === this.chosenId);
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("buildingId")) {
      this.chosenId = undefined;
      this.placing = undefined;
    }
  }

  /** Keys that the page gets. Returns whether one of them was meant for the roof. */
  handleKey({ key }: KeyboardEvent): boolean {
    if (key === "Escape" && (this.placing || this.chosenId)) {
      this.placing = undefined;
      this.chosenId = undefined;
      return true;
    }
    if ((key === "Delete" || key === "Backspace") && this.chosen) {
      this.removePart();
      return true;
    }
    return false;
  }

  protected override render(): TemplateResult | typeof nothing {
    const { roof, texts, chosen } = this;
    if (!roof) return nothing;
    return html`
      <div class="picture ${this.placing ? "placing" : ""}">
        <rp-house-3d
          .house=${this.house}
          .areas=${this.areas}
          .states=${this.states}
          .planId=${null}
          .roofId=${this.buildingId}
          .chosenPart=${this.chosenId}
          .unavailableText=${texts.ed_3d_unavailable}
          @roof-press=${this.press}
          @roof-drag=${this.pull}
          @roof-drop=${this.drop}
        ></rp-house-3d>
        ${this.placing ? html`<span class="hint">${texts.ed_roof_place_hint}</span>` : nothing}
      </div>
      <aside>${chosen ? this.renderPart(chosen) : this.renderRoof(roof)}</aside>
    `;
  }

  private renderRoof(roof: BuildingRoof): TemplateResult {
    const { texts } = this;
    const color = roof.color ?? (roof.kind === "flat" ? "gray" : "brown");
    return html`
      <h3>${texts.ed_tool_roof}</h3>
      <div class="tiles">
        ${(Object.keys(SHAPES) as RoofKind[]).map(
          (kind) => html`
            <button aria-pressed=${kind === roof.kind} data-kind=${kind} @click=${this.chooseKind}>
              ${svg`<svg viewBox="0 0 48 34" aria-hidden="true">
                <path d=${SHAPES[kind]} fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"></path>
              </svg>`}
              ${texts[`ed_roof_${kind}`]}<rp-ripple></rp-ripple>
            </button>
          `,
        )}
      </div>
      <div class="row">
        <div class="grow">${texts.color}</div>
        <rp-roof-colors .color=${color} .texts=${texts} @color-change=${this.chooseColor}></rp-roof-colors>
      </div>
      ${
        roof.kind === "flat"
          ? nothing
          : html`
              <div class="chips">
                <div class="grow">${texts.ed_roof_pitch}</div>
                ${PITCHES.map(
                  (value) => html`
                    <button class="chip" aria-pressed=${value === roof.pitch} data-pitch=${value} @click=${this.choosePitch}>
                      ${value}°
                    </button>
                  `,
                )}
                ${this.number("pitch", texts.ed_roof_pitch, roof.pitch, 5, 60, 1)}
              </div>
            `
      }
      <div class="row">
        <div class="grow">${texts.ed_roof_overhang}</div>
        ${this.number("overhang", texts.ed_roof_overhang, roof.overhang ?? OVERHANG[roof.kind], 0, 3, 0.05)}
      </div>
      ${
        roof.kind === "flat" || roof.kind === "hip"
          ? nothing
          : html`
              <button class="btn-ghost" @click=${this.turn}>
                <rp-icon .path=${mdiRotateRight}></rp-icon>${texts.ed_roof_turn}
              </button>
            `
      }
      <h3>${texts.ed_on_roof}</h3>
      <div class="tiles parts">
        ${(Object.keys(PARTS) as RoofPartKind[]).map(
          (kind) => html`
            <button aria-pressed=${kind === this.placing} data-part=${kind} @click=${this.startPlacing}>
              <rp-icon .path=${PARTS[kind]}></rp-icon>
              ${texts[`ed_roof_part_${kind}`]}<rp-ripple></rp-ripple>
            </button>
          `,
        )}
      </div>
      ${this.renderLost(roof)}
      <p class="note">${texts.ed_roof_follows}</p>
    `;
  }

  private spotOf(part: RoofPart): RoofSpot | undefined {
    const plans = this.house.plans.filter((plan) => plan.building === this.buildingId);
    return spotOfPart(part, buildingRoofs(this.house), plans);
  }

  private isOnRoof(part: RoofPart): boolean {
    return this.spotOf(part) !== undefined;
  }

  /** What was on the roof before the walls below it moved. */
  private renderLost(roof: BuildingRoof): TemplateResult | typeof nothing {
    if ((roof.parts ?? []).every((part) => this.isOnRoof(part))) return nothing;
    return html`
      <button class="lnk del" @click=${this.removeLost}>
        <rp-icon .path=${mdiTrashCanOutline}></rp-icon>${this.texts.ed_roof_remove_lost}
      </button>
    `;
  }

  private removeLost(): void {
    this.change({ parts: (this.roof?.parts ?? []).filter((part) => this.isOnRoof(part)) });
  }

  private renderPart(part: RoofPart): TemplateResult {
    const { texts } = this;
    const isFlat = (this.spotOf(part)?.slope ?? 0) === 0;
    const row = (label: string, control: TemplateResult) => html`
      <div class="row"><div class="grow">${label}</div>${control}</div>
    `;
    return html`
      <h3>
        ${texts[`ed_roof_part_${part.kind}`]}
        <button aria-label=${texts.ed_close_inspector} @click=${this.unselect}>
          <rp-icon .path=${mdiClose}></rp-icon>
        </button>
      </h3>
      <p class="note">${texts.ed_roof_pull_hint}</p>
      <div>
        ${
          part.kind === "solar"
            ? html`
                ${row(texts.ed_columns, this.number("columns", texts.ed_columns, part.columns ?? 1, 1, 40, 1))}
                ${row(texts.ed_rows, this.number("rows", texts.ed_rows, part.rows ?? 1, 1, 40, 1))}
                ${row(
                  texts.ed_landscape,
                  html`<button class="sw" role="switch" aria-label=${texts.ed_landscape} aria-checked=${Boolean(part.is_landscape)} @click=${this.lay}></button>`,
                )}
              `
            : nothing
        }
        ${
          part.kind !== "chimney" && isFlat
            ? row(
                texts.ed_angle_deg,
                this.number("angle", texts.ed_angle_deg, part.angle ?? 90, 0, 359, 15),
              )
            : nothing
        }
        ${
          part.kind === "chimney"
            ? row(
                texts.ed_height_m,
                this.number("height", texts.ed_height_m, part.height ?? 0.9, 0.2, 5, 0.1),
              )
            : nothing
        }
      </div>
      <div class="action-row">
        <button class="lnk" @click=${this.duplicate}>
          <rp-icon .path=${mdiContentCopy}></rp-icon>${texts.ed_duplicate}
        </button>
        <button class="lnk del" @click=${this.removePart}>
          <rp-icon .path=${mdiTrashCanOutline}></rp-icon>${texts.ed_delete}
        </button>
      </div>
    `;
  }

  private number(
    key: string,
    label: string,
    value: number,
    min: number,
    max: number,
    step: number,
  ): TemplateResult {
    return html`
      <input
        class="field num"
        type="number"
        data-key=${key}
        aria-label=${label}
        min=${min}
        max=${max}
        step=${step}
        .value=${String(value)}
        @change=${this.typeNumber}
      />
    `;
  }

  private typeNumber(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    const key = input.dataset["key"] ?? "";
    if (!Number.isFinite(input.valueAsNumber)) {
      this.requestUpdate();
      return;
    }
    const value = Math.min(Number(input.max), Math.max(Number(input.min), input.valueAsNumber));
    const isWhole = key !== "overhang" && key !== "height";
    const patch = { [key]: isWhole ? Math.round(value) : value };
    if (this.chosen) this.changePart(patch);
    else this.change(patch);
  }

  private chooseKind(event: Event): void {
    this.change({ kind: (event.currentTarget as HTMLElement).dataset["kind"] as RoofKind });
  }
  private chooseColor({ detail: color }: CustomEvent<RoofColor>): void {
    this.change({ color });
  }
  private choosePitch(event: Event): void {
    this.change({ pitch: Number((event.currentTarget as HTMLElement).dataset["pitch"]) });
  }
  private turn(): void {
    this.change({ turns: ((this.roof?.turns ?? 0) + 1) % 4 });
  }
  private startPlacing(event: Event): void {
    const kind = (event.currentTarget as HTMLElement).dataset["part"] as RoofPartKind;
    this.placing = this.placing === kind ? undefined : kind;
  }
  private unselect(): void {
    this.chosenId = undefined;
  }
  private lay(): void {
    this.changePart({ is_landscape: !this.chosen?.is_landscape });
  }

  private press(event: CustomEvent<RoofTouch>): void {
    const { x, y, part: id } = event.detail;
    const parts = this.roof?.parts ?? [];
    if (this.placing) {
      event.preventDefault();
      const part = newRoofPart(makeId("roofpart"), this.placing, { x: nearest(x), y: nearest(y) });
      this.placing = undefined;
      this.change({ parts: [...parts, part] });
      this.chosenId = part.id;
      this.grip = { x: 0, y: 0 };
      return;
    }
    const part = parts.find((p) => p.id === id);
    this.chosenId = id;
    if (!part) return;
    event.preventDefault();
    this.grip = { x: x - part.x, y: y - part.y };
  }

  private pull({ detail }: CustomEvent<RoofTouch>): void {
    const { grip, chosen } = this;
    if (!grip || !chosen) return;
    const x = nearest(detail.x - grip.x);
    const y = nearest(detail.y - grip.y);
    // Beside the roof, nobody could see it or take hold of it again.
    if ((x === chosen.x && y === chosen.y) || !this.isOnRoof({ ...chosen, x, y })) return;
    if (!this.isPulling) this.dispatchEvent(new CustomEvent("edit-begin"));
    this.isPulling = true;
    const next = this.withPart({ x, y });
    if (next) this.dispatchEvent(new CustomEvent<House>("edit-update", { detail: next }));
  }

  private drop(): void {
    if (this.isPulling) this.dispatchEvent(new CustomEvent("edit-end"));
    this.isPulling = false;
    this.grip = undefined;
  }

  private duplicate(): void {
    const { chosen } = this;
    if (!chosen) return;
    const id = makeId("roofpart");
    const places = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].map(([dx = 0, dy = 0]) => ({ ...chosen, id, x: chosen.x + dx, y: chosen.y + dy }));
    const copy = places.find((part) => this.isOnRoof(part)) ?? { ...chosen, id };
    this.change({ parts: [...(this.roof?.parts ?? []), copy] });
    this.chosenId = copy.id;
  }

  private removePart(): void {
    const id = this.chosenId;
    this.chosenId = undefined;
    this.change({ parts: (this.roof?.parts ?? []).filter((part) => part.id !== id) });
  }

  private changePart(patch: Partial<RoofPart>): void {
    const next = this.withPart(patch);
    if (next) this.dispatchEvent(new CustomEvent<House>("house-edit", { detail: next }));
  }

  private withPart(patch: Partial<RoofPart>): House | undefined {
    const { roof } = this;
    if (!roof) return undefined;
    const parts = (roof.parts ?? []).map((part) =>
      part.id === this.chosenId ? { ...part, ...patch } : part,
    );
    return updateBuilding(this.house, this.buildingId, { roof: { ...roof, parts } });
  }

  private change(patch: Partial<BuildingRoof>): void {
    const { roof } = this;
    if (!roof) return;
    const detail = updateBuilding(this.house, this.buildingId, { roof: { ...roof, ...patch } });
    this.dispatchEvent(new CustomEvent<House>("house-edit", { detail }));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-roof": EditorRoof;
  }
}
