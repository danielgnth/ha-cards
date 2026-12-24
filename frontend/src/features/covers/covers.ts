import { mdiWindowShutter, mdiWindowShutterOpen } from "@mdi/js";
import { css, html, nothing, type TemplateResult } from "lit";
import { customElement } from "lit/decorators.js";
import type { CoverCommand, RoomCover } from "#domain";
import { LazyPopup, RoomElement } from "#session";
import { buttonReset } from "#ui";
import type { CoverTile } from "./cover-tile";
import "./cover-tile";

@customElement("rp-covers")
export class Covers extends RoomElement {
  static override styles = [
    buttonReset,
    css`
      :host {
        display: block;
      }
      .covers {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
        gap: var(--rp-gap);
      }
      .chip {
        position: relative;
        display: flex;
        align-items: center;
        gap: 6px;
        min-height: 36px;
        padding: 0 12px;
        overflow: hidden;
        border-radius: 18px;
        --rp-ripple-color: var(--rp-accent);
        background: var(--rp-accent-surface);
        color: var(--rp-accent);
        font-size: 13px;
        font-weight: 500;
        --rp-icon-size: 16px;
      }
    `,
  ];

  private selected?: RoomCover;
  private readonly popup = new LazyPopup(this, () => import("./dialog/cover-dialog"));

  /** The tiles watch their own cover, this element only lays them out. */
  protected override entityIds(): readonly string[] {
    return [];
  }

  protected override render(): TemplateResult {
    const { room, localize } = this.session;
    return html`
      <rp-section .icon=${mdiWindowShutterOpen} .heading=${localize.text("cover.title")}>
        ${this.renderAll("close", mdiWindowShutter, localize.text("cover.close_all"))}
        ${this.renderAll("open", mdiWindowShutterOpen, localize.text("cover.open_all"))}
        <div class="covers">
          ${room.covers.map(
            (cover) =>
              html`<rp-cover-tile
                .session=${this.session}
                .cover=${cover}
                @cover-selected=${this.open}
              ></rp-cover-tile>`,
          )}
        </div>
      </rp-section>
      ${
        this.popup.isOpen && this.selected
          ? html`<rp-cover-dialog
              .session=${this.session}
              .cover=${this.selected}
              @closed=${this.close}
            ></rp-cover-dialog>`
          : nothing
      }
    `;
  }

  private open(event: Event): void {
    this.selected = (event.currentTarget as CoverTile).cover;
    void this.popup.open();
  }

  private close(): void {
    this.popup.close();
  }

  private renderAll(command: CoverCommand, icon: string, label: string): TemplateResult {
    return html`
      <button class="chip" slot="actions" data-command=${command} @click=${this.commandAll}>
        <rp-icon .path=${icon}></rp-icon>${label}<rp-ripple></rp-ripple>
      </button>
    `;
  }

  private commandAll(event: Event): void {
    const { room, actions } = this.session;
    const command = (event.currentTarget as HTMLElement).dataset["command"] as CoverCommand;
    void actions.commandCovers(room.cover_targets, command);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-covers": Covers;
  }
}
