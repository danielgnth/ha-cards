import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { Screen } from "#shared/domain";
import { entityField, type Field, field, switchField, textField } from "./fields";
import type { Hass } from "./hass";
import {
  DEFAULTS,
  type DraftSection,
  type RoomConfig,
  type RoomDraft,
  type SharedConfig,
  type Sources,
} from "./protocol.generated";
import {
  type Defaults,
  detach,
  effective,
  follow,
  type Group,
  isFollowing,
  pick,
} from "./shared-config";
import type { EditorShared } from "./shared-fields";
import { cardStyles } from "./styles";
import type { EditorTexts } from "./texts";
import "./choice";
import "./fields";
import "./layout";
import "./sections";
import "./shared-fields";

/** What the drawing of the layout sets. */
const LAYOUT: readonly Group[] = ["spacing", "sizes", "clock"];

type FieldName = keyof RoomConfig | "name";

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
      .buttons {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }
      header {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
      }
      header h2 {
        flex: 1;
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

  @property({ attribute: false }) sources!: Sources;
  /** Displays that Home Assistant can turn on and off. */
  @property({ attribute: false }) screens: readonly Screen[] = [];
  @property({ attribute: false }) hass!: Hass;
  @property({ attribute: false }) texts!: EditorTexts;
  @property({ attribute: false }) draft!: RoomDraft;
  /** The global settings, which the room follows where it has none of its own. */
  @property({ attribute: false }) defaults!: Defaults;
  /** Rooms this one can link to. */
  @property({ attribute: false }) others: readonly RoomDraft[] = [];

  protected override render(): TemplateResult {
    const { texts } = this;
    const { config, slug, name } = this.draft;
    const isPage = !!config.is_page;
    return html`
      ${
        slug
          ? html`<h2>${name}</h2>`
          : html`<ha-card>
        ${this.renderFields([...(isPage ? [] : [field("area", { area: {} })]), { ...textField("name"), required: true }])}
        <p>${isPage ? texts.page_help : texts.area_help}</p>
      </ha-card>`
      }
      <rp-editor-sections .texts=${texts} .hass=${this.hass} .sources=${this.sources}
        .sections=${config.sections ?? []} .ignored=${config.ignored ?? []} @sections-changed=${this.changeSections}></rp-editor-sections>
      <details class="panel-options">
        <summary>${texts.panel_options}</summary>
        <ha-card><h2>${texts.general}</h2>
          ${this.renderFields([
            ...(slug
              ? [
                  { ...textField("name"), required: true },
                  ...(isPage ? [] : [field("area", { area: {} })]),
                ]
              : []),
            textField("tab_name"),
            field("icon", { icon: {} }),
            switchField("show_in_sidebar"),
          ])}
          ${this.renderShared("language")}
        </ha-card>
        ${this.renderLayout()}
        <ha-card>${this.renderShared("climate_presets", true)}</ha-card>
        <ha-card>${this.renderShared("tabs", true)}</ha-card>
        ${this.renderNotifications()}
        ${this.renderScreens()}
      </details>`;
  }

  private changeSections({ detail }: CustomEvent<readonly DraftSection[]>): void {
    this.configure({ ...this.draft.config, sections: detail });
  }

  /** One choice for all of it. The drawing only makes sense for settings of its own. */
  private renderLayout(): TemplateResult {
    const { texts } = this;
    const { config } = this.draft;
    const isOwn = LAYOUT.some((group) => !isFollowing(config, group));
    return html`
      <ha-card data-card="layout">
        <header>
          <h2>${texts.layout}</h2>
          <rp-editor-choice
            .label=${texts.layout}
            .options=${[
              { value: "global", label: texts.global },
              { value: "own", label: config.is_page ? texts.own_page : texts.own },
            ]}
            .value=${isOwn ? "own" : "global"}
            @choice-changed=${this.chooseLayout}
          ></rp-editor-choice>
        </header>
        ${
          isOwn
            ? html`<rp-editor-layout
                .texts=${texts}
                .values=${Object.assign({}, ...LAYOUT.map((group) => pick(effective(config, this.defaults, group), group)))}
                @shared-changed=${this.changeLayout}
              ></rp-editor-layout>`
            : nothing
        }
      </ha-card>
    `;
  }

  private chooseLayout({ detail }: CustomEvent<string>): void {
    const { config } = this.draft;
    const isOwn = detail === "own";
    this.configure(
      LAYOUT.reduce(
        (all, group) => (isOwn ? detach(all, this.defaults, group) : follow(all, group)),
        config,
      ),
    );
  }

  private changeLayout({ detail }: CustomEvent<SharedConfig>): void {
    const config = LAYOUT.filter((group) => isFollowing(this.draft.config, group)).reduce(
      (all, group) => detach(all, this.defaults, group),
      this.draft.config,
    );
    this.configure({ ...config, ...detail });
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

  /** Those that say so here, and those on a floor plan, which only the plan can change. */
  private get linkedScreens(): readonly Screen[] {
    const { slug, config } = this.draft;
    return this.screens.filter(({ id, panel, is_placed }) =>
      is_placed ? panel === slug : config.screens?.includes(id),
    );
  }

  private renderScreens(): TemplateResult {
    const { texts, screens } = this;
    const chosen = this.draft.config.screens ?? [];
    const known = new Set(screens.map(({ id }) => id));
    const own = this.sources.areas.find(({ id }) => id === this.draft.config.area)?.name;
    // The one in this room comes first. Many people give all of them the same name.
    const isHere = ({ area }: Screen): number => Number(own !== undefined && area === own);
    const options = [
      ...screens
        .filter(({ is_placed }) => !is_placed)
        .sort((a, b) => isHere(b) - isHere(a))
        .map((screen) => ({ value: screen.id, label: screenLabel(screen) })),
      ...chosen
        .filter((id) => !known.has(id))
        .map((id) => ({ value: id, label: texts.screen_missing })),
    ];
    if (options.length === 0 && screens.length === 0) {
      return html`<ha-card data-card="screens">
        <h2>${texts.wall_display}</h2>
        <p>${texts.screens_none}</p>
      </ha-card>`;
    }
    const select = { select: { mode: "dropdown", multiple: true, options } };
    const placed = this.linkedScreens.filter(({ is_placed }) => is_placed).map(screenLabel);
    return html`
      <ha-card data-card="screens">
        <h2>${texts.wall_display}</h2>
        ${placed.length > 0 ? html`<p>${texts.screens_placed}: <strong>${placed.join(", ")}</strong></p>` : nothing}
        ${options.length > 0 ? this.renderFields([field("screens", select)]) : nothing}
        ${
          this.linkedScreens.length > 0 || chosen.length > 0
            ? this.renderLinked()
            : html`<p>${texts.screens_help}</p>`
        }
      </ha-card>
    `;
  }

  private renderLinked(): TemplateResult {
    const { texts } = this;
    return html`
      <div class="buttons">
        <ha-button appearance="plain" data-button="turn_on" @click=${this.switchScreens}>
          ${texts.screen_test_on}
        </ha-button>
        <ha-button appearance="plain" data-button="turn_off" @click=${this.switchScreens}>
          ${texts.screen_test_off}
        </ha-button>
      </div>
      ${this.renderShared("screen")}
    `;
  }

  private switchScreens(event: Event): void {
    const button = (event.currentTarget as HTMLElement).dataset["button"] as "turn_on" | "turn_off";
    const detail = this.linkedScreens.map((screen) => screen[button]);
    this.dispatchEvent(new CustomEvent("screen-switch", { detail }));
  }

  private renderShared(group: Group, isCard = false): TemplateResult {
    const { config } = this.draft;
    return html`
      <rp-editor-shared
        data-group=${group}
        .hass=${this.hass}
        .texts=${this.texts}
        .group=${group}
        .config=${effective(config, this.defaults, group)}
        .following=${isFollowing(config, group)}
        .isCard=${isCard}
        .isPage=${config.is_page === true}
        .others=${this.others}
        @shared-changed=${this.changeShared}
        @following-changed=${this.changeFollowing}
      ></rp-editor-shared>
    `;
  }

  private renderFields(fields: readonly Field<FieldName>[]): TemplateResult {
    const { name, config } = this.draft;
    return html`
      <rp-editor-fields
        .hass=${this.hass}
        .texts=${this.texts}
        .data=${{ ...DEFAULTS.RoomConfig, ...config, name }}
        .fields=${fields}
        @fields-changed=${this.changeFields}
      ></rp-editor-fields>
    `;
  }

  private changeFields({ detail }: CustomEvent<RoomConfig & { name?: string }>): void {
    const { name = "name" in detail ? "" : this.draft.name, ...changes } = detail;
    this.announce({ ...this.draft, name, config: { ...this.draft.config, ...changes } });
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
}

const screenLabel = ({ name, area }: Screen): string => (area ? `${area} · ${name}` : name);

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-form": EditorForm;
  }
}
