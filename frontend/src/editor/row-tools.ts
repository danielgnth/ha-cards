import { mdiArrowDown, mdiArrowUp, mdiClose } from "@mdi/js";
import { css, html, LitElement, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { buttonReset } from "#ui";
import type { EditorTexts } from "./texts";

/** Buttons of a row in a list. Fires `row-moved` with -1 or 1, and `row-removed`. */
@customElement("rp-editor-row-tools")
export class EditorRowTools extends LitElement {
  static override styles = [
    buttonReset,
    css`
      :host {
        display: flex;
        flex: none;
      }
      button {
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
      button:disabled {
        opacity: 0.3;
      }
    `,
  ];

  @property({ attribute: false }) texts!: EditorTexts;
  @property({ attribute: false }) isFirst = false;
  @property({ attribute: false }) isLast = false;

  protected override render(): TemplateResult {
    const { texts } = this;
    return html`
      ${this.renderTool(texts.move_up, mdiArrowUp, this.moveUp, this.isFirst)}
      ${this.renderTool(texts.move_down, mdiArrowDown, this.moveDown, this.isLast)}
      ${this.renderTool(texts.remove, mdiClose, this.removeRow)}
    `;
  }

  private renderTool(
    label: string,
    icon: string,
    action: () => void,
    disabled = false,
  ): TemplateResult {
    return html`
      <button aria-label=${label} title=${label} ?disabled=${disabled} @click=${action}>
        <rp-icon .path=${icon}></rp-icon><rp-ripple></rp-ripple>
      </button>
    `;
  }

  private moveUp(): void {
    this.dispatchEvent(new CustomEvent("row-moved", { detail: -1 }));
  }

  private moveDown(): void {
    this.dispatchEvent(new CustomEvent("row-moved", { detail: 1 }));
  }

  private removeRow(): void {
    this.dispatchEvent(new CustomEvent("row-removed"));
  }
}

/** The list with one of its rows moved up (-1) or down (1). */
export function moveRow<T>(rows: readonly T[], index: number, by: number): readonly T[] {
  const moved = [...rows];
  moved.splice(index + by, 0, ...moved.splice(index, 1));
  return moved;
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-row-tools": EditorRowTools;
  }
}
