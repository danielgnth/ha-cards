import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { Color } from "./color-select";
import { entityField, type Field, field, textField } from "./fields";
import type { Hass } from "./hass";
import type { ListRow } from "./list";
import type { DraftDoorbell, DraftItem } from "./protocol.generated";
import type { EditorTexts } from "./texts";
import "./color-select";
import "./fields";
import "./list";

const FIELDS: readonly Field<keyof DraftItem>[] = [
  textField("name", "item_name"),
  { ...field("icon", { icon: {} }), context: { icon_entity: "entity" } },
];
const CAMERA_FIELD: Field<keyof DraftDoorbell> = entityField(
  "camera",
  { domain: "camera" },
  "doorbell_camera",
);

/**
 * A list of entities, and how each of them looks if that differs from Home Assistant.
 * Fires `items-changed` with the new list.
 */
@customElement("rp-editor-items")
export class EditorItems extends LitElement {
  static override styles = css`
    .details {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
  `;

  @property({ attribute: false }) hass!: Hass;
  @property({ attribute: false }) texts!: EditorTexts;
  @property({ attribute: false }) items: readonly (DraftItem | DraftDoorbell)[] = [];
  @property({ attribute: false }) domain: string | readonly string[] = "";
  @property({ attribute: false }) addLabel = "";
  @property({ attribute: false }) withColor = false;
  /** Whether each can have a camera of its own, see `DraftDoorbell`. */
  @property({ attribute: false }) withCamera = false;
  /** Lists with the same one can exchange their items. */
  @property({ attribute: false }) group?: string;

  @state() private open?: string | undefined;

  protected override render(): TemplateResult {
    const opened = this.items.find(({ entity }) => entity === this.open);
    return html`
      <rp-editor-list
        .hass=${this.hass}
        .texts=${this.texts}
        .rows=${this.items.map((item) => this.rowOf(item))}
        .details=${"toggle"}
        .open=${this.open}
        .group=${this.group}
        .addLabel=${this.addLabel}
        .addSelector=${{
          entity: {
            filter: { domain: this.domain },
            exclude_entities: this.items.map((item) => item.entity),
          },
        }}
        @keys-changed=${this.arrange}
        @row-toggled=${this.toggle}
      >
        ${opened ? this.renderDetails(opened) : nothing}
      </rp-editor-list>
    `;
  }

  private rowOf(item: DraftItem | DraftDoorbell): ListRow {
    const { entity, name } = item;
    const color = "color" in item ? item.color : undefined;
    return {
      key: entity,
      title: name || this.hass.states[entity]?.attributes.friendly_name || entity,
      subtitle: entity,
      color: color && `rgb(${color.join(",")})`,
    };
  }

  private renderDetails(item: DraftItem | DraftDoorbell): TemplateResult {
    return html`
      <div class="details" slot=${item.entity}>
        <rp-editor-fields
          .hass=${this.hass}
          .texts=${this.texts}
          .data=${item}
          .fields=${this.withCamera ? [...FIELDS, CAMERA_FIELD] : FIELDS}
          @fields-changed=${this.change}
        ></rp-editor-fields>
        ${
          this.withColor
            ? html`<rp-editor-color
                .texts=${this.texts}
                .value=${"color" in item ? item.color : undefined}
                @color-selected=${this.changeColor}
              ></rp-editor-color>`
            : nothing
        }
      </div>
    `;
  }

  private toggle({ detail }: CustomEvent<string>): void {
    this.open = this.open === detail ? undefined : detail;
  }

  private arrange({ detail }: CustomEvent<readonly string[]>): void {
    const known = new Map(this.items.map((item) => [item.entity, item]));
    this.announce(detail.map((entity) => known.get(entity) ?? { entity }));
  }

  private change({ detail }: CustomEvent<Partial<DraftDoorbell>>): void {
    this.replace((item) => ({ ...item, ...detail }));
  }

  private changeColor({ detail }: CustomEvent<Color | undefined>): void {
    this.replace(({ color: _, ...item }: DraftItem) =>
      detail ? { ...item, color: detail } : item,
    );
  }

  private replace(change: (item: DraftItem) => DraftItem): void {
    this.announce(this.items.map((item) => (item.entity === this.open ? change(item) : item)));
  }

  private announce(detail: readonly DraftItem[]): void {
    this.dispatchEvent(new CustomEvent("items-changed", { detail }));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-items": EditorItems;
  }
}
