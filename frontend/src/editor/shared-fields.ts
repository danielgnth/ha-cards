import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { completeLayout, type RoomLayout } from "#domain";
import { buttonReset } from "#ui";
import { entityField, type Field, sliderField, switchField } from "./fields";
import type { Hass } from "./hass";
import type { DraftDoorbell, RoomDraft, SharedConfig } from "./protocol.generated";
import { DOORBELL_DOMAINS, LANGUAGES, OPENING_DOMAINS } from "./protocol.generated";
import type { Group } from "./shared-config";
import { cardStyles } from "./styles";
import type { EditorTexts } from "./texts";
import "./fields";
import "./items";
import "./layout";
import "./list";

const PRESETS = ["none", "frost", "eco", "comfort", "boost", "away", "sleep"];

/** Groups that are nothing but a form. */
const FORMS = {
  clock: [switchField("clock")],
  spacing: [
    sliderField("top_spacing", "px", [0, 40, 2]),
    sliderField("section_spacing", "px", [0, 40, 2]),
    sliderField("popup_spacing", "px", [0, 120, 2]),
  ],
  sizes: [
    sliderField("button_size", "px", [24, 72, 2]),
    sliderField("tab_size", "px", [24, 72, 2]),
  ],
} satisfies Partial<Record<Group, readonly Field[]>>;

/**
 * One group of settings that exist globally and for each room. Fires
 * `shared-changed` with the changed fields, and `following-changed` with whether
 * the room should follow the global settings.
 */
@customElement("rp-editor-shared")
export class EditorShared extends LitElement {
  static override styles = [
    buttonReset,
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
      .choice {
        display: flex;
        padding: 2px;
        border-radius: 18px;
        background: var(--rp-control);
      }
      .choice button {
        position: relative;
        height: 32px;
        padding: 0 14px;
        overflow: hidden;
        border-radius: 16px;
        color: var(--secondary-text-color);
        font-size: 13px;
        font-weight: 500;
      }
      .choice button[aria-checked="true"] {
        background: var(--primary-color);
        color: var(--text-primary-color, #ffffff);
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
      <div class="choice" role="radiogroup" aria-label=${title}>
        ${this.renderChoice(true, texts.global)}
        ${this.renderChoice(false, this.isPage ? texts.own_page : texts.own)}
      </div>
    `;
  }

  private renderChoice(following: boolean, label: string): TemplateResult {
    return html`
      <button
        role="radio"
        aria-checked=${following === this.following}
        data-following=${following}
        @click=${this.choose}
      >
        ${label}<rp-ripple></rp-ripple>
      </button>
    `;
  }

  private renderGroup(): TemplateResult {
    const { config, group, texts } = this;
    switch (group) {
      case "clock":
        return this.renderFields(FORMS.clock);
      case "spacing":
        return html`${this.renderFields(FORMS.spacing)}
          <p>${texts.spacing_help}</p>`;
      case "sizes":
        return html`${this.renderFields(FORMS.sizes)}
          <p>${texts.sizes_help}</p>`;
      case "language":
        return html`${this.renderFields([this.languageField])}
          <p>${texts.language_help}</p>`;
      case "layout":
        return html`
          <rp-editor-layout
            .texts=${texts}
            .layout=${completeLayout(config.layout)}
            @layout-changed=${this.changeLayout}
          ></rp-editor-layout>
          <p>${texts.layout_help}</p>
        `;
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
    }
  }

  private renderPresets(): TemplateResult {
    const { climate_presets: chosen = [] } = this.config;
    const options = PRESETS.filter((preset) => !chosen.includes(preset));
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
      ${this.renderFields([
        sliderField("openings_after", "min", [0, 60, 5]),
        ...(config.openings_after
          ? [
              {
                name: "openings_ignored",
                selector: { entity: { multiple: true, filter: { domain: OPENING_DOMAINS } } },
              },
            ]
          : []),
      ])}
      <rp-editor-items
        data-list="doorbells"
        .hass=${this.hass}
        .texts=${texts}
        .items=${config.doorbells ?? []}
        .domain=${DOORBELL_DOMAINS}
        .addLabel=${texts.add_doorbell}
        .withCamera=${true}
        @items-changed=${this.changeDoorbells}
      ></rp-editor-items>
      ${this.renderFields([
        switchField("announce"),
        ...(config.announce ? [entityField("tts_engine", { domain: "tts" })] : []),
      ])}
      <p>${texts.notifications_help}</p>
    `;
  }

  private get languageField(): Field {
    const names = { system: this.texts.language_system, de: "Deutsch", en: "English" };
    const options = LANGUAGES.map((value) => ({ value, label: names[value] }));
    return {
      name: "language",
      required: true,
      selector: { select: { mode: "dropdown", options } },
    };
  }

  private renderFields(fields: readonly Field[]): TemplateResult {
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

  private choose(event: Event): void {
    const detail = (event.currentTarget as HTMLElement).dataset["following"] === "true";
    if (detail === this.following) return;
    this.dispatchEvent(new CustomEvent("following-changed", { detail }));
  }

  private changeFields({ detail }: CustomEvent<SharedConfig>): void {
    this.announce(detail);
  }

  private changeLayout({ detail }: CustomEvent<RoomLayout>): void {
    this.announce({ layout: detail });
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
