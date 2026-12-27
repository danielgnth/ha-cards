import type { DraftSection } from "./protocol.generated";

/** Where a section can be: in a column, or as wide as both, above or below them. */
export type Slot = "top" | "left" | "right" | "bottom";
type Slots = Record<Slot, DraftSection[]>;

export function grouped(rows: readonly DraftSection[]): Slots {
  const first = rows.findIndex((s) => s.column !== "full");
  return {
    top: rows.slice(0, Math.max(first, 0)),
    left: rows.filter((s) => s.column === "left"),
    right: rows.filter((s) => s.column === "right"),
    bottom: rows.filter((s, i) => s.column === "full" && i > first),
  };
}

export const arranged = ({ top, left, right, bottom }: Slots): DraftSection[] => [
  ...top,
  ...left,
  ...right,
  ...bottom,
];

/** Fills one place with these sections, in this order, wherever they were before. */
export function put(
  rows: readonly DraftSection[],
  slot: Slot,
  ids: readonly string[],
): DraftSection[] {
  const column = slot === "left" || slot === "right" ? slot : "full";
  const groups = grouped(rows.filter((s) => !ids.includes(s.id)));
  const chosen = ids.flatMap((id) =>
    rows.filter((s) => s.id === id).map((s) => ({ ...s, column }) as DraftSection),
  );
  // Whatever is left in a list that was changed has been removed from it.
  return arranged({ ...groups, [slot]: chosen });
}
