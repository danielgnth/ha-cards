import { css, html, LitElement, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { Hass } from "./hass";
import type { RoomDraft, SharedConfig } from "./protocol.generated";
import { type Defaults, GROUPS, type Group } from "./shared-config";
import type { EditorTexts } from "./texts";
import "./shared-fields";

/** The settings for all rooms. Fires `defaults-changed` with all of them. */
@customElement("rp-editor-global")
export class EditorGlobal extends LitElement {
  static override styles = css`
    :host {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    ha-card {
      padding: 16px;
    }
    h2 {
      margin: 0;
      font-size: 18px;
      font-weight: 500;
    }
    p {
      margin: 8px 0 0;
      color: var(--secondary-text-color);
    }
  `;

  @property({ attribute: false }) hass!: Hass;
  @property({ attribute: false }) texts!: EditorTexts;
  @property({ attribute: false }) defaults!: Defaults;
  @property({ attribute: false }) rooms: readonly RoomDraft[] = [];

  protected override render(): TemplateResult {
    const { texts } = this;
    return html`
      <ha-card>
        <h2>${texts.global_title}</h2>
        <p>${texts.global_help}</p>
      </ha-card>
      ${(Object.keys(GROUPS) as Group[]).map(
        (group) => html`
          <ha-card>
            <rp-editor-shared
              data-group=${group}
              .hass=${this.hass}
              .texts=${texts}
              .group=${group}
              .config=${this.defaults}
              .others=${this.rooms}
              @shared-changed=${this.change}
            ></rp-editor-shared>
          </ha-card>
        `,
      )}
    `;
  }

  private change(event: CustomEvent<SharedConfig>): void {
    const detail = { ...this.defaults, ...event.detail };
    this.dispatchEvent(new CustomEvent("defaults-changed", { detail }));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-global": EditorGlobal;
  }
}
