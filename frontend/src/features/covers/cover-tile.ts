import { mdiArrowDown, mdiArrowUp, mdiStop, mdiWindowShutter, mdiWindowShutterOpen } from "@mdi/js";
import { css, html, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import {
  type CoverCommand,
  type CoverView,
  coverView,
  displayName,
  type RoomEntity,
} from "#domain";
import type { MessageKey } from "#i18n";
import { RoomElement } from "#session";
import { buttonReset, cardSurface } from "#ui";

const STATUS_TEXT: Record<CoverView["status"], MessageKey> = {
  open: "cover.state_open",
  closed: "cover.closed",
  opening: "cover.opening",
  closing: "cover.closing",
  unavailable: "state.unavailable",
};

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
        padding: 12px 10px;
      }
      .summary {
        display: flex;
        align-items: center;
        gap: 10px;
        margin-bottom: 14px;
      }
      .icon {
        display: flex;
        padding: 8px;
        border-radius: 50%;
        background: var(--rp-control);
        color: var(--rp-text-muted);
        transition:
          background-color 180ms ease-in-out,
          color 180ms ease-in-out;
        --rp-icon-size: 20px;
      }
      .icon.open {
        background: var(--rp-accent-surface);
        color: var(--rp-accent);
      }
      .text {
        min-width: 0;
      }
      .name {
        overflow: hidden;
        font-size: 14px;
        font-weight: 500;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .status {
        font-size: 12px;
      }
      .controls {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 10px;
      }
      .controls button {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
        height: 44px;
        overflow: hidden;
        border-radius: 10px;
        background: var(--rp-control);
        transition:
          color 180ms ease-in-out,
          opacity 180ms ease-in-out;
        --rp-icon-size: 20px;
      }
      .controls button:disabled {
        color: var(--rp-text-muted);
        opacity: 0.55;
      }
    `,
  ];

  @property({ attribute: false }) cover!: RoomEntity;

  protected override entityIds(): readonly string[] {
    return [this.cover.entity];
  }

  protected override render(): TemplateResult {
    const { localize } = this.session;
    const entity = this.entity(this.cover.entity);
    const view = coverView(entity);
    const isClosed = view.status === "closed" || view.status === "unavailable";
    const isPartial = view.position !== undefined && view.position > 0 && view.position < 100;
    return html`
      <div class="card">
        <div class="summary">
          <span class="icon ${isClosed ? "" : "open"}">
            <rp-icon
              .path=${this.cover.icon ?? (isClosed ? mdiWindowShutter : mdiWindowShutterOpen)}
            ></rp-icon>
          </span>
          <div class="text">
            <div class="name">${displayName(this.cover, entity)}</div>
            <div class="status">
              ${localize.text(STATUS_TEXT[view.status])}${isPartial && view.position !== undefined ? ` · ${localize.percent(view.position)}` : ""}
            </div>
          </div>
        </div>
        <div class="controls">
          ${this.renderButton("open", mdiArrowUp, view.canOpen)}
          ${this.renderButton("stop", mdiStop, view.canStop)}
          ${this.renderButton("close", mdiArrowDown, view.canClose)}
        </div>
      </div>
    `;
  }

  private renderButton(command: CoverCommand, icon: string, enabled: boolean): TemplateResult {
    return html`
      <button
        aria-label=${this.session.localize.text(`cover.${command}`)}
        data-command=${command}
        ?disabled=${!enabled}
        @click=${this.command}
      >
        <rp-icon .path=${icon}></rp-icon><rp-ripple></rp-ripple>
      </button>
    `;
  }

  private command(event: Event): void {
    const command = (event.currentTarget as HTMLElement).dataset["command"] as CoverCommand;
    void this.session.actions.commandCovers([this.cover.entity], command);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-cover-tile": CoverTile;
  }
}
