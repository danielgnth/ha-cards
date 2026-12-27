import {
  mdiArrowDown,
  mdiArrowUp,
  mdiChevronDown,
  mdiChevronUp,
  mdiClose,
  mdiDragVertical,
  mdiSwapHorizontal,
} from "@mdi/js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import { repeat } from "lit/directives/repeat.js";
import { buttonReset } from "#shared/ui";
import type { Hass } from "./hass";
import type { EditorTexts } from "./texts";

export interface ListRow {
  /** Unique in this list, and in all lists of the same `group`. */
  readonly key: string;
  readonly title: string;
  readonly icon?: string;
  readonly subtitle?: string | undefined;
  /** Next to the title, but less important. */
  readonly note?: string | undefined;
  /** Any CSS color. */
  readonly color?: string | undefined;
}

/**
 * Every list of the editor: rows to drag, to move with buttons, to remove and to add.
 *
 * Whatever happens, it fires `keys-changed` with the keys as they should be now. One that
 * is new was added below, or dragged here from another list of the same `group`, whose
 * owner removes it there. Rows can have details, which belong into a slot with their key.
 */
@customElement("rp-editor-list")
export class EditorList extends LitElement {
  static override styles = [
    buttonReset,
    css`
      :host {
        display: block;
      }
      ol {
        display: flex;
        flex-direction: column;
        gap: 8px;
        margin: 0;
        padding: 0;
        list-style: none;
      }
      ol:empty {
        display: none;
      }
      /* Something has to be there to drop a row on. */
      .grouped:empty {
        display: flex;
        min-height: 48px;
        border: 1px dashed var(--divider-color);
        border-radius: 12px;
      }
      li {
        border: 1px solid var(--divider-color);
        border-radius: 12px;
        background: var(--card-background-color);
      }
      /* A single section needs nothing to tell it from others. */
      .bare {
        border: 0;
      }
      .row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        padding: 4px;
      }
      .handle {
        display: flex;
        align-items: center;
        gap: 6px;
        min-height: 40px;
        cursor: grab;
        touch-action: none;
        user-select: none;
        -webkit-user-select: none;
      }
      .handle > rp-icon {
        color: var(--secondary-text-color);
      }
      .main > span:last-child {
        min-width: 0;
      }
      .main {
        flex: 1;
        min-width: 96px;
        font-weight: 500;
      }
      .handle > rp-icon.kind {
        color: var(--primary-color);
        margin-right: 4px;
        --rp-icon-size: 20px;
      }
      .dot {
        flex: none;
        width: 14px;
        height: 14px;
        margin: 0 10px 0 4px;
        border-radius: 50%;
      }
      .title,
      .subtitle {
        display: block;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .title {
        font-weight: 500;
      }
      .note {
        margin-left: 8px;
        color: var(--secondary-text-color);
        font-size: 13px;
        font-weight: 400;
      }
      .subtitle {
        color: var(--secondary-text-color);
        font-size: 12px;
        font-weight: 400;
      }
      .tools {
        display: flex;
        margin-left: auto;
      }
      .tools button {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 40px;
        height: 40px;
        overflow: hidden;
        border-radius: 50%;
        color: var(--secondary-text-color);
        --rp-icon-size: 20px;
      }
      .tools button:disabled {
        opacity: 0.3;
      }
      .details {
        padding: 4px 12px 12px;
      }
      .bare .details {
        padding: 0;
      }
      ha-selector {
        display: block;
      }
      .below {
        margin-top: 12px;
      }
    `,
  ];

  @property({ attribute: false }) hass!: Hass;
  @property({ attribute: false }) texts!: EditorTexts;
  @property({ attribute: false }) rows: readonly ListRow[] = [];
  /** `toggle` fires `row-toggled` with the key, for the owner to set `open`. */
  @property({ attribute: false }) details: "none" | "toggle" | "always" = "none";
  @property({ attribute: false }) open?: string | undefined;
  @property({ attribute: false }) group?: string | undefined;
  /** Rows can only be moved. */
  @property({ attribute: false }) isFixed = false;
  /** Adds a button to send a row elsewhere, which fires `row-sent` with the key. */
  @property({ attribute: false }) sendLabel?: string;
  /** How to choose a new row. Its value becomes the key. */
  @property({ attribute: false }) addSelector?: object;
  @property({ attribute: false }) addLabel = "";

  protected override render(): TemplateResult {
    const { rows } = this;
    return html`
      <ha-sortable
        draggable-selector="li"
        handle-selector=".handle"
        .group=${this.group}
        @item-moved=${this.dropWithin}
        @item-added=${this.dropFromOther}
      >
        <ol class=${this.group ? "grouped" : ""}>
          ${repeat(
            rows,
            ({ key }) => key,
            (row, index) => this.renderRow(row, index),
          )}
        </ol>
      </ha-sortable>
      ${
        this.addSelector
          ? // A new element each time, or the picker would keep showing the last choice.
            keyed(
              rows.length,
              html`<ha-selector
                class=${rows.length > 0 ? "below" : ""}
                .hass=${this.hass}
                .label=${this.addLabel}
                .selector=${this.addSelector}
                .required=${false}
                @value-changed=${this.add}
              ></ha-selector>`,
            )
          : nothing
      }
    `;
  }

