import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { Room } from "#domain";
import type { HomeAssistantGateway } from "#gateway";
import { createLocalizer, type MessageKey } from "#i18n";
import type { RoomSession } from "#session";
import "#features";
import { RoomController } from "./room-controller";

/** The controls of one room. Fires `room-loaded` with the room whenever its setup arrives. */
@customElement("rp-room-content")
export class RoomContent extends LitElement {
  static override styles = css`
      :host {
        display: block;
      }
      .sections {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr));
        align-items: start;
        gap: 20px 16px;
      animation: appear 180ms ease-in-out;
      }
      .message {
        margin: 0;
        padding: 48px 16px;
        color: var(--rp-text-muted);
      text-align: center;
      /* Usually the room arrives before anyone could read this. */
      animation: appear 1ms 400ms both;
    }
    @keyframes appear {
      from {
        opacity: 0;
      }
    }
      .notice {
        position: fixed;
        z-index: 1;
        right: 16px;
        bottom: 16px;
        left: 16px;
        max-width: 420px;
        margin: 0 auto;
        padding: 12px 16px;
        border-radius: 10px;
        background: #7a2e25;
        color: #ffffff;
        font-size: 14px;
        text-align: center;
      }
    `;

  @property({ attribute: false }) gateway?: HomeAssistantGateway;
  @property({ attribute: false }) slug?: string;

  private readonly controller = new RoomController(this, (room) => this.announce(room));

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    if (this.gateway && this.slug) this.controller.open(this.gateway, this.slug);
  }

  protected override render(): TemplateResult {
    const { status } = this.controller;
    const localize =
      status.kind === "ready" ? status.session.localize : createLocalizer(navigator.language);
    return html`
      ${
        status.kind === "ready"
          ? this.renderRoom(status.session)
          : html`<p class="message">
              ${localize.text(status.kind === "missing" ? "room.missing" : "room.loading")}
            </p>`
      }
      ${this.renderNotice(localize.text)}
    `;
  }

  private renderRoom(session: RoomSession): TemplateResult {
    const { room, localize } = session;
    const hasClimate = room.climate || room.temperature || room.humidity;
    const sections = [
      room.scenes.length > 0 ? html`<rp-scenes .session=${session}></rp-scenes>` : nothing,
      room.lights.length > 0 ? html`<rp-lights .session=${session}></rp-lights>` : nothing,
      room.covers.length > 0 ? html`<rp-covers .session=${session}></rp-covers>` : nothing,
      hasClimate ? html`<rp-climate .session=${session}></rp-climate>` : nothing,
    ];
    if (sections.every((section) => section === nothing)) {
      return html`<p class="message">${localize.text("room.empty")}</p>`;
    }
    return html`<div class="sections">${sections}</div>`;
  }

  private renderNotice(text: (key: MessageKey) => string): TemplateResult | typeof nothing {
    if (!this.controller.connected) {
      return html`<p class="notice" role="status">${text("room.disconnected")}</p>`;
    }
    if (this.controller.actionFailed) {
      return html`<p class="notice" role="alert">${text("action.failed")}</p>`;
    }
    return nothing;
  }

  private announce(room: Room): void {
    this.dispatchEvent(
      new CustomEvent<Room>("room-loaded", { bubbles: true, composed: true, detail: room }),
    );
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-room-content": RoomContent;
  }
  interface HTMLElementEventMap {
    "room-loaded": CustomEvent<Room>;
  }
}
