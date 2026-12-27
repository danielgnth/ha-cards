/** What somebody sets by hand, and until when. */
export interface ThermostatHoldDetail {
  readonly value?: string;
  readonly until?: string;
  readonly minutes?: number;
  readonly end?: "next";
}
