import { mdiGestureTapButton } from "@mdi/js";
import { css, html, type TemplateResult } from "lit";
import { customElement } from "lit/decorators.js";
import { RoomElement } from "#session";
import { evenRows } from "#ui";
import "./action-tile";

/** Buttons that run or switch something, in the room or the whole house. */
@customElement("rp-actions")
export class Actions extends RoomElement {
  static override styles = css`
    :host {
      display: block;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--rp-gap);
    }
    rp-action-tile {
      flex: 1 1 max(96px, var(--share));
      min-width: 0;
    }
  `;

  /** The tiles watch their own entity. */
  protected override entityIds(): readonly string[] {
    return [];
  }

  protected override render(): TemplateResult {
    const { room, localize } = this.session;
    return html`
      <rp-section .icon=${mdiGestureTapButton} .heading=${localize.text("actions.title")}>
        <div class="actions" style=${evenRows(room.actions.length + room.house_actions.length)}>
          ${room.actions.map(
            (action) =>
              html`<rp-action-tile .session=${this.session} .action=${action}></rp-action-tile>`,
          )}
          ${room.house_actions.map(
            (action) =>
              html`<rp-action-tile
                .session=${this.session}
                .houseAction=${action}
              ></rp-action-tile>`,
          )}
        </div>
      </rp-section>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-actions": Actions;
  }
}
