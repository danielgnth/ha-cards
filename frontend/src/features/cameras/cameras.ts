import { mdiCctv } from "@mdi/js";
import { css, html, type TemplateResult } from "lit";
import { customElement, state } from "lit/decorators.js";
import type { RoomEntity } from "#domain";
import { RoomElement } from "#session";
import type { CameraTile } from "./camera-tile";
import "#ui";
import "./camera-popup";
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

  @state() private selected?: RoomEntity | undefined;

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
                .isPaused=${this.selected !== undefined}
                @camera-selected=${this.open}
              ></rp-camera-tile>`,
          )}
        </div>
      </rp-section>
      <rp-camera-popup
        .session=${this.session}
        .camera=${this.selected}
        @closed=${this.close}
      ></rp-camera-popup>
    `;
  }

  private open(event: Event): void {
    this.selected = (event.currentTarget as CameraTile).camera;
  }

  private close(): void {
    this.selected = undefined;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-cameras": Cameras;
  }
}
