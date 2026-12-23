import { mdiArrowLeft, mdiSofa } from "@mdi/js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { RoomLink } from "#domain";
import type { Localizer } from "#i18n";
import { buttonReset } from "#ui";

/**
 * Opens other rooms. Fires `page-selected` with the slug of a room, or with
 * `undefined` to go back.
 */
@customElement("rp-tabs")
export class Tabs extends LitElement {
  static override styles = [
    buttonReset,
    css`
      nav {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }
      button {
        position: relative;
        display: flex;
        overflow: hidden;
        align-items: center;
        justify-content: center;
        gap: 8px;
        box-sizing: border-box;
        min-width: 44px;
        height: 44px;
        padding: 0 14px;
        border: 1px solid var(--rp-border);
        border-radius: 22px;
        background: var(--rp-surface);
        font-size: 14px;
        font-weight: 500;
        transition: opacity 180ms ease-in-out;
        --rp-icon-size: 20px;
      }
      .back {
        padding: 0;
      }
      button:disabled {
        opacity: 0.4;
      }
    `,
  ];

  @property({ attribute: false }) links: readonly RoomLink[] = [];
  /** Slug of the open page, if it is not the room itself. */
  @property({ attribute: false }) current?: string;
  @property({ attribute: false }) localize!: Localizer;

  protected override render(): TemplateResult {
    return html`
      <nav aria-label=${this.localize.text("tabs.title")}>
        ${
          this.current === undefined
            ? nothing
            : html`<button
                class="back"
                aria-label=${this.localize.text("tabs.back")}
                @click=${this.select}
              >
                <rp-icon .path=${mdiArrowLeft}></rp-icon><rp-ripple></rp-ripple>
              </button>`
        }
        ${this.links.map(
          ({ slug, name, icon }) => html`
            <button
              data-slug=${slug}
              aria-current=${slug === this.current ? "page" : nothing}
              ?disabled=${slug === this.current}
              @click=${this.select}
            >
              <rp-icon .path=${icon ?? mdiSofa}></rp-icon>${name}<rp-ripple></rp-ripple>
            </button>
          `,
        )}
      </nav>
    `;
  }

  private select(event: Event): void {
    const detail = (event.currentTarget as HTMLElement).dataset["slug"];
    this.dispatchEvent(new CustomEvent("page-selected", { detail }));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-tabs": Tabs;
  }
}
