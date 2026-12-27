import type { Column } from "./protocol.generated";

interface Stretch<T> {
  left: T[];
  right: T[];
  full: T[];
}

/** A full-width section ends a pair of columns. Keep the order within each side. */
export function stretches<T extends { readonly column: Column }>(
  sections: readonly T[],
): Stretch<T>[] {
  const result: Stretch<T>[] = [];
  let current: Stretch<T> = { left: [], right: [], full: [] };
  for (const section of sections) {
    current[section.column].push(section);
    if (section.column === "full") {
      result.push(current);
      current = { left: [], right: [], full: [] };
    }
  }
  if (current.left.length || current.right.length) result.push(current);
  return result;
}
