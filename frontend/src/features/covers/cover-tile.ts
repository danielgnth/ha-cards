import { mdiArrowDown, mdiArrowUp, mdiStop } from "@mdi/js";
import { css, html, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { type CoverCommand, type CoverView, coverView, displayName, type RoomCover } from "#domain";
import { RoomElement } from "#session";
import { buttonReset, cardSurface } from "#ui";
import { STATUS_TEXT } from "./status";

/** How long a shutter that never reports moving may need to get there. */
const LONGEST_MOVE_MS = 30_000;

/**
 * A shutter in one line. The card itself shows the position, and its buttons become
 * a large stop button while the shutter moves. Fires `cover-selected` to open the
 * popup.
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
      .position,
      .surface {
        position: absolute;
        inset: 0;
      }
      .position {
        border-right: 2px solid var(--rp-accent);
        background: var(--rp-accent-surface);
        transform: translate3d(calc(var(--openness) * 1% - 100%), 0, 0);
        transition: transform 400ms ease-out;
        pointer-events: none;
      }
      .position.full {
        border-color: transparent;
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
        /* Opaque, to stay readable on the position behind it. */
        background: #2b2d30;
        color: #e1e1e1;
        font-size: 13px;
        font-weight: 500;
        transition: color 180ms ease-in-out;
        --rp-icon-size: 20px;
      }
      .command:disabled {
        color: rgba(225, 225, 225, 0.35);
      }
      .stop {
        width: 90px;
        border: 1px solid var(--rp-accent);
        color: var(--rp-accent);
      }
    `,
  ];

  @property({ attribute: false }) cover!: RoomCover;

  /** Set while a command may still be moving a shutter that does not say so. */
  @state() private sentTo?: number;
  private sentTimer = 0;
  private wasMoving = false;

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.forgetCommand();
  }

  protected override entityIds(): readonly string[] {
    return [this.cover.entity];
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    const view = this.view;
    const hasArrived = view.position !== undefined && view.position === this.sentTo;
    const hasStopped = this.wasMoving && !view.isMoving;
    if (hasArrived || hasStopped || changed.has("cover")) this.forgetCommand();
    this.wasMoving = view.isMoving;
  }

  private get view(): CoverView {
    return coverView(this.entity(this.cover.entity));
  }

  protected override render(): TemplateResult {
    const { localize } = this.session;
    const { view } = this;
    const name = displayName(this.cover, this.entity(this.cover.entity));
    const { position } = view;
    const isPartial = position !== undefined && position > 0 && position < 100;
    const status = `${localize.text(STATUS_TEXT[view.status])}${
      isPartial ? ` · ${localize.percent(position)}` : ""
    }`;
    const canStop = view.canStop && (view.isMoving || this.sentTo !== undefined);
    return html`
      <div class="card ${view.isMoving ? "moving" : ""}">
        <div
          class="position ${view.openness === 100 ? "full" : ""}"
          style="--openness:${view.openness ?? 0}"
        ></div>
        <button
          class="surface"
          aria-label="${name}, ${status}"
          aria-haspopup="dialog"
          @click=${this.select}
        >
          <rp-ripple></rp-ripple>
        </button>
        <div class="text">
          <div class="name">${name}</div>
          <div class="status">${status}</div>
        </div>
        ${
          canStop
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
    const command = (event.currentTarget as HTMLElement).dataset["command"] as CoverCommand;
    this.forgetCommand();
    if (command !== "stop") {
      this.sentTo = command === "open" ? 100 : 0;
      this.sentTimer = window.setTimeout(() => this.forgetCommand(), LONGEST_MOVE_MS);
    }
    void this.session.actions.commandCovers([this.cover.entity], command).then((isSent) => {
      if (!isSent) this.forgetCommand();
    });
  }

  private forgetCommand(): void {
    window.clearTimeout(this.sentTimer);
    this.sentTo = undefined;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-cover-tile": CoverTile;
  }
}
