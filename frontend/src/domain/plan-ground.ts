import type {
  GroundGrid,
  GroundPoint,
  House,
  PlanPoint,
  PlanRoom,
  Surroundings,
} from "./house.generated";
import { turner } from "./plan-lot";

/** How the ground around the house rises and falls. Heights are in metres, 0 is the ground floor. */
export interface Ground {
  /** Everything is at 0. */
  readonly isLevel: boolean;
  /** The ground itself, below any terrace. */
  at(x: number, y: number): number;
  /** What one stands on there, such as a terrace. */
  on(x: number, y: number): number;
}

export const LEVEL: Ground = { isLevel: true, at: () => 0, on: () => 0 };

/** How far the ground takes to get to the height of a lawn or a driveway. */
export const USUAL_SLOPE = 2;
export const USUAL_REACH = 8;
/** What the ground has to stay below a terrace. */
const BELOW_TERRACE = 0.06;

/** Terraces and pools are always level. Everything else follows the ground, unless it has a height. */
export const isLevelGround = ({ kind }: PlanRoom): boolean => kind === "terrace" || kind === "pool";

const isOnGround = ({ kind }: PlanRoom): boolean => kind !== "room" && kind !== "balcony";

const smooth = (share: number): number => {
  const t = Math.max(0, Math.min(1, share));
  return t * t * (3 - 2 * t);
};
const mix = (from: number, to: number, share: number): number => from + (to - from) * share;

type Height = (x: number, y: number) => number;

/** Ground that somebody has shaped, on top of what maps know. */
export function groundOf(house: House, surroundings?: Surroundings | null): Ground {
  const outdoors = house.plans.find(({ building }) => building === null);
  const points = outdoors?.ground ?? [];
  const rooms = (outdoors?.rooms ?? []).filter(isOnGround);
  const grids = surroundings?.grids.length ? surroundings : undefined;
  const isShaped = points.length > 0 || rooms.some(({ elevation }) => elevation);
  const isRaised = house.buildings.some(({ elevation }) => elevation);
  if (!grids && !isShaped && !isRaised) return LEVEL;

  const natural = grids ? mapped(grids, house.north) : () => 0;
  const drawn: Height = points.length > 0 ? (x, y) => shaped(points, x, y, natural(x, y)) : natural;
  const areas = rooms
    .map((room) => areaOn(room, drawn))
    .filter((area) => area !== undefined)
    .sort((a, b) => b.size - a.size);
  const at: Height = (x, y) =>
    areas.reduce((height, area) => area.shape(x, y, height), drawn(x, y));
  // The smallest one is on top.
  const terraces = areas.filter(({ isTerrace }) => isTerrace).reverse();
  return {
    isLevel: false,
    at,
    on: (x, y) => {
      const terrace = terraces.find(({ outline }) => distanceTo(outline, x, y) === 0);
      return terrace ? Math.max(terrace.height, at(x, y)) : at(x, y);
    },
  };
}

/** How high the top of a level area is. */
export const heightOfRoom = (room: PlanRoom, ground: Ground): number =>
  room.elevation ?? (room.kind === "pool" ? middleHeight(room, ground.at) : 0);

interface ShapedArea {
  readonly outline: readonly PlanPoint[];
  readonly size: number;
  readonly height: number;
  readonly isTerrace: boolean;
  shape(x: number, y: number, height: number): number;
}

function areaOn(room: PlanRoom, natural: Height): ShapedArea | undefined {
  const { outline, kind, slope = USUAL_SLOPE } = room;
  const isTerrace = kind === "terrace";
  if (room.elevation === undefined && !isLevelGround(room)) return undefined;
  const height = room.elevation ?? (isTerrace ? 0 : middleHeight(room, natural));
  const reach = isTerrace && room.slope === undefined ? 1 : slope;
  const box = boxOf(outline, reach);
  return {
    outline,
    size: (box.x1 - box.x0) * (box.y1 - box.y0),
    height,
    isTerrace,
    shape: (x, y, before) => {
      if (x < box.x0 || x > box.x1 || y < box.y0 || y > box.y1) return before;
      // A terrace may stand higher than the ground, which only must not come through.
      const wanted = isTerrace ? Math.min(before, height - BELOW_TERRACE) : height;
      const away = distanceTo(outline, x, y);
      return mix(before, wanted, away === 0 ? 1 : 1 - smooth(away / (reach || 1e-6)));
    },
  };
}

function middleHeight({ outline }: PlanRoom, height: Height): number {
  const sum = outline.reduce((total, { x, y }) => total + height(x, y), 0);
  return sum / outline.length;
}

/** Each point has its height right where it is, and less to say the farther away. */
function shaped(points: readonly GroundPoint[], x: number, y: number, natural: number): number {
  let weights = 0;
  let sum = 0;
  let rest = 0;
  for (const point of points) {
    const { height, reach } = point;
    const away = Math.hypot(x - point.x, y - point.y);
    if (away >= reach) continue;
    if (away < 1e-3) return height;
    const weight = ((reach - away) / (reach * away)) ** 2;
    weights += weight;
    sum += weight * height;
    rest += weight / reach ** 2;
  }
  if (weights === 0) return natural;
  const own = rest / weights;
  return (sum + own * natural) / (weights + own);
}

