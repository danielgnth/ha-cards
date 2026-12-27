/**
 * Finds walls, windows and doors in a picture of a floor plan, without any help from elsewhere.
 * Walls are bars that are thicker than all other lines, go straight across or down, and are either
 * filled or have an outline. Everything else is taken for furniture, stairs and writing.
 */

/** How dark each pixel is, from 0 for paper to 255, row by row. */
export interface Picture {
  readonly width: number;
  readonly height: number;
  readonly dark: Uint8Array;
}

export interface ScannedOpening {
  readonly kind: "window" | "door" | "passage";
  /** From the beginning of the wall to its middle, in metres. */
  readonly at: number;
  readonly width: number;
  /** Of a door: at which end it hangs, and to which side it opens. */
  readonly hangsAt?: "begin" | "end";
  readonly opensTo?: "left" | "right";
}

/** In metres from the upper left corner of the picture, along the middle of the wall. */
export interface ScannedWall {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly thickness: number;
  readonly openings: readonly ScannedOpening[];
}

export type WallStyle = "filled" | "outlined";

/** Everything is looked at in this size, in pixels per metre. */
export const FINE = 50;
const px = (metres: number): number => metres * FINE;

/** One bit per pixel, with a direction, so that walls down are found like walls across. */
class Bits {
  readonly width: number;
  readonly height: number;
  private readonly data: Uint8Array;
  private readonly isTurned: boolean;

  constructor(width: number, height: number, data: Uint8Array, isTurned = false) {
    this.width = width;
    this.height = height;
    this.data = data;
    this.isTurned = isTurned;
  }

  get turned(): Bits {
    return new Bits(this.height, this.width, this.data, !this.isTurned);
  }

  at(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return false;
    const index = this.isTurned ? x * this.height + y : y * this.width + x;
    return this.data[index] === 1;
  }
}

interface Shades {
  /** Where most of a pixel is dark. */
  readonly solid: Bits;
  /** Where anything is dark, even a thin line. */
  readonly any: Bits;
}

/** Between the paper and the ink of this picture, whatever their colors are. */
function inkOf({ dark }: Picture): { readonly solid: number; readonly any: number } {
  const counts = new Uint32Array(256);
  for (const value of dark) counts[value] = (counts[value] ?? 0) + 1;
  let paper = 0;
  for (let i = 1; i < 128; i++) if ((counts[i] ?? 0) > (counts[paper] ?? 0)) paper = i;
  let ink = 255;
  for (let sum = 0; ink > 0; ink--) {
    sum += counts[ink] ?? 0;
    if (sum > dark.length * 0.004) break;
  }
  // Doors and windows are often drawn in gray.
  return { solid: paper + (ink - paper) * 0.5, any: paper + (ink - paper) * 0.25 };
}

/** No picture of a floor shows more square metres. It would not fit into memory either. */
const LARGEST = 6000;

/** Whether a picture of that size can be a floor. Otherwise its length is wrong. */
export const isScannable = (
  { width, height }: Pick<Picture, "width" | "height">,
  metresPerPixel: number,
) =>
  width * height * metresPerPixel ** 2 <= LARGEST &&
  width * metresPerPixel > 1 &&
  height * metresPerPixel > 1;

export function shadesOf(picture: Picture, metresPerPixel: number): Shades {
  const { width: w, height: h, dark } = picture;
  const ink = inkOf(picture);
  const ratio = 1 / (metresPerPixel * FINE);
  const [width, height] = [Math.max(1, Math.round(w / ratio)), Math.max(1, Math.round(h / ratio))];
  const solid = new Uint8Array(width * height);
  const any = new Uint8Array(width * height);
  const columns = rangesOf(width, w, ratio);
  const countIn = (rows: Range, [left, right]: Range, limit: number): number => {
    let count = 0;
    for (let row = rows[0]; row < rows[1]; row++) {
      for (let at = row * w + left; at < row * w + right; at++)
        if ((dark[at] ?? 0) > limit) count++;
    }
    return count;
  };
  rangesOf(height, h, ratio).forEach((rows, y) => {
    columns.forEach((range, x) => {
      const at = y * width + x;
      const size = (rows[1] - rows[0]) * (range[1] - range[0]);
      if (countIn(rows, range, ink.any) > 0) any[at] = 1;
      if (any[at] && countIn(rows, range, ink.solid) * 2 >= size) solid[at] = 1;
    });
  });
  return { solid: new Bits(width, height, solid), any: new Bits(width, height, any) };
}