  private renderRow(row: ListRow, index: number): TemplateResult {
    const { key } = row;
    const isBare = this.details === "always" && this.rows.length === 1 && !this.group;
    const isOpen = this.details === "always" || (this.details === "toggle" && this.open === key);
    return html`
      <li class=${isBare ? "bare" : ""} data-key=${key} .sortableData=${key}>
        ${isBare ? nothing : this.renderHead(row, index, isOpen)}
        ${isOpen ? html`<div class="details"><slot name=${key}></slot></div>` : nothing}
      </li>
    `;
  }

  private renderHead(row: ListRow, index: number, isOpen: boolean): TemplateResult {
    const grip = html`<rp-icon .path=${mdiDragVertical}></rp-icon>`;
    const { color, key, subtitle, title } = row;
    const text = html`
      ${row.icon ? html`<rp-icon class="kind" .path=${row.icon}></rp-icon>` : nothing}
      ${color ? html`<span class="dot" style="background:${color}"></span>` : nothing}
      <span>
        <span class="title">${title}${row.note ? html`<span class="note">${row.note}</span>` : nothing}</span>
        ${subtitle ? html`<span class="subtitle">${subtitle}</span>` : nothing}
      </span>
    `;
    return html`
      <div class="row">
        ${
          this.details === "toggle"
            ? html`
                <span class="handle">${grip}</span>
                <button
                  class="main"
                  aria-expanded=${isOpen}
                  style="display:flex;align-items:center"
                  data-key=${key}
                  @click=${this.toggle}
                >
                  ${text}
                </button>
              `
            : html`<span class="handle main">${grip}${text}</span>`
        }
        ${this.renderTools(key, index)}
        ${
          this.details === "toggle"
            ? html`<rp-icon .path=${isOpen ? mdiChevronUp : mdiChevronDown}></rp-icon>`
            : nothing
        }
      </div>
    `;
  }

  private renderTools(key: string, index: number): TemplateResult {
    const { texts, sendLabel } = this;
    const tool = (
      label: string,
      icon: string,
      action: (event: Event) => void,
      isDisabled = false,
    ): TemplateResult => html`
      <button
        aria-label=${label}
        title=${label}
        data-key=${key}
        ?disabled=${isDisabled}
        @click=${action}
      >
        <rp-icon .path=${icon}></rp-icon><rp-ripple></rp-ripple>
      </button>
    `;
    return html`
      <span class="tools">
        ${tool(texts.move_up, mdiArrowUp, this.moveUp, index === 0)}
        ${tool(texts.move_down, mdiArrowDown, this.moveDown, index === this.rows.length - 1)}
        ${sendLabel ? tool(sendLabel, mdiSwapHorizontal, this.send) : nothing}
        ${this.isFixed ? nothing : tool(texts.remove, mdiClose, this.removeRow)}
      </span>
    `;
  }

  private get keys(): string[] {
    return this.rows.map(({ key }) => key);
  }

  private dropWithin(event: CustomEvent<{ oldIndex: number; newIndex: number }>): void {
    event.stopPropagation();
    this.move(event.detail.oldIndex, event.detail.newIndex);
  }

  private dropFromOther(event: CustomEvent<{ index: number; data: string }>): void {
    event.stopPropagation();
    const { index, data } = event.detail;
    this.insert(data, index);
  }

  private add(event: CustomEvent<{ value?: string }>): void {
    event.stopPropagation();
    if (event.detail.value) this.insert(event.detail.value, this.rows.length);
  }

  private moveUp(event: Event): void {
    const index = this.keys.indexOf(keyOf(event));
    this.move(index, index - 1);
  }

  private moveDown(event: Event): void {
    const index = this.keys.indexOf(keyOf(event));
    this.move(index, index + 1);
  }

  private removeRow(event: Event): void {
    this.announce(this.keys.filter((key) => key !== keyOf(event)));
  }

  private send(event: Event): void {
    this.dispatchEvent(new CustomEvent("row-sent", { detail: keyOf(event) }));
  }

  private toggle(event: Event): void {
    this.dispatchEvent(new CustomEvent("row-toggled", { detail: keyOf(event) }));
  }

  private move(from: number, to: number): void {
    const { keys } = this;
    keys.splice(to, 0, ...keys.splice(from, 1));
    this.announce(keys);
  }

  private insert(key: string, index: number): void {
    const { keys } = this;
    if (keys.includes(key)) return;
    keys.splice(index, 0, key);
    this.announce(keys);
  }

  private announce(keys: readonly string[]): void {
    this.dispatchEvent(new CustomEvent("keys-changed", { detail: keys }));
  }
}

const keyOf = (event: Event): string => (event.currentTarget as HTMLElement).dataset["key"] ?? "";

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-list": EditorList;
  }
}
