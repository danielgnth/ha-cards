import { mdiArrowDown, mdiArrowUp, mdiWindowShutter, mdiWindowShutterOpen } from "@mdi/js";
import { css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { type CoverCommand, displayName, type RoomCover, type RoomSection } from "#shared/domain";
import { compactPopup, LazyPopup, RoomElement } from "#shared/session";
import type { BarButton } from "#shared/ui";
import "#shared/ui";
import { CoverMoves } from "./cover-moves";
import type { CoverTile } from "./cover-tile";
import "./cover-tile";
import type { CoverDialog } from "./dialog/cover-dialog";

@customElement("rp-covers")
export class Covers extends RoomElement {
  @property({ attribute: false }) section!: Extract<RoomSection, { kind: "covers" }>;
  static override styles = css`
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
  `;

  private readonly moves = new CoverMoves(this);
  private readonly popup = new LazyPopup<string>(
    this,
    () => import("./dialog/cover-dialog"),
    (id) => this.find(id) !== undefined,
  );
  /** All covers, for a room that shows only the heading. */
  private readonly list = new LazyPopup<true>(
    this,
    () => import("#shared/popup"),
    () => this.isCollapsed,
  );

  /** The tiles watch their own cover. */
  protected override entityIds(): readonly string[] {
    return this.section.cover_actions.map((action) => action.entity);
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    this.moves.use(this.session.entities);
  }

  protected override render(): TemplateResult {
    const { localize } = this.session;
    const title = this.section.name ?? localize.text("cover.title");
    const selected = this.find(this.popup.subject);
    const { isCollapsed } = this;
    return html`
      <rp-section
        .icon=${mdiWindowShutterOpen}
        .heading=${title}
        .opensPopup=${isCollapsed}
        @heading-pressed=${this.expand}
      >
        <rp-button-bar
          slot="actions"
          .buttons=${[...this.moveButtons(isCollapsed), ...this.actionButtons()]}
          @button-pressed=${this.press}
        ></rp-button-bar>
        ${isCollapsed ? nothing : this.renderCovers()}
      </rp-section>
      ${
        this.list.subject
          ? compactPopup(this.list, title, localize.text("popup.close"), this.renderCovers())
          : nothing
      }
      ${
        selected
          ? html`<rp-cover-dialog
              .session=${this.session}
              .cover=${selected}
              .move=${this.moves.get(selected.entity)}
              @cover-command=${this.command}
              @cover-position=${this.setPosition}
              @closed=${this.popup}
            ></rp-cover-dialog>`
          : nothing
      }
    `;
  }

  private get isCollapsed(): boolean {
    const { covers, covers_collapsed } = this.section;
    return covers_collapsed && covers.length > 0;
  }

  private renderCovers(): TemplateResult {
    return html`
      <div class="covers">
        ${this.section.covers.map(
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
  private moveButtons(isCollapsed: boolean): readonly BarButton[] {
    const { localize } = this.session;
    const [shown, ...others] = this.section.covers;
    const [target, ...more] = this.section.cover_targets;
    const isSingle = others.length + more.length === 0;
    // They may move another one than is shown, such as a slower variant of it.
    const hasSame = isSingle && !isCollapsed && shown?.entity === target;
    if (!target || hasSame) return [];
    const button = (key: "open" | "close", icon: string, sign: string): BarButton => {
      const short = localize.text(`cover.${key}`);
      // On their own, the two shutters look too much alike.
      return {
        key,
        icon,
        sign,
        short,
        label: isSingle ? short : localize.text(`cover.${key}_all`),
      };
    };
    return [
      button("close", mdiWindowShutter, mdiArrowDown),
      button("open", mdiWindowShutterOpen, mdiArrowUp),
    ];
  }

  private actionButtons(): readonly BarButton[] {
    return this.section.cover_actions.map((action) => ({
      key: action.entity,
      icon: action.icon,
      accent: action.accent,
      label: displayName(action, this.entity(action.entity)),
    }));
  }

  private press({ detail }: CustomEvent<string>): void {
    const { actions } = this.session;
    if (detail === "open" || detail === "close") this.send(this.section.cover_targets, detail);
    else void actions.activate(detail);
  }

  private expand(): void {
    const [first, second] = this.section.covers;
    if (second) void this.list.open(true);
    else if (first) void this.popup.open(first.entity);
  }

  private open(event: Event): void {
    void this.popup.open((event.currentTarget as CoverTile).cover.entity);
  }

  private find(id: string | undefined): RoomCover | undefined {
    return this.section.covers.find(({ entity }) => entity === id);
  }

  private command(event: CustomEvent<CoverCommand>): void {
    this.send([(event.currentTarget as CoverTile | CoverDialog).cover.entity], event.detail);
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
