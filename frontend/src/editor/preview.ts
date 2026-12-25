import { css, html, LitElement, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import type { Room } from "#domain";
import type { HomeAssistantGateway } from "#gateway";
import { createPreviewGateway, PREVIEW_SLUG, type PreviewGateway } from "./preview-gateway";
import type { EditorTexts } from "./texts";

interface Display {
  readonly name: string;
  /** In CSS pixels, which can be fewer than the display has. */
  readonly width: number;
  readonly height: number;
  readonly portrait?: boolean;
}

const DISPLAYS: readonly Display[] = [
  { name: "Shelly Wall Display (480 × 480)", width: 480, height: 480 },
  { name: "Shelly Wall Display X2 (960 × 480)", width: 960, height: 480 },
  { name: "Shelly Wall Display X2 (480 × 960)", width: 480, height: 960, portrait: true },
  { name: "Shelly Wall Display XL (1280 × 800)", width: 1280, height: 800 },
];

/**
 * Shows a room exactly as on a display: the real page in a frame of that size, so
 * that breakpoints, scaling and popups behave the same.
 */
@customElement("rp-editor-preview")
export class EditorPreview extends LitElement {
  static override styles = css`
    :host {
      display: block;
    }
    label {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      margin-bottom: 12px;
    }
    select {
      flex: 1;
      min-width: 0;
      height: 40px;
      padding: 0 8px;
      border: 1px solid var(--divider-color);
      border-radius: 8px;
      background: var(--card-background-color);
      color: inherit;
      font: inherit;
    }
    .frame {
      position: relative;
      overflow: hidden;
      border-radius: 12px;
      background: #111111;
    }
    iframe {
      display: block;
      border: 0;
      transform-origin: 0 0;
    }
  `;

  @property({ attribute: false }) texts!: EditorTexts;
  @property({ attribute: false }) gateway!: HomeAssistantGateway;
  /** Changes together with `subject`. */
  @property({ attribute: false }) room?: Room;
  /** What is being edited. Another one starts over, without the tab that was open. */
  @property({ attribute: false }) subject = "";

  @state() private display = DISPLAYS[0] as Display;
  @state() private available = 0;
  @query("iframe") private readonly frame!: HTMLIFrameElement;
  @query(".frame") private readonly frameBox!: HTMLElement;

  private previewGateway?: PreviewGateway;
  private readonly resizeObserver = new ResizeObserver(([entry]) => {
    if (entry) this.available = entry.contentRect.width;
  });

  /** Home Assistant puts the editor back after it was in the background. */
  override connectedCallback(): void {
    super.connectedCallback();
    if (this.frameBox) this.resizeObserver.observe(this.frameBox);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.resizeObserver.disconnect();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("gateway") || changed.has("subject")) {
      this.previewGateway = createPreviewGateway(this.gateway);
    }
    if (this.room) this.previewGateway?.show(this.room);
  }

  protected override updated(): void {
    this.connect();
  }

  protected override firstUpdated(): void {
    this.resizeObserver.observe(this.frameBox);
  }

  protected override render(): TemplateResult {
    const { texts, display } = this;
    // Small displays are shown in their real size, large ones are scaled down.
    const scale = Math.min(1, (this.available || display.width) / display.width);
    const size = `width:${display.width}px;height:${display.height}px`;
    return html`
      <label>
        ${texts.display}
        <select @change=${this.selectDisplay}>
          ${DISPLAYS.map(
            ({ name, portrait }, index) => html`
              <option value=${index} ?selected=${DISPLAYS[index] === display}>
                ${name}${portrait ? `, ${texts.portrait}` : ""}
              </option>
            `,
          )}
        </select>
      </label>
      <div class="frame" style="height:${display.height * scale}px">
        <iframe
          src="/room_panels/preview"
          title=${texts.preview}
          style="${size};transform:scale(${scale})"
          @load=${this.connect}
        ></iframe>
      </div>
    `;
  }

  /** The page in the frame has no connection of its own, and may not be loaded yet. */
  private connect(): void {
    const view = this.frame?.contentDocument?.querySelector("rp-room");
    if (!view || !this.previewGateway) return;
    view.gateway = this.previewGateway;
    view.slug = PREVIEW_SLUG;
  }

  private selectDisplay(event: Event): void {
    this.display = DISPLAYS[Number((event.currentTarget as HTMLSelectElement).value)] as Display;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-preview": EditorPreview;
  }
}
