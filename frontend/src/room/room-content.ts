import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { completeLayout, type Room, type Section } from "#domain";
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
      .columns {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr));
        align-items: start;
        gap: var(--rp-section-space, 12px) 16px;
      animation: appear 180ms ease-in-out;
      }
      .column {
        display: flex;
        flex-direction: column;
        gap: var(--rp-section-space, 12px);
        min-width: 0;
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
    const { left, right } = completeLayout(room.layout);
    const columns = [left, right]
      .map((sections) => sections.filter((section) => hasContent(room, section)))
      .filter((sections) => sections.length > 0);
    if (columns.length === 0) {
      return html`<p class="message">${localize.text("room.empty")}</p>`;
    }
    return html`
      <div class="columns">
        ${columns.map(
          (sections) => html`
            <div class="column">
              ${repeat(
                sections,
                (section) => section,
                (section) => renderSection(section, session),
              )}
            </div>
          `,
        )}
      </div>
    `;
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

function hasContent(room: Room, section: Section): boolean {
  if (section === "climate") return Boolean(room.climate || room.temperature || room.humidity);
  return room[section].length > 0;
}

function renderSection(section: Section, session: RoomSession): TemplateResult {
  switch (section) {
    case "scenes":
      return html`<rp-scenes .session=${session}></rp-scenes>`;
    case "lights":
      return html`<rp-lights .session=${session}></rp-lights>`;
    case "covers":
      return html`<rp-covers .session=${session}></rp-covers>`;
    case "climate":
      return html`<rp-climate .session=${session}></rp-climate>`;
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
