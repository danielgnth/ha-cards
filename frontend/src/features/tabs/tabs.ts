import { mdiHome, mdiSofa } from "@mdi/js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { RoomLink } from "#shared/domain";
import type { Localizer } from "#shared/i18n";
import { buttonReset } from "#shared/ui";

/**
 * The room itself and others that open in its place. Always the same tabs, so that
 * nothing moves. Fires `page-selected` with the slug of a room, or `null` for the
 * room itself.
 */
@customElement("rp-tabs")
export class Tabs extends LitElement {
  static override styles = [
    buttonReset,
    css`
      /* One line, however many there are. */
      nav {
        display: flex;
        gap: 6px;
        overflow-x: auto;
        --height: var(--rp-tab-height, 36px);
        scrollbar-width: none;
      }
      nav::-webkit-scrollbar {
        display: none;
      }
      button {
        position: relative;
        display: flex;
        flex: none;
        overflow: hidden;
        align-items: center;
        justify-content: center;
        gap: 6px;
        box-sizing: border-box;
        min-width: calc(var(--height) * 1.22);
        height: var(--height);
        padding: 0 calc(var(--height) / 3);
        border-radius: calc(var(--height) / 2);
        background: var(--rp-control);
        font-size: calc(5px + var(--height) / 4);
        font-weight: 500;
        white-space: nowrap;
        transition:
          background-color 180ms ease-in-out,
          color 180ms ease-in-out;
        --rp-icon-size: calc(var(--height) / 2);
      }
      button[aria-current="page"] {
        background: var(--rp-accent-surface);
        color: var(--rp-accent);
      }
      button:focus-visible {
        outline-offset: -2px;
      }
    `,
  ];

  /** Name of the room itself. */
  @property({ attribute: false }) home = "";
  @property({ attribute: false }) links: readonly RoomLink[] = [];
  /** Whether to show names, or only icons. */
  @property({ attribute: false }) hasNames = true;
  /** Slug of the open page, if it is not the room itself. */
  @property({ attribute: false }) current?: string;
  @property({ attribute: false }) localize!: Localizer;

  protected override render(): TemplateResult {
    return html`
      <nav aria-label=${this.localize.text("tabs.title")}>
        <button
          class="home"
          aria-label=${this.home}
          aria-current=${this.current === undefined ? "page" : nothing}
          @click=${this.select}
        >
          <rp-icon .path=${mdiHome}></rp-icon><rp-ripple></rp-ripple>
        </button>
        ${this.links.map(
          ({ slug, name, icon }) => html`
            <button
              data-slug=${slug}
              aria-label=${name}
              aria-current=${slug === this.current ? "page" : nothing}
              @click=${this.select}
            >
              <rp-icon .path=${icon ?? mdiSofa}></rp-icon>${this.hasNames ? name : nothing}<rp-ripple></rp-ripple>
            </button>
          `,
        )}
      </nav>
    `;
  }

  private select(event: Event): void {
    const detail = (event.currentTarget as HTMLElement).dataset["slug"] ?? null;
    this.dispatchEvent(new CustomEvent("page-selected", { detail }));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-tabs": Tabs;
  }
}
