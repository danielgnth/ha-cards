import { mdiClose, mdiFileUploadOutline, mdiFloorPlan, mdiRotateRight } from "@mdi/js";
import { css, html, LitElement, nothing, svg, type TemplateResult } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import {
  type AreasHass,
  type AreasTexts,
  areasStyles,
  formatText,
  type HouseGateway,
} from "#shared/areas-kit";
import type { House, Plan, PlanReading } from "#shared/domain";
import { buttonReset } from "#shared/ui";
import { drawFromScan, drawnWidth } from "./edits";
import {
  cutOut,
  type DrawingFile,
  type Frame,
  openDrawing,
  pictureOf,
  quarterTurned,
  toJpeg,
} from "./file";
import { isScannable, type ScannedWall, scanPlan, type WallStyle } from "./scan";
import { type ScannedChimney, scanChimneys } from "./scan-chimneys";

type Place = readonly [x: number, y: number];
type Handle = "x0y0" | "x1y0" | "x0y1" | "x1y1" | "from" | "to";

interface Found {
  readonly walls: readonly ScannedWall[];
  readonly chimneys: readonly ScannedChimney[];
  readonly canvas: HTMLCanvasElement;
  readonly metresPerPixel: number;
}

const WHOLE: Frame = { x0: 0, y0: 0, x1: 1, y1: 1 };
const CORNERS = ["x0y0", "x1y0", "x0y1", "x1y1"] as const;
const STYLES: readonly (WallStyle | "auto")[] = ["auto", "filled", "outlined"];
/** More than that was not meant to be straight. */
const MOST_LEAN = 12;

const limited = (value: number, low: number, high: number): number =>
  Math.max(low, Math.min(high, value));

/**
 * Turns the drawing of an architect into walls, windows and doors of a floor. Fires `drawing-apply`
 * with the `House`, and `drawing-close`.
 */
