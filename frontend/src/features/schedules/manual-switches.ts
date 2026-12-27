import type { ReactiveController, ReactiveControllerHost } from "lit";
import type { HouseGateway } from "#shared/areas-kit";
import type { ScheduleState } from "#shared/domain";

const TIMEOUT_MS = 2_500;

interface Host extends ReactiveControllerHost, EventTarget {
  readonly gateway?: HouseGateway | undefined;
  readonly scheduleState?: ScheduleState | undefined;
}

/**
 * Switches manual overrides on and off at once, without saving the house. Until the runner has
 * followed, the switch shows what was asked for, but only for a moment: the real state wins.
 * Fires `schedule-failed` with the error if it did not work.
 */
export class ManualSwitches implements ReactiveController {
  readonly #host: Host;
  readonly #timers = new Map<string, number>();
  #asked: ReadonlyMap<string, boolean> = new Map();

  constructor(host: Host) {
    this.#host = host;
    host.addController(this);
  }

  /** What was asked for and has not arrived yet, by the id of the override. */
  get asked(): ReadonlyMap<string, boolean> {
    return this.#asked;
  }

  hostUpdate(): void {
    const live = this.#host.scheduleState?.layers ?? [];
    for (const [layer, enabled] of this.#asked) {
      if (live.includes(layer) === enabled) this.#forget(layer);
    }
  }

  hostDisconnected(): void {
    for (const layer of this.#asked.keys()) this.#forget(layer);
  }

  async set(layer: string, enabled: boolean): Promise<void> {
    const { gateway } = this.#host;
    if (!gateway?.activateSchedule) return;
    this.#forget(layer);
    this.#asked = new Map([...this.#asked, [layer, enabled]]);
    this.#timers.set(
      layer,
      window.setTimeout(() => this.#drop(layer), TIMEOUT_MS),
    );
    this.#host.requestUpdate();
    try {
      await gateway.activateSchedule(layer, enabled);
    } catch (error) {
      this.#drop(layer);
      this.#host.dispatchEvent(
        new CustomEvent("schedule-failed", { bubbles: true, composed: true, detail: error }),
      );
    }
  }

  #drop(layer: string): void {
    this.#forget(layer);
    this.#host.requestUpdate();
  }

  #forget(layer: string): void {
    window.clearTimeout(this.#timers.get(layer));
    this.#timers.delete(layer);
    this.#asked = new Map([...this.#asked].filter(([id]) => id !== layer));
  }
}
