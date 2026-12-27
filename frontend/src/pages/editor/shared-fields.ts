import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { CLIMATE_PRESETS } from "#shared/domain";
import { entitiesField, entityField, type Field, field, switchField } from "./fields";
import type { Hass } from "./hass";
import {
  type DraftDoorbell,
  LANGUAGES,
  OPENING_DOMAINS,
  type RoomDraft,
  type SharedConfig,
} from "./protocol.generated";
import type { Group } from "./shared-config";
import { cardStyles } from "./styles";
import type { EditorTexts } from "./texts";
import "./choice";
import "./fields";
import "./items";
import "./list";
import "./notification-controls";

/**
 * One group of settings that exist globally and for each room. Fires
 * `shared-changed` with the changed fields, and `following-changed` with whether
 * the room should follow the global settings.
 */
@customElement("rp-editor-shared")
export class EditorShared extends LitElement {
  static override styles = [
    cardStyles,
    css`
      :host {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      header {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        min-height: 36px;
      }
      h2,
      h3 {
        flex: 1;
      }
      .times {
        display: flex;
        flex-wrap: wrap;
        gap: 12px;
      }
    `,
  ];

  @property({ attribute: false }) hass!: Hass;
  @property({ attribute: false }) texts!: EditorTexts;
  @property({ attribute: false }) group!: Group;
  @property({ attribute: false }) config: SharedConfig = {};
  /** `undefined` for the global settings themselves, which have nothing to follow. */
  @property({ attribute: false }) following?: boolean;
  /** Whether it is all there is in its card, whose heading it has then. */
  @property({ attribute: false }) isCard = false;
  @property({ attribute: false }) isPage = false;
  /** Rooms that can be tabs. */
  @property({ attribute: false }) others: readonly RoomDraft[] = [];

  protected override render(): TemplateResult {
    const { following, isCard } = this;
    const title = this.texts[`group_${this.group}`];
    return html`
      <header>
        ${isCard ? html`<h2>${title}</h2>` : html`<h3>${title}</h3>`}
        ${following === undefined ? nothing : this.renderChoices(title)}
      </header>
      ${following ? nothing : this.renderGroup()}
    `;
  }

  private renderChoices(title: string): TemplateResult {
    const { texts } = this;
    return html`
      <rp-editor-choice
        .label=${title}
        .options=${[
          { value: "global", label: texts.global },
          { value: "own", label: this.isPage ? texts.own_page : texts.own },
        ]}
        .value=${this.following ? "global" : "own"}
        @choice-changed=${this.choose}
      ></rp-editor-choice>
    `;
  }

  private renderGroup(): TemplateResult | typeof nothing {
    const { group, texts } = this;
    switch (group) {
      case "clock":
      case "spacing":
      case "sizes":
        return nothing;
      case "language":
        return html`${this.renderFields([this.languageField])}
          <p>${texts.language_help}</p>`;
      case "climate_presets":
        return html`
          ${this.renderPresets()}
          <p>${texts.climate_presets_help}</p>
        `;
      case "tabs":
        return html`
          ${this.others.length > 0 ? this.renderTabs() : nothing}
          <p>${texts.tabs_help}</p>
        `;
      case "notifications":
        return this.renderNotifications();
      case "screen":
        return this.renderScreen();
    }
  }

  private renderPresets(): TemplateResult {
    const { climate_presets: chosen = [] } = this.config;
    const options = CLIMATE_PRESETS.filter((preset) => !chosen.includes(preset));
    return html`
      <rp-editor-list
        data-list="climate_presets"
        .hass=${this.hass}
        .texts=${this.texts}
        .rows=${chosen.map((preset) => ({ key: preset, title: preset }))}
        .addLabel=${this.texts.add_preset}
        .addSelector=${{ select: { mode: "dropdown", custom_value: true, options } }}
        @keys-changed=${this.changePresets}
      ></rp-editor-list>
    `;
  }

