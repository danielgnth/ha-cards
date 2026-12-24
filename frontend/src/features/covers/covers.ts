import {
  mdiArrowDown,
  mdiArrowUp,
  mdiChevronRight,
  mdiWindowShutter,
  mdiWindowShutterOpen,
} from "@mdi/js";
import { css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, query, state } from "lit/decorators.js";
import { type CoverCommand, displayName, type RoomCover, type RoomEntity } from "#domain";
import { LazyPopup, RoomElement } from "#session";
import { buttonReset } from "#ui";
import { CoverMoves } from "./cover-moves";
import type { CoverTile } from "./cover-tile";
import "./cover-tile";
import type { CoverDialog } from "./dialog/cover-dialog";

/** How much the buttons leave out to fit next to the heading. */
const Fit = { full: 0, short: 1, icons: 2, allIcons: 3 } as const;

@customElement("rp-covers")
export class Covers extends RoomElement {
  static override styles = [
    buttonReset,
    css`
      :host {
        display: block;
      }
      .covers {
        display: flex;
        flex-wrap: wrap;
        gap: var(--rp-gap);
      }
      rp-cover-tile {
        flex: 1 1 200px;
        min-width: 0;
      }
      /* Always one line, see "fit". */
      .bar {
        display: flex;
        min-width: 0;
        gap: 6px;
        overflow: hidden;
      }
      /* As high as every heading, so that it does not push the sections apart. */
      .chip {
        position: relative;
        display: flex;
        flex: none;
        align-items: center;
        justify-content: center;
        gap: 6px;
        box-sizing: border-box;
        min-width: 40px;
        height: 32px;
        padding: 0 12px;
        overflow: hidden;
        border-radius: 16px;
        background: var(--rp-accent-surface);
        color: var(--rp-accent);
        font-size: 13px;
        font-weight: 500;
        --rp-icon-size: 16px;
        --rp-ripple-color: var(--rp-accent);
      }
      .chip span {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .tight .chip {
        flex-shrink: 1;
      }
      .title {
        display: flex;
        flex: 1 0 auto;
        align-items: center;
        gap: 10px;
        min-height: 32px;
        font-size: 14px;
        font-weight: 500;
      }
    `,
  ];

  @state() private fit: number = Fit.full;
  @query(".bar") private readonly bar?: HTMLElement;
  private width = 0;
  private selected?: RoomCover;
  private readonly moves = new CoverMoves(this);
  private readonly popup = new LazyPopup(this, () => import("./dialog/cover-dialog"));
  /** All covers, for a room that shows only the heading. */
  private readonly list = new LazyPopup(this, () => import("#popup"));
  private readonly resizeObserver = new ResizeObserver(() => {
    if (this.offsetWidth !== this.width) this.fit = Fit.full;
    this.requestUpdate();
  });

  override connectedCallback(): void {
    super.connectedCallback();
    this.resizeObserver.observe(this);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.resizeObserver.disconnect();
  }

  /** The tiles watch their own cover. */
  protected override entityIds(): readonly string[] {
    return this.session.room.cover_actions.map((action) => action.entity);
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    this.moves.use(this.session.entities);
    if (changed.has("session")) this.fit = Fit.full;
  }