/** The heights that maps know, turned like the plot. */
function mapped({ x: middleX, y: middleY, grids }: Surroundings, north: number): Height {
  const back = turner(-north, { x: 0, y: 0 });
  return (x, y) => {
    const point = back({ x: x - middleX, y: y - middleY });
    let height: number | undefined;
    // From the coarsest to the finest, which takes over towards its middle.
    for (const grid of [...grids].reverse()) {
      const { value, share } = lookUp(grid, point);
      height = height === undefined ? value : mix(height, value, share);
    }
    return height ?? 0;
  };
}

function lookUp(
  { x, y, step, columns, heights }: GroundGrid,
  point: PlanPoint,
): { readonly value: number; readonly share: number } {
  const rows = Math.floor(heights.length / columns);
  const column = (point.x - x) / step;
  const row = (point.y - y) / step;
  const edge = Math.min(column, row, columns - 1 - column, rows - 1 - row);
  const cx = Math.max(0, Math.min(columns - 1, column));
  const cy = Math.max(0, Math.min(rows - 1, row));
  const [left, top] = [Math.min(Math.floor(cx), columns - 2), Math.min(Math.floor(cy), rows - 2)];
  const at = (c: number, r: number): number => heights[r * columns + c] ?? 0;
  const [dx, dy] = [cx - left, cy - top];
  return {
    value: mix(
      mix(at(left, top), at(left + 1, top), dx),
      mix(at(left, top + 1), at(left + 1, top + 1), dx),
      dy,
    ),
    share: smooth(edge / Math.max(1, Math.min(columns, rows) / 8)),
  };
}

export interface GroundBox {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export function boxOf(outline: readonly PlanPoint[], margin = 0): GroundBox {
  const xs = outline.map(({ x }) => x);
  const ys = outline.map(({ y }) => y);
  return {
    x0: Math.min(...xs) - margin,
    y0: Math.min(...ys) - margin,
    x1: Math.max(...xs) + margin,
    y1: Math.max(...ys) + margin,
  };
}

/** To the edge of an outline, or 0 inside of it. */
function distanceTo(outline: readonly PlanPoint[], x: number, y: number): number {
  let nearest = Number.POSITIVE_INFINITY;
  let isInside = false;
  let a = outline[outline.length - 1];
  if (!a) return nearest;
  for (const b of outline) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const along = ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1);
    const t = Math.max(0, Math.min(1, along));
    nearest = Math.min(nearest, Math.hypot(x - a.x - t * dx, y - a.y - t * dy));
    if (a.y > y !== b.y > y && x < (dx * (y - a.y)) / dy + a.x) isInside = !isInside;
    a = b;
  }
  return isInside ? 0 : nearest;
}

export interface Contour {
  readonly height: number;
  /** Pairs of points. */
  readonly lines: readonly (readonly [PlanPoint, PlanPoint])[];
}

/** Lines of the same height, to see the shape of the ground from above. */
export function contoursOf(ground: Ground, box: GroundBox): Contour[] {
  if (ground.isLevel) return [];
  const size = Math.max(box.x1 - box.x0, box.y1 - box.y0);
  const step = Math.max(0.5, size / 80);
  const columns = Math.ceil((box.x1 - box.x0) / step);
  const rows = Math.ceil((box.y1 - box.y0) / step);
  const heights: number[][] = Array.from({ length: rows + 1 }, (_, r) =>
    Array.from({ length: columns + 1 }, (_, c) => ground.at(box.x0 + c * step, box.y0 + r * step)),
  );
  const all = heights.flat();
  const [low, high] = [Math.min(...all), Math.max(...all)];
  const apart =
    [0.25, 0.5, 1, 2, 5, 10, 20].find((a) => (high - low) / a <= 12) ?? (high - low) / 12;
  const contours: Contour[] = [];
  for (let height = Math.ceil(low / apart) * apart; height <= high; height += apart) {
    const lines = contourAt(heights, height + 1e-6, box, step);
    if (lines.length > 0) contours.push({ height: Math.round(height * 100) / 100, lines });
  }
  return contours;
}

function contourAt(
  heights: readonly (readonly number[])[],
  height: number,
  { x0, y0 }: GroundBox,
  step: number,
): (readonly [PlanPoint, PlanPoint])[] {
  const lines: (readonly [PlanPoint, PlanPoint])[] = [];
  for (let r = 0; r + 1 < heights.length; r++) {
    const row = heights[r] ?? [];
    for (let c = 0; c + 1 < row.length; c++) {
      const corner = (dx: number, dy: number): readonly [number, number, number] => [
        x0 + (c + dx) * step,
        y0 + (r + dy) * step,
        heights[r + dy]?.[c + dx] ?? 0,
      ];
      const [a, b, d, e] = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)];
      for (const triangle of [
        [a, b, d],
        [a, d, e],
      ]) {
        const cuts = triangle.flatMap((from, i): PlanPoint[] => {
          const to = triangle[(i + 1) % 3] ?? from;
          if (from[2] > height === to[2] > height) return [];
          const t = (height - from[2]) / (to[2] - from[2]);
          return [{ x: mix(from[0], to[0], t), y: mix(from[1], to[1], t) }];
        });
        if (cuts[0] && cuts[1]) lines.push([cuts[0], cuts[1]]);
      }
    }
  }
  return lines;
}
