import { mdiArrowDown, mdiArrowUp, mdiStop } from "@mdi/js";
import { css, html, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import {
  type CoverCommand,
  type CoverMove,
  coverView,
  displayName,
  type RoomCover,
  withMove,
} from "#shared/domain";
import { RoomElement } from "#shared/session";
import { buttonReset, cardSurface } from "#shared/ui";
import { isPartial, STATUS_TEXT } from "./status";

/**
 * A shutter in one line. Its buttons become a large stop button while it moves.
 * Fires `cover-selected` to open the popup, and `cover-command`.
 */
@customElement("rp-cover-tile")
export class CoverTile extends RoomElement {
  static override styles = [
    buttonReset,
    cardSurface,
    css`
      :host {
        display: block;
        contain: content;
      }
      .card {
        position: relative;
        display: flex;
        align-items: center;
        gap: 6px;
        height: 60px;
        padding-right: 7px;
        overflow: hidden;
      }
      .surface {
        position: absolute;
        inset: 0;
      }
      .text {
        position: relative;
        flex: 1;
        min-width: 0;
        padding-left: 12px;
        pointer-events: none;
      }
      .name,
      .status {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .name rp-icon {
        --rp-icon-size: 1em;
        margin-right: 4px;
        vertical-align: middle;
      }
      .name {
        font-size: 14px;
        font-weight: 500;
      }
      .status {
        font-size: 12px;
      }
      .moving .status {
        color: var(--rp-accent);
      }
      .command {
        position: relative;
        display: flex;
        flex: none;
        align-items: center;
        justify-content: center;
        gap: 6px;
        box-sizing: border-box;
        width: 42px;
        height: 44px;
        overflow: hidden;
        border-radius: 10px;
        background: var(--rp-control);
        font-size: 13px;
        font-weight: 500;
        transition: color 180ms ease-in-out;
        --rp-icon-size: 20px;
      }
      .command:disabled {
        color: var(--rp-text-muted);
        opacity: 0.5;
      }
      .stop {
        width: 90px;
        border: 1px solid var(--rp-accent);
        color: var(--rp-accent);
      }
    `,
  ];

  @property({ attribute: false }) cover!: RoomCover;

  /** The command that is being carried out. */
  @property({ attribute: false }) move?: CoverMove;

  protected override entityIds(): readonly string[] {
    return [this.cover.entity];
  }

  protected override render(): TemplateResult {
    const { localize } = this.session;
    const entity = this.entity(this.cover.entity);
    const view = withMove(coverView(entity), this.move);
    const name = displayName(this.cover, entity);
    const { position, target } = view;
    const place =
      target === undefined
        ? isPartial(position) && ` · ${localize.percent(position)}`
        : isPartial(target) && ` → ${localize.percent(target)}`;
    const status = `${localize.text(STATUS_TEXT[view.status])}${place || ""}`;
    return html`
      <div class="card ${view.isMoving ? "moving" : ""}">
        <button
          class="surface"
          aria-label="${name}, ${status}"
          aria-haspopup="dialog"
          @click=${this.select}
        >
          <rp-ripple></rp-ripple>
        </button>
        <div class="text">
          <div class="name" style=${this.cover.accent ? `color:${this.cover.accent}` : nothing}>${this.cover.icon ? html`<rp-icon .path=${this.cover.icon}></rp-icon>` : nothing}${name}</div>
          <div class="status">${status}</div>
        </div>
        ${
          view.canStop && view.isMoving
            ? html`<button class="command stop" data-command="stop" @click=${this.command}>
                <rp-icon .path=${mdiStop}></rp-icon>${localize.text("cover.stop")}
                <rp-ripple></rp-ripple>
              </button>`
            : html`${this.renderMove("open", mdiArrowUp, view.canOpen)}
              ${this.renderMove("close", mdiArrowDown, view.canClose)}`
        }
      </div>
    `;
  }

  private renderMove(command: CoverCommand, icon: string, enabled: boolean): TemplateResult {
    return html`
      <button
        class="command"
        aria-label=${this.session.localize.text(`cover.${command}`)}
        data-command=${command}
        ?disabled=${!enabled}
        @click=${this.command}
      >
        <rp-icon .path=${icon}></rp-icon><rp-ripple></rp-ripple>
      </button>
    `;
  }

  private select(): void {
    this.dispatchEvent(new CustomEvent("cover-selected"));
  }

  private command(event: Event): void {
    const detail = (event.currentTarget as HTMLElement).dataset["command"] as CoverCommand;
    this.dispatchEvent(new CustomEvent("cover-command", { detail }));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-cover-tile": CoverTile;
  }
}
