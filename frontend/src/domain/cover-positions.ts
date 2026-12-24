import type { CoverView } from "./cover";

// Only popups need this. In a file of its own, it does not load with the page.
const DEFAULT_POSITIONS: readonly number[] = [25, 50, 75];

/**
 * Positions to offer, from top to bottom as the cover reaches them. The ends are left
 * out, since there are buttons to open and close it.
 */
export function coverPositions(favorites: readonly number[] | null, view: CoverView): number[] {
  const positions = (favorites ?? DEFAULT_POSITIONS).filter((value) => value > 0 && value < 100);
  return view.opensDown ? positions : positions.reverse();
}
