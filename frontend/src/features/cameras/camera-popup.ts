import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { RoomEntity } from "#domain";
import { LazyPopup, RoomElement } from "#session";

/** Shows the live picture of a camera, as long as there is one. Fires `closed`. */
@customElement("rp-camera-popup")
export class CameraPopup extends RoomElement {
  @property({ attribute: false }) camera?: RoomEntity | undefined;

  private readonly popup = new LazyPopup(this, () => import("./dialog/camera-dialog"));

  protected override entityIds(): readonly string[] {
    return [];
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    if (!changed.has("camera")) return;
    if (this.camera) void this.popup.open();
    else this.popup.close();
  }

  protected override render(): TemplateResult | typeof nothing {
    if (!this.popup.isOpen || !this.camera) return nothing;
    return html`<rp-camera-dialog
      .session=${this.session}
      .camera=${this.camera}
      @closed=${this.close}
    ></rp-camera-dialog>`;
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