@customElement("rp-drawing-import")
export class DrawingImport extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        display: block;
        max-width: 1200px;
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
      h3 {
        margin: 0 0 4px;
        font-size: 14px;
      }
      p {
        margin: 0 0 10px;
        color: var(--ba-sub);
        font-size: 13px;
        line-height: 1.5;
      }
      header + p {
        margin: 8px 0 14px;
        font-size: 14px;
      }
      .drop {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 10px;
        width: 100%;
        box-sizing: border-box;
        padding: 48px 16px;
        border: 2px dashed var(--ba-line);
        border-radius: 12px;
        color: var(--ba-sub);
        cursor: pointer;
        --rp-icon-size: 36px;
      }
      .drop:hover,
      .drop:focus-within {
        border-color: var(--ba-pri);
        color: var(--ba-pri);
      }
      .drop input {
        position: absolute;
        width: 1px;
        height: 1px;
        opacity: 0;
      }
      .work {
        display: grid;
        grid-template-columns: minmax(0, 5fr) minmax(260px, 2fr);
        gap: 20px;
      }
      .sheet {
        position: relative;
        align-self: start;
        overflow: hidden;
        border-radius: 12px;
        background: #ffffff;
        touch-action: none;
        line-height: 0;
      }
      .sheet canvas {
        width: 100%;
        height: auto;
      }
      .sheet svg {
        position: absolute;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        overflow: visible;
      }
      .is-found canvas {
        opacity: 0.45;
      }
      .outside {
        fill: rgba(20, 24, 28, 0.42);
        pointer-events: none;
      }
      .frame {
        fill: none;
        stroke: #039be5;
        stroke-width: 2;
        pointer-events: none;
      }
      .ruler {
        stroke: #db4437;
        stroke-width: 3;
        pointer-events: none;
      }
      .handle {
        fill: #ffffff;
        stroke: #039be5;
        stroke-width: 3;
        cursor: grab;
      }
      .handle.end {
        stroke: #db4437;
      }
      .handle:focus-visible {
        fill: #039be5;
        outline: none;
      }
      .wall {
        stroke: #db4437;
      }
      .window {
        stroke: #1e88e5;
      }
      .door {
        stroke: #2e9e5b;
      }
      .passage {
        stroke: #f0b400;
      }
      .chimney {
        fill: #8e44ad;
        fill-opacity: 0.7;
      }
      .step {
        padding: 12px 0;
        border-top: 1px solid var(--ba-line);
      }
      .step:first-child {
        padding-top: 0;
        border-top: 0;
      }
      .row {
        min-height: 44px;
      }
      .row + .row {
        border-top: 0;
      }
      .grow {
        flex: 1;
      }
      .round {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 36px;
        border-radius: 50%;
        background: var(--ba-soft);
        --rp-icon-size: 20px;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 10px 16px;
      }
      .problem {
        color: var(--ba-danger);
      }
      @media (max-width: 800px) {
        .work {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ];

  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) plan!: Plan;
  @property({ attribute: false }) gateway?: HouseGateway | undefined;
  @property({ attribute: false }) source?: AreasHass | undefined;
  @property({ attribute: false }) texts!: AreasTexts;
  @state() private file?: DrawingFile;
  @state() private page = 1;
  @state() private sheet?: HTMLCanvasElement | undefined;
  @state() private frame: Frame = WHOLE;
  @state() private ruler: readonly [Place, Place] = [
    [0.2, 0.5],
    [0.8, 0.5],
  ];
  @state() private metres?: number | undefined;
  @state() private wallStyle: WallStyle | "auto" = "auto";
  @state() private reader = "";
  @state() private hasChimneys = true;
  @state() private found?: Found | undefined;
  @state() private busy: "" | "open" | "read" = "";
  @state() private problem = "";
  @query(".sheet canvas") private shown?: HTMLCanvasElement;
  private held?: Handle | undefined;
  private isSure = false;

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.file?.close();
  }

  /** The AIs that somebody has set up in Home Assistant. */
  private get readers(): readonly (readonly [id: string, name: string])[] {
    return Object.entries(this.source?.states ?? {})
      .filter(([id]) => id.startsWith("ai_task."))
      .map(([id, entity]) => [id, entity?.attributes["friendly_name"]?.toString() ?? id] as const);
  }

  protected override updated(): void {
    const { shown } = this;
    const source = this.found?.canvas ?? this.sheet;
    if (!shown || !source || shown.dataset["of"] === keyOf(source)) return;
    shown.dataset["of"] = keyOf(source);
    shown.width = source.width;
    shown.height = source.height;
    shown.getContext("2d")?.drawImage(source, 0, 0);
  }

  protected override render(): TemplateResult {
    const { texts, sheet } = this;
    return html`
      <div class="card">
        <header>
          <h2><rp-icon .path=${mdiFloorPlan}></rp-icon> ${formatText(texts.scan_title, { floor: this.plan.name })}</h2>
          <button class="round" aria-label=${texts.cancel} @click=${this.close}>
            <rp-icon .path=${mdiClose}></rp-icon>
          </button>
        </header>
        <p>${texts.scan_intro}</p>
        ${this.problem ? html`<p class="problem" role="alert">${this.problem}</p>` : nothing}
        ${sheet ? this.renderWork(sheet) : this.renderDrop()}
      </div>
    `;
  }

  private renderDrop(): TemplateResult {
    const { texts } = this;
    return html`
      <label class="drop" @dragover=${this.allowDrop} @drop=${this.drop}>
        <rp-icon .path=${mdiFileUploadOutline}></rp-icon>
        ${this.busy === "open" ? texts.map_loading : texts.scan_choose}
        <input type="file" accept="image/*,application/pdf,.pdf" @change=${this.chooseFile} />
      </label>
    `;
  }

  private renderWork(sheet: HTMLCanvasElement): TemplateResult {
    const { found } = this;
    return html`
      <div class="work">
        <div
          class="sheet ${found ? "is-found" : ""}"
          @pointerdown=${this.grab}
          @pointermove=${this.drag}
          @pointerup=${this.letGo}
          @pointercancel=${this.letGo}
        >
          <canvas></canvas>
          ${found ? renderFound(found, this.hasChimneys) : this.renderHandles(sheet)}
        </div>
        <div>${found ? this.renderResult(found) : this.renderSteps()}</div>
      </div>
    `;
  }

  /** The frame around the floor, and the length that is known. */
  private renderHandles({ width, height }: HTMLCanvasElement): TemplateResult {
    const { frame, ruler, texts } = this;
    const { x0, y0, x1, y1 } = {
      x0: frame.x0 * width,
      y0: frame.y0 * height,
      x1: frame.x1 * width,
      y1: frame.y1 * height,
    };
    const size = Math.max(width, height) / 70;
    const [from, to] = ruler.map(([x, y]) => [x * width, y * height] as const);
    const handle = (name: Handle, x: number, y: number, label: string) => svg`
      <circle
        class="handle ${name === "from" || name === "to" ? "end" : ""}"
        role="button"
        tabindex="0"
        aria-label=${label}
        data-handle=${name}
        cx=${x} cy=${y} r=${size}
        vector-effect="non-scaling-stroke"
        @keydown=${this.nudge}
      ></circle>`;
    if (!from || !to) return html``;
    return html`
      <svg viewBox="0 0 ${width} ${height}">
        <path class="outside" fill-rule="evenodd" d="M0 0H${width}V${height}H0Z M${x0} ${y0}H${x1}V${y1}H${x0}Z"></path>
        <rect class="frame" x=${x0} y=${y0} width=${x1 - x0} height=${y1 - y0} vector-effect="non-scaling-stroke"></rect>
        <line class="ruler" x1=${from[0]} y1=${from[1]} x2=${to[0]} y2=${to[1]} vector-effect="non-scaling-stroke"></line>
        ${CORNERS.map((name) =>
          handle(
            name,
            name.startsWith("x0") ? x0 : x1,
            name.endsWith("y0") ? y0 : y1,
            texts.scan_corner,
          ),
        )}
        ${handle("from", from[0], from[1], texts.scan_end)}
        ${handle("to", to[0], to[1], texts.scan_end)}
      </svg>
    `;
  }

  private renderSteps(): TemplateResult {
    const { texts, file, metres, readers } = this;
    return html`
      <section class="step">
        <h3>1. ${texts.scan_frame}</h3>
        <p>${texts.scan_frame_detail}</p>
        <div class="actions">
          <button class="lnk" @click=${this.turn}>
            <rp-icon .path=${mdiRotateRight}></rp-icon>${texts.scan_turn}
          </button>
          ${
            file && file.pages > 1
              ? html`
                  <select class="field" aria-label=${texts.scan_page} .value=${String(this.page)} @change=${this.choosePage}>
                    ${Array.from({ length: file.pages }, (_, i) => html`<option value=${i + 1} ?selected=${i + 1 === this.page}>${texts.scan_page} ${i + 1}</option>`)}
                  </select>
                `
              : nothing
          }
        </div>
      </section>
      <section class="step">
        <h3>2. ${texts.scan_scale}</h3>
        <p>${texts.scan_scale_detail}</p>
        <div class="row">
          <div class="grow">${texts.ed_length_m}</div>
          <input class="field num" type="number" min="0.5" max="200" step="0.01" aria-label=${texts.ed_length_m} .value=${metres === undefined ? "" : String(metres)} @change=${this.measure} />
        </div>
      </section>
      <section class="step">
        <h3>3. ${texts.scan_walls}</h3>
        <div class="row">
          <div class="grow">${texts.scan_style}</div>
          <select class="field" aria-label=${texts.scan_style} .value=${this.wallStyle} @change=${this.chooseStyle}>
            ${STYLES.map((style) => html`<option value=${style} ?selected=${style === this.wallStyle}>${texts[`scan_style_${style}`]}</option>`)}
          </select>
        </div>
        <div class="actions">
          <button class="btn-primary" ?disabled=${metres === undefined} @click=${this.find}>${texts.scan_find}</button>
        </div>
        ${readers.length === 0 ? html`<p class="note">${texts.scan_no_reader}</p>` : nothing}
      </section>
    `;
  }

  private renderResult({ walls, chimneys }: Found): TemplateResult {
    const { texts, readers, busy } = this;
    const openings = walls.flatMap((wall) => wall.openings);
    const count = (kind: string): number => openings.filter((o) => o.kind === kind).length;
    return html`
      <section class="step">
        <h3>
          ${formatText(texts.scan_found, {
            walls: walls.length,
            windows: count("window"),
            doors: count("door") + count("passage"),
          })}
        </h3>
        <p>${walls.length > 0 ? texts.scan_check : texts.scan_nothing}</p>
      </section>
      ${
        chimneys.length > 0
          ? html`
              <section class="step">
                <div class="row">
                  <div class="grow">${formatText(texts.scan_chimneys, { n: chimneys.length })}</div>
                  <button class="sw" role="switch" aria-label=${texts.obj_chimney} aria-checked=${this.hasChimneys} @click=${this.toggleChimneys}></button>
                </div>
                <p>${texts.scan_chimneys_detail}</p>
              </section>
            `
          : nothing
      }
      ${
        readers.length > 0 && walls.length > 0
          ? html`
              <section class="step">
                <div class="row">
                  <div class="grow">${texts.scan_read}</div>
                  <select class="field" aria-label=${texts.scan_read} .value=${this.reader} @change=${this.chooseReader}>
                    <option value="">${texts.none}</option>
                    ${readers.map(([id, name]) => html`<option value=${id} ?selected=${id === this.reader}>${name}</option>`)}
                  </select>
                </div>
                <p>${texts.scan_read_detail}</p>
              </section>
            `
          : nothing
      }
      <section class="step">
        ${this.plan.walls.length > 0 ? html`<p>${texts.scan_replaces}</p>` : nothing}
        <div class="actions">
          <button class="btn-primary" ?disabled=${walls.length === 0 || busy !== ""} @click=${this.apply}>
            ${busy === "read" ? texts.scan_reading : texts.scan_apply}
          </button>
          <button class="lnk" ?disabled=${busy !== ""} @click=${this.back}>${texts.scan_back}</button>
        </div>
      </section>
    `;
  }

  private toggleChimneys(): void {
    this.hasChimneys = !this.hasChimneys;
  }

  private allowDrop(event: DragEvent): void {
    event.preventDefault();
  }

  private drop(event: DragEvent): void {
    event.preventDefault();
    const [file] = event.dataTransfer?.files ?? [];
    if (file) void this.open(file);
  }

  private chooseFile(event: Event): void {
    const [file] = (event.currentTarget as HTMLInputElement).files ?? [];
    if (file) void this.open(file);
  }

  private async open(file: File): Promise<void> {
    this.busy = "open";
    this.problem = "";
    try {
      this.file?.close();
      this.file = await openDrawing(file);
      await this.show(1);
    } catch {
      this.problem = this.texts.scan_unreadable;
    } finally {
      this.busy = "";
    }
  }

  private async show(page: number): Promise<void> {
    this.page = page;
    this.sheet = await this.file?.page(page);
    this.frame = WHOLE;
  }

  private choosePage(event: Event): void {
    void this.show(Number((event.currentTarget as HTMLSelectElement).value));
  }

  private turn(): void {
    if (this.sheet) this.sheet = quarterTurned(this.sheet);
    this.frame = WHOLE;
  }

  private grab(event: PointerEvent): void {
    const handle = (event.target as Element).closest<SVGElement>("[data-handle]");
    if (!handle) return;
    this.held = handle.dataset["handle"] as Handle;
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
  }

  private drag(event: PointerEvent): void {
    if (!this.held) return;
    const { left, top, width, height } = (event.currentTarget as Element).getBoundingClientRect();
    this.move(this.held, (event.clientX - left) / width, (event.clientY - top) / height);
  }

  private letGo(): void {
    this.held = undefined;
  }

  private nudge(event: KeyboardEvent): void {
    const step = event.shiftKey ? 0.02 : 0.002;
    const ways: Readonly<Record<string, Place>> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const way = ways[event.key];
    const handle = (event.currentTarget as SVGElement).dataset["handle"] as Handle;
    if (!way) return;
    event.preventDefault();
    const [x, y] = this.placeOf(handle);
    this.move(handle, x + way[0], y + way[1]);
  }

  private placeOf(handle: Handle): Place {
    if (handle === "from") return this.ruler[0];
    if (handle === "to") return this.ruler[1];
    const { x0, y0, x1, y1 } = this.frame;
    return [handle.startsWith("x0") ? x0 : x1, handle.endsWith("y0") ? y0 : y1];
  }

  private move(handle: Handle, toX: number, toY: number): void {
    const [x, y] = [limited(toX, 0, 1), limited(toY, 0, 1)];
    if (handle === "from") this.ruler = [[x, y], this.ruler[1]];
    else if (handle === "to") this.ruler = [this.ruler[0], [x, y]];
    else {
      const { frame } = this;
      const least = 0.05;
      this.frame = {
        ...frame,
        ...(handle.startsWith("x0")
          ? { x0: Math.min(x, frame.x1 - least) }
          : { x1: Math.max(x, frame.x0 + least) }),
        ...(handle.endsWith("y0")
          ? { y0: Math.min(y, frame.y1 - least) }
          : { y1: Math.max(y, frame.y0 + least) }),
      };
    }
  }

  private measure(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    const value = Number(input.value);
    this.metres = value > 0 && input.reportValidity() ? value : undefined;
  }

  private chooseStyle(event: Event): void {
    this.wallStyle = (event.currentTarget as HTMLSelectElement).value as WallStyle | "auto";
  }

  private chooseReader(event: Event): void {
    this.reader = (event.currentTarget as HTMLSelectElement).value;
  }

  private find(): void {
    const { sheet, metres, ruler, wallStyle } = this;
    if (!sheet || !metres) return;
    const [from, to] = ruler;
    const dx = (to[0] - from[0]) * sheet.width;
    const dy = (to[1] - from[1]) * sheet.height;
    const length = Math.hypot(dx, dy);
    if (length < 5) return;
    const canvas = cutOut(sheet, this.frame, leanOf(dx, dy));
    const metresPerPixel = metres / length;
    if (!isScannable(canvas, metresPerPixel)) {
      this.problem = this.texts.scan_too_large;
      return;
    }
    this.problem = "";
    const picture = pictureOf(canvas);
    const walls = scanPlan(picture, metresPerPixel, wallStyle === "auto" ? undefined : wallStyle);
    this.found = { walls, chimneys: scanChimneys(picture, metresPerPixel), canvas, metresPerPixel };
  }

  private back(): void {
    this.isSure = false;
    this.found = undefined;
    this.problem = "";
  }

  private async apply(): Promise<void> {
    const { found, gateway } = this;
    if (!found) return;
    const { canvas, metresPerPixel, walls, chimneys } = found;
    this.busy = "read";
    this.problem = "";
    try {
      const image = await gateway?.uploadPicture?.(await toJpeg(canvas));
      const reading = image && this.reader ? await this.read(image) : undefined;
      if (this.problem || this.isDoubtful(reading, canvas.width * metresPerPixel)) return;
      const detail = drawFromScan(this.house, this.plan.id, {
        walls,
        chimneys: this.hasChimneys ? chimneys : [],
        width: canvas.width * metresPerPixel,
        height: canvas.height * metresPerPixel,
        reading,
        image,
      });
      this.dispatchEvent(new CustomEvent<House>("drawing-apply", { detail }));
    } catch {
      this.problem = this.texts.scan_failed;
    } finally {
      this.busy = "";
    }
  }

  /** A length that was entered wrong is easily seen by what is written on the drawing. Asks once. */
  private isDoubtful(reading: PlanReading | undefined, width: number): boolean {
    const written = reading?.width;
    if (!written || this.isSure || Math.abs(written / width - 1) < 0.15) return false;
    this.isSure = true;
    this.problem = formatText(this.texts.scan_doubt, {
      width: width.toFixed(1),
      written: written.toFixed(1),
    });
    return true;
  }

  private async read(image: string): Promise<PlanReading | undefined> {
    try {
      return await this.gateway?.readPlan?.(image, this.reader);
    } catch {
      this.reader = "";
      this.problem = this.texts.scan_not_read;
      return undefined;
    }
  }

  private close(): void {
    this.dispatchEvent(new CustomEvent("drawing-close"));
  }
}