type Range = readonly [from: number, to: number];

/** Which pixels of the picture belong to each one that is looked at. */
const rangesOf = (count: number, size: number, ratio: number): Range[] =>
  Array.from({ length: count }, (_, i) => {
    const from = Math.min(size - 1, Math.floor(i * ratio));
    return [from, Math.max(from + 1, Math.min(size, Math.floor((i + 1) * ratio)))] as const;
  });

/** Fills the space between two lines that run along each other like the sides of a wall. */
function filledBetween(any: Bits): Bits {
  const { width, height } = any;
  const inside = new Uint8Array(width * height);
  markRuns(any, (x, y) => {
    inside[y * width + x] = 1;
  });
  markRuns(any.turned, (x, y) => {
    inside[x * width + y] = 1;
  });
  const filled = new Bits(width, height, inside);
  const result = inside.slice();
  // The lines on both sides belong to the wall.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const isNear = [-1, 0, 1].some((d) => filled.at(x + d, y) || filled.at(x, y + d));
      if (isNear && any.at(x, y)) result[y * width + x] = 1;
    }
  }
  return new Bits(width, height, result);
}

/** Only where the same gap goes on for a while, it is a wall. */
function markRuns(bits: Bits, mark: (x: number, y: number) => void): void {
  const { width, height } = bits;
  const gaps = gapsIn(bits);
  for (let y = 0; y < height; y++) {
    let from = 0;
    for (let x = 0; x <= width; x++) {
      if (x < width && gaps[y * width + x]) continue;
      if (x - from >= px(0.5)) for (let k = from; k < x; k++) mark(k, y);
      from = x + 1;
    }
  }
}

/** Between two lines above each other. Several in a row are the steps of stairs. */
function gapsIn(bits: Bits): Uint8Array {
  const { width, height } = bits;
  const result = new Uint8Array(width * height);
  for (let x = 0; x < width; x++) {
    const gaps: (readonly [from: number, to: number])[] = [];
    let from = -1;
    for (let y = 0; y < height; y++) {
      if (!bits.at(x, y)) continue;
      if (from >= 0 && y - from > 1) gaps.push([from + 1, y]);
      from = y;
    }
    gaps.forEach(([begin, end], i) => {
      const size = end - begin;
      if (size < px(0.06) || size > px(0.46)) return;
      const isLike = (other: readonly [number, number] | undefined): boolean =>
        other !== undefined && Math.abs(other[1] - other[0] - size) <= 2;
      if (isLike(gaps[i - 1]) && isLike(gaps[i + 1])) return;
      for (let y = begin; y < end; y++) result[y * width + x] = 1;
    });
  }
  return result;
}

/** A piece of a wall that goes across, in pixels. */
interface Bar {
  from: number;
  to: number;
  middle: number;
  thickness: number;
}

const THINNEST = 0.07;
const THICKEST = 0.7;

/** What is dark in a column without a break, if it is as thick as a wall can be. */
function crossingsAt(bits: Bits, x: number): Pick<Bar, "middle" | "thickness">[] {
  const result: Pick<Bar, "middle" | "thickness">[] = [];
  let from = -1;
  for (let y = 0; y <= bits.height; y++) {
    const isDark = bits.at(x, y);
    if (isDark && from < 0) from = y;
    if (isDark || from < 0) continue;
    const thickness = y - from;
    if (thickness >= px(THINNEST) && thickness <= px(THICKEST))
      result.push({ middle: (y + from) / 2, thickness });
    from = -1;
  }
  return result;
}

