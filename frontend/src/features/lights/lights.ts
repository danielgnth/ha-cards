import { mdiLightbulbGroup } from "@mdi/js";
import { css, html, nothing, type TemplateResult } from "lit";
import { customElement, state } from "lit/decorators.js";
import type { RoomEntity } from "#domain";
import { RoomElement } from "#session";
import type { LightTile } from "./light-tile";
import "#ui";
import "./light-tile";

const PRELOAD_DELAY_MS = 1_000;

/** Kept out of the page's script, because most visits never open it. */
const loadDialog = (): Promise<unknown> => import("./dialog/light-dialog");

@customElement("rp-lights")
export class Lights extends RoomElement {
  static override styles = css`
    :host {
      display: block;
    }
    .lights {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
      gap: var(--rp-gap);
    }
  `;

  @state() private selected?: RoomEntity;
  private preloadTimer = 0;

  override connectedCallback(): void {
    super.connectedCallback();
    // By the time someone taps a light, its popup should open at once.
    this.preloadTimer = window.setTimeout(() => {
      loadDialog().catch(() => undefined);
    }, PRELOAD_DELAY_MS);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearTimeout(this.preloadTimer);
    this.selected = undefined;
  }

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
        this.selected
          ? html`<rp-light-dialog
              .session=${this.session}
              .light=${this.selected}
              @closed=${this.close}
            ></rp-light-dialog>`
          : nothing
      }
    `;
  }

  private async open(event: Event): Promise<void> {
    const { light } = event.currentTarget as LightTile;
    try {
      await loadDialog();
    } catch {
      // The files were replaced by an update. The page reloads itself for that.
      return;
    }
    if (this.isConnected) this.selected = light;
  }

  private close(): void {
    this.selected = undefined;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-lights": Lights;
  }
}
