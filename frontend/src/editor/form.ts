import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { HOUSE_ACTIONS, STATUS_CHECKS } from "#domain";
import { isAreaList, withItems, withLighting } from "./draft";
import { entityField, type Field, sliderField, switchField, textField } from "./fields";
import type { Hass } from "./hass";
import type {
  DraftHeating,
  DraftItem,
  DraftLighting,
  RoomConfig,
  RoomDraft,
  SharedConfig,
} from "./protocol.generated";
import { ACTION_DOMAINS, COVER_ACTION_DOMAINS } from "./protocol.generated";
import { type Defaults, detach, follow, type Group, isFollowing } from "./shared-config";
import type { EditorShared } from "./shared-fields";
import { cardStyles } from "./styles";
import type { EditorTexts } from "./texts";
import "./fields";
import "./heating";
import "./items";
import "./lighting";
import "./shared-fields";

/** What the lists of entities differ in. */
const LISTS = {
  scenes: { domain: ["scene"], add: "add_scene", withColor: true },
  covers: { domain: ["cover"], add: "add_cover", withColor: false },
  cover_actions: { domain: COVER_ACTION_DOMAINS, add: "add_cover_action", withColor: false },
  actions: { domain: ACTION_DOMAINS, add: "add_action", withColor: true },
  cameras: { domain: ["camera"], add: "add_camera", withColor: false },
} as const;

/** Shown for what a room does not set. The integration has the same defaults. */
const SHOWN = { show_in_sidebar: true, battery_below: 20 };

/** Everything that can be set for a room. Fires `draft-changed` with the new draft. */
@customElement("rp-editor-form")
export class EditorForm extends LitElement {
  static override styles = [
    cardStyles,
    css`
      :host {
        display: flex;
        flex-direction: column;
        gap: 16px;
      }
      ha-card > ha-button {
        align-self: flex-start;
      }
      summary {
        padding: 12px 16px;
        border: 1px dashed var(--divider-color);
        border-radius: 12px;
        color: var(--secondary-text-color);
        cursor: pointer;
      }
      details > ha-card {
        margin-top: 16px;
      }
    `,
  ];

  @property({ attribute: false }) hass!: Hass;
  @property({ attribute: false }) texts!: EditorTexts;
  @property({ attribute: false }) draft!: RoomDraft;
  /** The global settings, which the room follows where it has none of its own. */
  @property({ attribute: false }) defaults!: Defaults;
  /** Rooms this one can link to. */
  @property({ attribute: false }) others: readonly RoomDraft[] = [];

  protected override render(): TemplateResult {
    const { texts } = this;
    const isPage = this.draft.config.is_page === true;
    return html`
      ${this.renderGeneral(isPage)} ${isPage ? this.renderHouse() : nothing}
      <ha-card>
        <h2>${texts.layout}</h2>
        ${this.renderShared("layout")} ${this.renderShared("spacing")}
        ${this.renderShared("sizes")} ${this.renderShared("clock")}
      </ha-card>
      ${isPage ? nothing : this.renderRoom()}
      <ha-card>${this.renderShared("tabs", true)}</ha-card>
      ${this.renderNotifications()}
      <details>
        <summary>${isPage ? texts.more_page : texts.more_room}</summary>
        ${isPage ? this.renderRoom() : this.renderHouse()}
      </details>
    `;
  }

  private renderGeneral(isPage: boolean): TemplateResult {
    const { texts, draft } = this;
    const hasArea = Boolean(draft.config.area);
    return html`
      <ha-card>
        <h2>${texts.general}</h2>
        ${this.renderFields([
          { ...textField("name"), required: true },
          ...(isPage ? [] : [{ name: "area", selector: { area: {} } }]),
          textField("tab_name"),
          { name: "icon", selector: { icon: {} } },
          switchField("show_in_sidebar"),
        ])}
        ${
          hasArea && !isPage
            ? html`<ha-button appearance="plain" @click=${this.fill}>${texts.area_fill}</ha-button>`
            : nothing
        }
        <p>${isPage ? texts.page_help : hasArea ? texts.area_removed : texts.area_help}</p>
        ${this.renderShared("language")}
      </ha-card>
    `;
  }

  /** What concerns the whole house. */
  private renderHouse(): TemplateResult {
    const { texts } = this;
    const hasBatteries = this.draft.config.status?.includes("batteries");
    return html`
      <ha-card>
        <h2>${texts.actions}</h2>
        <p>${texts.actions_help}</p>
        ${this.renderList("actions")}
        ${this.renderFields([this.choiceField("house_actions", HOUSE_ACTIONS)])}
      </ha-card>
      <ha-card>
        <h2>${texts.status}</h2>
        ${this.renderFields([
          { ...this.choiceField("status", STATUS_CHECKS), label: "status_checks" },
          ...(hasBatteries ? [sliderField("battery_below", "%", [5, 50, 5])] : []),
          { name: "status_ignored", selector: { entity: { multiple: true } } },
        ])}
      </ha-card>
      <ha-card>
        <h2>${texts.cameras}</h2>
        ${this.renderList("cameras")}
      </ha-card>
    `;
  }

