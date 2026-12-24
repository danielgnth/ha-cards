import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { DraftItem, RoomConfig, RoomDraft } from "./draft";
import type { Hass } from "./hass";
import {
  type Defaults,
  detach,
  follow,
  type Group,
  isFollowing,
  type SharedConfig,
} from "./shared-config";
import type { EditorShared } from "./shared-fields";
import type { EditorTexts } from "./texts";
import "./items";
import "./shared-fields";

type ListKey = "scenes" | "lights" | "covers";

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
    .extra,
    ha-form + rp-editor-shared,
    rp-editor-shared + rp-editor-shared {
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
  /** The global settings, which the room follows where it has none of its own. */
  @property({ attribute: false }) defaults!: Defaults;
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
        ${this.renderShared("layout")} ${this.renderShared("spacing")}
        ${this.renderShared("clock")}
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
          ...["temperature", "humidity"].map((name) => ({
            name,
            selector: { entity: { filter: { domain: "sensor", device_class: name } } },
          })),
        ])}
        ${this.renderShared("climate_presets")}
      </ha-card>
      <ha-card>${this.renderShared("tabs")}</ha-card>
    `;
  }

  private renderShared(group: Group): TemplateResult {
    const { config } = this.draft;
    return html`
      <rp-editor-shared
        data-group=${group}
        .hass=${this.hass}
        .texts=${this.texts}
        .group=${group}
        .config=${config}
        .following=${isFollowing(config, group)}
        .others=${this.others}
        @shared-changed=${this.changeShared}
        @following-changed=${this.changeFollowing}
      ></rp-editor-shared>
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

  private changeShared(event: CustomEvent<SharedConfig>): void {
    this.announce({ ...this.draft, config: { ...this.draft.config, ...event.detail } });
  }

  private changeFollowing(event: CustomEvent<boolean>): void {
    const { group } = event.currentTarget as EditorShared;
    const { config } = this.draft;
    this.announce({
      ...this.draft,
      config: event.detail ? follow(config, group) : detach(config, this.defaults, group),
    });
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
