import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import type { Hass } from "./hass";
import { moveRow } from "./row-tools";
import type { EditorTexts } from "./texts";
import "./row-tools";

/**
 * Base of everything a room can have several sections of. They are fired with
 * `sections-changed` when they change.
 */
export abstract class EditorSections<T extends { readonly name?: string }> extends LitElement {
  static override styles = css`
    :host {
      display: block;
    }
    section {
      display: flex;
      flex-direction: column;
      gap: 16px;
      margin-bottom: 12px;
    }
    /* A single one needs no border to tell it from others. */
    section.one-of-many {
      gap: 12px;
      padding: 4px 12px 12px;
      border: 1px solid var(--divider-color);
      border-radius: 12px;
    }
    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin: 0 -8px -8px 0;
    }
    h3 {
      min-width: 0;
      margin: 0;
      overflow: hidden;
      font-size: 14px;
      font-weight: 500;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `;

  @property({ attribute: false }) hass!: Hass;
  @property({ attribute: false }) texts!: EditorTexts;
  @property({ attribute: false }) sections: readonly T[] = [];

  protected abstract readonly addLabel: string;
  protected abstract renderContent(section: T, index: number): TemplateResult;

  /** There is always one to fill in. */
  private get rows(): readonly T[] {
    return this.sections.length > 0 ? this.sections : [{} as T];
  }

  protected override render(): TemplateResult {
    const { rows } = this;
    return html`
      ${rows.map(
        (section, index) => html`
          <section class=${rows.length > 1 ? "one-of-many" : ""}>
            ${rows.length > 1 ? this.renderHeader(section, index) : nothing}
            ${this.renderContent(section, index)}
          </section>
        `,
      )}
      <ha-button appearance="plain" @click=${this.add}>${this.addLabel}</ha-button>
    `;
  }

  private renderHeader(section: T, index: number): TemplateResult {
    const { texts } = this;
    return html`
      <header>
        <h3>${section.name || `${texts.section} ${index + 1}`}</h3>
        <rp-editor-row-tools
          data-index=${index}
          .texts=${texts}
          .isFirst=${index === 0}
          .isLast=${index === this.rows.length - 1}
          @row-moved=${this.move}
          @row-removed=${this.removeSection}
        ></rp-editor-row-tools>
      </header>
    `;
  }

  /** The element that fires the event has the index of its section in `data-index`. */
  protected change(event: Event, changes: Partial<T>): void {
    event.stopPropagation();
    const index = indexOf(event);
    this.announce(this.rows.map((row, at) => (at === index ? { ...row, ...changes } : row)));
  }

  protected changeFields(event: CustomEvent<{ value: Partial<T> }>): void {
    this.change(event, event.detail.value);
  }

  private add(): void {
    this.announce([...this.rows, {} as T]);
  }

  private move(event: CustomEvent<number>): void {
    this.announce(moveRow(this.rows, indexOf(event), event.detail));
  }

  private removeSection(event: Event): void {
    const index = indexOf(event);
    this.announce(this.rows.filter((_, at) => at !== index));
  }

  private announce(sections: readonly T[]): void {
    this.dispatchEvent(new CustomEvent("sections-changed", { detail: sections }));
  }
}

const indexOf = (event: Event): number =>
  Number((event.currentTarget as HTMLElement).dataset["index"]);
