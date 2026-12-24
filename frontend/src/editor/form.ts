import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { completeLayout, type RoomLayout } from "#domain";
import type { DraftItem, RoomConfig, RoomDraft } from "./draft";
import type { Hass } from "./hass";
import type { EditorTexts } from "./texts";
import "./items";
import "./layout";

type ListKey = "scenes" | "lights" | "covers";

const PRESETS = ["none", "frost", "eco", "comfort", "boost", "away", "sleep"];

/** Everything that can be set for a room. Fires `draft-changed` with the new draft. */
@customElement("rp-editor-form")
export class EditorForm extends LitElement {
  static override styles = css`
    :host {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    ha-card {
      padding: 16px;
    }
    h2 {
      margin: 0 0 12px;
      font-size: 18px;
      font-weight: 500;
    }
    .extra {
      margin-top: 16px;
    }
    p {
      margin: 8px 0 0;
      color: var(--secondary-text-color);
      font-size: 13px;
    }
  `;

  @property({ attribute: false }) hass!: Hass;
  @property({ attribute: false }) texts!: EditorTexts;
  @property({ attribute: false }) draft!: RoomDraft;
  /** Rooms this one can link to. */
  @property({ attribute: false }) others: readonly RoomDraft[] = [];

  protected override render(): TemplateResult {
    const { texts, draft } = this;
    const { config } = draft;
    return html`
      <ha-card>
        <h2>${texts.general}</h2>
        ${this.renderFields({ name: draft.name, show_in_sidebar: true, ...config }, [
          { name: "name", required: true, selector: { text: {} } },
          { name: "area", selector: { area: {} } },
          { name: "icon", selector: { icon: {} } },
          { name: "clock", selector: { boolean: {} } },
          { name: "show_in_sidebar", selector: { boolean: {} } },
        ])}
        ${
          config.area
            ? html`<ha-button class="extra" appearance="plain" @click=${this.fill}>
                ${texts.area_fill}
              </ha-button>`
            : html`<p>${texts.area_help}</p>`
        }
      </ha-card>
      <ha-card>
        <h2>${texts.layout}</h2>
        <rp-editor-layout
          .texts=${texts}
          .layout=${completeLayout(config.layout)}
          @layout-changed=${this.changeLayout}
        ></rp-editor-layout>
        <p>${texts.layout_help}</p>
      </ha-card>
      ${this.renderList("scenes", texts.scenes, texts.add_scene, "scene")}
      ${this.renderList("lights", texts.lights, texts.add_light, "light")}
      ${this.renderList(
        "covers",
        texts.covers,
        texts.add_cover,
        "cover",
        this.renderFields(config, [
          {
            name: "cover_targets",
            selector: { entity: { multiple: true, filter: { domain: "cover" } } },
          },
        ]),
      )}
      <ha-card>
        <h2>${texts.heating}</h2>
        ${this.renderFields(config, [
          { name: "climate", selector: { entity: { filter: { domain: "climate" } } } },
          {
            name: "climate_presets",
            selector: {
              select: { options: PRESETS, multiple: true, custom_value: true, reorder: true },
            },
          },
          ...["temperature", "humidity"].map((name) => ({
            name,
            selector: { entity: { filter: { domain: "sensor", device_class: name } } },
          })),
        ])}
      </ha-card>
      <ha-card>
        <h2>${texts.tabs}</h2>
        ${
          this.others.length > 0
            ? this.renderFields(config, [
                {
                  name: "links",
                  selector: {
                    select: {
                      multiple: true,
                      reorder: true,
                      mode: "dropdown",
                      options: this.others.map(({ slug, name }) => ({ value: slug, label: name })),
                    },
                  },
                },
              ])
            : nothing
        }
        <p>${texts.tabs_help}</p>
      </ha-card>
    `;
  }

  private renderFields(data: object, schema: readonly object[]): TemplateResult {
    return html`
      <ha-form
        .hass=${this.hass}
        .data=${data}
        .schema=${schema}
        .computeLabel=${this.label}
        @value-changed=${this.changeFields}
      ></ha-form>
    `;
  }

  private renderList(
    key: ListKey,
    title: string,
    addLabel: string,
    domain: string,
    extra?: TemplateResult,
  ): TemplateResult {
    return html`
      <ha-card>
        <h2>${title}</h2>
        <rp-editor-items
          data-list=${key}
          .hass=${this.hass}
          .texts=${this.texts}
          .items=${this.draft.config[key] ?? []}
          .domain=${domain}
          .addLabel=${addLabel}
          .withColor=${key === "scenes"}
          @items-changed=${this.changeList}
        ></rp-editor-items>
        ${extra ? html`<div class="extra">${extra}</div>` : nothing}
      </ha-card>
    `;
  }

  private get label(): (field: { name: string }) => string {
    const { texts } = this;
    return ({ name }) => texts[name as keyof EditorTexts] ?? name;
  }

  private changeFields(event: CustomEvent<{ value: RoomConfig & { name?: string } }>): void {
    event.stopPropagation();
    const { name = this.draft.name, ...changes } = event.detail.value;
    this.announce({ ...this.draft, name, config: { ...this.draft.config, ...changes } });
  }

  private changeList(event: CustomEvent<readonly DraftItem[]>): void {
    const key = (event.currentTarget as HTMLElement).dataset["list"] as ListKey;
    this.announce({ ...this.draft, config: { ...this.draft.config, [key]: event.detail } });
  }

  private changeLayout(event: CustomEvent<RoomLayout>): void {
    this.announce({ ...this.draft, config: { ...this.draft.config, layout: event.detail } });
  }

  private fill(): void {
    this.dispatchEvent(new CustomEvent("fill-from-area"));
  }

  private announce(draft: RoomDraft): void {
    this.dispatchEvent(new CustomEvent("draft-changed", { detail: draft }));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-form": EditorForm;
  }
}
