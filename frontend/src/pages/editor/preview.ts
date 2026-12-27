import { html, LitElement, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import type { Room } from "#shared/domain";
import type { HomeAssistantGateway } from "#shared/gateway";
import { buttonReset } from "#shared/ui";
import type { LayoutKey } from "./layout";
import { createPreviewGateway, PREVIEW_SLUG, type PreviewGateway } from "./preview-gateway";
import { type Band, PreviewLayout } from "./preview-layout";
import { previewStyles } from "./preview-styles";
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
  // Its 1280 × 800 pixels are 1.33 for each one of a page.
  { name: "Fire HD 8 (960 × 600)", width: 960, height: 600 },
  { name: "Fire HD 8 (600 × 960)", width: 600, height: 960, portrait: true },
];

/**
 * Shows a room exactly as on a display: the real page in a frame of that size, so
 * that breakpoints, scaling and popups behave the same.
 */
@customElement("rp-editor-preview")
export class EditorPreview extends LitElement {
  static override styles = [buttonReset, previewStyles];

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
  private layout: PreviewLayout | undefined;
  @state() private selected: LayoutKey = "section_spacing";
  @state() private spacing = false;
  @state() private availablePopup = false;
  @state() private popup = false;
  @state() private bands: Band[] = [];
  /** A lazy popup may finish opening after the user has selected another field. */
  private automatic: "off" | "auto" | "cancelled" = "off";

  select(key: LayoutKey) {
    this.selected = key;
    if (key === "popup_spacing" && !this.popup && this.availablePopup) {
      if (this.automatic === "off") this.layout?.open();
      this.automatic = "auto";
    } else if (key !== "popup_spacing" && this.automatic === "auto") {
      this.automatic = this.popup ? "off" : "cancelled";
      this.layout?.close();
    }
  }
  private togglePopup() {
    this.automatic = "off";
    if (this.popup) this.layout?.close();
    else this.layout?.open();
  }
  private toggleSpacing() {
    this.spacing = !this.spacing;
  }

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
    this.layout?.disconnect();
    this.layout = undefined;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("gateway") || changed.has("subject")) {
      this.previewGateway = createPreviewGateway(this.gateway);
      this.selected = "section_spacing";
      this.automatic = "off";
    }
    if (this.room && (changed.has("room") || changed.has("gateway") || changed.has("subject")))
      this.previewGateway?.show(this.room);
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
      <div class="toolbar">
        <label>
          <select aria-label=${texts.display} @change=${this.selectDisplay}>
            ${DISPLAYS.map(
              ({ name, portrait }, index) => html`
                <option value=${index} ?selected=${DISPLAYS[index] === display}>
                  ${name}${portrait ? `, ${texts.portrait}` : ""}
                </option>
              `,
            )}
          </select>
        </label>
        <button aria-pressed=${this.spacing} @click=${this.toggleSpacing}>
          ${texts.group_spacing}
          <rp-ripple></rp-ripple>
        </button>
        <button
          aria-pressed=${this.popup}
          ?disabled=${!this.availablePopup && !this.popup}
          title=${this.availablePopup ? texts.popup : texts.no_popup}
          @click=${this.togglePopup}
        >
          ${texts.popup}
          <rp-ripple></rp-ripple>
        </button>
      </div>
      <div class="frame" style="height:${display.height * scale}px">
        <iframe
          src="/room_panels/preview"
          title=${texts.preview}
          style="${size};transform:scale(${scale})"
          @load=${this.connect}
        ></iframe>
        ${
          this.spacing
            ? this.bands.map(
                ({ key, x, y, width, height }) => html`
                  <div
                    class="band ${key === this.selected ? "active" : ""}"
                    aria-hidden="true"
                    data-key=${key}
                    style="left:${x * scale}px;top:${y * scale}px;width:${width * scale}px;height:${height * scale}px"
                  >
                    <span
                      style="transform:translateY(${y === 0 ? Math.max(0, 9 - (height * scale) / 2) : 0}px)"
                    >
                      ${this.room?.[key]} px
                    </span>
                  </div>
                `,
              )
            : null
        }
      </div>
    `;
  }

  /** The page in the frame has no connection of its own, and may not be loaded yet. */
  private connect(): void {
    const view = this.frame?.contentDocument?.querySelector("rp-room");
    if (!view || !this.previewGateway) return;
    view.gateway = this.previewGateway;
    view.slug = PREVIEW_SLUG;
    if (this.layout?.view !== view) {
      this.layout?.disconnect();
      this.layout = new PreviewLayout(view, (bands, available, open) => {
        if (this.spacing || this.bands.length) this.bands = bands;
        this.availablePopup = available;
        if (this.popup && !open) this.automatic = "off";
        this.popup = open;
        if (this.automatic === "cancelled" && open) {
          this.automatic = "off";
          this.layout?.close();
        }
      });
    }
    this.layout.showBands(this.spacing);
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
