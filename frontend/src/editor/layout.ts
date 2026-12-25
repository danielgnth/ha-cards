import { css, html, LitElement, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { RoomLayout, Section } from "#domain";
import type { EditorTexts } from "./texts";
import "./list";

type Side = keyof RoomLayout;

/** Arranges the sections of a room in two columns. Fires `layout-changed`. */
@customElement("rp-editor-layout")
export class EditorLayout extends LitElement {
  static override styles = css`
    :host {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      align-items: start;
      gap: 12px;
    }
    h4 {
      margin: 0 0 8px;
      color: var(--secondary-text-color);
      font-size: 13px;
      font-weight: 500;
    }
  `;

  @property({ attribute: false }) texts!: EditorTexts;
  @property({ attribute: false }) layout!: RoomLayout;

  protected override render(): TemplateResult {
    return html`${this.renderSide("left")} ${this.renderSide("right")}`;
  }

  private renderSide(side: Side): TemplateResult {
    const { texts } = this;
    return html`
      <div>
        <h4>${texts[side]}</h4>
        <rp-editor-list
          data-side=${side}
          .texts=${texts}
          .rows=${this.layout[side].map((section) => ({
            key: section,
            title: section === "climate" ? texts.heating : texts[section],
          }))}
          .group=${"sections"}
          .isFixed=${true}
          .sendLabel=${texts.move_over}
          @keys-changed=${this.arrange}
          @row-sent=${this.moveOver}
        ></rp-editor-list>
      </div>
    `;
  }

  private arrange(event: CustomEvent<readonly Section[]>): void {
    this.fill(sideOf(event), event.detail);
  }

  private moveOver(event: CustomEvent<Section>): void {
    const other = sideOf(event) === "left" ? "right" : "left";
    this.fill(other, [event.detail, ...this.layout[other]]);
  }

  /** A section is only in one of the columns. */
  private fill(side: Side, sections: readonly Section[]): void {
    const others = this.layout[side === "left" ? "right" : "left"].filter(
      (section) => !sections.includes(section),
    );
    const detail: RoomLayout =
      side === "left" ? { left: sections, right: others } : { left: others, right: sections };
    this.dispatchEvent(new CustomEvent("layout-changed", { detail }));
  }
}

const sideOf = (event: Event): Side => (event.currentTarget as HTMLElement).dataset["side"] as Side;

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-layout": EditorLayout;
  }
}