/** Follows bars from column to column, as long as they stay as thick and where they are. */
function barsIn(bits: Bits): Bar[] {
  const done: Bar[] = [];
  let open: Bar[] = [];
  for (let x = 0; x <= bits.width; x++) {
    const next: Bar[] = [];
    for (const { middle, thickness } of crossingsAt(bits, x)) {
      const index = open.findIndex(
        (bar) =>
          Math.abs(bar.middle - middle) <= 1.6 &&
          Math.abs(bar.thickness - thickness) <= Math.max(2, bar.thickness * 0.3),
      );
      const [bar] = index < 0 ? [] : open.splice(index, 1);
      if (!bar) {
        next.push({ from: x, to: x + 1, middle, thickness });
        continue;
      }
      const weight = 1 / Math.min(x + 1 - bar.from, 40);
      bar.to = x + 1;
      bar.middle += (middle - bar.middle) * weight;
      bar.thickness += (thickness - bar.thickness) * weight;
      next.push(bar);
    }
    done.push(...open);
    open = next;
  }
  return done.filter(({ from, to }) => to - from >= px(0.1));
}

const isStrong = ({ from, to, thickness }: Bar): boolean =>
  to - from >= Math.max(px(0.4), thickness * 1.7);

const isInLine = (a: Bar, b: Bar): boolean =>
  Math.abs(a.middle - b.middle) <= px(0.07) &&
  Math.abs(a.thickness - b.thickness) <= Math.max(3, Math.max(a.thickness, b.thickness) * 0.45);

/** All bars that belong to the same line, from left to right. Short ones need a long one nearby. */
function linesOf(bars: readonly Bar[], crossing: readonly Bar[]): Bar[][] {
  const strong = bars.filter(isStrong);
  const walls = crossing.filter(isStrong);
  // The stub between a door and a corner.
  const isStub = (bar: Bar): boolean =>
    walls.some(
      (wall) =>
        Math.max(wall.thickness, bar.thickness) < 2.2 * Math.min(wall.thickness, bar.thickness) &&
        bar.middle > wall.from - bar.thickness - 4 &&
        bar.middle < wall.to + bar.thickness + 4 &&
        Math.min(Math.abs(bar.from - wall.middle), Math.abs(bar.to - wall.middle)) <
          wall.thickness / 2 + 4,
    );
  const kept = bars
    .filter(
      (bar) =>
        isStrong(bar) ||
        isStub(bar) ||
        strong.some((s) => isInLine(s, bar) && Math.max(s.from - bar.to, bar.from - s.to) < px(4)),
    )
    .sort((a, b) => a.from - b.from);
  const lines: Bar[][] = [];
  for (const bar of kept) {
    const line = lines.find((l) => {
      const last = l[l.length - 1];
      return last && isInLine(last, bar) && bar.from >= last.to - 2;
    });
    if (line) line.push(bar);
    else lines.push([bar]);
  }
  return lines;
}

interface Gap {
  readonly from: number;
  readonly to: number;
  readonly found: Omit<ScannedOpening, "at" | "width">;
}

interface Line {
  from: number;
  to: number;
  readonly middle: number;
  readonly thickness: number;
  readonly gaps: Gap[];
}

/** How much of a row between two places is dark. */
function shareAlong(from: number, to: number, isDark: (x: number) => boolean): number {
  let count = 0;
  for (let x = Math.round(from); x < to; x++) if (isDark(x)) count++;
  return count / Math.max(1, Math.round(to) - Math.round(from));
}

/** What one meets on the way through a wall. */
function runsAt(
  any: Bits,
  x: number,
  middle: number,
  half: number,
): { readonly count: number; readonly longest: number } {
  let [count, longest, run] = [0, 0, 0];
  for (let y = Math.floor(middle - half); y <= middle + half + 1; y++) {
    if (y <= middle + half && any.at(x, y)) {
      if (run === 0) count++;
      run++;
      longest = Math.max(longest, run);
    } else run = 0;
  }
  return { count, longest };
}

