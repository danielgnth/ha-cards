import { mdiArrowDown, mdiArrowUp, mdiChevronDown, mdiChevronUp, mdiClose } from "@mdi/js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import { buttonReset } from "#ui";
import type { Color } from "./color-select";
import "./color-select";
import type { DraftItem } from "./draft";
import type { Hass } from "./hass";
import type { EditorTexts } from "./texts";

/** A sortable list of entities. Fires `items-changed` with the new list. */
@customElement("rp-editor-items")
export class EditorItems extends LitElement {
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
        margin: 0 0 12px;
        padding: 0;
        list-style: none;
      }
      ol:empty {
        display: none;
      }
      li {
        border: 1px solid var(--divider-color);
        border-radius: 12px;
      }
      .row {
        display: flex;
        align-items: center;
        padding: 4px 4px 4px 12px;
      }
      .dot {
        flex: none;
        width: 14px;
        height: 14px;
        margin-right: 10px;
        border-radius: 50%;
      }
      .text {
        flex: 1;
        min-width: 0;
        padding: 6px 0;
      }
      .name,
      .entity {
        display: block;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .name {
        font-weight: 500;
      }
      .entity {
        color: var(--secondary-text-color);
        font-size: 12px;
      }
      .tool {
        position: relative;
        display: flex;
        flex: none;
        align-items: center;
        justify-content: center;
        width: 40px;
        height: 40px;
        overflow: hidden;
        border-radius: 50%;
        color: var(--secondary-text-color);
        --rp-icon-size: 20px;
      }
      .tool:disabled {
        opacity: 0.3;
      }
      .details {
        padding: 4px 12px 12px;
      }
    `,
  ];

  @property({ attribute: false }) hass!: Hass;
  @property({ attribute: false }) texts!: EditorTexts;
  @property({ attribute: false }) items: readonly DraftItem[] = [];
  @property({ attribute: false }) domain: string | readonly string[] = "";
  @property({ attribute: false }) addLabel = "";
  @property({ attribute: false }) withColor = false;

  @state() private open?: string;

  protected override render(): TemplateResult {
    return html`
      <ol>
        ${this.items.map((item, index) => this.renderItem(item, index))}
      </ol>
      ${
        // A new element each time, or the picker would keep showing the last choice.
        keyed(
          this.items.length,
          html`<ha-selector
            .hass=${this.hass}
            .label=${this.addLabel}
            .selector=${{
              entity: {
                filter: { domain: this.domain },
                exclude_entities: this.items.map((item) => item.entity),
              },
            }}
            .required=${false}
            @value-changed=${this.add}
          ></ha-selector>`,
        )
      }
    `;
  }

  private renderItem(item: DraftItem, index: number): TemplateResult {
    const { texts } = this;
    const isOpen = this.open === item.entity;
    const name =
      item.name || this.hass.states[item.entity]?.attributes.friendly_name || item.entity;
    return html`
      <li data-entity=${item.entity}>
        <div class="row">
          ${
            item.color
              ? html`<span class="dot" style="background:rgb(${item.color.join(",")})"></span>`
              : nothing
          }
          <button
            class="text"
            aria-expanded=${isOpen}
            data-entity=${item.entity}
            @click=${this.toggle}
          >
            <span class="name">${name}</span>
            <span class="entity">${item.entity}</span>
          </button>
          ${this.renderTool(texts.move_up, mdiArrowUp, index, this.moveUp, index === 0)}
          ${this.renderTool(
            texts.move_down,
            mdiArrowDown,
            index,
            this.moveDown,
            index === this.items.length - 1,
          )}
          ${this.renderTool(texts.remove, mdiClose, index, this.removeItem)}
          <rp-icon .path=${isOpen ? mdiChevronUp : mdiChevronDown}></rp-icon>
        </div>
        ${isOpen ? this.renderDetails(item, index) : nothing}
      </li>
    `;
  }

  private renderTool(
    label: string,
    icon: string,
    index: number,
    action: (event: Event) => void,
    disabled = false,
  ): TemplateResult {
    return html`
      <button
        class="tool"
        aria-label=${label}
        title=${label}
        data-index=${index}
        ?disabled=${disabled}
        @click=${action}
      >
        <rp-icon .path=${icon}></rp-icon><rp-ripple></rp-ripple>
      </button>
    `;
  }

  private renderDetails(item: DraftItem, index: number): TemplateResult {
    const schema = [
      { name: "name", selector: { text: {} } },
      { name: "icon", selector: { icon: {} }, context: { icon_entity: "entity" } },
    ];
    return html`
      <div class="details">
        <ha-form
          data-index=${index}
          .hass=${this.hass}
          .data=${item}
          .schema=${schema}
          .computeLabel=${this.label}
          @value-changed=${this.change}
        ></ha-form>
        ${
          this.withColor
            ? html`<rp-editor-color
                data-index=${index}
                .texts=${this.texts}
                .value=${item.color}
                @color-selected=${this.changeColor}
              ></rp-editor-color>`
            : nothing
        }
      </div>
    `;
  }

  private get label(): (field: { name: string }) => string {
    const { texts } = this;
    const labels: Record<string, string> = {
      name: texts.item_name,
      icon: texts.icon,
    };
    return ({ name }) => labels[name] ?? name;
  }

  private toggle(event: Event): void {
    const { entity } = (event.currentTarget as HTMLElement).dataset;
    this.open = this.open === entity ? undefined : entity;
  }

  private add(event: CustomEvent<{ value?: string }>): void {
    event.stopPropagation();
    const entity = event.detail.value;
    if (!entity || this.items.some((item) => item.entity === entity)) return;
    this.announce([...this.items, { entity }]);
  }

  private change(event: CustomEvent<{ value: DraftItem }>): void {
    event.stopPropagation();
    const index = indexOf(event);
    this.announce(
      this.items.map((item, at) => (at === index ? { ...item, ...event.detail.value } : item)),
    );
  }

  private changeColor(event: CustomEvent<Color | undefined>): void {
    const index = indexOf(event);
    this.announce(
      this.items.map((item, at) => {
        if (at !== index) return item;
        const { color: _, ...others } = item;
        return event.detail ? { ...others, color: event.detail } : others;
      }),
    );
  }

  private removeItem(event: Event): void {
    const index = indexOf(event);
    this.announce(this.items.filter((_, at) => at !== index));
  }

  private moveUp(event: Event): void {
    this.move(indexOf(event), -1);
  }

  private moveDown(event: Event): void {
    this.move(indexOf(event), 1);
  }

  private move(index: number, by: -1 | 1): void {
    const items = [...this.items];
    const [moved] = items.splice(index, 1);
    if (!moved) return;
    items.splice(index + by, 0, moved);
    this.announce(items);
  }

  private announce(items: readonly DraftItem[]): void {
    this.dispatchEvent(new CustomEvent("items-changed", { detail: items }));
  }
}

const indexOf = (event: Event): number =>
  Number((event.currentTarget as HTMLElement).dataset["index"]);

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-items": EditorItems;
  }
}
