import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import type { Room } from "#domain";
import { type Connection, createGateway, type HomeAssistantGateway } from "#gateway";
import { buttonReset, tokens } from "#ui";
import { lightsOf, NEW_PAGE, withSuggestion } from "./draft";
import { createEditorGateway, type EditorGateway, errorCode } from "./editor-gateway";
import type { Hass } from "./hass";
import type { RoomDraft } from "./protocol.generated";
import type { Defaults } from "./shared-config";
import { type EditorTexts, errorText, textsFor } from "./texts";
import "./displays";
import "./form";
import "./global-form";
import "./preview";

const PREVIEW_DELAY_MS = 150;
/** Key of the room that is not saved yet. Slugs cannot contain a space. */
const NEW = "new room";
const PAGE = "new page";
/** Key of the settings for all rooms. */
const GLOBAL = "all rooms";

const EMPTY: RoomDraft = { slug: null, name: "", config: {} };

/** The page in the sidebar on which administrators set up rooms. */
@customElement("room-panels-editor")
export class RoomPanelsEditor extends LitElement {
  static override styles = [
    tokens,
    buttonReset,
    css`
      :host {
        display: block;
        min-height: 100%;
        background: var(--primary-background-color);
        color: var(--primary-text-color);
      }
      header {
        display: flex;
        align-items: center;
        height: var(--header-height, 56px);
        padding: 0 12px;
        font-size: 20px;
      }
      header .toggle {
        margin-left: auto;
      }
      rp-editor-displays {
        margin-bottom: 16px;
      }
      main {
        max-width: 1400px;
        margin: 0 auto;
        padding: 8px 16px 32px;
      }
      .rooms {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-bottom: 16px;
      }
      .room {
        position: relative;
        min-width: 160px;
        padding: 10px 14px;
        overflow: hidden;
        border: 1px solid var(--divider-color);
        border-radius: 12px;
        background: var(--card-background-color);
      }
      .room[aria-current="true"] {
        border-color: var(--primary-color);
      }
      .room.new {
        border-style: dashed;
        color: var(--primary-color);
        text-align: center;
      }
      .room strong,
      .room small {
        display: block;
      }
      .room strong {
        font-weight: 500;
      }
      small {
        color: var(--secondary-text-color);
        font-size: 12px;
      }
      .unsaved {
        color: var(--warning-color);
      }
      .columns {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 512px);
        align-items: start;
        gap: 16px;
      }
      .side {
        position: sticky;
        top: 8px;
        padding: 16px;
      }
      .side h2 {
        margin: 0 0 12px;
        font-size: 18px;
        font-weight: 500;
      }
      .side p {
        margin: 12px 0 0;
        font-size: 13px;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-top: 16px;
      }
      ha-alert {
        display: block;
        margin-top: 12px;
      }
      a {
        color: var(--primary-color);
      }
      @media (max-width: 1000px) {
        .columns {
          grid-template-columns: minmax(0, 1fr);
        }
        .side {
          position: static;
          order: -1;
        }
      }
    `,
  ];

  @property({ attribute: false }) hass!: Hass;
  @property({ type: Boolean }) narrow = false;

  @state() private saved: readonly RoomDraft[] = [];
  /** Changes that are not saved, by slug. Switching rooms does not lose them. */
  @state() private drafts: ReadonlyMap<string, RoomDraft> = new Map();
  @state() private savedDefaults?: Defaults;
  /** Changes to the global settings that are not saved. */
  @state() private changedDefaults?: Defaults;
  @state() private selected = NEW;
  @state() private room?: Room;
  @state() private notice?: { readonly type: "success" | "error"; readonly text: string };
  @state() private isLoaded = false;
  @state() private isDeleting = false;
  @state() private isShowingDisplays = false;

