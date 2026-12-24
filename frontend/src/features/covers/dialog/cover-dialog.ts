import { mdiArrowDown, mdiArrowUp, mdiStop } from "@mdi/js";
import { css, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  type CoverCommand,
  type CoverView,
  coverPositions,
  coverView,
  displayName,
  type RoomCover,
} from "#domain";
import { OptimisticValue, RoomElement } from "#session";
import { buttonReset } from "#ui";
import "#popup";
import { STATUS_TEXT } from "../status";
import "./window";

/**
 * The popup of a shutter: positions, the window and commands next to each other, as
 * high as the display allows. Fires `closed`, for the owner to remove it.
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
        background: var(--rp-control);
        font-weight: 500;
        transition:
          background-color 180ms ease-in-out,
          color 180ms ease-in-out,
          opacity 180ms ease-in-out;
      }
      .column button:disabled {
        opacity: 0.4;
      }
      .positions button {
        display: block;
        max-height: 80px;
        border-radius: 28px;
        font-size: 14px;
        text-align: center;
      }
      .positions {
        justify-content: space-between;
      }
      .positions button[aria-pressed="true"] {
        background: var(--rp-accent);
        color: #ffffff;
      }
      .commands button {
        border-radius: 20px;
        font-size: 13px;
        --rp-icon-size: 26px;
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

  /** Follows the finger on the window. */
  @state() private dragged?: number;

  private readonly target = new OptimisticValue<number | undefined>(this);
  /** Whether the cover came closer to the target since it was set. */
  private isOnItsWay = false;
  private previous?: CoverView;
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
    const view = coverView(entity);
    const target = this.resolveTarget(view);
    return html`
      <rp-popup
        .heading=${displayName(this.cover, entity)}
        .closeLabel=${localize.text("cover.close_dialog")}
        @closed=${this.forwardClosed}
      >
        ${this.renderState(view, target, entity?.state === "unknown", entity?.changedAt)}
        <div class="controls">
          ${view.canSetPosition ? this.renderPositions(view, target) : nothing}
          <rp-cover-window
            .value=${view.openness}
            .target=${target}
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

  private renderState(
    view: CoverView,
    target: number | undefined,
    isUnknown: boolean,
    changedAt: number | undefined,
  ): TemplateResult {
    const { localize } = this.session;
    const { position, status } = view;
    const isPartial = position !== undefined && position > 0 && position < 100;
    const state = `${localize.text(isUnknown ? "state.unknown" : STATUS_TEXT[status])}${
      isPartial ? ` · ${localize.percent(position)}` : ""
    }`;
    const isDragged = this.dragged !== undefined;
    const seconds = changedAt === undefined ? 0 : Math.max(0, Date.now() / 1_000 - changedAt);
    const hint =
      isDragged && position !== undefined
        ? `${localize.text("cover.currently")} ${localize.percent(position)}`
        : target !== undefined && target !== position
          ? `${localize.text("cover.requested")} ${localize.percent(target)}`
          : changedAt === undefined
            ? nothing
            : localize.ago(seconds);
    return html`
      <p class="state ${isDragged ? "chosen" : ""}">
        ${this.dragged === undefined ? state : localize.percent(this.dragged)}
      </p>
      <p class="changed">${hint}</p>
    `;
  }

  private renderPositions(
    view: CoverView,
    target: number | undefined,
  ): TemplateResult | typeof nothing {
    const { localize } = this.session;
    const positions = coverPositions(this.cover.positions, view);
    if (positions.length === 0) return nothing;
    return html`
      <div class="column positions" role="group" aria-label=${localize.text("cover.position")}>
        ${positions.map(
          (position) => html`
            <button
              aria-pressed=${position === (target ?? view.position)}
              data-position=${position}
              @click=${this.pickPosition}
            >
              ${
                position === 0
                  ? localize.text("cover.closed")
                  : position === 100
                    ? localize.text("cover.state_open")
                    : localize.percent(position)
              }<rp-ripple></rp-ripple>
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

  /** Where the cover was sent, until it arrives, stops, or is moved by someone else. */
  private resolveTarget(view: CoverView): number | undefined {
    const { position } = view;
    const { previous } = this;
    this.previous = view;
    const target = this.target.resolve(position, this.cover.entity);
    if (position === undefined || target === undefined || target === position) {
      this.target.clear();
      return undefined;
    }
    if (isApproaching(view, previous, target)) {
      this.isOnItsWay = true;
      this.target.extend();
      return target;
    }
    const hasChanged = previous?.position !== position || previous.status !== view.status;
    // Until it reacts, it may still be on the way to somewhere else.
    if (!hasChanged || (view.isMoving && !this.isOnItsWay)) return target;
    this.target.clear();
    return undefined;
  }

  private send(target: number, action: Promise<boolean>): void {
    this.isOnItsWay = false;
    void this.target.run(target, action);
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

  private setPosition(position: number): void {
    this.send(position, this.session.actions.setCoverPosition(this.cover.entity, position));
  }

  private command(event: Event): void {
    const command = (event.currentTarget as HTMLElement).dataset["command"] as CoverCommand;
    const action = this.session.actions.commandCovers([this.cover.entity], command);
    if (command === "stop") {
      this.target.clear();
      this.requestUpdate();
    } else {
      this.send(command === "open" ? 100 : 0, action);
    }
  }
}

function direction({ status, opensDown }: CoverView): "up" | "down" | undefined {
  if (status !== "opening" && status !== "closing") return undefined;
  return (status === "opening") === opensDown ? "down" : "up";
}

/** Many shutters report only their position while they move, and stay "open". */
function isApproaching(
  { status, position = 0 }: CoverView,
  previous: CoverView | undefined,
  target: number,
): boolean {
  if (status === "opening") return position < target;
  if (status === "closing") return position > target;
  // It moved until now, so it stopped before the target.
  if (previous?.isMoving) return false;
  return (
    previous?.position !== undefined &&
    Math.abs(position - target) < Math.abs(previous.position - target)
  );
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-cover-dialog": CoverDialog;
  }
}
