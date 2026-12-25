import type { ReactiveController, ReactiveControllerHost } from "lit";

const TIMEOUT_MS = 5_000;

interface Guess<T> {
  readonly value: T;
  /** What Home Assistant reported when the guess was made. */
  readonly before: T | undefined;
  /** Whether Home Assistant reported anything else since. */
  moved: boolean;
}

/**
 * Shows a tapped value at once instead of after the round trip. Home Assistant
 * stays the source of truth: the guess is dropped when the real value catches
 * up, when the action fails, or after a timeout.
 *
 * Catching up means a change *to* the value. After two quick taps, on and off,
 * the light still reports off. That is not yet the answer to the second tap: the
 * "on" of the first one is about to arrive and must not flip the button.
 */
export class OptimisticValue<T> implements ReactiveController {
  readonly #host: ReactiveControllerHost;
  readonly #isSame: (a: T | undefined, b: T | undefined) => boolean;
  #guess: Guess<T> | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #subject: string | undefined;
  #reported: T | undefined;

  /** Values that are new objects each time need `isSame`. */
  constructor(
    host: ReactiveControllerHost,
    isSame: (a: T | undefined, b: T | undefined) => boolean = Object.is,
  ) {
    this.#host = host;
    this.#isSame = isSame;
    host.addController(this);
  }

  /**
   * The value to render, given what Home Assistant currently reports.
   * A guess is only valid for the `subject`, usually an entity, it was made for. Elements
   * can get another one, as when a tab opens.
   */
  resolve(reported: T, subject: string): T {
    if (subject !== this.#subject) this.clear();
    this.#subject = subject;
    this.#reported = reported;
    const guess = this.#guess;
    if (!guess) return reported;
    if (!this.#isSame(reported, guess.before)) guess.moved = true;
    if (guess.moved && this.#isSame(reported, guess.value)) this.clear();
    return guess.value;
  }

  /** Shows a value that has not been sent yet. */
  propose(value: T): void {
    this.#start(value);
  }

  async run(value: T, action: Promise<boolean>): Promise<void> {
    const guess = this.#start(value);
    this.extend();
    if (!(await action)) this.#drop(guess);
  }

  /** Restart the timeout when a slow device reports progress towards the guess. */
  extend(): void {
    const guess = this.#guess;
    if (!guess) return;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.#drop(guess), TIMEOUT_MS);
  }

  clear(): void {
    clearTimeout(this.#timer);
    this.#guess = undefined;
  }

  hostDisconnected(): void {
    this.clear();
  }

  #start(value: T): Guess<T> {
    this.clear();
    const guess: Guess<T> = { value, before: this.#reported, moved: false };
    this.#guess = guess;
    this.#host.requestUpdate();
    return guess;
  }

  #drop(guess: Guess<T>): void {
    // A newer tap may have replaced this guess already.
    if (this.#guess !== guess) return;
    this.clear();
    this.#host.requestUpdate();
  }
}
