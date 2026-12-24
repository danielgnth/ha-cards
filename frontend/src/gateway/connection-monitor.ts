import type { Unsubscribe } from "./subscription";

export interface Outage {
  readonly since: number;
  /** Whether the display itself has no network, as far as its browser knows. */
  readonly isNetworkDown: boolean;
  readonly failedAttempts: number;
  readonly lastAttempt: number;
  /** `undefined` while an attempt is running. */
  readonly nextAttempt: number | undefined;
}

const LONGEST_WAIT_S = 5;

/**
 * Follows the attempts to connect, which the library keeps to itself. An outage
 * begins with the loss of the connection, or with the first attempt that fails.
 */
export class ConnectionMonitor {
  #outage: Outage | undefined;
  #lastAttempt = 0;
  readonly #listeners = new Set<(outage: Outage | undefined) => void>();

  /** Reports the current outage, if there is one, and every change. */
  watch(listener: (outage: Outage | undefined) => void): Unsubscribe {
    this.#listeners.add(listener);
    listener(this.#outage);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  connected(): void {
    if (this.#outage) this.#set(undefined);
  }

  /** The library tries again at once. */
  lost(): void {
    this.#lastAttempt = Date.now();
    this.#update({ nextAttempt: undefined });
  }

  attemptStarted(): void {
    this.#lastAttempt = Date.now();
    if (this.#outage) this.#update({ nextAttempt: undefined });
  }

  /** Returns how long to wait. The library waits just as long before it tries again. */
  attemptFailed(): number {
    const failedAttempts = (this.#outage?.failedAttempts ?? 0) + 1;
    const wait = Math.min(failedAttempts, LONGEST_WAIT_S) * 1_000;
    this.#update({ failedAttempts, nextAttempt: Date.now() + wait });
    return wait;
  }

  #update(changes: Pick<Outage, "nextAttempt"> & Partial<Outage>): void {
    this.#set({
      since: this.#lastAttempt,
      failedAttempts: 0,
      ...this.#outage,
      isNetworkDown: !navigator.onLine,
      lastAttempt: this.#lastAttempt,
      ...changes,
    });
  }

  #set(outage: Outage | undefined): void {
    this.#outage = outage;
    for (const listener of this.#listeners) listener(outage);
  }
}
