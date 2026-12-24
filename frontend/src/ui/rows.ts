/**
 * Style of a wrapping row with up to `perRow` buttons in each line. Five become three
 * and two, as a single one would fill a line of its own. Narrow displays wrap earlier.
 */
export function evenRows(count: number, perRow = 4): string {
  const lines = Math.ceil(count / perRow) || 1;
  const columns = Math.ceil(count / lines) || 1;
  // Slightly less than fits, or rounding could wrap the last one.
  return `--share:calc((100% - ${columns - 1} * var(--rp-gap)) / ${columns} - 0.5px)`;
}
