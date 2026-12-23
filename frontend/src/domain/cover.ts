import { type EntityState, isAvailable, numberAttribute, supportsFeature } from "./entity";

/** Home Assistant's `CoverEntityFeature`. */
const Feature = { open: 1, close: 2, stop: 8 } as const;

export type CoverStatus = "open" | "closed" | "opening" | "closing" | "unavailable";
export type CoverCommand = "open" | "stop" | "close";

export interface CoverView {
  readonly status: CoverStatus;
  /** 0 (closed) to 100 (open), when the cover reports it. */
  readonly position: number | undefined;
  readonly canOpen: boolean;
  readonly canClose: boolean;
  readonly canStop: boolean;
}

const STATUSES: readonly string[] = ["open", "closed", "opening", "closing"];

export function coverView(entity: EntityState | undefined): CoverView {
  const isKnown = isAvailable(entity) && STATUSES.includes(entity.state);
  const status = isKnown ? (entity.state as CoverStatus) : "unavailable";
  const position = isKnown ? numberAttribute(entity, "current_position") : undefined;
  // "unknown" is normal for covers without feedback, so they stay operable.
  const isOperable = isKnown || entity?.state === "unknown";
  // Covers with an assumed state may be anywhere, so never block a direction.
  const isAssumed = !isKnown || entity.attributes["assumed_state"] === true;
  const isFullyOpen = status === "open" && (position === undefined || position === 100);
  return {
    status,
    position,
    canOpen: isOperable && supportsFeature(entity, Feature.open) && (isAssumed || !isFullyOpen),
    canClose:
      isOperable && supportsFeature(entity, Feature.close) && (isAssumed || status !== "closed"),
    canStop: isOperable && supportsFeature(entity, Feature.stop),
  };
}
