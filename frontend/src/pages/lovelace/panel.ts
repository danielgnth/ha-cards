import { css, html, LitElement, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { HomeAssistantGateway } from "#shared/gateway";
import { tokens } from "#shared/ui";
import { gatewayFor, type Hass } from "./hass";
import "#pages/room";

interface PanelInfo {
  readonly title: string | null;
  readonly config: { readonly slug: string };
}

/** The dashboard behind a room's sidebar entry. */
@customElement("room-panels-panel")
export class RoomPanel extends LitElement {
  static override styles = [
    tokens,
    css`
      :host {
        display: block;
        min-height: 100%;
        background: var(--rp-background);
      }
      header {
        display: flex;
        align-items: center;
        height: var(--header-height, 56px);
        padding: 0 12px;
        color: var(--rp-text);
        font-size: 20px;
      }
      rp-room {
        max-width: 1200px;
        margin: 0 auto;
        padding: 0 8px 8px;
      }
    `,
  ];

  @property({ attribute: false }) panel?: PanelInfo;
  @property({ type: Boolean }) narrow = false;
  @state() private gateway?: HomeAssistantGateway;
  private currentHass?: Hass;

  set hass(hass: Hass) {
    this.currentHass = hass;
    this.gateway = gatewayFor(hass);
  }

  protected override render(): TemplateResult {
    return html`
      <header>
        <ha-menu-button .hass=${this.currentHass} .narrow=${this.narrow}></ha-menu-button>
        ${this.panel?.title}
      </header>
      <rp-room .gateway=${this.gateway} .slug=${this.panel?.config.slug}></rp-room>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "room-panels-panel": RoomPanel;
  }
}
