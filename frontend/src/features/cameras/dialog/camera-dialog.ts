import { css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { displayName, type RoomEntity } from "#domain";
import { RoomElement } from "#session";
import "#popup";
import { cameraOpened } from "../open-cameras";
import { cameraUrl } from "../url";
import { startLiveStream } from "./live-stream";

/**
 * The live picture of a camera. Video if the camera and the display can do that, and
 * otherwise the pictures that Home Assistant sends one after the other. Fires
 * `closed`, for the owner to remove it.
 */
@customElement("rp-camera-dialog")
export class CameraDialog extends RoomElement {
  static override styles = css`
    .stage {
      position: relative;
      overflow: hidden;
      border-radius: 12px;
      background: #000000;
    }
    .stage::before {
      content: "";
      display: block;
      padding-top: 56.25%;
    }
    img,
    video {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
    /* As large as possible without scrolling. */
    @media (max-height: 500px) {
      .stage::before {
        padding-top: min(56.25%, calc(100vh - var(--rp-popup-space, 24px) - 84px));
      }
    }
  `;

  @property({ attribute: false }) camera!: RoomEntity;

  @state() private mode: "video" | "pictures" = "video";
  @query("video") private readonly video?: HTMLVideoElement;
  private stop?: (() => void) | undefined;
  private forget?: (() => void) | undefined;
  /** With the token from the beginning, as a new one would start over. */
  private pictures?: string;

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stop?.();
    this.stop = undefined;
    this.forget?.();
    this.forget = undefined;
    // Removing the element is not enough for browsers to stop loading.
    this.renderRoot.querySelector("img")?.removeAttribute("src");
  }

  protected override entityIds(): readonly string[] {
    return [this.camera.entity];
  }

  protected override firstUpdated(changed: PropertyValues<this>): void {
    super.firstUpdated(changed);
    // Removed before it was drawn, so nobody would end it.
    if (!this.isConnected) return;
    this.forget = cameraOpened(this.camera.entity);
    if (!this.video) return;
    this.stop = startLiveStream(this.session.house, this.camera.entity, this.video, () => {
      this.mode = "pictures";
    });
  }

  protected override render(): TemplateResult {
    const { localize } = this.session;
    const entity = this.entity(this.camera.entity);
    this.pictures ??= cameraUrl("camera_proxy_stream", this.camera.entity, entity);
    // Something to look at until the video starts.
    const url =
      this.mode === "video" ? cameraUrl("camera_proxy", this.camera.entity, entity) : this.pictures;
    return html`
      <rp-popup
        .compact=${true}
        .wide=${true}
        .heading=${displayName(this.camera, entity)}
        .closeLabel=${localize.text("popup.close")}
        @closed=${this.forwardClosed}
      >
        <div class="stage">
          ${url ? html`<img alt="" src=${url} />` : nothing}
          ${
            this.mode === "video"
              ? html`<video autoplay playsinline .muted=${true}></video>`
              : nothing
          }
        </div>
      </rp-popup>
    `;
  }

  private forwardClosed(): void {
    this.dispatchEvent(new CustomEvent("closed"));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-camera-dialog": CameraDialog;
  }
}
