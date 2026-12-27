import { mdiCctvOff } from "@mdi/js";
import { css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { displayName, type RoomEntity } from "#shared/domain";
import { RoomElement } from "#shared/session";
import { buttonReset, cardSurface } from "#shared/ui";
import { cameraUrl } from "./url";

/** Decoding pictures is hard work for a wall display, so not more often than useful. */
const REFRESH_MS = 10_000;

/** A picture of a camera, renewed now and then. Fires `camera-selected` for the video. */
@customElement("rp-camera-tile")
export class CameraTile extends RoomElement {
  static override styles = [
    buttonReset,
    cardSurface,
    css`
      :host {
        display: block;
        contain: content;
      }
      .card {
        position: relative;
        display: block;
        width: 100%;
        overflow: hidden;
      }
      /* Keeps its height while nothing is loaded yet. */
      .card::before {
        content: "";
        display: block;
        padding-top: 56.25%;
      }
      img,
      .missing {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
      }
      img {
        object-fit: cover;
      }
      .missing {
        display: flex;
        align-items: center;
        justify-content: center;
        color: var(--rp-text-muted);
        --rp-icon-size: 32px;
      }
      .name rp-icon {
        --rp-icon-size: 1em;
        margin-right: 4px;
        vertical-align: middle;
      }
      .name {
        position: absolute;
        right: 0;
        bottom: 0;
        left: 0;
        box-sizing: border-box;
        padding: 16px 12px 8px;
        overflow: hidden;
        background: linear-gradient(transparent, rgba(0, 0, 0, 0.65));
        color: #ffffff;
        font-size: 14px;
        font-weight: 500;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
    `,
  ];

  @property({ attribute: false }) camera!: RoomEntity;
  /** While the video covers the page. */
  @property({ attribute: false }) isPaused = false;

  @state() private url?: string;
  @state() private hasFailed = false;
  private timer = 0;
  /** The camera that `url` belongs to. */
  private shown?: string;
  private loaded?: string | undefined;

  override connectedCallback(): void {
    super.connectedCallback();
    this.timer = window.setInterval(() => this.refresh(), REFRESH_MS);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearInterval(this.timer);
    this.url = undefined;
  }

  protected override entityIds(): readonly string[] {
    return [this.camera.entity];
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    // The same camera comes as a new object whenever anything else on the page changes.
    if (this.shown === this.camera.entity && this.url) return;
    this.shown = this.camera.entity;
    this.loaded = undefined;
    this.hasFailed = false;
    this.url = this.nextUrl();
  }

  protected override render(): TemplateResult {
    const { url } = this;
    const name = displayName(this.camera, this.entity(this.camera.entity));
    return html`
      <button class="card" aria-label=${name} aria-haspopup="dialog" @click=${this.select}>
        ${url ? html`<img alt="" src=${url} @load=${this.succeed} @error=${this.fail} />` : nothing}
        ${
          !url || this.hasFailed
            ? html`<span class="missing"><rp-icon .path=${mdiCctvOff}></rp-icon></span>`
            : nothing
        }
        <span class="name" style=${this.camera.accent ? `color:${this.camera.accent}` : nothing}>${this.camera.icon ? html`<rp-icon .path=${this.camera.icon}></rp-icon>` : nothing}${name}</span>
        <rp-ripple></rp-ripple>
      </button>
    `;
  }

  /** Home Assistant scales the picture, so a display does not have to. */
  private nextUrl(): string | undefined {
    const { entity } = this.camera;
    const width = Math.round((this.offsetWidth || 480) * window.devicePixelRatio);
    return cameraUrl("camera_proxy", entity, this.entity(entity), {
      width,
      height: Math.round((width * 9) / 16),
      time: Date.now(),
    });
  }

  private refresh(): void {
    if (document.hidden || this.isPaused) return;
    // The one before is still on its way.
    if (this.url && this.loaded !== this.url && !this.hasFailed) return;
    this.url = this.nextUrl();
  }

  private succeed(): void {
    this.loaded = this.url;
    this.hasFailed = false;
  }

  private fail(): void {
    this.hasFailed = true;
  }

  private select(): void {
    this.dispatchEvent(new CustomEvent("camera-selected"));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-camera-tile": CameraTile;
  }
}
