import { mdiCctv } from "@mdi/js";
import { css, html, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { RoomSection } from "#shared/domain";
import { RoomElement } from "#shared/session";
import type { CameraTile } from "./camera-tile";
import "#shared/ui";
import "./camera-popup";
import "./camera-tile";

@customElement("rp-cameras")
export class Cameras extends RoomElement {
  @property({ attribute: false }) section!: Extract<RoomSection, { kind: "cameras" }>;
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

  /** Entity of the camera whose video is open. */
  @state() private selected?: string | undefined;

  /** Home Assistant takes cards out of a dashboard and puts them back. The popup is gone then. */
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.selected = undefined;
  }

  /** The tiles watch their own camera. */
  protected override entityIds(): readonly string[] {
    return [];
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    const { cameras } = this.section;
    if (!cameras.some(({ entity }) => entity === this.selected)) this.selected = undefined;
  }

  protected override render(): TemplateResult {
    const { localize } = this.session;
    const selected = this.section.cameras.find(({ entity }) => entity === this.selected);
    return html`
      <rp-section .icon=${mdiCctv} .heading=${this.section.name ?? localize.text("camera.title")}>
        <div class="cameras">
          ${this.section.cameras.map(
            (camera) =>
              html`<rp-camera-tile
                .session=${this.session}
                .camera=${camera}
                .isPaused=${selected !== undefined}
                @camera-selected=${this.open}
              ></rp-camera-tile>`,
          )}
        </div>
      </rp-section>
      <rp-camera-popup
        .session=${this.session}
        .camera=${selected}
        @closed=${this.close}
      ></rp-camera-popup>
    `;
  }

  private open(event: Event): void {
    this.selected = (event.currentTarget as CameraTile).camera.entity;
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
