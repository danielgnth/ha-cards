/** What can be checked in the whole house. Keep in sync with `STATUS_CHECKS` in Python. */
export type StatusCheck = "batteries" | "openings" | "locks" | "alarms" | "lights" | "updates";

export interface StatusRequest {
  readonly checks: readonly StatusCheck[];
  /** In percent. */
  readonly battery_below: number;
  /** Entities nobody wants to hear about. */
  readonly ignored: readonly string[];
}

export interface StatusItem {
  readonly entity: string;
  readonly name: string;
  readonly area: string | null;
  /** The level of a battery, or the version of an update. */
  readonly value: number | string | null;
}

/** What needs attention. Home Assistant works it out, and sends it when it changes. */
export type HouseStatus = Readonly<Partial<Record<StatusCheck, readonly StatusItem[]>>>;
