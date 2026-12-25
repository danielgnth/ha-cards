import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import type { RoomEntity } from "#domain";
import { LazyPopup, RoomElement } from "#session";

/** Shows the live picture of a camera, as long as there is one. Fires `closed`. */
@customElement("rp-camera-popup")
export class CameraPopup extends RoomElement {
  @property({ attribute: false }) camera?: RoomEntity | undefined;

  private readonly popup = new LazyPopup<RoomEntity>(this, () => import("./dialog/camera-dialog"));

  protected override entityIds(): readonly string[] {
    return [];
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    if (!changed.has("camera")) return;
    if (this.camera) void this.popup.open(this.camera);
    else this.popup.close();
  }

  protected override render(): TemplateResult | typeof nothing {
    const camera = this.popup.subject;
    if (!camera) return nothing;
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