/** How far a line is from straight, unless it was meant to lean. */
function leanOf(dx: number, dy: number): number {
  const degrees = (Math.atan2(dy, dx) * 180) / Math.PI;
  const lean = degrees - Math.round(degrees / 90) * 90;
  return Math.abs(lean) > MOST_LEAN ? 0 : lean;
}

const keys = new WeakMap<object, string>();
let count = 0;
function keyOf(canvas: HTMLCanvasElement): string {
  const key = keys.get(canvas) ?? String(++count);
  keys.set(canvas, key);
  return key;
}

function renderFound(
  { walls, chimneys, canvas, metresPerPixel }: Found,
  hasChimneys: boolean,
): TemplateResult {
  const width = canvas.width * metresPerPixel;
  const height = canvas.height * metresPerPixel;
  return html`
    <svg viewBox="0 0 ${width} ${height}">
      ${walls.map((wall) => {
        const { x0, y0, x1, y1, openings } = wall;
        const length = Math.hypot(x1 - x0, y1 - y0) || 1;
        const at = (along: number): Place => [
          x0 + ((x1 - x0) * along) / length,
          y0 + ((y1 - y0) * along) / length,
        ];
        const thick = drawnWidth(wall);
        return svg`
          <line class="wall" x1=${x0} y1=${y0} x2=${x1} y2=${y1} stroke-width=${thick * 0.6} stroke-linecap="round"></line>
          ${openings.map((opening) => {
            const [a, b] = [at(opening.at - opening.width / 2), at(opening.at + opening.width / 2)];
            return svg`<line class=${opening.kind} x1=${a[0]} y1=${a[1]} x2=${b[0]} y2=${b[1]} stroke-width=${thick}></line>`;
          })}
        `;
      })}
      ${(hasChimneys ? chimneys : []).map(
        ({ x, y, width: w, depth }) =>
          svg`<rect class="chimney" x=${x - w / 2} y=${y - depth / 2} width=${w} height=${depth}></rect>`,
      )}
    </svg>
  `;
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-drawing-import": DrawingImport;
  }
}
