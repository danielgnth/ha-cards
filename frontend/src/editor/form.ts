import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import {
  type AreaList,
  type DraftHeating,
  type DraftLighting,
  type RoomConfig,
  type RoomDraft,
  withItems,
  withLighting,
} from "./draft";
import type { DraftItem } from "./draft-items";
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
import "./heating";
import "./items";
import "./lighting";
import "./shared-fields";

type ListKey = AreaList | "cover_actions" | "actions" | "cameras";

/** Must match `ACTION_DOMAINS` of the integration. */
const ACTION_DOMAINS = [
  "automation",
  "button",
  "fan",
  "input_boolean",
  "input_button",
  "light",
  "scene",
  "script",
  "switch",
];
const HOUSE_ACTIONS = ["lights_off", "covers_close", "covers_open"] as const;
const STATUS_CHECKS = ["batteries", "openings", "locks", "alarms", "lights", "updates"] as const;

/** Must match `COVER_ACTION_DOMAINS` of the integration. */
const COVER_ACTION_DOMAINS = ["automation", "button", "input_button", "scene", "script"];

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
    h3 {
      margin: 0;
      font-size: 14px;
      font-weight: 500;
    }
    h3 + p {
      margin: 4px 0 12px;
    }
    .extra,
    p + rp-editor-shared,
    ha-button + rp-editor-shared,
    rp-editor-heating + rp-editor-shared,
    ha-form + rp-editor-shared,
    rp-editor-shared + rp-editor-shared {
      margin-top: 16px;
    }
    .intro {
      margin: 0 0 12px;
    }
    details,
    details[open] {
      display: flex;
      flex-direction: column;
      gap: 16px;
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
    const { texts } = this;
    const isPage = this.draft.config.is_page === true;
    return html`
      ${this.renderGeneral(isPage)}
      ${isPage ? this.renderHouse() : nothing}
      <ha-card>
        <h2>${texts.layout}</h2>
        ${this.renderShared("layout")} ${this.renderShared("spacing")}
        ${this.renderShared("sizes")}
        ${this.renderShared("clock")}
      </ha-card>
      ${isPage ? nothing : this.renderRoom()}
      <ha-card>${this.renderShared("tabs")}</ha-card>
      ${this.renderNotifications()}
      <details>
        <summary>${isPage ? texts.more_page : texts.more_room}</summary>
        ${isPage ? this.renderRoom() : this.renderHouse()}
      </details>
    `;
  }

  private renderGeneral(isPage: boolean): TemplateResult {
    const { texts, draft } = this;
    const { config } = draft;
    return html`
      <ha-card>
        <h2>${texts.general}</h2>
        ${this.renderFields({ name: draft.name, show_in_sidebar: true, ...config }, [
          { name: "name", required: true, selector: { text: {} } },
          ...(isPage ? [] : [{ name: "area", selector: { area: {} } }]),
          { name: "tab_name", selector: { text: {} } },
          { name: "icon", selector: { icon: {} } },
          { name: "show_in_sidebar", selector: { boolean: {} } },
        ])}
        ${
          isPage
            ? html`<p>${texts.page_help}</p>`
            : config.area
              ? html`<ha-button class="extra" appearance="plain" @click=${this.fill}>
                    ${texts.area_fill}
                  </ha-button>
                  <p>${texts.area_removed}</p>`
              : html`<p>${texts.area_help}</p>`
        }
        ${this.renderShared("language")}
      </ha-card>
    `;
  }

  /** What concerns the whole house. */
  private renderHouse(): TemplateResult {
    const { texts } = this;
    const { config } = this.draft;
    const choice = (name: string, values: readonly string[]): object => ({
      name,
      selector: {
        select: {
          multiple: true,
          mode: "list",
          options: values.map((value) => ({
            value,
            label: texts[`${name}_${value}` as keyof EditorTexts],
          })),
        },
      },
    });
    return html`
      <ha-card>
        <h2>${texts.actions}</h2>
        <p class="intro">${texts.actions_help}</p>
        ${this.renderList("actions", texts.add_action, ACTION_DOMAINS)}
        <div class="extra">
          ${this.renderFields(config, [choice("house_actions", HOUSE_ACTIONS)])}
        </div>
      </ha-card>
      <ha-card>
        <h2>${texts.status}</h2>
        ${this.renderFields({ battery_below: 20, ...config }, [
          choice("status", STATUS_CHECKS),
          ...(config.status?.includes("batteries")
            ? [
                {
                  name: "battery_below",
                  selector: {
                    number: { min: 5, max: 50, step: 5, mode: "slider", unit_of_measurement: "%" },
                  },
                },
              ]
            : []),
          { name: "status_ignored", selector: { entity: { multiple: true } } },
        ])}
      </ha-card>
      <ha-card>
        <h2>${texts.cameras}</h2>
        ${this.renderList("cameras", texts.add_camera, "camera")}
      </ha-card>
    `;
  }

  private renderRoom(): TemplateResult {
    const { texts } = this;
    const { config } = this.draft;
    return html`
      <ha-card>
        <h2>${texts.scenes}</h2>
        ${this.renderList("scenes", texts.add_scene, "scene")}
      </ha-card>
      <ha-card>
        <h2>${texts.lights}</h2>
        <rp-editor-lighting
          .hass=${this.hass}
          .texts=${texts}
          .sections=${config.lighting ?? []}
          @sections-changed=${this.changeLighting}
        ></rp-editor-lighting>
      </ha-card>
      <ha-card>
        <h2>${texts.covers}</h2>
        ${this.renderList("covers", texts.add_cover, "cover")}
        <div class="extra">
          ${this.renderFields(config, [{ name: "covers_collapsed", selector: { boolean: {} } }])}
        </div>
        <div class="extra">
          <h3>${texts.cover_actions}</h3>
          <p>${texts.cover_actions_help}</p>
          ${this.renderList("cover_actions", texts.add_cover_action, COVER_ACTION_DOMAINS)}
        </div>
        <div class="extra">
          ${this.renderFields(config, [
            {
              name: "cover_targets",
              selector: { entity: { multiple: true, filter: { domain: "cover" } } },
            },
          ])}
        </div>
      </ha-card>
      <ha-card>
        <h2>${texts.heating}</h2>
        <rp-editor-heating
          .hass=${this.hass}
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
    const { texts, draft } = this;
    return html`
      <ha-card data-card="notifications">
        ${this.renderShared("notifications")}
        <div class="extra">
          ${this.renderFields(draft.config, [
            {
              name: "media_player",
              selector: { entity: { filter: { domain: "media_player" } } },
            },
          ])}
        </div>
        ${
          draft.slug
            ? html`<ha-button class="extra" appearance="plain" @click=${this.test}>
                ${texts.notification_test}
              </ha-button>`
            : nothing
        }
      </ha-card>
    `;
  }

  private test(): void {
    this.dispatchEvent(new CustomEvent("notification-test"));
  }

  private renderShared(group: Group): TemplateResult {
    const { config } = this.draft;
    return html`
      <rp-editor-shared
        data-group=${group}
        .hass=${this.hass}
        .texts=${this.texts}
        .group=${group}
        .config=${{ ...this.defaults, ...config }}
        .following=${isFollowing(config, group)}
        .isPage=${config.is_page === true}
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
    addLabel: string,
    domain: string | readonly string[],
  ): TemplateResult {
    return html`
      <rp-editor-items
        data-list=${key}
        .hass=${this.hass}
        .texts=${this.texts}
        .items=${this.draft.config[key] ?? []}
        .domain=${domain}
        .addLabel=${addLabel}
        .withColor=${key === "scenes" || key === "actions"}
        @items-changed=${this.changeList}
      ></rp-editor-items>
    `;
  }

  private get label(): (field: { name: string }) => string {
    const { texts } = this;
    return ({ name }) =>
      name === "status" ? texts.status_checks : (texts[name as keyof EditorTexts] ?? name);
  }

  private changeFields(event: CustomEvent<{ value: RoomConfig & { name?: string } }>): void {
    event.stopPropagation();
    const { name = this.draft.name, ...changes } = event.detail.value;
    this.announce({ ...this.draft, name, config: { ...this.draft.config, ...changes } });
  }

  private changeList(event: CustomEvent<readonly DraftItem[]>): void {
    const key = (event.currentTarget as HTMLElement).dataset["list"] as ListKey;
    const { config } = this.draft;
    this.announce({
      ...this.draft,
      config:
        key === "scenes" || key === "covers"
          ? withItems(config, key, event.detail)
          : { ...config, [key]: event.detail },
    });
  }

  private changeLighting(event: CustomEvent<readonly DraftLighting[]>): void {
    this.announce({ ...this.draft, config: withLighting(this.draft.config, event.detail) });
  }

  private changeHeating(event: CustomEvent<readonly DraftHeating[]>): void {
    this.announce({ ...this.draft, config: { ...this.draft.config, heating: event.detail } });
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