  private connection?: Connection;
  private gateway!: HomeAssistantGateway;
  private editorGateway!: EditorGateway;
  private previewTimer = 0;
  private previewed?: { readonly draft: RoomDraft; readonly defaults: Defaults };

  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("beforeunload", this);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener("beforeunload", this);
    window.clearTimeout(this.previewTimer);
  }

  /** Asks before closing the page while something is not saved. */
  handleEvent(event: Event): void {
    if (this.drafts.size > 0 || this.changedDefaults) event.preventDefault();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("hass") && this.connection !== this.hass.connection) {
      this.connection = this.hass.connection;
      this.gateway = createGateway(this.connection);
      this.editorGateway = createEditorGateway(this.connection);
      void this.load();
    }
  }

  protected override updated(): void {
    this.schedulePreview();
  }

  private get texts(): EditorTexts {
    return textsFor(this.hass.locale.language);
  }

  private get defaults(): Defaults | undefined {
    return this.changedDefaults ?? this.savedDefaults;
  }

  private get hasChanges(): boolean {
    return this.selected === GLOBAL
      ? this.changedDefaults !== undefined
      : this.drafts.has(this.selected);
  }

  private get draft(): RoomDraft {
    return (
      this.drafts.get(this.selected) ??
      this.saved.find((room) => room.slug === this.selected) ??
      (this.selected === PAGE ? NEW_PAGE : EMPTY)
    );
  }

  protected override render(): TemplateResult {
    const { texts, saved } = this;
    return html`
      <header>
        <ha-menu-button .hass=${this.hass} .narrow=${this.narrow}></ha-menu-button>
        Room Panels
        <ha-button
          class="toggle"
          appearance="plain"
          aria-expanded=${this.isShowingDisplays}
          @click=${this.toggleDisplays}
        >
          ${texts.displays}
        </ha-button>
      </header>
      <main>
        ${
          this.isShowingDisplays
            ? html`<rp-editor-displays
                .language=${this.hass.locale.language}
                .texts=${texts}
                .gateway=${this.editorGateway}
              ></rp-editor-displays>`
            : nothing
        }
        <nav class="rooms">
          <button
            class="room"
            aria-current=${this.selected === GLOBAL}
            data-key=${GLOBAL}
            @click=${this.select}
          >
            <strong>${texts.global_title}</strong>
            ${
              this.changedDefaults
                ? html`<small class="unsaved">${texts.unsaved}</small>`
                : html`<small>${texts.global_tile}</small>`
            }
            <rp-ripple></rp-ripple>
          </button>
          ${saved.map((room) => this.renderRoom(room))}
          ${this.renderNew(NEW, texts.new_room, saved.length === 0 && this.isLoaded ? texts.empty : "")}
          ${this.renderNew(PAGE, texts.new_page, texts.new_page_help)}
        </nav>
        <div class="columns">
          ${this.defaults ? this.renderForm(this.defaults) : html`<div></div>`}
          ${this.renderSide()}
        </div>
      </main>
    `;
  }

  private renderForm(defaults: Defaults): TemplateResult {
    const { texts, draft, saved } = this;
    if (this.selected === GLOBAL) {
      return html`<rp-editor-global
        .hass=${this.hass}
        .texts=${texts}
        .defaults=${defaults}
        .rooms=${saved}
        @defaults-changed=${this.changeDefaults}
      ></rp-editor-global>`;
    }
    return html`${keyed(
      this.selected,
      html`<rp-editor-form
        .hass=${this.hass}
        .texts=${texts}
        .draft=${draft}
        .defaults=${defaults}
        .others=${saved.filter((room) => room.slug !== draft.slug)}
        @draft-changed=${this.change}
        @fill-from-area=${this.fillFromArea}
        @notification-test=${this.testNotification}
      ></rp-editor-form>`,
    )}`;
  }

  private renderNew(key: string, title: string, help: string): TemplateResult {
    return html`
      <button
        class="room new"
        aria-current=${this.selected === key}
        data-key=${key}
        @click=${this.select}
      >
        <strong>+ ${title}</strong>
        <small>${help || "\u00a0"}</small>
        <rp-ripple></rp-ripple>
      </button>
    `;
  }

  private renderRoom({ slug, name }: RoomDraft): TemplateResult {
    const key = slug ?? NEW;
    return html`
      <button
        class="room"
        aria-current=${key === this.selected}
        data-key=${key}
        @click=${this.select}
      >
        <strong>${this.drafts.get(key)?.name || name}</strong>
        ${
          this.drafts.has(key)
            ? html`<small class="unsaved">${this.texts.unsaved}</small>`
            : html`<small>/wall/${slug}</small>`
        }
        <rp-ripple></rp-ripple>
      </button>
    `;
  }

  private renderSide(): TemplateResult {
    const { texts, draft, notice, hasChanges } = this;
    const address = draft.slug ? `${location.origin}/wall/${draft.slug}` : undefined;
    return html`
      <ha-card class="side">
        <h2>${texts.preview}</h2>
        <rp-editor-preview
          .texts=${texts}
          .gateway=${this.gateway}
          .room=${this.room}
        ></rp-editor-preview>
        <p>${texts.preview_live}</p>
        <div class="actions">
          <ha-button class="save" ?disabled=${!hasChanges} @click=${this.save}>
            ${texts.save}
          </ha-button>
          ${
            hasChanges
              ? html`<ha-button class="discard" appearance="plain" @click=${this.discard}>
                  ${texts.discard}
                </ha-button>`
              : nothing
          }
          ${
            draft.slug
              ? html`<ha-button
                  class="delete"
                  appearance="plain"
                  variant="danger"
                  @click=${this.deleteRoom}
                >
                  ${this.isDeleting ? texts.delete_confirm : draft.config.is_page ? texts.delete_page : texts.delete}
                </ha-button>`
              : nothing
          }
        </div>
        ${notice ? html`<ha-alert alert-type=${notice.type}>${notice.text}</ha-alert>` : nothing}
        ${
          address
            ? html`<p>
                ${texts.address}:
                <a href=${address} target="_blank" rel="noopener">${address}</a>
              </p>`
            : nothing
        }
      </ha-card>
    `;
  }

  private async load(selected?: string): Promise<void> {
    [this.saved, this.savedDefaults] = await Promise.all([
      this.editorGateway.list(),
      this.editorGateway.defaults(),
    ]);
    this.isLoaded = true;
    this.selected = selected ?? this.saved[0]?.slug ?? NEW;
  }

  private toggleDisplays(): void {
    this.isShowingDisplays = !this.isShowingDisplays;
  }

  private select(event: Event): void {
    this.selected = (event.currentTarget as HTMLElement).dataset["key"] ?? NEW;
    this.notice = undefined;
    this.isDeleting = false;
  }

  private changeDefaults(event: CustomEvent<Defaults>): void {
    this.changedDefaults = event.detail;
    this.notice = undefined;
  }

  private async change(event: CustomEvent<RoomDraft>): Promise<void> {
    const before = this.draft;
    const draft = event.detail;
    this.keep(draft);
    // For a new room, the area is all it takes. Existing ones are only filled on request.
    if (draft.slug === null && draft.config.area && draft.config.area !== before.config.area) {
      await this.fillFromArea();
    }
  }

  private async fillFromArea(): Promise<void> {
    const key = this.selected;
    const { area } = this.draft.config;
    if (!area) return;
    const suggestion = await this.editorGateway.suggest(area);
    // The room may have been changed or left in the meantime.
    if (key === this.selected) this.keep(withSuggestion(this.draft, suggestion));
  }

  private keep(draft: RoomDraft): void {
    this.drafts = new Map(this.drafts).set(this.selected, draft);
    this.notice = undefined;
    this.isDeleting = false;
  }

  private forget(key: string): void {
    const drafts = new Map(this.drafts);
    drafts.delete(key);
    this.drafts = drafts;
  }

  private discard(): void {
    if (this.selected === GLOBAL) this.changedDefaults = undefined;
    else this.forget(this.selected);
    this.notice = undefined;
  }

  private async save(): Promise<void> {
    const { selected: key, changedDefaults } = this;
    await this.attempt(async () => {
      if (key === GLOBAL) {
        if (changedDefaults) await this.editorGateway.saveDefaults(changedDefaults);
        this.changedDefaults = undefined;
        await this.load(GLOBAL);
      } else {
        const slug = await this.editorGateway.save(this.draft);
        this.forget(key);
        await this.load(slug);
      }
      this.notice = { type: "success", text: this.texts.saved };
    });
  }

  private async testNotification(): Promise<void> {
    const { texts, draft } = this;
    const { slug } = draft;
    if (!slug) return;
    await this.attempt(async () => {
      await this.editorGateway.notify(slug, draft.name, texts.notification_test_message);
      this.notice = { type: "success", text: texts.notification_test_sent };
    });
  }

  private async deleteRoom(): Promise<void> {
    const { slug } = this.draft;
    if (!slug) return;
    if (!this.isDeleting) {
      this.isDeleting = true;
      return;
    }
    await this.attempt(async () => {
      await this.editorGateway.remove(slug);
      this.isDeleting = false;
      this.forget(slug);
      await this.load();
    });
  }

  private async attempt(action: () => Promise<void>): Promise<void> {
    try {
      await action();
    } catch (error) {
      this.notice = { type: "error", text: errorText(this.texts, errorCode(error)) };
    }
  }

  /** Shows the global settings, which have no room of their own: the one with the most in it. */
  private get exampleRoom(): RoomDraft {
    const rooms = this.saved.map((room) => this.drafts.get(room.slug ?? NEW) ?? room);
    return rooms.reduce(
      (best, room) => (contentSize(room) > contentSize(best) ? room : best),
      EMPTY,
    );
  }

  private schedulePreview(): void {
    const { defaults, previewed } = this;
    if (!defaults) return;
    const draft = this.selected === GLOBAL ? this.exampleRoom : this.draft;
    if (draft === previewed?.draft && defaults === previewed.defaults) return;
    this.previewed = { draft, defaults };
    window.clearTimeout(this.previewTimer);
    this.previewTimer = window.setTimeout(() => void this.loadPreview(), PREVIEW_DELAY_MS);
  }

  private async loadPreview(): Promise<void> {
    const { previewed } = this;
    if (!previewed) return;
    try {
      const room = await this.editorGateway.preview(previewed.draft, previewed.defaults);
      if (previewed === this.previewed) this.room = room;
    } catch {
      // Something is half typed. Keep showing the last valid state.
    }
  }
}

const contentSize = ({ slug, config }: RoomDraft): number =>
  (slug ? 1 : 0) +
  [config.scenes, lightsOf(config), config.covers].reduce(
    (sum, list) => sum + (list?.length ?? 0),
    0,
  );

declare global {
  interface HTMLElementTagNameMap {
    "room-panels-editor": RoomPanelsEditor;
  }
}
