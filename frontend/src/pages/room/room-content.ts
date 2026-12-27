import { css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, query } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { type Room, type RoomSection, stretches } from "#shared/domain";
import type { HomeAssistantGateway } from "#shared/gateway";
import { localizerFor, type MessageKey } from "#shared/i18n";
import { LiveElement, type RoomSession } from "#shared/session";
import { loadPlan } from "./features";
import { RoomController } from "./room-controller";

/** What two columns and the gap between them need, as the grid below lays them out. */
const TWO_COLUMNS_PX = 2 * 420 + 16;
/** Or a scroll bar that comes and goes with a section would show and hide it forever. */
const SCROLL_BAR_PX = 20;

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
    /* Keep an empty side between full sections. At most two tracks, even on a TV. */
    .split .columns {
      grid-template-columns: repeat(auto-fill, minmax(min(100%, max(420px, 40%)), 1fr));
    }
    .split [data-side="right"] {
      grid-column: -2 / -1;
    }
    .stack,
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

  @query(".stack") private readonly columns?: HTMLElement;
  /** What was drawn last, and at which place. */
  private shown?: { readonly entities: RoomSession["entities"]; readonly place: number };

  private readonly controller = new RoomController(this, (room) => this.announce(room));

  private isWide = true;
  private readonly sizes = new ResizeObserver(() => this.measure());

  override connectedCallback(): void {
    super.connectedCallback();
    this.sizes.observe(this);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.sizes.disconnect();
  }

  /** Whether there is space for two columns. Called whenever the size changes. */
  measure(): void {
    const { clientWidth: width } = this;
    // Something that is hidden has no width at all.
    if (width === 0) return;
    this.isWide = width >= TWO_COLUMNS_PX - (this.isWide ? SCROLL_BAR_PX : 0);
    this.controller.fit(this.isWide);
  }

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

  /** Layout parts expose the vertical stack, each responsive pair and its columns.
   * Direct children of each part are the boxes separated by section spacing. */
  private renderRoom(session: RoomSession): TemplateResult {
    const { room, localize } = session;
    if (!room.sections.length) {
      return html`<p class="message">${localize.text("room.empty")}</p>`;
    }
    const column = (sections: RoomSection[]) =>
      sections.length
        ? html`
      <div class="column" part="column" data-side=${sections[0]?.column}>
        ${repeat(
          sections,
          (s) => s.id,
          (s) => renderSection(s, session),
        )}
      </div>`
        : nothing;
    return html`
      <div class=${room.sections.some((s) => s.column === "full") ? "stack split" : "stack"} part="stack">
        ${stretches(room.sections).map(
          ({ left, right, full }) => html`
          ${
            left.length || right.length
              ? html`
            <div class="columns" part="pair">${column(left)}${column(right)}</div>
          `
              : nothing
          }
          ${column(full)}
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
