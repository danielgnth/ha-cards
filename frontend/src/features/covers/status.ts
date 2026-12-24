import type { CoverStatus } from "#domain";
import type { MessageKey } from "#i18n";

export const STATUS_TEXT: Record<CoverStatus, MessageKey> = {
  open: "cover.state_open",
  closed: "cover.closed",
  opening: "cover.opening",
  closing: "cover.closing",
  unavailable: "state.unavailable",
};
