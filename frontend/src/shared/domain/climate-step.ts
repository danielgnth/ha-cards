import type { ClimateView } from "./climate";

// Only popups need this. In a file of its own, it does not load with the page.
/** Next target after one press of plus (1) or minus (-1), or `undefined` at the limit. */
export function steppedTarget(
  view: Pick<ClimateView, "target" | "current" | "step" | "min" | "max">,
  direction: 1 | -1,
): number | undefined {
  const from = view.target ?? view.current;
  if (from === undefined || view.step <= 0) return undefined;
  const next = Math.min(view.max, Math.max(view.min, from + direction * view.step));
  const rounded = Number(next.toFixed(2));
  return rounded === from ? undefined : rounded;
}
