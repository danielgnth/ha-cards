import {
  html,
  type ReactiveController,
  type ReactiveControllerHost,
  type TemplateResult,
} from "lit";

const PRELOAD_DELAY_MS = 1_000;

/**
 * Knows what a popup is about while it is open, such as the light that was held.
 *
 * Loads its code separately, because most visits never open one. It comes in the
 * background after the page, so that the first tap opens it at once. Listens to `closed`
 * itself: `<rp-popup @closed=${this.popup}>`.
 */
export class LazyPopup<T> implements ReactiveController, EventListenerObject {
  /** `undefined` while it is closed. */
  subject: T | undefined;

  readonly #host: ReactiveControllerHost;
  readonly #load: () => Promise<unknown>;
  readonly #isCurrent: (subject: T) => boolean;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #isConnected = false;
  /** Counts what was asked for, as it may change while the code loads. */
  #requests = 0;

  /**
   * Closes by itself once `isCurrent` is false, as after somebody removed the light. For
   * that, a subject has to be what stays the same when the room is sent again: an id.
   */
  constructor(
    host: ReactiveControllerHost,
    load: () => Promise<unknown>,
    isCurrent: (subject: T) => boolean = () => true,
  ) {
    this.#host = host;
    this.#load = load;
    this.#isCurrent = isCurrent;
    host.addController(this);
  }

  hostConnected(): void {
    this.#isConnected = true;
    this.#timer = setTimeout(() => {
      this.#load().catch(() => undefined);
    }, PRELOAD_DELAY_MS);
  }

  hostDisconnected(): void {
    this.#isConnected = false;
    this.#requests++;
    clearTimeout(this.#timer);
    this.subject = undefined;
  }

  hostUpdate(): void {
    if (this.subject !== undefined && !this.#isCurrent(this.subject)) this.subject = undefined;
  }

  handleEvent(): void {
    this.close();
  }

  async open(subject: T): Promise<void> {
    const request = ++this.#requests;
    try {
      await this.#load();
    } catch {
      // The files were replaced by an update. The page reloads itself for that.
      return;
    }
    if (this.#isConnected && request === this.#requests) this.#set(subject);
  }

  close(): void {
    this.#requests++;
    this.#set(undefined);
  }

  #set(subject: T | undefined): void {
    this.subject = subject;
    this.#host.requestUpdate();
  }
}

/** A popup only as high as its content, which is part of the feature that opens it. */
export function compactPopup(
  popup: EventListenerObject,
  heading: string,
  closeLabel: string,
  content: TemplateResult | string,
): TemplateResult {
  return html`
    <rp-popup .compact=${true} .heading=${heading} .closeLabel=${closeLabel} @closed=${popup}>
      ${content}
    </rp-popup>
  `;
}
