import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import type { RoomEntity } from "#shared/domain";
import { LazyPopup, RoomElement } from "#shared/session";

/** Shows the live picture of a camera, as long as there is one. Fires `closed`. */
@customElement("rp-camera-popup")
export class CameraPopup extends RoomElement {
  @property({ attribute: false }) camera?: RoomEntity | undefined;

  /** What the popup was asked for last. */
  private requested?: string | undefined;
  private readonly popup = new LazyPopup<string>(this, () => import("./dialog/camera-dialog"));

  protected override entityIds(): readonly string[] {
    return [];
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.requested = undefined;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    // The same camera comes as a new object whenever anything else on the page changes.
    const entity = this.camera?.entity;
    if (entity === this.requested) return;
    this.requested = entity;
    if (entity) void this.popup.open(entity);
    else this.popup.close();
  }

  protected override render(): TemplateResult | typeof nothing {
    const { camera } = this;
    if (!camera || camera.entity !== this.popup.subject) return nothing;
    // A new element for another camera, as the video belongs to the one it started with.
    return html`${keyed(
      camera.entity,
      html`<rp-camera-dialog
        .session=${this.session}
        .camera=${camera}
        @closed=${this.close}
      ></rp-camera-dialog>`,
    )}`;
  }

  private close(): void {
    this.dispatchEvent(new CustomEvent("closed"));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-camera-popup": CameraPopup;
  }
}