  private renderTabs(): TemplateResult {
    const { links = [] } = this.config;
    const names = new Map(this.others.map(({ slug, name }) => [slug, name]));
    const options = this.others
      .filter(({ slug }) => slug && !links.includes(slug))
      .map(({ slug, name }) => ({ value: slug, label: name }));
    return html`
      <rp-editor-list
        data-list="links"
        .hass=${this.hass}
        .texts=${this.texts}
        .rows=${links
          .filter((slug) => names.has(slug))
          .map((slug) => ({ key: slug, title: names.get(slug), subtitle: `/wall/${slug}` }))}
        .addLabel=${this.texts.add_tab}
        .addSelector=${options.length > 0 ? { select: { mode: "dropdown", options } } : undefined}
        @keys-changed=${this.changeTabs}
      ></rp-editor-list>
      ${this.renderFields([switchField("tab_names")])}
    `;
  }

  private renderNotifications(): TemplateResult {
    const { texts, config } = this;
    return html`
      <rp-notification-controls .texts=${texts} .config=${config} @shared-changed=${this.changeFields}></rp-notification-controls>
      ${config.openings_after ? this.renderFields([entitiesField("openings_ignored", OPENING_DOMAINS)]) : nothing}
      <rp-editor-items
        data-list="doorbells"
        .hass=${this.hass}
        .texts=${texts}
        .kind=${"doorbells"}
        .items=${config.doorbells ?? []}
        @items-changed=${this.changeDoorbells}
      ></rp-editor-items>
      ${this.renderFields([switchField("announce")])}
      ${
        config.announce
          ? html`
        <rp-notification-controls .volume=${true} .texts=${texts} .config=${config} @shared-changed=${this.changeFields}></rp-notification-controls>
        ${this.renderFields([entityField("tts_engine", { domain: "tts" })])}`
          : nothing
      }
      <p>${texts.notifications_help}</p>
    `;
  }

  private renderScreen(): TemplateResult {
    const time = { time: { no_second: true } };
    const switches = [
      "screen_notifications",
      "screen_approach",
      "screen_away",
      "screen_night",
    ] as const;
    // One form for each, as those of Home Assistant are far apart within one.
    return html`
      <div>${switches.map((name) => this.renderFields([switchField(name)]))}</div>
      ${
        this.config.screen_night
          ? html`<div class="times">
              ${this.renderFields([field("screen_night_from", time, "start")])}
              ${this.renderFields([field("screen_night_until", time, "end")])}
            </div>`
          : nothing
      }
      <p>${this.texts.screen_help}</p>
    `;
  }

  private get languageField(): Field<keyof SharedConfig> {
    const names = { system: this.texts.language_system, de: "Deutsch", en: "English" };
    const options = LANGUAGES.map((value) => ({ value, label: names[value] }));
    return { ...field("language", { select: { mode: "dropdown", options } }), required: true };
  }

  private renderFields(fields: readonly Field<keyof SharedConfig>[]): TemplateResult {
    return html`
      <rp-editor-fields
        .hass=${this.hass}
        .texts=${this.texts}
        .data=${this.config}
        .fields=${fields}
        @fields-changed=${this.changeFields}
      ></rp-editor-fields>
    `;
  }

  private choose({ detail }: CustomEvent<string>): void {
    this.dispatchEvent(new CustomEvent("following-changed", { detail: detail === "global" }));
  }

  private changeFields({ detail }: CustomEvent<SharedConfig>): void {
    this.announce(detail);
  }

  private changePresets({ detail }: CustomEvent<readonly string[]>): void {
    this.announce({ climate_presets: detail });
  }

  private changeTabs({ detail }: CustomEvent<readonly string[]>): void {
    this.announce({ links: detail });
  }

  private changeDoorbells({ detail }: CustomEvent<readonly DraftDoorbell[]>): void {
    this.announce({ doorbells: detail });
  }

  private announce(detail: SharedConfig): void {
    this.dispatchEvent(new CustomEvent("shared-changed", { detail }));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-shared": EditorShared;
  }
}
