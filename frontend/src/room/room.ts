import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { Room } from "#domain";
import type { HomeAssistantGateway } from "#gateway";
import { createLocalizer } from "#i18n";
import { tokens } from "#ui";
import "#features";
import "./room-content";

/**
 * A room and the rooms reachable from it through tabs. Only the open one is
 * subscribed. Fires `room-loaded` with the open room whenever its setup arrives.
 */
@customElement("rp-room")
export class RoomView extends LitElement {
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
      .top {
        display: flex;
        align-items: center;
        gap: 16px;
        min-height: 44px;
        margin: 4px 0 16px;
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

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    if (changed.has("slug") || changed.has("gateway")) {
      this.home = undefined;
      this.page = undefined;
    }
  }

  protected override render(): TemplateResult {
    const { home } = this;
    return html`
      ${home ? this.renderTop(home) : nothing}
      <rp-room-content
        .gateway=${this.gateway}
        .slug=${this.page ?? this.slug}
        @room-loaded=${this.remember}
      ></rp-room-content>
    `;
  }

  private renderTop(home: Room): TemplateResult | typeof nothing {
    const hasTabs = home.links.length > 0 || this.page !== undefined;
    if (!hasTabs && !home.clock) return nothing;
    return html`
      <div class="top">
        ${
          hasTabs
            ? html`<rp-tabs
                .links=${home.links}
                .current=${this.page}
                .localize=${createLocalizer(home.language)}
                @page-selected=${this.open}
              ></rp-tabs>`
            : nothing
        }
        ${home.clock ? html`<rp-clock .timeZone=${home.time_zone}></rp-clock>` : nothing}
      </div>
    `;
  }

  private open(event: CustomEvent<string | undefined>): void {
    this.page = event.detail ?? undefined;
  }

  private remember({ detail }: CustomEvent<Room>): void {
    if (detail.slug === this.slug) this.home = detail;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-room": RoomView;
  }
}