/** What is in a gap of a wall: the lines of a window, the arc of a door, or nothing. */
function lookInto(
  any: Bits,
  bar: Pick<Bar, "middle" | "thickness">,
  from: number,
  to: number,
): Gap["found"] | "wall" | undefined {
  const size = to - from;
  if (size < px(0.45) || size > px(6)) return undefined;
  const { middle, thickness } = bar;
  const half = thickness / 2 + 1;
  const lines = shareAlong(from + 2, to - 2, (x) => runsAt(any, x, middle, half).count > 0);
  const sides = shareAlong(from + 2, to - 2, (x) => runsAt(any, x, middle, half).count > 1);
  const thick = shareAlong(
    from + 2,
    to - 2,
    (x) => runsAt(any, x, middle, half).longest > thickness * 0.45,
  );
  if (thick > 0.85) return "wall";
  const door = size < px(3.2) ? doorIn(any, middle, thickness, from, to) : undefined;
  if (door) return door;
  if (sides > 0.6 || lines > 0.85) return { kind: "window" };
  return size < px(2.6) ? { kind: "passage" } : undefined;
}

/** How an arc may be drawn: from which part of the wall, and how large. */
const ARCS = [0, 0.5, -0.5].flatMap((off) => [0.88, 0.94, 1, 1.06].map((size) => ({ off, size })));
const ARC_POINTS = Array.from({ length: 24 }, (_, i) => ((12 + i * 2.8) * Math.PI) / 180);

/** The arc that a door draws when it opens, from either end and to either side. */
function doorIn(
  any: Bits,
  middle: number,
  thickness: number,
  from: number,
  to: number,
): Gap["found"] | undefined {
  const around = [-1, 0, 1];
  const isNear = (x: number, y: number): boolean =>
    around.some((dy) => around.some((dx) => any.at(Math.round(x) + dx, Math.round(y) + dy)));
  const swings = (["begin", "end"] as const).flatMap((hangsAt) =>
    ([-1, 1] as const).map((side) => ({ hangsAt, side })),
  );
  const [best] = swings
    .map(({ hangsAt, side }) => {
      const shares = ARCS.map(({ off, size }) => {
        const radius = (to - from) * size;
        const hits = ARC_POINTS.filter((angle) => {
          const across = Math.cos(angle) * radius;
          const x = hangsAt === "begin" ? from + across : to - across;
          return isNear(x, middle + side * (off * thickness + Math.sin(angle) * radius));
        });
        return hits.length / ARC_POINTS.length;
      });
      return { hangsAt, side, share: Math.max(...shares) };
    })
    .sort((a, b) => b.share - a.share);
  if (!best || best.share < 0.74) return undefined;
  return { kind: "door", hangsAt: best.hangsAt, opensTo: best.side > 0 ? "right" : "left" };
}

/** Joins what belongs together, and remembers what interrupts it. */
function joinedLine(bars: readonly Bar[], shades: Shades): Line[] {
  const lines: Line[] = [];
  let line: Line | undefined;
  for (const bar of bars) {
    const found = line && between(line, bar, shades);
    if (line && found) {
      if (found !== "wall") line.gaps.push({ from: line.to, to: bar.from, found });
      line.to = bar.to;
    } else {
      line = { ...bar, gaps: [] };
      lines.push(line);
    }
  }
  return lines;
}

/** What is between two pieces of a wall, or nothing if they do not belong together. */
function between(line: Line, bar: Bar, { solid, any }: Shades): Gap["found"] | "wall" | undefined {
  if (bar.from - line.to < px(0.12)) return "wall";
  const y = Math.round((line.middle + bar.middle) / 2);
  // The middle line of a window alone is not a wall.
  const isThick = (x: number): boolean =>
    runsAt(solid, x, y, bar.thickness / 2 + 1).longest > bar.thickness * 0.6;
  if (shareAlong(line.to, bar.from, isThick) > 0.92) return "wall";
  return lookInto(any, bar, line.to, bar.from);
}

/** In walls with an outline, windows are where another line goes on inside of it. */
function findWindows(line: Line, any: Bits): void {
  // In a thin wall, its own two sides are too close to tell.
  if (line.thickness < px(0.2)) return;
  const inner = line.thickness * 0.32;
  for (let y = Math.ceil(line.middle - inner); y <= line.middle + inner; y++) {
    let from = line.from;
    for (let x = line.from; x <= line.to + 1; x++) {
      if (x <= line.to && any.at(Math.round(x), y)) continue;
      const isFree = !line.gaps.some((gap) => gap.from < x && gap.to > from);
      if (x - from >= px(0.45) && x - from < px(6) && isFree)
        line.gaps.push({ from, to: x, found: { kind: "window" } });
      from = x + 1;
    }
  }
}

