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

const WAIT_STEPS_S = [5, 10, 20, 40, 60] as const;

/**
 * Follows the attempts to connect and paces retries with growing delays. An outage
 * begins with the loss of the connection, or with the first attempt that fails.
 */
export class ConnectionMonitor {
  #outage: Outage | undefined;
  #lastAttempt = 0;
  #backoffStep = 0;
  #wake: (() => void) | undefined;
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
    this.#backoffStep = 0;
    if (this.#outage) this.#set(undefined);
  }

  /** A working connection was lost; the first retry begins immediately with a fresh backoff. */
  lost(): void {
    this.#backoffStep = 0;
    this.#lastAttempt = Date.now();
    this.#update({ nextAttempt: undefined });
  }

  attemptStarted(): void {
    this.#lastAttempt = Date.now();
    if (this.#outage) this.#update({ nextAttempt: undefined });
  }

  /** Records a failed attempt and returns how long to wait before the next one. */
  attemptFailed(): number {
    const failedAttempts = (this.#outage?.failedAttempts ?? 0) + 1;
    const step = Math.min(this.#backoffStep, WAIT_STEPS_S.length - 1);
    const wait = (WAIT_STEPS_S[step] ?? 60) * 1_000;
    this.#backoffStep += 1;
    this.#update({ failedAttempts, nextAttempt: Date.now() + wait });
    return wait;
  }

  /**
   * Waits `ms`, or ends early when the user asks to retry, the browser reports
   * being online again, or the page becomes visible again.
   */
  wait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const onVisible = (): void => {
        if (document.visibilityState === "visible") done();
      };
      const done = (): void => {
        clearTimeout(timer);
        window.removeEventListener("online", done);
        document.removeEventListener("visibilitychange", onVisible);
        if (this.#wake === done) this.#wake = undefined;
        resolve();
      };
      const timer = setTimeout(done, ms);
      window.addEventListener("online", done);
      document.addEventListener("visibilitychange", onVisible);
      this.#wake = done;
    });
  }

  /** Tries again at once and starts the growing wait over. */
  retryNow(): void {
    this.#backoffStep = 0;
    this.#wake?.();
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
