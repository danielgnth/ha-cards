import { mdiClose } from "@mdi/js";
import { css, html, LitElement, type TemplateResult } from "lit";
import { customElement, property, query } from "lit/decorators.js";
import { buttonReset, effectiveZoom, modalOpened } from "#shared/ui";

/** Must match the media query in the styles. The same limits as in Home Assistant. */
const SHEET_QUERY = "(max-width: 870px), (max-height: 500px)";
const DIALOG_MS = 200;
const SHEET_MS = 300;
/** How far, or how fast, a popup has to be pulled down to close. */
const CLOSE_DISTANCE_PX = 80;
const CLOSE_VELOCITY_PX_PER_MS = 0.4;
/** Less movement is a tap. */
const PULL_THRESHOLD_PX = 8;
/** The end of the movement decides, not a slow start or a rest. */
const VELOCITY_WINDOW_MS = 100;

interface Pull {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  /** Where the pointer was in the last moments. */
  readonly trail: { readonly y: number; readonly time: number }[];
  zoom: number;
  distance: number;
  isActive: boolean;
}

/**
 * Looks and moves like Home Assistant's popups: a dialog on large displays, a
 * sheet from the bottom on small ones. Closes when it is pulled down anywhere but on
 * controls that are dragged themselves. Open while it is on the page. Fires `closed`
 * once it has moved out, for the owner to remove it.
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
      @media (min-width: 871px) and (min-height: 501px) {
        dialog.wide {
          width: 960px;
        }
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
        .body {
          padding: 16px 24px 24px;
        }
      }
      /* Uses all there is, for controls that are as large as possible. */
      @media (max-height: 500px) {
        dialog {
          height: 100%;
        }
        dialog.compact {
          height: auto;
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
  /** Only as high as its content, also on displays where others use all there is. */
  @property({ attribute: false }) compact = false;

  /** For pictures, which are better large. */
  @property({ attribute: false }) wide = false;

  @query("dialog") private readonly dialog!: HTMLDialogElement;

  @query(".body") private readonly body!: HTMLElement;

  private pull?: Pull;
  private snapBack?: Animation;
  /**
   * A mouse clicks at the end of a pull, wherever it is. The same goes for the long press
   * that opened the popup, so nothing counts before a press begins here.
   */
  private ignoresClick = true;
  private closeTimer = 0;
  private modalClosed?: (() => void) | undefined;

  override connectedCallback(): void {
    super.connectedCallback();
    this.modalClosed = modalOpened();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.modalClosed?.();
    this.modalClosed = undefined;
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
    // Removed before it was drawn.
    if (!this.isConnected) return;
    // Puts it above everything, whatever its position in the page.
    this.dialog.showModal();
    // Browsers focus the first button, which then looks selected on a touch screen.
    this.dialog.focus();
  }

  protected override render(): TemplateResult {
    return html`
      <dialog
        class="${this.compact ? "compact" : ""} ${this.wide ? "wide" : ""}"
        tabindex="-1"
        aria-labelledby="heading"
        @cancel=${this.cancel}
        @click=${this.clickOutside}
        @pointerdown=${this.startPull}
        @pointermove=${this.movePull}
        @pointerup=${this.endPull}
        @pointercancel=${this.endPull}
        @lostpointercapture=${this.losePull}
        @touchmove=${this.keepPulling}
      >
        <header>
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
    if (event.target === this.dialog && !this.ignoresClick) this.close();
  }

  private startPull(event: PointerEvent): void {
    this.ignoresClick = false;
    if (this.closeTimer || this.pull || !event.isPrimary || event.button !== 0) return;
    if (event.target === this.dialog || this.isDragged(event)) return;
    this.pull = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      trail: [{ y: event.clientY, time: event.timeStamp }],
      zoom: 1,
      distance: 0,
      isActive: false,
    };
  }

  /** Whether something in the popup follows the pointer itself, such as a slider. */
  private isDragged(event: Event): boolean {
    const path = event.composedPath();
    return path
      .slice(0, path.indexOf(this.dialog))
      .some((node) => node instanceof Element && getComputedStyle(node).touchAction === "none");
  }

  private movePull(event: PointerEvent): void {
    const { pull } = this;
    if (event.pointerId !== pull?.id) return;
    const distance = event.clientY - pull.y;
    if (!pull.isActive) {
      const across = Math.abs(event.clientX - pull.x);
      if (Math.max(Math.abs(distance), across) < PULL_THRESHOLD_PX) return;
      // Anything else than down is left to scrolling, as long as there is something above.
      if (distance <= across || this.body.scrollTop > 0) {
        this.pull = undefined;
        return;
      }
      pull.isActive = true;
      this.snapBack?.cancel();
      pull.zoom = effectiveZoom(this.dialog);
      this.ignoresClick = true;
      this.dialog.setPointerCapture(event.pointerId);
    }
    pull.trail.push({ y: event.clientY, time: event.timeStamp });
    pull.distance = Math.max(0, distance) / pull.zoom;
    this.dialog.style.transform = `translateY(${pull.distance}px)`;
  }

  /** Otherwise the browser takes over to scroll, and the pull is canceled. */
  private keepPulling(event: Event): void {
    if (this.pull?.isActive && event.cancelable) event.preventDefault();
  }

  /** What was touched had the pointer first, and also loses it when the pull begins. */
  private losePull(event: PointerEvent): void {
    if (event.target === this.dialog) this.endPull(event);
  }

  private endPull(event: PointerEvent): void {
    const { pull } = this;
    if (event.pointerId !== pull?.id) return;
    this.pull = undefined;
    if (!pull.isActive) return;
    const isClosing =
      event.type === "pointerup" &&
      pull.distance > 0 &&
      (pull.distance > CLOSE_DISTANCE_PX || velocity(pull, event) > CLOSE_VELOCITY_PX_PER_MS);
    const start = `translateY(${pull.distance}px)`;
    const isSheet = window.matchMedia(SHEET_QUERY).matches;
    // A dialog fades out while it moves on a little.
    const end = isSheet ? "translateY(100%)" : `translateY(${pull.distance + 80}px)`;
    const duration = isSheet ? SHEET_MS : DIALOG_MS;
    this.dialog.style.transform = "";
    // Only stays where it ends if that is out of sight. It would win over the way out later.
    const transform = [start, isClosing ? end : "none"];
    const fill = isClosing ? "forwards" : "none";
    const animation = this.dialog.animate({ transform }, { duration, easing: "ease", fill });
    if (isClosing) this.close();
    else this.snapBack = animation;
  }
}

function velocity({ trail, zoom }: Pull, { clientY, timeStamp }: PointerEvent): number {
  const start = trail.find(({ time }) => timeStamp - time <= VELOCITY_WINDOW_MS);
  if (!start) return 0;
  return (clientY - start.y) / zoom / Math.max(1, timeStamp - start.time);
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-popup": Popup;
  }
}