  /** What concerns a single room. */
  private renderRoom(): TemplateResult {
    const { texts, hass } = this;
    const { config } = this.draft;
    return html`
      <ha-card>
        <h2>${texts.scenes}</h2>
        ${this.renderList("scenes")}
      </ha-card>
      <ha-card>
        <h2>${texts.lights}</h2>
        <rp-editor-lighting
          .hass=${hass}
          .texts=${texts}
          .sections=${config.lighting ?? []}
          @sections-changed=${this.changeLighting}
        ></rp-editor-lighting>
      </ha-card>
      <ha-card>
        <h2>${texts.covers}</h2>
        ${this.renderList("covers")} ${this.renderFields([switchField("covers_collapsed")])}
        <h3>${texts.cover_actions}</h3>
        <p>${texts.cover_actions_help}</p>
        ${this.renderList("cover_actions")}
        ${this.renderFields([
          {
            name: "cover_targets",
            selector: { entity: { multiple: true, filter: { domain: "cover" } } },
          },
        ])}
      </ha-card>
      <ha-card>
        <h2>${texts.heating}</h2>
        <rp-editor-heating
          .hass=${hass}
          .texts=${texts}
          .sections=${config.heating ?? []}
          .hasArea=${config.is_page !== true}
          @sections-changed=${this.changeHeating}
        ></rp-editor-heating>
        ${this.renderShared("climate_presets")}
      </ha-card>
    `;
  }

  private renderNotifications(): TemplateResult {
    return html`
      <ha-card data-card="notifications">
        ${this.renderShared("notifications", true)}
        ${this.renderFields([entityField("media_player", { domain: "media_player" })])}
        ${
          this.draft.slug
            ? html`<ha-button appearance="plain" @click=${this.test}>
                ${this.texts.notification_test}
              </ha-button>`
            : nothing
        }
      </ha-card>
    `;
  }

  private renderShared(group: Group, isCard = false): TemplateResult {
    const { config } = this.draft;
    return html`
      <rp-editor-shared
        data-group=${group}
        .hass=${this.hass}
        .texts=${this.texts}
        .group=${group}
        .config=${{ ...this.defaults, ...config }}
        .following=${isFollowing(config, group)}
        .isCard=${isCard}
        .isPage=${config.is_page === true}
        .others=${this.others}
        @shared-changed=${this.changeShared}
        @following-changed=${this.changeFollowing}
      ></rp-editor-shared>
    `;
  }

  private renderFields(fields: readonly Field[]): TemplateResult {
    const { name, config } = this.draft;
    return html`
      <rp-editor-fields
        .hass=${this.hass}
        .texts=${this.texts}
        .data=${{ ...SHOWN, ...config, name }}
        .fields=${fields}
        @fields-changed=${this.changeFields}
      ></rp-editor-fields>
    `;
  }

  private renderList(key: keyof typeof LISTS): TemplateResult {
    const { add, domain, withColor } = LISTS[key];
    return html`
      <rp-editor-items
        data-list=${key}
        .hass=${this.hass}
        .texts=${this.texts}
        .items=${this.draft.config[key] ?? []}
        .domain=${domain}
        .addLabel=${this.texts[add]}
        .withColor=${withColor}
        @items-changed=${this.changeList}
      ></rp-editor-items>
    `;
  }

  /** Several of a few things. Their texts begin with the name of the field. */
  private choiceField(name: "house_actions" | "status", values: readonly string[]): Field {
    const options = values.map((value) => ({
      value,
      label: this.texts[`${name}_${value}` as keyof EditorTexts],
    }));
    return { name, selector: { select: { multiple: true, mode: "list", options } } };
  }

  private changeFields({ detail }: CustomEvent<RoomConfig & { name?: string }>): void {
    const { name = this.draft.name, ...changes } = detail;
    this.announce({ ...this.draft, name, config: { ...this.draft.config, ...changes } });
  }

  private changeList(event: CustomEvent<readonly DraftItem[]>): void {
    const key = (event.currentTarget as HTMLElement).dataset["list"] as keyof typeof LISTS;
    const { config } = this.draft;
    this.configure(
      isAreaList(key) ? withItems(config, key, event.detail) : { ...config, [key]: event.detail },
    );
  }

  private changeLighting({ detail }: CustomEvent<readonly DraftLighting[]>): void {
    this.configure(withLighting(this.draft.config, detail));
  }

  private changeHeating({ detail }: CustomEvent<readonly DraftHeating[]>): void {
    this.configure({ ...this.draft.config, heating: detail });
  }

  private changeShared({ detail }: CustomEvent<SharedConfig>): void {
    this.configure({ ...this.draft.config, ...detail });
  }

  private changeFollowing(event: CustomEvent<boolean>): void {
    const { group } = event.currentTarget as EditorShared;
    const { config } = this.draft;
    this.configure(event.detail ? follow(config, group) : detach(config, this.defaults, group));
  }

  private configure(config: RoomConfig): void {
    this.announce({ ...this.draft, config });
  }

  private announce(detail: RoomDraft): void {
    this.dispatchEvent(new CustomEvent("draft-changed", { detail }));
  }

  private test(): void {
    this.dispatchEvent(new CustomEvent("notification-test"));
  }

  private fill(): void {
    this.dispatchEvent(new CustomEvent("fill-from-area"));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-form": EditorForm;
  }
}