/** Brings the ends of a wall to the middle of the wall that it meets, also across a door. */
function connect(line: Line, others: readonly Line[], shades: Shades): void {
  for (const end of ["from", "to"] as const) {
    const outwards = end === "from" ? -1 : 1;
    const meets = others
      .filter(({ from, to, thickness }) => {
        const slack = px(0.15) + thickness / 2;
        return line.middle > from - slack && line.middle < to + slack;
      })
      .map((other) => ({ other, away: (other.middle - line[end]) * outwards }))
      .filter(({ other, away }) => away > -other.thickness - 2 && away < px(2.6))
      .sort((a, b) => Math.abs(a.away) - Math.abs(b.away));
    const [nearest] = meets;
    if (!nearest) continue;
    const { other, away } = nearest;
    const face = other.middle - (outwards * other.thickness) / 2;
    if (away <= other.thickness / 2 + px(0.14)) {
      line[end] = other.middle;
      continue;
    }
    const [from, to] = outwards > 0 ? [line.to, face] : [face, line.from];
    const found = lookInto(shades.any, line, from, to);
    // Without a door or a window, a wall may just as well end there.
    if (found === "wall") {
      line[end] = other.middle;
      continue;
    }
    if (!found || (found.kind === "passage" && to - from > px(1.15))) continue;
    line.gaps.push({ from, to, found });
    line[end] = other.middle;
  }
}

/** Both directions together, in metres. */
function found(shades: Shades): { readonly across: Line[]; readonly down: Line[] } {
  const turned: Shades = { solid: shades.solid.turned, any: shades.any.turned };
  const [flat, steep] = withoutThin(barsIn(shades.solid), barsIn(turned.solid));
  const linesIn = (bars: readonly Bar[], crossing: readonly Bar[], s: Shades): Line[] =>
    withoutTwins(linesOf(bars, crossing).flatMap((line) => joinedLine(line, s)));
  const [across, down] = [linesIn(flat, steep, shades), linesIn(steep, flat, turned)];
  for (let round = 0; round < 2; round++) {
    for (const line of across) connect(line, down, shades);
    for (const line of down) connect(line, across, turned);
  }
  return { across: across.filter(isFixed(down)), down: down.filter(isFixed(across)) };
}

/** Next to thick walls, a thin one is the edge of a carpet. */
function withoutThin(...groups: readonly [Bar[], Bar[]]): readonly [Bar[], Bar[]] {
  const strong = groups.flat().filter(isStrong);
  const all = strong.reduce((sum, { from, to }) => sum + to - from, 0);
  let sum = 0;
  const usual = strong
    .sort((a, b) => b.thickness - a.thickness)
    .find(({ from, to }) => {
      sum += to - from;
      return sum > all * 0.3;
    });
  const least = (usual?.thickness ?? 0) * 0.25;
  const [flat, steep] = groups.map((bars) => bars.filter((bar) => bar.thickness > least));
  return [flat ?? [], steep ?? []];
}

/** Two lines in the same wall, such as its edge next to a window, are one. */
function withoutTwins(lines: readonly Line[]): Line[] {
  const thick = [...lines].sort((a, b) => b.thickness - a.thickness);
  return thick.filter((line, i) => {
    const covered = thick.slice(0, i).some((other) => {
      const apart = Math.abs(other.middle - line.middle);
      const shared = Math.min(other.to, line.to) - Math.max(other.from, line.from);
      return (
        apart < (other.thickness + line.thickness) / 2 + 2 && shared > (line.to - line.from) * 0.6
      );
    });
    return !covered;
  });
}

