import type { Box } from "#domain";

type Points = readonly (readonly [x: number, y: number])[];

const percent = (value: number): string => `${Number((value * 100).toFixed(2))}%`;

/** Where something is on a plan, in shares of its size: nothing has to be measured for that. */
export const across = (x: number, bounds: Box): string => percent((x - bounds.x) / bounds.width);
export const down = (y: number, bounds: Box): string => percent((y - bounds.y) / bounds.height);

export const placeBox = ({ x, y, width, height }: Box, bounds: Box): string =>
  `left:${across(x, bounds)};top:${down(y, bounds)};` +
  `width:${percent(width / bounds.width)};height:${percent(height / bounds.height)}`;

export const polygon = (points: Points, bounds: Box): string =>
  `polygon(${points.map(([x, y]) => `${across(x, bounds)} ${down(y, bounds)}`).join()})`;

/** Of a radius, in both directions. */
export const radius = (cells: number, bounds: Box): string =>
  `${percent(cells / bounds.width)} ${percent(cells / bounds.height)}`;
