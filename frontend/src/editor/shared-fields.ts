import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { completeLayout, type RoomLayout } from "#domain";
import { buttonReset } from "#ui";
import type { RoomDraft } from "./draft";
import type { DraftDoorbell } from "./draft-items";
import type { Hass } from "./hass";
import type { Group, SharedConfig } from "./shared-config";
import type { EditorTexts } from "./texts";
import "./items";
import "./layout";

/** Must match `DOORBELL_DOMAINS` of the integration. */
const DOORBELL_DOMAINS = ["binary_sensor", "event", "input_button"];
const PRESETS = ["none", "frost", "eco", "comfort", "boost", "away", "sleep"];

const pixelField = (name: keyof SharedConfig, max: number, min = 0): object => ({
  name,
  selector: { number: { min, max, step: 2, mode: "slider", unit_of_measurement: "px" } },
});
const TAB_NAMES_FIELD = { name: "tab_names", selector: { boolean: {} } };
const SPACING_FIELDS = [
  pixelField("top_spacing", 40),
  pixelField("section_spacing", 40),
  pixelField("popup_spacing", 120),
];
const SIZE_FIELDS = [pixelField("button_size", 72, 24), pixelField("tab_size", 72, 24)];

/**
 * One group of settings that exist globally and for each room. Fires
 * `shared-changed` with the changed fields, and `following-changed` with whether
 * the room should follow the global settings.
 */
@customElement("rp-editor-shared")
export class EditorShared extends LitElement {
  static override styles = [
    buttonReset,
    css`
      :host {
        display: block;
      }
      header {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        min-height: 36px;
      }
      h3 {
        flex: 1;
        margin: 0;
        font-size: 14px;
        font-weight: 500;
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
      .fields {
        display: flex;
        flex-direction: column;
        gap: 16px;
        margin-top: 8px;
      }
      p {
        margin: -8px 0 0;
        color: var(--secondary-text-color);
        font-size: 13px;
      }
    `,
  ];

  @property({ attribute: false }) hass!: Hass;
  @property({ attribute: false }) texts!: EditorTexts;
  @property({ attribute: false }) group!: Group;
  @property({ attribute: false }) config: SharedConfig = {};
  /** `undefined` for the global settings themselves, which have nothing to follow. */
  @property({ attribute: false }) following?: boolean;
  @property({ attribute: false }) isPage = false;
  /** Rooms that can be tabs. */
  @property({ attribute: false }) others: readonly RoomDraft[] = [];

  protected override render(): TemplateResult {
    const { texts, group, following } = this;
    return html`
      <header>
        <h3>${texts[`group_${group}`]}</h3>
        ${
          following === undefined
            ? nothing
            : html`<div class="choice" role="radiogroup" aria-label=${texts[`group_${group}`]}>
                ${this.renderChoice(true, texts.global)} ${this.renderChoice(false, this.isPage ? texts.own_page : texts.own)}
              </div>`
        }
      </header>
      ${following ? nothing : html`<div class="fields">${this.renderFields()}</div>`}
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

  private renderFields(): TemplateResult {
    const { texts } = this;
    switch (this.group) {
      case "language":
        return html`${this.renderForm([this.languageField])}
          <p>${texts.language_help}</p>`;
      case "clock":
        return this.renderForm([{ name: "clock", selector: { boolean: {} } }]);
      case "layout":
        return html`
          <rp-editor-layout
            .texts=${texts}
            .layout=${completeLayout(this.config.layout)}
            @layout-changed=${this.changeLayout}
          ></rp-editor-layout>
          <p>${texts.layout_help}</p>
        `;
      case "spacing":
        return html`${this.renderForm(SPACING_FIELDS)}
          <p>${texts.spacing_help}</p>`;
      case "sizes":
        return html`${this.renderForm(SIZE_FIELDS)}
          <p>${texts.sizes_help}</p>`;
      case "climate_presets":
        return this.renderForm([
          {
            name: "climate_presets",
            selector: {
              select: { options: PRESETS, multiple: true, custom_value: true, reorder: true },
            },
          },
        ]);
      case "notifications":
        return this.renderNotifications();
      case "tabs":
        return html`
          ${this.others.length > 0 ? this.renderForm([this.linksField, TAB_NAMES_FIELD]) : nothing}
          <p>${texts.tabs_help}</p>
        `;
    }
  }

  private renderNotifications(): TemplateResult {
    const { texts, config } = this;
    return html`
      ${this.renderForm([
        {
          name: "openings_after",
          selector: {
            number: { min: 0, max: 60, step: 5, mode: "slider", unit_of_measurement: "min" },
          },
        },
        ...(config.openings_after
          ? [
              {
                name: "openings_ignored",
                selector: {
                  entity: { multiple: true, filter: { domain: ["binary_sensor", "cover"] } },
                },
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
      ${this.renderForm([
        { name: "announce", selector: { boolean: {} } },
        ...(config.announce
          ? [{ name: "tts_engine", selector: { entity: { filter: { domain: "tts" } } } }]
          : []),
      ])}
      <p>${texts.notifications_help}</p>
    `;
  }

  private changeDoorbells(event: CustomEvent<readonly DraftDoorbell[]>): void {
    this.announce({ doorbells: event.detail });
  }

  private get languageField(): object {
    const options = [
      { value: "system", label: this.texts.language_system },
      { value: "de", label: "Deutsch" },
      { value: "en", label: "English" },
    ];
    return {
      name: "language",
      required: true,
      selector: { select: { mode: "dropdown", options } },
    };
  }

  private get linksField(): object {
    const options = this.others.map(({ slug, name }) => ({ value: slug, label: name }));
    return {
      name: "links",
      selector: { select: { multiple: true, reorder: true, mode: "dropdown", options } },
    };
  }

  private renderForm(schema: readonly object[]): TemplateResult {
    return html`
      <ha-form
        .hass=${this.hass}
        .data=${this.config}
        .schema=${schema}
        .computeLabel=${this.label}
        @value-changed=${this.changeFields}
      ></ha-form>
    `;
  }

  private get label(): (field: { name: string }) => string {
    const { texts } = this;
    return ({ name }) => texts[name as keyof EditorTexts] ?? name;
  }

  private choose(event: Event): void {
    const detail = (event.currentTarget as HTMLElement).dataset["following"] === "true";
    if (detail === this.following) return;
    this.dispatchEvent(new CustomEvent("following-changed", { detail }));
  }

  private changeFields(event: CustomEvent<{ value: SharedConfig }>): void {
    event.stopPropagation();
    // Forms return everything they were given, also what others may change.
    const { value } = event.detail;
    const changes = Object.entries(value).filter(
      ([key, field]) => field !== this.config[key as keyof SharedConfig],
    );
    this.announce(Object.fromEntries(changes));
  }

  private changeLayout(event: CustomEvent<RoomLayout>): void {
    this.announce({ layout: event.detail });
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
