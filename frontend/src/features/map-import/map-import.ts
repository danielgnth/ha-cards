import { mdiClose, mdiMapMarker, mdiMapSearchOutline, mdiMinus, mdiPlus } from "@mdi/js";
import { css, html, LitElement, nothing, svg, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { type AreasTexts, areasStyles, errorCode, type HouseGateway } from "#shared/areas-kit";
import type {
  BuildingKind,
  FloorInfo,
  House,
  Surroundings,
  Survey,
  SurveyedBuilding,
} from "#shared/domain";
import { outlinePointsAttr } from "#shared/house";
import { buttonReset } from "#shared/ui";
import {
  drawFromMap,
  drawnBuilding,
  type MapChoice,
  type MapNames,
  type MapResult,
  surroundFromMap,
} from "./edits";
import { groundAt, joined, sizeOfSurveyed } from "./survey";

const KINDS: readonly BuildingKind[] = ["house", "garage", "shed"];
/** In square metres. Anything smaller is not where somebody lives. */
const LIVED_IN = 40;
const RANGES = [25, 40, 60, 90] as const;

/** "52.5163, 13.3777", as every map shows and copies it. */
export function parsePlace(text: string): readonly [latitude: number, longitude: number] | null {
  const match = /^\s*(-?\d+(?:[.]\d+)?)\s*°?\s*[,;\s]\s*(-?\d+(?:[.]\d+)?)\s*°?\s*$/.exec(text);
  if (!match) return null;
  const [latitude, longitude] = [Number(match[1]), Number(match[2])];
  return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? [latitude, longitude] : null;
}

/**
 * Asks maps about a place, and lets somebody choose their own buildings there. Fires `map-apply` with
 * a `MapResult`, `surroundings-forget`, and `map-close`.
 */
@customElement("rp-map-import")
export class MapImport extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        display: block;
        max-width: 1100px;
        margin: 16px auto;
      }
      .card {
        padding: 20px;
      }
      header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }
      h2 {
        margin: 0;
      }
      p {
        margin: 8px 0 14px;
        color: var(--ba-sub);
        font-size: 14px;
        line-height: 1.5;
      }
      .place {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 10px;
      }
      .place input.field {
        flex: 1 1 220px;
        max-width: 320px;
        text-align: left;
      }
      .found {
        display: grid;
        grid-template-columns: minmax(0, 3fr) minmax(280px, 2fr);
        gap: 20px;
        margin-top: 18px;
      }
      .map {
        position: relative;
        height: 0;
        padding-bottom: 100%;
        overflow: hidden;
        border-radius: 12px;
        background: var(--ba-soft);
      }
      .map svg {
        position: absolute;
        width: 100%;
        height: 100%;
      }
      .building {
        fill: var(--ba-card);
        stroke: var(--ba-sub);
        stroke-width: 1;
        cursor: pointer;
      }
      .building:hover {
        fill: rgba(3, 155, 229, 0.18);
      }
      .building:focus-visible {
        outline: none;
        stroke: var(--ba-pri);
        stroke-width: 3;
      }
      .building[aria-pressed="true"] {
        fill: var(--ba-pri);
        stroke: var(--ba-pri);
      }
      .here {
        fill: #db4437;
        stroke: var(--ba-card);
        stroke-width: 2;
        pointer-events: none;
      }
      .number {
        fill: #ffffff;
        font-weight: 600;
        pointer-events: none;
      }
      .zoom {
        position: absolute;
        right: 10px;
        bottom: 10px;
        display: flex;
        gap: 6px;
      }
      .round {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 36px;
        border-radius: 50%;
        background: var(--ba-card);
        --rp-icon-size: 20px;
      }
      header .round {
        background: var(--ba-soft);
      }
      .north {
        position: absolute;
        top: 10px;
        right: 16px;
        color: var(--ba-sub);
        font-size: 13px;
        font-weight: 600;
      }
      fieldset {
        margin: 0 0 14px;
        padding: 0;
        border: 0;
      }
      .choice {
        display: flex;
        gap: 10px;
        padding: 8px 0;
        cursor: pointer;
      }
      .choice small {
        display: block;
        color: var(--ba-sub);
      }
      .own + .own {
        margin-top: 14px;
        padding-top: 6px;
        border-top: 1px solid var(--ba-line);
      }
      .own h3 {
        margin: 6px 0;
        font-size: 14px;
      }
      .own .row {
        min-height: 44px;
      }
      .grow {
        flex: 1;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 10px 16px;
        margin-top: 18px;
      }
      .sources {
        margin: 12px 0 0;
        font-size: 11.5px;
      }
      @media (max-width: 800px) {
        .found {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ];

  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) floors: readonly FloorInfo[] = [];
  @property({ attribute: false }) surroundings?: Surroundings | null | undefined;
  @property({ attribute: false }) gateway?: HouseGateway | undefined;
  /** Where Home Assistant says that the home is. */
  @property({ attribute: false }) latitude?: number | undefined;
  @property({ attribute: false }) longitude?: number | undefined;
  @property({ attribute: false }) texts!: AreasTexts;
  @state() private place?: string;
  /** Where the survey is, as the text may have changed since. */
  private surveyed?: readonly [latitude: number, longitude: number];
  @state() private survey?: Survey | undefined;
  @state() private choices: readonly MapChoice[] = [];
  @state() private isLoading = false;
  @state() private problem = "";
  @state() private range = 1;
  @state() private keepsDrawing = true;

  private get placeText(): string {
    if (this.place !== undefined) return this.place;
    const { latitude, longitude } = this;
    return latitude === undefined || longitude === undefined
      ? ""
      : `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
  }

  private get isDrawn(): boolean {
    return drawnBuilding(this.house) !== undefined;
  }

  private get isKept(): boolean {
    return this.isDrawn && this.keepsDrawing;
  }

  protected override render(): TemplateResult {
    const { texts, survey } = this;
    return html`
      <div class="card">
        <header>
          <h2><rp-icon .path=${mdiMapSearchOutline}></rp-icon> ${texts.map_title}</h2>
          <button class="round" aria-label=${texts.cancel} @click=${this.close}>
            <rp-icon .path=${mdiClose}></rp-icon>
          </button>
        </header>
        <p>${texts.map_intro}</p>
        <div class="place">
          <input
            class="field"
            type="text"
            aria-label=${texts.map_place}
            placeholder="52.5163, 13.3777"
            .value=${this.placeText}
            @input=${this.typePlace}
            @keydown=${this.pressPlace}
          />
          <button class="btn-primary" ?disabled=${this.isLoading} @click=${this.load}>
            ${this.isLoading ? texts.map_loading : texts.map_load}
          </button>
          ${
            this.surroundings
              ? html`<button class="lnk del" @click=${this.forget}>${texts.map_forget}</button>`
              : nothing
          }
        </div>
        ${this.problem ? html`<p role="alert" class="err">${this.problem}</p>` : nothing}
        ${survey ? this.renderFound(survey) : html`<p class="note">${texts.map_privacy}</p>`}
      </div>
    `;
  }

  private renderFound(survey: Survey): TemplateResult {
    const { texts, choices, isKept } = this;
    return html`
      <div class="found">
        <div>
          ${this.renderMap(survey)}
          <p class="sources">${survey.sources.join(" · ")}</p>
        </div>
        <div>
          ${this.isDrawn ? this.renderModes() : nothing}
          ${choices.length === 0 ? html`<p>${texts.map_choose}</p>` : nothing}
          ${isKept ? nothing : choices.map((choice, i) => this.renderChoice(choice, i))}
          ${!isKept && choices.length > 0 ? html`<p class="note">${texts.map_inside}</p>` : nothing}
          <div class="actions">
            <button class="btn-primary" ?disabled=${choices.length === 0} @click=${this.apply}>
              ${isKept ? texts.map_apply_around : texts.map_apply_draw}
            </button>
          </div>
        </div>
      </div>
    `;
  }

  private renderMap(survey: Survey): TemplateResult {
    const { texts } = this;
    const reach = RANGES[this.range] ?? 40;
    return html`
      <div class="map">
        <svg viewBox="${-reach} ${-reach} ${2 * reach} ${2 * reach}" role="group" aria-label=${texts.map_title}>
          ${survey.buildings.map((building, i) => this.renderBuilding(building, i, reach))}
          <circle class="here" r=${reach / 45} vector-effect="non-scaling-stroke"></circle>
        </svg>
        <span class="north" aria-hidden="true">N ↑</span>
        <span class="zoom">
          <button class="round" aria-label=${texts.ed_zoom_out} data-by="1" @click=${this.zoom}>
            <rp-icon .path=${mdiMinus}></rp-icon>
          </button>
          <button class="round" aria-label=${texts.ed_zoom_in} data-by="-1" @click=${this.zoom}>
            <rp-icon .path=${mdiPlus}></rp-icon>
          </button>
        </span>
      </div>
    `;
  }

  private renderBuilding(building: SurveyedBuilding, i: number, reach: number) {
    const at = this.choices.findIndex(({ surveyed }) => surveyed === building);
    const outlines = joined(building.outlines);
    const [first] = outlines;
    const middle = first && middleOf(first);
    return svg`
      ${outlines.map(
        (outline) => svg`<polygon
          class="building"
          role="button"
          tabindex="0"
          aria-label=${`${this.texts.ed_building_house} ${i + 1}`}
          aria-pressed=${at >= 0}
          data-index=${i}
          points=${outlinePointsAttr(outline)}
          vector-effect="non-scaling-stroke"
          @click=${this.pick}
          @keydown=${this.pressBuilding}
        ></polygon>`,
      )}
      ${
        at >= 0 && middle
          ? svg`<text class="number" x=${middle.x} y=${middle.y} font-size=${reach / 14} text-anchor="middle" dominant-baseline="central">${at + 1}</text>`
          : nothing
      }
    `;
  }

  private renderModes(): TemplateResult {
    const { texts } = this;
    const mode = (keeps: boolean, title: string, detail: string): TemplateResult => html`
      <label class="choice">
        <input type="radio" name="mode" value=${String(keeps)} .checked=${this.keepsDrawing === keeps} @change=${this.chooseMode} />
        <span>${title}<small>${detail}</small></span>
      </label>
    `;
    return html`
      <fieldset>
        ${mode(true, texts.map_keep, texts.map_keep_detail)}
        ${mode(false, texts.map_replace, texts.map_replace_detail)}
      </fieldset>
    `;
  }

  private renderChoice(choice: MapChoice, i: number): TemplateResult {
    const { texts } = this;
    return html`
      <div class="own" data-index=${i}>
        <h3><rp-icon .path=${mdiMapMarker}></rp-icon> ${i + 1}</h3>
        <div class="row">
          <div class="grow">${texts.name}</div>
          <input class="field" type="text" aria-label=${texts.name} data-prop="name" .value=${choice.name} @change=${this.change} />
        </div>
        <div class="row">
          <div class="grow">${texts.kind}</div>
          <select class="field" aria-label=${texts.kind} data-prop="kind" .value=${choice.kind} @change=${this.change}>
            ${KINDS.map((kind) => html`<option value=${kind} ?selected=${kind === choice.kind}>${this.kindName(kind)}</option>`)}
          </select>
        </div>
        <div class="row">
          <div class="grow">${texts.map_floors}</div>
          <input class="field num" type="number" min="1" max="20" aria-label=${texts.map_floors} data-prop="floors" .value=${String(choice.floors)} @change=${this.change} />
        </div>
        <div class="row">
          <div class="grow">${texts.map_cellar}</div>
          <button class="sw" role="switch" aria-label=${texts.map_cellar} aria-checked=${choice.hasCellar} @click=${this.toggleCellar}></button>
        </div>
      </div>
    `;
  }

  private kindName(kind: BuildingKind): string {
    return this.texts[`ed_building_${kind}`];
  }

  private typePlace(event: Event): void {
    this.place = (event.currentTarget as HTMLInputElement).value;
  }

  private pressPlace(event: KeyboardEvent): void {
    if (event.key === "Enter") void this.load();
  }

  private async load(): Promise<void> {
    const { texts, gateway } = this;
    const place = parsePlace(this.placeText);
    if (!place || !gateway?.surveyPlace) {
      this.problem = texts.map_place_invalid;
      return;
    }
    this.isLoading = true;
    this.problem = "";
    try {
      this.survey = await gateway.surveyPlace(...place);
      this.surveyed = place;
      this.choices = [];
      const home = this.survey.buildings.find((b) => sizeOfSurveyed(b, b.base).area > LIVED_IN);
      if (home) this.choices = [this.guess(home, this.survey)];
    } catch (error) {
      this.survey = undefined;
      this.problem = errorCode(error) === "not_found" ? texts.map_nothing : texts.map_failed;
    } finally {
      this.isLoading = false;
    }
  }

  private guess(surveyed: SurveyedBuilding, survey: Survey): MapChoice {
    const { floors, wallHeight, area } = sizeOfSurveyed(surveyed, groundAt(surveyed, survey.grids));
    const isLow = this.choices.length > 0 && wallHeight < 3.4;
    const kind = !isLow ? "house" : area < 12 ? "shed" : "garage";
    return { surveyed, kind, name: this.kindName(kind), floors, hasCellar: false };
  }

  private pick(event: Event): void {
    const index = Number((event.currentTarget as SVGElement).dataset["index"]);
    const building = this.survey?.buildings[index];
    if (!building || !this.survey) return;
    const isChosen = this.choices.some(({ surveyed }) => surveyed === building);
    this.choices = isChosen
      ? this.choices.filter(({ surveyed }) => surveyed !== building)
      : [...this.choices, this.guess(building, this.survey)];
  }

  private pressBuilding(event: KeyboardEvent): void {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    this.pick(event);
  }

  private indexOf(event: Event): number {
    const own = (event.currentTarget as HTMLElement).closest<HTMLElement>(".own");
    return Number(own?.dataset["index"]);
  }

  private patch(index: number, patch: Partial<MapChoice>): void {
    this.choices = this.choices.map((choice, i) =>
      i === index ? { ...choice, ...patch } : choice,
    );
  }

  private change(event: Event): void {
    const input = event.currentTarget as HTMLInputElement | HTMLSelectElement;
    if (!input.reportValidity()) return;
    const prop = input.dataset["prop"] ?? "";
    const value = prop === "floors" ? Math.max(1, Math.round(Number(input.value))) : input.value;
    this.patch(this.indexOf(event), { [prop]: value });
  }

  private toggleCellar(event: Event): void {
    const index = this.indexOf(event);
    this.patch(index, { hasCellar: !this.choices[index]?.hasCellar });
  }

  private chooseMode(event: Event): void {
    this.keepsDrawing = (event.currentTarget as HTMLInputElement).value === "true";
  }

  private zoom(event: Event): void {
    const by = Number((event.currentTarget as HTMLElement).dataset["by"]);
    this.range = Math.max(0, Math.min(RANGES.length - 1, this.range + by));
  }

  private apply(): void {
    const { survey, choices, house, texts } = this;
    if (!survey) return;
    const names: MapNames = {
      cellar: texts.map_name_cellar,
      ground: texts.default_floor_name,
      upper: texts.map_name_upper,
      outdoors: texts.view_outdoors,
    };
    const own = choices.map(({ surveyed }) => surveyed);
    const drawn = this.isKept
      ? surroundFromMap(house, survey, own, names)
      : drawFromMap(house, survey, choices, names, this.floors);
    if (!drawn || !this.surveyed) {
      this.problem = texts.map_unclosed;
      return;
    }
    const [latitude, longitude] = this.surveyed;
    const detail = { ...drawn, surroundings: { ...drawn.surroundings, latitude, longitude } };
    this.dispatchEvent(new CustomEvent<MapResult>("map-apply", { detail }));
  }

  private forget(): void {
    this.dispatchEvent(new CustomEvent("surroundings-forget"));
  }

  private close(): void {
    this.dispatchEvent(new CustomEvent("map-close"));
  }
}

function middleOf(outline: readonly { readonly x: number; readonly y: number }[]) {
  const xs = outline.map(({ x }) => x);
  const ys = outline.map(({ y }) => y);
  return {
    x: (Math.min(...xs) + Math.max(...xs)) / 2,
    y: (Math.min(...ys) + Math.max(...ys)) / 2,
  };
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-map-import": MapImport;
  }
}
