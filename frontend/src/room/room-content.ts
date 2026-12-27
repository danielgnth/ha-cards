import { css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, query } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import type { Room, RoomSection } from "#domain";
import { loadPlan } from "#features";
import type { HomeAssistantGateway } from "#gateway";
import { localizerFor, type MessageKey } from "#i18n";
import { LiveElement, type RoomSession } from "#session";
import { RoomController } from "./room-controller";

/** Short, because it starts only once the room is there. */
const SLIDE_MS = 200;
const SLIDE_PX = 32;

/** The controls of one room. Fires `room-loaded` with the room whenever its setup arrives. */
@customElement("rp-room-content")
export class RoomContent extends LiveElement {
  static override styles = css`
    :host {
      display: block;
    }
    /* Keeps the page as wide as it is while a room slides in. Not at the cost of outlines. */
    .stage {
      margin: -4px;
      padding: 4px;
      overflow: hidden;
    }
    /* Browsers before 2022 only know the attribute by name. */
    .stage[inert] {
      pointer-events: none;
    }
    .columns {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr));
      align-items: start;
      gap: var(--rp-section-space, 12px) 16px;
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
  /** Of the display, which can differ from the one of a room behind a tab. */
  @property({ attribute: false }) language?: string;
  /** Of its tab. A room comes from the side on which its tab is. */
  @property({ attribute: false }) place = -1;

  @query(".columns") private readonly columns?: HTMLElement;
  /** What was drawn last, and at which place. */
  private shown?: { readonly entities: RoomSession["entities"]; readonly place: number };

  private readonly controller = new RoomController(this, (room) => this.announce(room));

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    if (this.gateway && this.slug) {
      this.controller.open(this.gateway, this.slug, this.language);
    } else {
      this.controller.close();
    }
  }

  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    const { status } = this.controller;
    if (status.kind !== "ready" || status.session.entities === this.shown?.entities) return;
    const way = this.shown ? Math.sign(this.place - this.shown.place) : 0;
    this.shown = { entities: status.session.entities, place: this.place };
    this.slideIn(way);
  }

  /** The graphics chip does this alone, after everything has been drawn once. */
  private slideIn(way: number): void {
    const isCalm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const offset = isCalm ? 0 : way * SLIDE_PX;
    this.columns?.animate(
      { opacity: [0, 1], transform: [`translateX(${offset}px)`, "none"] },
      { duration: SLIDE_MS, easing: "cubic-bezier(0.2, 0, 0, 1)" },
    );
  }

  protected override render(): TemplateResult {
    const { status } = this.controller;
    const localize =
      status.kind === "ready" ? status.session.localize : localizerFor(navigator.language);
    return html`
      ${
        status.kind === "ready"
          ? html`<div class="stage" ?inert=${this.controller.isLeaving}>
              ${this.renderRoom(status.session)}
            </div>`
          : html`<p class="message">
              ${localize.text(status.kind === "missing" ? "room.missing" : "room.loading")}
            </p>`
      }
      ${this.renderNotice(localize.text)}
    `;
  }

  private renderRoom(session: RoomSession): TemplateResult {
    const { room, localize } = session;
    const columns = (["left", "right"] as const)
      .map((side) => ({
        side,
        sections: room.sections.filter((section) => section.column === side),
      }))
      .filter((column) => column.sections.length > 0);
    if (columns.length === 0) {
      return html`<p class="message">${localize.text("room.empty")}</p>`;
    }
    return html`
      <div class="columns">
        ${repeat(
          columns,
          (column) => column.side,
          ({ sections }) => html`
            <div class="column">
              ${repeat(
                sections,
                (section) => section.id,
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

function renderSection(section: RoomSection, session: RoomSession): TemplateResult {
  switch (section.kind) {
    case "plan":
      void loadPlan();
      return html`<rp-area-plan .session=${session} .section=${section}></rp-area-plan>`;
    case "lights":
      return html`<rp-lights .session=${session} .lighting=${section}></rp-lights>`;
    case "climate":
      return html`<rp-climate .session=${session} .heating=${section}></rp-climate>`;
    case "covers":
      return html`<rp-covers .session=${session} .section=${section}></rp-covers>`;
    case "scenes":
      return html`<rp-scenes .session=${session} .section=${section}></rp-scenes>`;
    case "actions":
      return html`<rp-actions .session=${session} .section=${section}></rp-actions>`;
    case "status":
      return html`<rp-status .session=${session} .section=${section}></rp-status>`;
    case "cameras":
      return html`<rp-cameras .session=${session} .section=${section}></rp-cameras>`;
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
