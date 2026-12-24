import { mdiClose } from "@mdi/js";
import { css, html, LitElement, type TemplateResult } from "lit";
import { customElement, property, query } from "lit/decorators.js";
import { buttonReset } from "#ui";

/** Must match the media query in the styles. The same limits as in Home Assistant. */
const SHEET_QUERY = "(max-width: 870px), (max-height: 500px)";
const DIALOG_MS = 200;
const SHEET_MS = 300;
/** How far, or how fast, a sheet has to be pulled down to close. */
const CLOSE_DISTANCE_PX = 100;
const CLOSE_VELOCITY_PX_PER_MS = 0.5;

/**
 * Looks and moves like Home Assistant's popups: a dialog on large displays, a
 * sheet from the bottom on small ones. Open while it is on the page. Fires
 * `closed` once it has moved out, for the owner to remove it.
 */
@customElement("rp-popup")
export class Popup extends LitElement {
  static override styles = [
    buttonReset,
    css`
      dialog {
        position: fixed;
        inset: 0;
        display: flex;
        flex-direction: column;
        box-sizing: border-box;
        width: 580px;
        max-width: 95%;
        max-height: calc(100% - 2 * var(--rp-popup-space, 24px));
        margin: auto;
        padding: 0;
        overflow: hidden;
        border: 0;
        border-radius: 24px;
        background: var(--rp-surface);
        color: var(--rp-text);
        outline: none;
        animation: grow 200ms ease both;
      }
      /* Custom properties do not reach the backdrop before Chrome 122. */
      dialog::backdrop {
        background: rgba(0, 0, 0, 0.6);
        animation: fade 200ms ease both;
      }
      dialog.closing {
        animation: shrink 200ms ease both;
      }
      dialog.closing::backdrop {
        animation: unfade 200ms ease both;
      }
      .grip {
        display: none;
      }
      header {
        display: flex;
        flex: none;
        align-items: center;
        gap: 4px;
        padding: 10px 12px 6px;
      }
      header button {
        position: relative;
        display: flex;
        flex: none;
        align-items: center;
        justify-content: center;
        width: 48px;
        height: 48px;
        overflow: hidden;
        border-radius: 50%;
      }
      h2 {
        margin: 0;
        overflow: hidden;
        font-size: 20px;
        font-weight: 500;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .body {
        flex: 1;
        min-height: 0;
        padding: 24px;
        overflow: auto;
        overscroll-behavior: contain;
      }
      @media (max-width: 870px), (max-height: 500px) {
        dialog {
          top: auto;
          width: 100%;
          max-width: none;
          max-height: calc(100% - var(--rp-popup-space, 24px));
          margin: 0;
          border-radius: 20px 20px 0 0;
          animation: slide-in 300ms ease both;
        }
        dialog::backdrop {
          animation-duration: 300ms;
        }
        dialog.closing {
          animation: slide-out 300ms ease both;
        }
        dialog.closing::backdrop {
          animation-duration: 300ms;
        }
        .grip {
          position: absolute;
          top: 6px;
          left: 50%;
          display: block;
          width: 40px;
          height: 4px;
          margin-left: -20px;
          border-radius: 2px;
          background: var(--rp-border);
        }
        header {
          touch-action: none;
        }
        .body {
          padding: 16px 24px 24px;
        }
      }
      /* Uses all there is, for controls that are as large as possible. */
      @media (max-height: 500px) {
        dialog {
          height: 100%;
        }
        .body {
          padding: 0 24px 16px;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        dialog,
        dialog.closing,
        dialog::backdrop,
        dialog.closing::backdrop {
          animation-duration: 1ms;
        }
      }
      @keyframes grow {
        from {
          opacity: 0;
          transform: scale(0.8);
        }
      }
      @keyframes shrink {
        to {
          opacity: 0;
          transform: scale(0.8);
        }
      }
      @keyframes slide-in {
        from {
          opacity: 0;
          transform: translateY(100%);
        }
      }
      @keyframes slide-out {
        to {
          opacity: 0;
          transform: translateY(100%);
        }
      }
      @keyframes fade {
        from {
          opacity: 0;
        }
      }
      @keyframes unfade {
        to {
          opacity: 0;
        }
      }
    `,
  ];

  @property({ attribute: false }) heading = "";
  @property({ attribute: false }) closeLabel = "";

  @query("dialog") private readonly dialog!: HTMLDialogElement;

  private pull?: {
    readonly id: number;
    readonly y: number;
    readonly time: number;
    distance: number;
  };
  private closeTimer = 0;

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearTimeout(this.closeTimer);
  }

  close(): void {
    if (this.closeTimer) return;
    const isSheet = window.matchMedia(SHEET_QUERY).matches;
    this.dialog.classList.add("closing");
    this.closeTimer = window.setTimeout(
      () => {
        this.dialog.close();
        this.dispatchEvent(new CustomEvent("closed"));
      },
      isSheet ? SHEET_MS : DIALOG_MS,
    );
  }

  protected override firstUpdated(): void {
    // Puts it above everything, whatever its position in the page.
    this.dialog.showModal();
    // Browsers focus the first button, which then looks selected on a touch screen.
    this.dialog.focus();
  }

  protected override render(): TemplateResult {
    return html`
      <dialog
        tabindex="-1"
        aria-labelledby="heading"
        @cancel=${this.cancel}
        @click=${this.clickOutside}
      >
        <header
          @pointerdown=${this.startPull}
          @pointermove=${this.movePull}
          @pointerup=${this.endPull}
          @pointercancel=${this.endPull}
        >
          <span class="grip"></span>
          <button aria-label=${this.closeLabel} @click=${this.close}>
            <rp-icon .path=${mdiClose}></rp-icon><rp-ripple></rp-ripple>
          </button>
          <h2 id="heading">${this.heading}</h2>
        </header>
        <div class="body"><slot></slot></div>
      </dialog>
    `;
  }

  private cancel(event: Event): void {
    event.preventDefault();
    this.close();
  }

  /** The content covers the whole dialog, so only the backdrop reports the dialog itself. */
  private clickOutside(event: Event): void {
    if (event.target === this.dialog) this.close();
  }

  private startPull(event: PointerEvent): void {
    const isButton = event.composedPath().some((node) => node instanceof HTMLButtonElement);
    if (isButton || this.closeTimer || !window.matchMedia(SHEET_QUERY).matches) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.pull = { id: event.pointerId, y: event.clientY, time: event.timeStamp, distance: 0 };
  }

  private movePull(event: PointerEvent): void {
    if (event.pointerId !== this.pull?.id) return;
    this.pull.distance = Math.max(0, event.clientY - this.pull.y);
    this.slide([`translateY(${this.pull.distance}px)`], 0);
  }

  private endPull(event: PointerEvent): void {
    const { pull } = this;
    if (event.pointerId !== pull?.id) return;
    this.pull = undefined;
    const velocity = pull.distance / Math.max(1, event.timeStamp - pull.time);
    const isClosing =
      event.type === "pointerup" &&
      (pull.distance > CLOSE_DISTANCE_PX || velocity > CLOSE_VELOCITY_PX_PER_MS);
    this.slide(
      [`translateY(${pull.distance}px)`, isClosing ? "translateY(100%)" : "none"],
      SHEET_MS,
    );
    if (isClosing) this.close();
  }

  private slide(transform: string[], duration: number): void {
    this.dialog.animate({ transform }, { duration, easing: "ease", fill: "forwards" });
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-popup": Popup;
  }
}
