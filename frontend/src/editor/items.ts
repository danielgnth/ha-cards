import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { Color } from "./color-select";
import { entityField, type Field, field, textField } from "./fields";
import type { Hass } from "./hass";
import type { ListRow } from "./list";
import type { DraftDoorbell, DraftItem } from "./protocol.generated";
import { ACTION_DOMAINS, DOORBELL_DOMAINS, TRIGGER_DOMAINS } from "./protocol.generated";
import type { EditorTexts } from "./texts";
import "./color-select";
import "./fields";
import "./list";

type FieldName = keyof DraftItem | keyof DraftDoorbell;

export const NAME_ICON = [
  textField("name", "item_name"),
  { ...field("icon", { icon: {} }), context: { icon_entity: "entity" } },
];
/** Lamps on a smart plug or relay are switches in Home Assistant. */
export const LIGHT_DOMAINS = ["light", "switch"] as const;

interface ItemKind {
  readonly domain: readonly string[];
  readonly add: keyof EditorTexts;
  /** What can be set for each. Only what displays make use of. */
  readonly fields: readonly Field<FieldName>[];
  readonly hasColor?: boolean;
}

/** All lists of entities there are, by what they are for. */
const KINDS = {
  climate: { domain: ["climate"], add: "climate", fields: NAME_ICON, hasColor: true },
  scenes: { domain: ["scene"], add: "add_scene", fields: NAME_ICON, hasColor: true },
  lights: { domain: LIGHT_DOMAINS, add: "add_light", fields: NAME_ICON, hasColor: true },
  covers: { domain: ["cover"], add: "add_cover", fields: NAME_ICON, hasColor: true },
  cover_actions: {
    domain: TRIGGER_DOMAINS,
    add: "add_cover_action",
    fields: NAME_ICON,
    hasColor: true,
  },
  actions: { domain: ACTION_DOMAINS, add: "add_action", fields: NAME_ICON, hasColor: true },
  cameras: { domain: ["camera"], add: "add_camera", fields: NAME_ICON, hasColor: true },
  doorbells: {
    domain: DOORBELL_DOMAINS,
    add: "add_doorbell",
    fields: [...NAME_ICON, entityField("camera", { domain: "camera" }, "doorbell_camera")],
  },
} as const satisfies Record<string, ItemKind>;

export type ItemListKey = keyof typeof KINDS;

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
  @property({ attribute: false }) kind!: ItemListKey;
  /** Lists with the same one can exchange their items. */
  @property({ attribute: false }) group?: string;

  @state() private open?: string | undefined;

  protected override render(): TemplateResult {
    const { add, domain }: ItemKind = KINDS[this.kind];
    const opened = this.items.find(({ entity }) => entity === this.open);
    return html`
      <rp-editor-list
        .hass=${this.hass}
        .texts=${this.texts}
        .rows=${this.items.map((item) => this.rowOf(item))}
        .details=${"toggle"}
        .open=${this.open}
        .group=${this.group}
        .addLabel=${this.texts[add]}
        .addSelector=${{
          entity: {
            filter: { domain },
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

  private get colorKey(): "color" | "accent" {
    return this.kind === "scenes" || this.kind === "actions" ? "color" : "accent";
  }

  private rowOf(item: DraftItem | DraftDoorbell): ListRow {
    const { entity, name } = item;
    const color = (item as DraftItem)[this.colorKey];
    return {
      key: entity,
      title: name || this.hass.states[entity]?.attributes.friendly_name || entity,
      subtitle: entity,
      color: color && `rgb(${color.join(",")})`,
    };
  }

  private renderDetails(item: DraftItem | DraftDoorbell): TemplateResult {
    const { fields, hasColor }: ItemKind = KINDS[this.kind];
    return html`
      <div class="details" slot=${item.entity}>
        <rp-editor-fields
          .hass=${this.hass}
          .texts=${this.texts}
          .data=${item}
          .fields=${fields}
          @fields-changed=${this.change}
        ></rp-editor-fields>
        ${
          hasColor
            ? html`<rp-editor-color
                .texts=${this.texts}
                .value=${(item as DraftItem)[this.colorKey]}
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
    this.replace(({ [this.colorKey]: _, ...item }: DraftItem) =>
      detail ? { ...item, [this.colorKey]: detail } : item,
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
