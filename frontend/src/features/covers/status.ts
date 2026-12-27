import type { CoverStatus } from "#shared/domain";
import type { Localizer, MessageKey } from "#shared/i18n";

export const STATUS_TEXT: Record<CoverStatus, MessageKey> = {
  open: "cover.state_open",
  closed: "cover.closed",
  opening: "cover.opening",
  closing: "cover.closing",
  unavailable: "state.unavailable",
};

/** Whether a position says more than "open" or "closed". */
export const isPartial = (position: number | undefined): position is number =>
  position !== undefined && position > 0 && position < 100;

export const positionText = (localize: Localizer, position: number): string =>
  isPartial(position)
    ? localize.percent(position)
    : localize.text(position === 0 ? "cover.closed" : "cover.state_open");
