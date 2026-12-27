import { mdiBell, mdiClose } from "@mdi/js";
import { css, html, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { PanelNotification } from "#shared/domain";
import { RoomElement } from "#shared/session";
import { buttonReset, cardSurface } from "#shared/ui";

/**
 * One notification. Fires `notification-closed`, and `notification-opened` after a tap
 * on one with a camera. The picture of that belongs into the slot.
 */
@customElement("rp-notification")
export class NotificationCard extends RoomElement {
  static override styles = [
    buttonReset,
    cardSurface,
    css`
      :host {
        display: block;
        contain: content;
        animation: arrive 250ms cubic-bezier(0.2, 0, 0, 1);
      }
      .card {
        overflow: hidden;
      }
      .row {
        display: flex;
        align-items: center;
      }
      .content {
        position: relative;
        display: flex;
        flex: 1;
        align-items: center;
        gap: 12px;
        min-width: 0;
        min-height: 64px;
        padding: 10px 0 10px 12px;
      }
      .icon {
        position: relative;
        display: flex;
        flex: none;
        padding: 9px;
        color: var(--color);
        --rp-icon-size: 24px;
      }
      .icon::before {
        content: "";
        position: absolute;
        inset: 0;
        border-radius: 50%;
        background: currentColor;
        opacity: 0.16;
      }
      .text {
        flex: 1;
        min-width: 0;
        overflow-wrap: anywhere;
      }
      strong,
      .message {
        display: block;
      }
      strong {
        font-size: 16px;
        font-weight: 500;
      }
      .message {
        font-size: 15px;
      }
      strong + .message {
        color: var(--rp-text-muted);
        font-size: 14px;
      }
      .close {
        position: relative;
        display: flex;
        flex: none;
        align-items: center;
        align-self: stretch;
        justify-content: center;
        width: 56px;
        overflow: hidden;
        color: var(--rp-text-muted);
      }
      @keyframes arrive {
        from {
          opacity: 0;
          transform: translateY(-24px);
        }
      }
      @media (prefers-reduced-motion: reduce) {
        :host {
          animation: none;
        }
      }
    `,
  ];

  @property({ attribute: false }) notification!: PanelNotification;

  protected override entityIds(): readonly string[] {
    return [];
  }

  protected override render(): TemplateResult {
    const { title, message, icon, color, camera } = this.notification;
    const content = html`
      <span class="icon"><rp-icon .path=${icon ?? mdiBell}></rp-icon></span>
      <span class="text">
        ${title ? html`<strong>${title}</strong>` : nothing}
        <span class="message">${message}</span>
      </span>
    `;
    return html`
      <div class="card" role="alert" style="--color:${color ?? "var(--rp-warm)"}">
        <div class="row">
          ${
            camera
              ? html`<button class="content" aria-haspopup="dialog" @click=${this.open}>
                  ${content}<rp-ripple></rp-ripple>
                </button>`
              : html`<div class="content">${content}</div>`
          }
          <button
            class="close"
            aria-label=${this.session.localize.text("popup.close")}
            @click=${this.close}
          >
            <rp-icon .path=${mdiClose}></rp-icon><rp-ripple></rp-ripple>
          </button>
        </div>
        <slot></slot>
      </div>
    `;
  }

  private open(): void {
    this.dispatchEvent(new CustomEvent("notification-opened"));
  }

  private close(): void {
    this.dispatchEvent(new CustomEvent("notification-closed"));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-notification": NotificationCard;
  }
}
