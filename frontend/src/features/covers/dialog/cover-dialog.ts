import { mdiArrowDown, mdiArrowUp, mdiStop } from "@mdi/js";
import { css, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  type CoverCommand,
  type CoverMove,
  type CoverView,
  coverPositions,
  coverView,
  displayName,
  type RoomCover,
  withMove,
} from "#domain";
import { RoomElement } from "#session";
import { buttonReset } from "#ui";
import "#popup";
import { isPartial, positionText, STATUS_TEXT } from "../status";
import "./window";

/**
 * The popup of a shutter: positions, the window and commands next to each other, as
 * high as the display allows. Fires `cover-command` and `cover-position`, and
 * `closed` for the owner to remove it.
 */
@customElement("rp-cover-dialog")
export class CoverDialog extends RoomElement {
  static override styles = [
    buttonReset,
    css`
      p {
        margin: 0;
        text-align: center;
      }
      .state {
        font-size: 36px;
        line-height: 1.2;
        transition: color 180ms ease-in-out;
      }
      .state.chosen {
        color: var(--rp-accent);
      }
      .changed {
        margin-bottom: 20px;
        padding: 4px 0;
        font-size: 16px;
        font-weight: 500;
      }
      .controls {
        display: flex;
        justify-content: center;
        gap: 12px;
        height: min(50vh, 520px);
        min-height: 240px;
      }
      .column {
        display: flex;
        flex: none;
        flex-direction: column;
        gap: 8px;
        width: 88px;
      }
      rp-cover-window {
        flex: 1;
        min-width: 0;
        max-width: 340px;
      }
      .column button {
        position: relative;
        display: flex;
        flex: 1;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 4px;
        min-height: 0;
        overflow: hidden;
        border-radius: 20px;
        background: var(--rp-control);
        font-size: 13px;
        font-weight: 500;
        transition:
          background-color 180ms ease-in-out,
          color 180ms ease-in-out,
          opacity 180ms ease-in-out;
        --rp-icon-size: 26px;
      }
      .column button:disabled {
        opacity: 0.4;
      }
      .positions button {
        font-size: 16px;
      }
      .positions button[aria-pressed="true"] {
        background: var(--rp-accent);
        color: #ffffff;
      }
      @media (max-height: 500px) {
        .state {
          font-size: 28px;
        }
        .changed {
          margin-bottom: 8px;
          padding: 0;
          font-size: 14px;
        }
        /* What the rest of the popup leaves. */
        .controls {
          height: max(160px, calc(100vh - var(--rp-popup-space, 24px) - 142px));
          min-height: 0;
        }
      }
    `,
  ];

  @property({ attribute: false }) cover!: RoomCover;

  /** The command that is being carried out. */
  @property({ attribute: false }) move?: CoverMove;

  /** Follows the finger on the window. */
  @state() private dragged?: number;

  private clock = 0;

  override connectedCallback(): void {
    super.connectedCallback();
    this.clock = window.setInterval(() => this.requestUpdate(), 1_000);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearInterval(this.clock);
  }

  protected override entityIds(): readonly string[] {
    return [this.cover.entity];
  }

  protected override render(): TemplateResult {
    const { localize } = this.session;
    const entity = this.entity(this.cover.entity);
    const view = withMove(coverView(entity), this.move);
    return html`
      <rp-popup
        .heading=${displayName(this.cover, entity)}
        .closeLabel=${localize.text("cover.close_dialog")}
        @closed=${this.forwardClosed}
      >
        ${this.renderState(view, entity?.state === "unknown", entity?.changedAt)}
        <div class="controls">
          ${view.canSetPosition ? this.renderPositions(view) : nothing}
          <rp-cover-window
            .value=${view.openness}
            .target=${view.target}
            .moving=${direction(view)}
            .opensDown=${view.opensDown}
            .hasSlats=${view.hasSlats}
            .interactive=${view.canSetPosition}
            .unavailable=${entity?.state === "unavailable"}
            .label=${localize.text("cover.position")}
            .format=${localize.percent}
            @window-dragged=${this.follow}
            @window-changed=${this.choose}
          ></rp-cover-window>
          <div class="column commands">
            ${this.renderCommand("open", mdiArrowUp, view.canOpen)}
            ${this.renderCommand("stop", mdiStop, view.canStop)}
            ${this.renderCommand("close", mdiArrowDown, view.canClose)}
          </div>
        </div>
      </rp-popup>
    `;
  }

  /** Where it should be comes first, and does not change when the finger lets go. */
  private renderState(
    view: CoverView,
    isUnknown: boolean,
    changedAt: number | undefined,
  ): TemplateResult {
    const { localize } = this.session;
    const { position, status, target } = view;
    const chosen = this.dragged ?? target;
    const statusText = localize.text(isUnknown ? "state.unknown" : STATUS_TEXT[status]);
    if (chosen !== undefined) {
      const hints = [
        ...(this.dragged === undefined ? [statusText] : []),
        ...(position === undefined
          ? []
          : [`${localize.text("cover.currently")} ${positionText(localize, position)}`]),
      ];
      return html`
        <p class="state chosen">${positionText(localize, chosen)}</p>
        <p class="changed">${hints.join(" · ")}</p>
      `;
    }
    const seconds = changedAt === undefined ? 0 : Math.max(0, Date.now() / 1_000 - changedAt);
    return html`
      <p class="state">
        ${statusText}${isPartial(position) ? ` · ${localize.percent(position)}` : ""}
      </p>
      <p class="changed">${changedAt === undefined ? nothing : localize.ago(seconds)}</p>
    `;
  }

  private renderPositions(view: CoverView): TemplateResult | typeof nothing {
    const { localize } = this.session;
    const positions = coverPositions(this.cover.positions, view);
    if (positions.length === 0) return nothing;
    const chosen = this.dragged ?? view.target ?? view.position;
    return html`
      <div class="column positions" role="group" aria-label=${localize.text("cover.position")}>
        ${positions.map(
          (position) => html`
            <button
              aria-pressed=${position === chosen}
              data-position=${position}
              @click=${this.pickPosition}
            >
              ${localize.percent(position)}<rp-ripple></rp-ripple>
            </button>
          `,
        )}
      </div>
    `;
  }

  private renderCommand(command: CoverCommand, icon: string, enabled: boolean): TemplateResult {
    return html`
      <button data-command=${command} ?disabled=${!enabled} @click=${this.command}>
        <rp-icon .path=${icon}></rp-icon>
        ${this.session.localize.text(`cover.${command}`)}<rp-ripple></rp-ripple>
      </button>
    `;
  }

  private forwardClosed(): void {
    this.dispatchEvent(new CustomEvent("closed"));
  }

  private follow({ detail }: CustomEvent<number | null>): void {
    this.dragged = detail ?? undefined;
  }

  private choose({ detail }: CustomEvent<number>): void {
    this.setPosition(detail);
  }

  private pickPosition(event: Event): void {
    this.setPosition(Number((event.currentTarget as HTMLElement).dataset["position"]));
  }

  private setPosition(detail: number): void {
    this.dispatchEvent(new CustomEvent("cover-position", { detail }));
  }

  private command(event: Event): void {
    const detail = (event.currentTarget as HTMLElement).dataset["command"] as CoverCommand;
    this.dispatchEvent(new CustomEvent("cover-command", { detail }));
  }
}

function direction({ status, opensDown }: CoverView): "up" | "down" | undefined {
  if (status !== "opening" && status !== "closing") return undefined;
  return (status === "opening") === opensDown ? "down" : "up";
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-cover-dialog": CoverDialog;
  }
}
