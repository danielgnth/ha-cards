import { mdiGestureTapButton } from "@mdi/js";
import { css, html, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import type { RoomSection } from "#shared/domain";
import { RoomElement } from "#shared/session";
import { evenRows } from "#shared/ui";
import "./action-tile";

/** Buttons that run or switch something, in the room or the whole house. */
@customElement("rp-actions")
export class Actions extends RoomElement {
  @property({ attribute: false }) section!: Extract<RoomSection, { kind: "actions" }>;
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
    const { localize } = this.session;
    // A tile shows that its action is done, so it must not become that of another one.
    return html`
      <rp-section .icon=${mdiGestureTapButton} .heading=${this.section.name ?? localize.text("actions.title")}>
        <div class="actions" style=${evenRows(this.section.actions.length + this.section.house_actions.length)}>
          ${repeat(
            this.section.actions,
            ({ entity }) => entity,
            (action) =>
              html`<rp-action-tile .session=${this.session} .action=${action}></rp-action-tile>`,
          )}
          ${repeat(
            this.section.house_actions,
            ({ key }) => key,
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
