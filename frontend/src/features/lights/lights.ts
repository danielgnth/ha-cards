import { mdiLightbulbGroup } from "@mdi/js";
import { css, html, nothing, type TemplateResult } from "lit";
import { customElement } from "lit/decorators.js";
import type { RoomEntity } from "#domain";
import { LazyPopup, RoomElement } from "#session";
import type { LightTile } from "./light-tile";
import "#ui";
import "./light-tile";

@customElement("rp-lights")
export class Lights extends RoomElement {
  static override styles = css`
    :host {
      display: block;
    }
    .lights {
      display: flex;
      flex-wrap: wrap;
      gap: var(--rp-gap);
    }
    rp-light-tile {
      flex: 1 1 140px;
      min-width: 0;
    }
  `;

  private selected?: RoomEntity;
  private readonly popup = new LazyPopup(this, () => import("./dialog/light-dialog"));

  /** The tiles watch their own light, this element only lays them out. */
  protected override entityIds(): readonly string[] {
    return [];
  }

  protected override render(): TemplateResult {
    const { room, localize } = this.session;
    return html`
      <rp-section .icon=${mdiLightbulbGroup} .heading=${localize.text("light.title")}>
        <div class="lights">
          ${room.lights.map(
            (light) =>
              html`<rp-light-tile
                .session=${this.session}
                .light=${light}
                @light-selected=${this.open}
              ></rp-light-tile>`,
          )}
        </div>
      </rp-section>
      ${
        this.popup.isOpen && this.selected
          ? html`<rp-light-dialog
              .session=${this.session}
              .light=${this.selected}
              @closed=${this.close}
            ></rp-light-dialog>`
          : nothing
      }
    `;
  }

  private open(event: Event): void {
    this.selected = (event.currentTarget as LightTile).light;
    void this.popup.open();
  }

  private close(): void {
    this.popup.close();
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-lights": Lights;
  }
}
