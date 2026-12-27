import { mdiChevronDown, mdiClose } from "@mdi/js";
import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import type { AreaInfo } from "#shared/domain";
import { clamp } from "#shared/house";
import { buttonReset } from "#shared/ui";
import { type AreasHass, type EntityOption, entityFriendlyName } from "./hass";
import { areasStyles } from "./styles";
import type { AreasTexts } from "./texts";
import "./entity-picker";

const WIDTH = 320;
const HEIGHT = 380;
const EDGE = 8;
const NONE: ReadonlySet<string> = new Set();

/**
 * Chooses one of many entities. Used like a `<select>`: it has a `value` and fires `change`.
 * Homes have hundreds of sensors, so it can be searched, and those of the area come first.
 */
@customElement("rp-entity-select")
export class EntitySelect extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        display: block;
        width: 56%;
        min-width: 0;
        flex: none;
      }
      :host([add]) {
        width: auto;
      }
      .current {
        display: flex;
        align-items: center;
        gap: 6px;
        box-sizing: border-box;
        width: 100%;
        height: 36px;
        padding: 0 8px 0 10px;
        border: 1px solid var(--ba-line);
        border-radius: 8px;
        background: var(--ba-bg);
        font-size: 13px;
        text-align: left;
        --rp-icon-size: 16px;
      }
      .current span {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .current.empty span,
      .current rp-icon {
        color: var(--ba-sub);
      }
      :host([add]) .current {
        width: auto;
        padding: 0 4px;
        border: 0;
        background: transparent;
        color: var(--ba-pri);
        font-weight: 500;
      }
      :host([add]) .current span {
        color: inherit;
      }
      dialog {
        position: fixed;
        box-sizing: border-box;
        width: ${WIDTH}px;
        max-width: calc(100vw - ${2 * EDGE}px);
        max-height: ${HEIGHT}px;
        margin: 0;
        padding: 12px;
        border: 1px solid var(--ba-line);
        border-radius: 12px;
        background: var(--ba-card);
        color: var(--ba-fg);
      }
      dialog::backdrop {
        background: transparent;
      }
      .clear {
        margin-top: 8px;
      }
    `,
  ];

  @property({ attribute: false }) value = "";
  @property({ attribute: false }) options: readonly EntityOption[] = [];
  /** Shown last, as they belong to something else already. */
  @property({ attribute: false }) used: ReadonlySet<string> = NONE;
  @property({ attribute: false }) areas: readonly AreaInfo[] = [];
  @property({ attribute: false }) areaId: string | null = null;
  @property({ attribute: false }) source?: AreasHass | undefined;
  @property({ attribute: false }) texts!: AreasTexts;
  @property({ attribute: false }) label = "";
  /** Adds something each time, instead of holding one. */
  @property({ type: Boolean, reflect: true }) add = false;
  @state() private isOpen = false;
  @query("dialog") private readonly dialog?: HTMLDialogElement;
  @query(".current") private readonly button!: HTMLButtonElement;

  protected override render(): TemplateResult {
    const { texts, value, add, label } = this;
    const name = value
      ? (this.options.find(({ id }) => id === value)?.name ??
        entityFriendlyName(this.source, value))
      : texts.none;
    return html`
      <button
        class="current ${value ? "" : "empty"}"
        aria-haspopup="dialog"
        aria-label=${add ? label : `${label}: ${name}`}
        @click=${this.open}
      >
        <span>${add ? `+ ${label}` : name}</span>
        ${add ? nothing : html`<rp-icon .path=${mdiChevronDown}></rp-icon>`}
      </button>
      ${this.isOpen ? this.renderDialog() : nothing}
    `;
  }

  private renderDialog(): TemplateResult {
    const { texts } = this;
    return html`
      <dialog aria-label=${this.label} @close=${this.closed} @click=${this.tapped}>
        <rp-entity-picker
          .options=${this.options}
          .used=${this.used}
          .areas=${this.areas}
          .areaId=${this.areaId}
          .source=${this.source}
          .texts=${texts}
          .selectedEntity=${this.value || null}
          @entity-pick=${this.pick}
        ></rp-entity-picker>
        ${
          this.value && !this.add
            ? html`<button class="lnk clear" @click=${this.clear}>
                <rp-icon .path=${mdiClose}></rp-icon>${texts.none}
              </button>`
            : nothing
        }
      </dialog>
    `;
  }

  protected override updated(changed: PropertyValues): void {
    if (!changed.has("isOpen") || !this.dialog || this.dialog.open) return;
    // Next to its field, and never beyond the edge of the window.
    const { left, right, bottom } = this.button.getBoundingClientRect();
    const width = Math.min(WIDTH, innerWidth - 2 * EDGE);
    const x = this.add ? left : right - width;
    this.dialog.style.left = `${clamp(x, EDGE, innerWidth - width - EDGE)}px`;
    this.dialog.style.top = `${Math.max(EDGE, Math.min(bottom + 4, innerHeight - HEIGHT - EDGE))}px`;
    this.dialog.showModal();
  }

  private open(): void {
    this.isOpen = true;
  }

  private closed(): void {
    this.isOpen = false;
  }

  /** Its content covers the dialog, so only the backdrop reports the dialog itself. */
  private tapped(event: Event): void {
    if (event.target === this.dialog) this.dialog?.close();
  }

  private clear(): void {
    this.choose("");
  }

  private pick({ detail }: CustomEvent<string>): void {
    this.choose(detail);
  }

  private choose(value: string): void {
    this.value = value;
    this.dialog?.close();
    this.dispatchEvent(new Event("change"));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-entity-select": EntitySelect;
  }
}
