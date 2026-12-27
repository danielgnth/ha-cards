import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import type { Room } from "#shared/domain";
import { type Connection, createGateway, type HomeAssistantGateway } from "#shared/gateway";
import { buttonReset, tokens } from "#shared/ui";
import { createEditorGateway, type EditorGateway, errorCode } from "./editor-gateway";
import type { Hass } from "./hass";
import type { LayoutKey } from "./layout";
import type { RoomDraft } from "./protocol.generated";
import type { Defaults } from "./shared-config";
import { cardStyles } from "./styles";
import { type EditorTexts, errorText, textsFor } from "./texts";
import { GLOBAL_KEY, NEW_PAGE_KEY, NEW_ROOM_KEY, Workspace } from "./workspace";
import "./displays";
import "./form";
import "./global-form";
import "./preview";

const PREVIEW_DELAY_MS = 150;

interface Notice {
  readonly type: "saved" | "success" | "error";
  readonly text: string;
}

/** The page in the sidebar on which administrators set up rooms. */
@customElement("room-panels-editor")
export class RoomPanelsEditor extends LitElement {
  static override styles = [
    tokens,
    buttonReset,
    cardStyles,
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
      .saved {
        align-self: center;
        color: var(--success-color);
        font-weight: 500;
      }
      .unsaved {
        color: var(--warning-color);
      }
      .columns {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, min(46%, 512px));
        align-items: start;
        gap: 16px;
      }
      .side {
        position: sticky;
        top: 8px;
        gap: 12px;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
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

  @property({ type: Boolean }) narrow = false;

  /** The page in the preview, and the key of what it belongs to. */
  @state() private shown?: { readonly key: string; readonly room: Room };
  @state() private notice?: Notice | undefined;
  @state() private isDeleting = false;
  @state() private isShowingDisplays = false;

  private currentHass?: Hass;
  private gateway!: HomeAssistantGateway;
  private editorGateway!: EditorGateway;
  private workspace!: Workspace;
  private previewTimer = 0;
  private previewed?: {
    readonly key: string;
    readonly draft: RoomDraft;
    readonly defaults: Defaults;
  };

  /** New whenever anything in the home changes, which is no reason to draw all forms again. */
  set hass(hass: Hass) {
    const before = this.currentHass;
    this.currentHass = hass;
    if (before?.connection !== hass.connection) this.connect(hass.connection);
    if (before?.locale.language !== hass.locale.language) this.requestUpdate();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("beforeunload", this);
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener("beforeunload", this);
    window.clearTimeout(this.previewTimer);
    this.previewed = undefined;
  }

  /** What comes back after it was left starts nothing. It catches up when it is put back. */
  protected override shouldUpdate(): boolean {
    return this.isConnected;
  }

  /** Asks before closing the page while something is not saved. */
  handleEvent(event: Event): void {
    if (this.workspace.hasChanges) event.preventDefault();
  }

  private connect(connection: Connection): void {
    this.gateway = createGateway(connection);
    this.editorGateway = createEditorGateway(connection);
    this.workspace = new Workspace(this.editorGateway, () => this.requestUpdate());
    void this.attempt(() => this.workspace.load());
  }

  protected override updated(): void {
    this.schedulePreview();
  }

  private get language(): string {
    return this.currentHass?.locale.language ?? "en";
  }

  private get texts(): EditorTexts {
    return textsFor(this.language);
  }

  protected override render(): TemplateResult {
    const { texts, workspace } = this;
    const { defaults, isLoaded, saved } = workspace;
    return html`
      <header>
        <ha-menu-button .hass=${this.currentHass} .narrow=${this.narrow}></ha-menu-button>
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
                .language=${this.language}
                .texts=${texts}
                .gateway=${this.editorGateway}
              ></rp-editor-displays>`
            : nothing
        }
        <nav class="rooms">
          ${this.renderTile(GLOBAL_KEY, texts.global_title, texts.global_tile)}
          ${saved.map(({ slug, name }) =>
            this.renderTile(
              slug ?? NEW_ROOM_KEY,
              workspace.draftOf(slug ?? "").name || name,
              `/wall/${slug}`,
            ),
          )}
          ${this.renderTile(NEW_ROOM_KEY, texts.new_room, isLoaded && saved.length === 0 ? texts.empty : "")}
          ${this.renderTile(NEW_PAGE_KEY, texts.new_page, texts.new_page_help)}
        </nav>
        <div class="columns" @layout-selected=${this.selectLayout}>
          ${defaults ? this.renderForm(defaults) : html`<div></div>`}
          ${this.renderSide()}
        </div>
      </main>
    `;
  }

  private renderForm(defaults: Defaults): TemplateResult {
    const { texts } = this;
    const { draft, saved, selected } = this.workspace;
    if (selected === GLOBAL_KEY) {
      return html`<rp-editor-global
        .hass=${this.currentHass}
        .texts=${texts}
        .defaults=${defaults}
        .rooms=${saved}
        .hasScreens=${this.workspace.screens.length > 0}
        @defaults-changed=${this.changeDefaults}
      ></rp-editor-global>`;
    }
    return html`${keyed(
      selected,
      html`<rp-editor-form
        .hass=${this.currentHass}
        .texts=${texts}
        .draft=${draft}
        .defaults=${defaults}
        .others=${saved.filter((room) => room.slug !== draft.slug)}
        @draft-changed=${this.change}
        .sources=${this.workspace.sources}
        .screens=${this.workspace.screens}
        @screen-switch=${this.switchScreens}
        @notification-test=${this.testNotification}
      ></rp-editor-form>`,
    )}`;
  }

  private renderTile(key: string, title: string, help: string): TemplateResult {
    const { workspace } = this;
    const isNew = key === NEW_ROOM_KEY || key === NEW_PAGE_KEY;
    return html`
      <button
        class="room ${isNew ? "new" : ""}"
        aria-current=${key === workspace.selected}
        data-key=${key}
        @click=${this.select}
      >
        <strong>${isNew ? "+ " : ""}${title}</strong>
        ${
          !isNew && workspace.isChanged(key)
            ? html`<small class="unsaved">${this.texts.unsaved}</small>`
            : html`<small>${help || "\u00a0"}</small>`
        }
        <rp-ripple></rp-ripple>
      </button>
    `;
  }

  private selectLayout({ detail }: CustomEvent<LayoutKey>) {
    this.renderRoot.querySelector("rp-editor-preview")?.select(detail);
  }

  private renderSide(): TemplateResult {
    const { texts, notice, workspace } = this;
    const { draft } = workspace;
    const hasChanges = workspace.isChanged(workspace.selected);
    const isBusy = workspace.isBusy(workspace.selected);
    const address = draft.slug ? `${location.origin}/wall/${draft.slug}` : undefined;
    return html`
      <ha-card class="side">
        <h2>${texts.preview}</h2>
        <rp-editor-preview
          .texts=${texts}
          .gateway=${this.gateway}
          .room=${this.shown?.room}
          .subject=${this.shown?.key ?? ""}
        ></rp-editor-preview>
        <p>${texts.preview_live}</p>
        <div class="actions">
          <ha-button class="save" ?disabled=${!hasChanges || isBusy} @click=${this.save}>
            ${texts.save}
          </ha-button>
          ${
            hasChanges
              ? html`<ha-button class="discard" appearance="plain" @click=${this.discard}>
                  ${texts.discard}
                </ha-button>`
              : nothing
          }
          <span class="saved" role="status">${notice?.type === "saved" ? notice.text : nothing}</span>
          ${
            draft.slug
              ? html`<ha-button
                  class="delete"
                  appearance="plain"
                  variant="danger"
                  ?disabled=${isBusy}
                  @click=${this.deleteRoom}
                >
                  ${this.isDeleting ? texts.delete_confirm : draft.config.is_page ? texts.delete_page : texts.delete}
                </ha-button>`
              : nothing
          }
        </div>
        ${notice && notice.type !== "saved" ? html`<ha-alert alert-type=${notice.type}>${notice.text}</ha-alert>` : nothing}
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

  private toggleDisplays(): void {
    this.isShowingDisplays = !this.isShowingDisplays;
  }

  private select(event: Event): void {
    this.settle();
    this.workspace.select((event.currentTarget as HTMLElement).dataset["key"] ?? NEW_ROOM_KEY);
  }

  private changeDefaults({ detail }: CustomEvent<Defaults>): void {
    this.settle();
    this.workspace.changeDefaults(detail);
  }

  private change({ detail }: CustomEvent<RoomDraft>): void {
    this.settle();
    void this.attempt(() => this.workspace.change(detail));
  }

  private discard(): void {
    this.settle();
    this.workspace.discard();
  }

  private save(): void {
    void this.attempt(async () => {
      const isOpen = await this.workspace.save();
      // Somebody may have gone on typing.
      const isSaved = isOpen && !this.workspace.isChanged(this.workspace.selected);
      if (isSaved) this.notice = { type: "saved", text: this.texts.saved };
    });
  }

  /** What was said or asked is about something from before. */
  private settle(): void {
    this.notice = undefined;
    this.isDeleting = false;
  }

  private async testNotification(): Promise<void> {
    const { texts } = this;
    const { draft } = this.workspace;
    const { slug } = draft;
    if (!slug) return;
    await this.attempt(async () => {
      await this.editorGateway.notify(slug, draft.name, texts.notification_test_message);
      this.notice = { type: "success", text: texts.notification_test_sent };
    });
  }

  private switchScreens({ detail }: CustomEvent<readonly string[]>): void {
    void this.attempt(() => this.editorGateway.press(detail));
  }

  private async deleteRoom(): Promise<void> {
    const { slug } = this.workspace.draft;
    if (!slug) return;
    if (!this.isDeleting) {
      this.isDeleting = true;
      return;
    }
    await this.attempt(async () => {
      await this.workspace.remove(slug);
      this.isDeleting = false;
    });
  }

  private async attempt(action: () => Promise<void>): Promise<void> {
    try {
      await action();
    } catch (error) {
      this.notice = { type: "error", text: errorText(this.texts, errorCode(error)) };
    }
  }

  private schedulePreview(): void {
    const { previewed, workspace } = this;
    const { defaults } = workspace;
    if (!defaults) return;
    const key = workspace.selected;
    const draft = key === GLOBAL_KEY ? workspace.example : workspace.draft;
    const isSame = key === previewed?.key && draft === previewed.draft;
    if (isSame && defaults === previewed.defaults) return;
    this.previewed = { key, draft, defaults };
    window.clearTimeout(this.previewTimer);
    this.previewTimer = window.setTimeout(() => void this.loadPreview(), PREVIEW_DELAY_MS);
  }

  private async loadPreview(): Promise<void> {
    const { previewed } = this;
    if (!previewed) return;
    try {
      const room = await this.editorGateway.preview(previewed.draft, previewed.defaults);
      if (previewed === this.previewed) this.shown = { key: previewed.key, room };
    } catch {
      // Something is half typed. Keep showing the last valid state, but not of another room.
      if (previewed === this.previewed && this.shown?.key !== previewed.key) this.shown = undefined;
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "room-panels-editor": RoomPanelsEditor;
  }
}