  /** Shortens the buttons step by step, all before anything is painted. */
  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    this.width = this.offsetWidth;
    const { bar, fit } = this;
    if (bar && fit < Fit.allIcons && bar.scrollWidth > bar.clientWidth + 1) this.fit = fit + 1;
  }

  protected override render(): TemplateResult {
    const { room, localize } = this.session;
    const title = localize.text("cover.title");
    const isCollapsed = room.covers_collapsed && room.covers.length > 0;
    return html`
      <rp-section .icon=${mdiWindowShutterOpen} .heading=${title}>
        ${isCollapsed ? this.renderTitle(title) : nothing}
        <div class="bar ${this.fit === Fit.allIcons ? "tight" : ""}" slot="actions">
          ${this.renderMoveAll(isCollapsed)}
          ${room.cover_actions.map((action) => this.renderAction(action))}
        </div>
        ${isCollapsed ? nothing : this.renderCovers()}
      </rp-section>
      ${
        this.list.isOpen && isCollapsed
          ? html`<rp-popup
              .compact=${true}
              .heading=${title}
              .closeLabel=${localize.text("popup.close")}
              @closed=${this.closeList}
            >
              ${this.renderCovers()}
            </rp-popup>`
          : nothing
      }
      ${
        this.popup.isOpen && this.selected
          ? html`<rp-cover-dialog
              .session=${this.session}
              .cover=${this.selected}
              .move=${this.moves.get(this.selected.entity)}
              @cover-command=${this.command}
              @cover-position=${this.setPosition}
              @closed=${this.close}
            ></rp-cover-dialog>`
          : nothing
      }
    `;
  }

  private renderTitle(title: string): TemplateResult {
    return html`
      <button class="title" slot="title" aria-haspopup="dialog" @click=${this.expand}>
        ${title}<rp-icon .path=${mdiChevronRight}></rp-icon>
      </button>
    `;
  }

  private renderCovers(): TemplateResult {
    return html`
      <div class="covers">
        ${this.session.room.covers.map(
          (cover) =>
            html`<rp-cover-tile
              .session=${this.session}
              .cover=${cover}
              .move=${this.moves.get(cover.entity)}
              @cover-selected=${this.open}
              @cover-command=${this.command}
            ></rp-cover-tile>`,
        )}
      </div>
    `;
  }

  /** A single cover needs these only if its card, which has the same, is not shown. */
  private renderMoveAll(isCollapsed: boolean): TemplateResult | typeof nothing {
    const { covers, cover_targets } = this.session.room;
    const isSingle = covers.length <= 1 && cover_targets.length === 1;
    if (cover_targets.length === 0 || (isSingle && !isCollapsed)) return nothing;
    return html`
      ${this.renderMove("close", mdiWindowShutter, isSingle)}
      ${this.renderMove("open", mdiWindowShutterOpen, isSingle)}
    `;
  }

  private renderMove(command: "open" | "close", icon: string, isSingle: boolean): TemplateResult {
    const { localize } = this.session;
    const short = localize.text(`cover.${command}`);
    const label = isSingle ? short : localize.text(`cover.${command}_all`);
    const hasText = this.fit < Fit.icons;
    // On their own, the two shutters look too much alike.
    const arrow = command === "open" ? mdiArrowUp : mdiArrowDown;
    return html`
      <button class="chip" aria-label=${label} data-command=${command} @click=${this.commandAll}>
        <rp-icon .path=${hasText ? icon : arrow}></rp-icon>
        ${hasText ? html`<span>${this.fit === Fit.full ? label : short}</span>` : nothing}
        <rp-ripple></rp-ripple>
      </button>
    `;
  }

  private renderAction(action: RoomEntity): TemplateResult {
    const { entity, icon } = action;
    const name = displayName(action, this.entity(entity));
    return html`
      <button class="chip" aria-label=${name} data-entity=${entity} @click=${this.activate}>
        ${icon ? html`<rp-icon .path=${icon}></rp-icon>` : nothing}
        ${icon && this.fit === Fit.allIcons ? nothing : html`<span>${name}</span>`}
        <rp-ripple></rp-ripple>
      </button>
    `;
  }

  private expand(): void {
    const [first, second] = this.session.room.covers;
    if (second) {
      void this.list.open();
    } else {
      this.selected = first;
      void this.popup.open();
    }
  }

  private closeList(): void {
    this.list.close();
  }

  private open(event: Event): void {
    this.selected = (event.currentTarget as CoverTile).cover;
    void this.popup.open();
  }

  private close(): void {
    this.popup.close();
  }

  private activate(event: Event): void {
    const { entity } = (event.currentTarget as HTMLElement).dataset;
    if (entity) void this.session.actions.activate(entity);
  }

  private command(event: CustomEvent<CoverCommand>): void {
    this.send([(event.currentTarget as CoverTile | CoverDialog).cover.entity], event.detail);
  }

  private commandAll(event: Event): void {
    const command = (event.currentTarget as HTMLElement).dataset["command"] as CoverCommand;
    this.send(this.session.room.cover_targets, command);
  }

  private send(entityIds: readonly string[], command: CoverCommand): void {
    const action = this.session.actions.commandCovers(entityIds, command);
    const target = command === "stop" ? undefined : command === "open" ? 100 : 0;
    for (const entityId of entityIds) this.moves.send(entityId, target, action);
  }

  private setPosition(event: CustomEvent<number>): void {
    const { entity } = (event.currentTarget as CoverDialog).cover;
    const action = this.session.actions.setCoverPosition(entity, event.detail);
    this.moves.send(entity, event.detail, action);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-covers": Covers;
  }
}
