import { mdiCctv } from "@mdi/js";
import { css, html, nothing, type TemplateResult } from "lit";
import { customElement } from "lit/decorators.js";
import type { RoomEntity } from "#domain";
import { LazyPopup, RoomElement } from "#session";
import type { CameraTile } from "./camera-tile";
import "#ui";
import "./camera-tile";

@customElement("rp-cameras")
export class Cameras extends RoomElement {
  static override styles = css`
    :host {
      display: block;
    }
    .cameras {
      display: flex;
      flex-wrap: wrap;
      gap: var(--rp-gap);
    }
    rp-camera-tile {
      flex: 1 1 200px;
      min-width: 0;
    }
  `;

  private selected?: RoomEntity;
  private readonly popup = new LazyPopup(this, () => import("./dialog/camera-dialog"));

  /** The tiles watch their own camera. */
  protected override entityIds(): readonly string[] {
    return [];
  }

  protected override render(): TemplateResult {
    const { room, localize } = this.session;
    return html`
      <rp-section .icon=${mdiCctv} .heading=${localize.text("camera.title")}>
        <div class="cameras">
          ${room.cameras.map(
            (camera) =>
              html`<rp-camera-tile
                .session=${this.session}
                .camera=${camera}
                .isPaused=${this.popup.isOpen}
                @camera-selected=${this.open}
              ></rp-camera-tile>`,
          )}
        </div>
      </rp-section>
      ${
        this.popup.isOpen && this.selected
          ? html`<rp-camera-dialog
              .session=${this.session}
              .camera=${this.selected}
              @closed=${this.close}
            ></rp-camera-dialog>`
          : nothing
      }
    `;
  }

  private open(event: Event): void {
    this.selected = (event.currentTarget as CameraTile).camera;
    void this.popup.open();
  }

  private close(): void {
    this.popup.close();
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-cameras": Cameras;
  }
}
