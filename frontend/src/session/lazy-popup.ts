import type { ReactiveController, ReactiveControllerHost } from "lit";

const PRELOAD_DELAY_MS = 1_000;

/**
 * Loads the code of a popup separately, because most visits never open one. It
 * comes in the background after the page, so that the first tap opens it at once.
 */
export class LazyPopup implements ReactiveController {
  isOpen = false;

  readonly #host: ReactiveControllerHost;
  readonly #load: () => Promise<unknown>;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #isConnected = false;

  constructor(host: ReactiveControllerHost, load: () => Promise<unknown>) {
    this.#host = host;
    this.#load = load;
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
    clearTimeout(this.#timer);
    this.isOpen = false;
  }

  async open(): Promise<void> {
    try {
      await this.#load();
    } catch {
      // The files were replaced by an update. The page reloads itself for that.
      return;
    }
    this.#set(this.#isConnected);
  }

  close(): void {
    this.#set(false);
  }

  #set(isOpen: boolean): void {
    this.isOpen = isOpen;
    this.#host.requestUpdate();
  }
}
