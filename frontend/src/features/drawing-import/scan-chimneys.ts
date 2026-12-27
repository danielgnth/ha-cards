import { FINE, isScannable, type Picture, shadesOf } from "./scan";

/** In metres from the upper left corner of the picture. */
export interface ScannedChimney {
  /** The middle. */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly depth: number;
}

const LEAST = Math.round(0.28 * FINE);
const MOST = Math.round(0.85 * FINE);
/** Showers are crossed out as well, but they are larger. */
const LARGEST = 0.55 * FINE ** 2;

interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

interface Pixels {
  readonly width: number;
  readonly height: number;
  readonly at: (x: number, y: number) => boolean;
}

/** What is asked about the picture again and again, worked out once. */
class Lines {
  readonly width: number;
  /** How far a line goes on to the right, and down. */
  private readonly right: Uint16Array;
  private readonly down: Uint16Array;
  /** How much is dark above and to the left. */
  private readonly sums: Uint32Array;

  /** One more in each direction, so that nothing has to be asked at the edges. */
  constructor({ width, height, at }: Pixels) {
    this.width = width + 1;
    const size = this.width * (height + 1);
    this.right = new Uint16Array(size);
    this.down = new Uint16Array(size);
    this.sums = new Uint32Array(size);
    for (let i = size - 1; i >= 0; i--) {
      if (!at(i % this.width, Math.floor(i / this.width))) continue;
      this.right[i] = 1 + this.across(i + 1);
      this.down[i] = 1 + this.along(i + this.width);
    }
    for (let i = this.width + 1; i < size; i++) {
      // Its first column belongs to nothing.
      if (i % this.width === 0) continue;
      const [above, left] = [this.sum(i - this.width), this.sum(i - 1)];
      const isDark = this.across(i - this.width - 1) > 0;
      this.sums[i] = (isDark ? 1 : 0) + above + left - this.sum(i - this.width - 1);
    }
  }

  private sum(i: number): number {
    return this.sums[i] ?? 0;
  }

  indexOf(x: number, y: number): number {
    return y * this.width + x;
  }

  across(i: number): number {
    return this.right[i] ?? 0;
  }

  along(i: number): number {
    return this.down[i] ?? 0;
  }

  /** How much of the inside is dark. */
  filled({ x, y, w, h }: Box): number {
    const [x0, y0, x1, y1] = [x + 3, y + 3, x + w - 2, y + h - 2];
    const at = (px: number, py: number): number => this.sum(this.indexOf(px, py));
    const dark = at(x1, y1) - at(x0, y1) - at(x1, y0) + at(x0, y0);
    return dark / Math.max(1, (x1 - x0) * (y1 - y0));
  }

  /** Whether a line goes from one corner to the opposite one. */
  isCrossed({ x, y, w, h }: Box): boolean {
    const steps = Math.max(w, h);
    return [false, true].some((isRising) => {
      let hits = 0;
      for (let i = 0; i <= steps; i++) {
        const px = Math.round(x + (w * i) / steps);
        const py = Math.round(y + (h * (isRising ? steps - i : i)) / steps);
        const index = this.indexOf(px, py);
        if ([index, index + 1, index + this.width].some((at) => this.across(at) > 0)) hits++;
      }
      return hits > steps * 0.93;
    });
  }
}

/** All boxes whose upper left corner is at a point. */
function boxesAt(lines: Lines, x: number, y: number): Box[] {
  const corner = lines.indexOf(x, y);
  const [right, down] = [lines.across(corner), lines.along(corner)];
  if (right <= LEAST || down <= LEAST) return [];
  const found: Box[] = [];
  for (let w = LEAST; w < Math.min(MOST, right); w++) {
    const side = Math.min(MOST, down, lines.along(corner + w));
    for (let h = LEAST; h < side; h++) {
      const box = { x, y, w, h };
      if (lines.across(lines.indexOf(x, y + h)) <= w || w * h > LARGEST) continue;
      if (lines.filled(box) < 0.72 && lines.isCrossed(box)) found.push(box);
    }
  }
  return found;
}

const isApart = (a: Box, b: Box): boolean =>
  a.x + a.w < b.x || b.x + b.w < a.x || a.y + a.h < b.y || b.y + b.h < a.y;

/** Small boxes with a line from corner to corner, half filled or not, are chimneys. */
export function scanChimneys(picture: Picture, metresPerPixel: number): ScannedChimney[] {
  if (!isScannable(picture, metresPerPixel)) return [];
  const { any } = shadesOf(picture, metresPerPixel);
  const lines = new Lines({ width: any.width, height: any.height, at: (x, y) => any.at(x, y) });
  const boxes: Box[] = [];
  for (let y = 0; y < any.height; y++) {
    for (let x = 0; x < any.width; x++) boxes.push(...boxesAt(lines, x, y));
  }
  const kept: Box[] = [];
  for (const box of boxes.sort((a, b) => b.w * b.h - a.w * a.h))
    if (kept.every((other) => isApart(box, other))) kept.push(box);
  const inMetres = (value: number): number => Math.round((value / FINE) * 100) / 100;
  return kept.map(({ x, y, w, h }) => ({
    x: inMetres(x + w / 2),
    y: inMetres(y + h / 2),
    width: inMetres(w),
    depth: inMetres(h),
  }));
}