/** Something short that only touches a wall at one end is a chimney or a pillar. */
const isFixed =
  (others: readonly Line[]) =>
  (line: Line): boolean => {
    if (line.gaps.length > 0 || line.to - line.from > px(0.9)) return true;
    const ends = [line.from, line.to].filter((end) =>
      others.some(
        ({ middle, from, to }) =>
          Math.abs(middle - end) < 3 && line.middle > from - 3 && line.middle < to + 3,
      ),
    );
    return ends.length > 1;
  };

const lengthOf = ({ x0, y0, x1, y1 }: ScannedWall): number => Math.hypot(x1 - x0, y1 - y0);

function touches(a: ScannedWall, b: ScannedWall): boolean {
  const slack = 0.1;
  return (
    Math.min(a.x0, a.x1) <= Math.max(b.x0, b.x1) + slack &&
    Math.min(b.x0, b.x1) <= Math.max(a.x0, a.x1) + slack &&
    Math.min(a.y0, a.y1) <= Math.max(b.y0, b.y1) + slack &&
    Math.min(b.y0, b.y1) <= Math.max(a.y0, a.y1) + slack
  );
}

/** Everything that hangs together with a wall, which is taken out of the others. */
function groupOf(first: ScannedWall, others: Set<ScannedWall>): ScannedWall[] {
  const group = [first];
  others.delete(first);
  for (const wall of group) {
    const next = [...others].filter((other) => touches(wall, other));
    for (const other of next) others.delete(other);
    group.push(...next);
  }
  return group;
}

/** Leaves out what hangs together but is too small to be a room. */
function withoutFurniture(walls: readonly ScannedWall[]): ScannedWall[] {
  const left = new Set(walls);
  return walls.flatMap((wall) => {
    if (!left.has(wall)) return [];
    const group = groupOf(wall, left);
    const total = group.reduce((sum, other) => sum + lengthOf(other), 0);
    if (total < (group.length > 2 ? 5 : 3.5)) return [];
    return group.filter((other) => lengthOf(other) > 0.25);
  });
}

const inMetres = (value: number): number => Math.round((value / FINE) * 100) / 100;

function wallFrom(line: Line, isDown: boolean): ScannedWall {
  const [from, to, middle] = [line.from, line.to, line.middle].map(inMetres) as [
    number,
    number,
    number,
  ];
  const openings = [...line.gaps]
    .sort((a, b) => a.from - b.from)
    .map(
      ({ from: begin, to: end, found }): ScannedOpening => ({
        ...found,
        // Down, right and left change places.
        ...(isDown && found.opensTo && { opensTo: found.opensTo === "left" ? "right" : "left" }),
        at: Math.round((inMetres((begin + end) / 2) - from) * 100) / 100,
        width: inMetres(end - begin),
      }),
    );
  const place = isDown
    ? { x0: middle, y0: from, x1: middle, y1: to }
    : { x0: from, y0: middle, x1: to, y1: middle };
  return { ...place, thickness: inMetres(line.thickness), openings };
}

function scanAs(style: WallStyle, shades: Shades): ScannedWall[] {
  const solid = style === "filled" ? shades.solid : filledBetween(shades.any);
  const { across, down } = found({ solid, any: shades.any });
  if (style === "outlined") {
    for (const line of across) findWindows(line, shades.any);
    for (const line of down) findWindows(line, shades.any.turned);
  }
  return withoutFurniture([
    ...across.map((line) => wallFrom(line, false)),
    ...down.map((line) => wallFrom(line, true)),
  ]);
}

/** Without a style, it takes the one that finds more. Filled walls are the more certain ones. */
export function scanPlan(
  picture: Picture,
  metresPerPixel: number,
  style?: WallStyle,
): ScannedWall[] {
  if (!isScannable(picture, metresPerPixel)) return [];
  const shades = shadesOf(picture, metresPerPixel);
  if (style) return scanAs(style, shades);
  const filled = scanAs("filled", shades);
  const total = (walls: readonly ScannedWall[]) => walls.reduce((sum, w) => sum + lengthOf(w), 0);
  if (total(filled) > 25) return filled;
  const outlined = scanAs("outlined", shades);
  return total(outlined) > total(filled) * 1.6 ? outlined : filled;
}
