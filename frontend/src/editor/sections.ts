import { css, html, LitElement, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import type { Hass } from "./hass";
import type { EditorTexts } from "./texts";
import "./fields";
import "./list";

/** Base of what a room can have several sections of. Fires `sections-changed` with them. */
export abstract class EditorSections<T extends { readonly name?: string }> extends LitElement {
  static override styles = css`
    :host {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 12px;
    }
    rp-editor-list {
      width: 100%;
    }
    .content {
      display: flex;
      flex-direction: column;
      gap: 16px;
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
    const { rows, texts } = this;
    return html`
      <rp-editor-list
        .texts=${texts}
        .details=${"always"}
        .rows=${rows.map(({ name }, index) => ({
          key: String(index),
          title: name || `${texts.section} ${index + 1}`,
        }))}
        @keys-changed=${this.arrange}
      >
        ${rows.map(
          (section, index) => html`
            <div class="content" slot=${index} data-index=${index}>
              ${this.renderContent(section, index)}
            </div>
          `,
        )}
      </rp-editor-list>
      <ha-button appearance="plain" @click=${this.add}>${this.addLabel}</ha-button>
    `;
  }

  /** For an element that has the index of its section in `data-index`. */
  protected changeFields(event: CustomEvent<Partial<T>>): void {
    this.replace(indexOf(event), event.detail);
  }

  protected replace(index: number, changes: Partial<T>): void {
    this.announce(this.rows.map((row, at) => (at === index ? { ...row, ...changes } : row)));
  }

  protected announce(detail: readonly T[]): void {
    this.dispatchEvent(new CustomEvent("sections-changed", { detail }));
  }

  private add(): void {
    this.announce([...this.rows, {} as T]);
  }

  private arrange({ detail }: CustomEvent<readonly string[]>): void {
    this.announce(detail.flatMap((key) => this.rows[Number(key)] ?? []));
  }
}

export const indexOf = (event: Event): number =>
  Number((event.currentTarget as HTMLElement).dataset["index"]);
