import { mdiArrowDown, mdiArrowUp, mdiDragVertical, mdiSwapHorizontal } from "@mdi/js";
import { css, html, LitElement, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { RoomLayout, Section } from "#domain";
import { buttonReset } from "#ui";
import { moveSection, type Side } from "./draft";
import type { EditorTexts } from "./texts";

const SIDES: readonly Side[] = ["left", "right"];

/**
 * Arranges the sections of a room in two columns, by dragging or with buttons.
 * Fires `layout-changed` with the new layout.
 */
@customElement("rp-editor-layout")
export class EditorLayout extends LitElement {
  static override styles = [
    buttonReset,
    css`
      :host {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 12px;
      }
      h3 {
        margin: 0 0 8px;
        color: var(--secondary-text-color);
        font-size: 13px;
        font-weight: 500;
      }
      ha-sortable {
        display: block;
        height: calc(100% - 26px);
      }
      ul {
        box-sizing: border-box;
        min-height: 100%;
        margin: 0;
        padding: 8px 8px 1px;
        border: 1px dashed var(--divider-color);
        border-radius: 12px;
        list-style: none;
      }
      li {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        margin-bottom: 7px;
        border: 1px solid var(--divider-color);
        border-radius: 8px;
        background: var(--card-background-color);
      }
      .handle {
        display: flex;
        flex: 1;
        align-items: center;
        gap: 6px;
        min-width: 96px;
        padding: 10px 0 10px 6px;
        cursor: grab;
        font-weight: 500;
        touch-action: none;
        user-select: none;
        -webkit-user-select: none;
      }
      .handle rp-icon {
        color: var(--secondary-text-color);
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
        width: 36px;
        height: 40px;
        overflow: hidden;
        border-radius: 50%;
        color: var(--secondary-text-color);
        --rp-icon-size: 18px;
      }
      .tools button:disabled {
        opacity: 0.3;
      }
    `,
  ];

  @property({ attribute: false }) texts!: EditorTexts;
  @property({ attribute: false }) layout!: RoomLayout;

  protected override render(): TemplateResult {
    return html`${SIDES.map((side) => this.renderSide(side))}`;
  }

  private renderSide(side: Side): TemplateResult {
    return html`
      <div>
        <h3>${this.texts[side]}</h3>
        <ha-sortable
          group="room-panels-sections"
          draggable-selector="li"
          handle-selector=".handle"
          data-side=${side}
          @item-moved=${this.dropWithin}
          @item-added=${this.dropFromOther}
        >
          <ul data-side=${side}>
            ${this.layout[side].map((section, index) => this.renderSection(section, side, index))}
          </ul>
        </ha-sortable>
      </div>
    `;
  }

  private renderSection(section: Section, side: Side, index: number): TemplateResult {
    const { texts } = this;
    const isLast = index === this.layout[side].length - 1;
    const other = side === "left" ? "right" : "left";
    return html`
      <li data-section=${section} .sortableData=${section}>
        <span class="handle"><rp-icon .path=${mdiDragVertical}></rp-icon>${section === "climate" ? texts.heating : texts[section]}</span>
        <span class="tools">
          ${this.renderTool(texts.move_up, mdiArrowUp, section, side, index - 1, index === 0)}
          ${this.renderTool(texts.move_down, mdiArrowDown, section, side, index + 1, isLast)}
          ${this.renderTool(texts.move_over, mdiSwapHorizontal, section, other, index)}
        </span>
      </li>
    `;
  }

  private renderTool(
    label: string,
    icon: string,
    section: Section,
    side: Side,
    index: number,
    disabled = false,
  ): TemplateResult {
    return html`
      <button
        aria-label=${label}
        title=${label}
        data-section=${section}
        data-side=${side}
        data-index=${index}
        ?disabled=${disabled}
        @click=${this.pressTool}
      >
        <rp-icon .path=${icon}></rp-icon><rp-ripple></rp-ripple>
      </button>
    `;
  }

  private pressTool(event: Event): void {
    const { section, side, index } = (event.currentTarget as HTMLElement).dataset;
    this.move(section as Section, side as Side, Number(index));
  }

  private dropWithin(event: CustomEvent<{ oldIndex: number; newIndex: number }>): void {
    event.stopPropagation();
    const side = sideOf(event);
    const section = this.layout[side][event.detail.oldIndex];
    if (section) this.move(section, side, event.detail.newIndex);
  }

  private dropFromOther(event: CustomEvent<{ index: number; data: Section }>): void {
    event.stopPropagation();
    this.move(event.detail.data, sideOf(event), event.detail.index);
  }

  private move(section: Section, side: Side, index: number): void {
    const detail = moveSection(this.layout, section, side, index);
    this.dispatchEvent(new CustomEvent("layout-changed", { detail }));
  }
}

const sideOf = (event: Event): Side => (event.currentTarget as HTMLElement).dataset["side"] as Side;

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-layout": EditorLayout;
  }
}
