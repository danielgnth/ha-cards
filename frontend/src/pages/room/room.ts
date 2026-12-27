import { css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { Room } from "#shared/domain";
import type { HomeAssistantGateway, Unsubscribe } from "#shared/gateway";
import { localizerFor } from "#shared/i18n";
import { LiveElement } from "#shared/session";
import { tokens } from "#shared/ui";
import "./features";
import "./notification-center";
import "./room-content";

/**
 * A room and the rooms reachable from it through tabs. Only the open one is
 * subscribed. Fires `room-loaded` with the open room whenever its setup arrives.
 */
@customElement("rp-room")
export class RoomView extends LiveElement {
  static override styles = [
    tokens,
    css`
      :host {
        display: block;
        box-sizing: border-box;
        color: var(--rp-text);
        font-family: var(--ha-font-family-body, Roboto, system-ui, sans-serif);
        line-height: 1.35;
        user-select: none;
        -webkit-user-select: none;
      }
      .page {
        padding-top: var(--rp-top-space, 4px);
      }
      .top {
        display: flex;
        align-items: center;
        gap: 12px;
        margin-bottom: 4px;
      }
      rp-tabs {
        flex: 1;
        min-width: 0;
      }
      rp-clock {
        margin: 0 4px 0 auto;
      }
    `,
  ];

  @property({ attribute: false }) gateway?: HomeAssistantGateway;
  @property({ attribute: false }) slug?: string;

  /** The room this display belongs to. It decides about the tabs, also on other pages. */
  @state() private home?: Room;
  @state() private page?: string;
  /** Slug of the room whose page can be seen, which may be one behind a tab. */
  private shown?: string | undefined;

  /** What the home comes from. Also kept while this is not on the page. */
  private source: {
    readonly gateway?: HomeAssistantGateway | undefined;
    readonly slug?: string | undefined;
  } = {};
  /** Goes on while another tab is open, as the home decides about more than its own page. */
  private stopFollowing?: Unsubscribe | undefined;

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stop();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    const { gateway, slug, source } = this;
    if (gateway !== source.gateway || slug !== source.slug) {
      this.stop();
      this.leave();
      // The page behind a tab may be the new home already.
      if (gateway !== source.gateway || !slug) this.shown = undefined;
      this.source = { gateway, slug };
    }
    if (gateway && slug && !this.stopFollowing) {
      this.stopFollowing = gateway.watchRoom(slug, (room) => this.follow(room));
    }
  }

  protected override render(): TemplateResult {
    const { home } = this;
    return html`
      <div part="page" class="page" style=${home ? measures(home) : nothing}>
        ${home ? this.renderTop(home) : nothing}
        <rp-room-content
          .gateway=${this.gateway}
          .slug=${this.page ?? this.slug}
          .language=${this.page && home?.language}
          .place=${home ? home.links.findIndex(({ slug }) => slug === this.page) : -1}
          @room-loaded=${this.remember}
        ></rp-room-content>
        ${
          home
            ? html`<rp-notification-center
                .gateway=${this.gateway}
                .room=${home}
              ></rp-notification-center>`
            : nothing
        }
      </div>
    `;
  }

  private renderTop(home: Room): TemplateResult | typeof nothing {
    const hasTabs = home.links.length > 0;
    if (!hasTabs && !home.clock) return nothing;
    return html`
      <div class="top">
        ${
          hasTabs
            ? html`<rp-tabs
                .home=${home.name}
                .links=${home.links}
                .hasNames=${home.tab_names}
                .current=${this.page}
                .localize=${localizerFor(home.language)}
                @page-selected=${this.open}
              ></rp-tabs>`
            : nothing
        }
        ${home.clock ? html`<rp-clock .timeZone=${home.time_zone}></rp-clock>` : nothing}
      </div>
    `;
  }

  private open(event: CustomEvent<string | null>): void {
    this.page = event.detail ?? undefined;
  }

  /** The tabs wait until their page can be seen, or it would jump. */
  private remember({ detail }: CustomEvent<Room>): void {
    this.shown = detail.slug;
    if (detail.slug === this.slug) this.adopt(detail);
  }

  private follow(room: Room | null): void {
    if (!room) {
      this.leave();
      this.shown = undefined;
    } else if (this.home || this.shown === room.slug) {
      this.adopt(room);
    }
  }

  private adopt(room: Room): void {
    this.home = room;
    // The tab of the open page may be gone.
    if (!room.links.some(({ slug }) => slug === this.page)) this.page = undefined;
  }

  private stop(): void {
    this.stopFollowing?.();
    this.stopFollowing = undefined;
  }

  /** Without a home there are no tabs, and nothing it was told. It may come back. */
  private leave(): void {
    this.home = undefined;
    this.page = undefined;
  }
}

/**
 * Popups are inside of the page, so they inherit this too. After an update, and until
 * the restart, Home Assistant may not know a setting yet. The defaults then apply.
 */
const measures = (room: Room): string =>
  Object.entries({
    "--rp-top-space": room.top_spacing,
    "--rp-section-space": room.section_spacing,
    "--rp-popup-space": room.popup_spacing,
    "--rp-button-height": room.button_size,
    "--rp-tab-height": room.tab_size,
  })
    .filter(([, pixels]) => Number.isFinite(pixels))
    .map(([name, pixels]) => `${name}:${pixels}px`)
    .join(";");

declare global {
  interface HTMLElementTagNameMap {
    "rp-room": RoomView;
  }
}
