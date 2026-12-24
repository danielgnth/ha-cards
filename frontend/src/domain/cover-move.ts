import type { CoverView } from "./cover";

/** Motors stop a little off, and round differently. */
const TOLERANCE = 2;
/** Radio motors and cloud bridges may need this long before anything happens. */
const START_MS = 10_000;
/** Some report nothing between the start and the end, so this is a whole way at low speed. */
const TRAVEL_MS = 60_000;
/** Covers without a position may never say that they arrived. */
const BLIND_TRAVEL_MS = 30_000;
/** Shutters that only report positions do so at least this often while they move. */
const PROGRESS_MS = 15_000;
/** Bridges briefly report old or half-updated states. Only what lasts this long counts. */
const SETTLE_MS = 3_000;
const STOP_MS = 5_000;

/** What the reports since the command say about it. */
type Verdict = "waiting" | "moving" | "arrived" | "against";

/**
 * A command that was sent to a cover and is still being carried out. Shown instead of
 * the reports, which arrive late, out of order or not at all, depending on the motor.
 */
export interface CoverMove {
  /** `undefined` after a stop: it may be anywhere. */
  readonly target: number | undefined;
  /** From then on the reports count again, unless one supports the command until then. */
  readonly until: number;
  readonly sentAt: number;
  readonly verdict: Verdict;
  readonly from: number | undefined;
  readonly last: CoverView;
  readonly hasStarted: boolean;
}

/** `undefined` if there is nothing to wait for. */
export function startMove(
  reported: CoverView,
  target: number | undefined,
  now: number,
): CoverMove | undefined {
  const { position, isMoving, openness } = reported;
  const isThere = !isMoving && position !== undefined && position === target;
  const isStanding = target === undefined && !isMoving && position !== undefined;
  if (isThere || isStanding) return undefined;
  return {
    target,
    until: now + (target === undefined ? STOP_MS : travelTime(reported)),
    sentAt: now,
    verdict: "waiting",
    from: openness,
    last: reported,
    hasStarted: false,
  };
}

/** What is left of a move after a new report. `undefined` once it is over. */
export function followMove(
  move: CoverMove,
  reported: CoverView,
  now: number,
): CoverMove | undefined {
  if (now >= move.until || !reported.isOperable) return undefined;
  if (move.target === undefined) return reported.isMoving ? move : undefined;
  if (saysNothing(reported, move.last)) return move;
  const verdict = judge(move, move.target, reported);
  return {
    ...move,
    last: reported,
    verdict,
    hasStarted: move.hasStarted || verdict === "moving",
    until: deadline(move, verdict, reported, now),
  };
}

function saysNothing(reported: CoverView, last: CoverView): boolean {
  const isLost = reported.position === undefined && last.position !== undefined;
  const isSame = reported.position === last.position && reported.status === last.status;
  return isSame || (isLost && !reported.isMoving);
}

function deadline(move: CoverMove, verdict: Verdict, reported: CoverView, now: number): number {
  if (verdict === "waiting") return move.sentAt + travelTime(reported);
  if (verdict === "moving") return now + (reported.isMoving ? travelTime(reported) : PROGRESS_MS);
  // Repeated doubts do not extend the wait.
  if (move.verdict === verdict) return move.until;
  const mayStillStart = verdict === "against" && !move.hasStarted;
  return Math.max(now + SETTLE_MS, mayStillStart ? move.sentAt + START_MS : 0);
}

function judge(move: CoverMove, target: number, reported: CoverView): Verdict {
  const { openness = target, status, isMoving } = reported;
  const distance = Math.abs(openness - target);
  if (isMoving) {
    if (distance <= TOLERANCE) return "moving";
    return (status === "opening") === openness < target ? "moving" : "against";
  }
  if (distance <= TOLERANCE) return "arrived";
  // It moved until now, so it stopped before the target.
  if (move.hasStarted && (move.last.isMoving || move.verdict === "against")) return "against";
  const { from = openness, last } = move;
  const lastDistance = Math.abs((last.openness ?? target) - target);
  if (move.verdict === "moving" && distance > lastDistance) return "against";
  const startDistance = Math.abs(from - target);
  if (distance < startDistance) return "moving";
  return distance > startDistance + TOLERANCE ? "against" : "waiting";
}

const travelTime = ({ position }: CoverView): number =>
  position === undefined ? BLIND_TRAVEL_MS : TRAVEL_MS;

/** What to show of a cover: what it reports, corrected by what it was just told. */
export function withMove(reported: CoverView, move: CoverMove | undefined): CoverView {
  if (!move || !reported.isOperable || move.verdict === "arrived") return reported;
  const { target } = move;
  if (target === undefined) {
    if (!reported.isMoving) return reported;
    return { ...reported, isMoving: false, status: reported.position === 0 ? "closed" : "open" };
  }
  const from = reported.openness ?? move.from ?? 100 - target;
  const isOpening = target === from ? target > 50 : target > from;
  return {
    ...reported,
    target,
    isMoving: true,
    status: isOpening ? "opening" : "closing",
    // It can always be sent the other way.
    canOpen: reported.opens && target < 100,
    canClose: reported.closes && target > 0,
  };
}
