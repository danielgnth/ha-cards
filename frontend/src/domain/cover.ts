import { type EntityState, isAvailable, numberAttribute, supportsFeature } from "./entity";

/** Home Assistant's `CoverEntityFeature`. */
const Feature = { open: 1, close: 2, setPosition: 4, stop: 8 } as const;

export type CoverStatus = "open" | "closed" | "opening" | "closing" | "unavailable";
export type CoverCommand = "open" | "stop" | "close";

export interface CoverView {
  readonly status: CoverStatus;
  /** 0 (closed) to 100 (open), when the cover reports it. */
  readonly position: number | undefined;
  /** The same, or a guess from the state. `undefined` when it could be anywhere. */
  readonly openness: number | undefined;
  /** Where it was sent, while it is on its way. */
  readonly target?: number;
  readonly isMoving: boolean;
  /** An awning covers more the further it is open, everything else less. */
  readonly opensDown: boolean;
  readonly hasSlats: boolean;
  /** Whether it takes commands at all. */
  readonly isOperable: boolean;
  readonly opens: boolean;
  readonly closes: boolean;
  readonly canSetPosition: boolean;
  readonly canOpen: boolean;
  readonly canClose: boolean;
  readonly canStop: boolean;
}

const STATUSES: readonly string[] = ["open", "closed", "opening", "closing"];

export function coverView(entity: EntityState | undefined): CoverView {
  const isKnown = isAvailable(entity) && STATUSES.includes(entity.state);
  const status = isKnown ? (entity.state as CoverStatus) : "unavailable";
  const position = isKnown ? numberAttribute(entity, "current_position") : undefined;
  return {
    status,
    position,
    openness: position ?? opennessFromStatus(status),
    isMoving: status === "opening" || status === "closing",
    ...appearance(entity),
    // Without a position the state has to do. Some covers lose it for a moment.
    canSetPosition: isKnown && supportsFeature(entity, Feature.setPosition),
    ...commands(entity, status, position),
  };
}

function commands(
  entity: EntityState | undefined,
  status: CoverStatus,
  position: number | undefined,
): Pick<CoverView, "isOperable" | "opens" | "closes" | "canOpen" | "canClose" | "canStop"> {
  // "unknown" is normal for covers without feedback, so they stay operable.
  const isOperable = status !== "unavailable" || entity?.state === "unknown";
  const supports = (feature: number): boolean => isOperable && supportsFeature(entity, feature);
  // Covers with an assumed state may be anywhere, so never block a direction.
  const isAssumed = status === "unavailable" || entity?.attributes["assumed_state"] === true;
  const isFullyOpen = status === "open" && (position ?? 100) === 100;
  const opens = supports(Feature.open);
  const closes = supports(Feature.close);
  return {
    isOperable,
    opens,
    closes,
    canOpen: opens && (isAssumed || !isFullyOpen),
    canClose: closes && (isAssumed || status !== "closed"),
    canStop: supports(Feature.stop),
  };
}

/** Moving covers without a position are shown where they come from. */
function opennessFromStatus(status: CoverStatus): number | undefined {
  if (status === "unavailable") return undefined;
  return status === "closed" || status === "opening" ? 0 : 100;
}

function appearance(entity: EntityState | undefined): Pick<CoverView, "opensDown" | "hasSlats"> {
  const deviceClass = entity?.attributes["device_class"];
  return {
    opensDown: deviceClass === "awning",
    hasSlats: deviceClass === "shutter" || deviceClass === "blind",
  };
}

const DEFAULT_POSITIONS: readonly number[] = [25, 50, 75];

/**
 * Positions to offer, from top to bottom as the cover reaches them. The ends are left
 * out, since there are buttons to open and close it.
 */
export function coverPositions(favorites: readonly number[] | null, view: CoverView): number[] {
  const positions = (favorites ?? DEFAULT_POSITIONS).filter((value) => value > 0 && value < 100);
  return view.opensDown ? positions : positions.reverse();
}
