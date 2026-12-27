import type { Plan, PlanPoint, PlanRoom, RailingKind } from "./house.generated";
import { type Point, roundMm, snapGrid, wallDirection, wallLength } from "./plan-geometry";

export type Edge = readonly [begin: PlanPoint, end: PlanPoint];

export const railingOf = ({ kind, railing }: PlanRoom): RailingKind =>
  kind === "balcony" ? (railing ?? "bars") : "none";

/** Whether one can choose what its floor is made of. */
export const hasFloor = ({ kind }: PlanRoom): boolean => kind === "balcony" || kind === "terrace";

/** Where a balcony ends without a wall. */
export function railingsOf(plan: Plan, room: PlanRoom): Edge[] {
  if (railingOf(room) === "none") return [];
  const walls = plan.walls.filter(({ kind }) => kind === "outer" || kind === "inner");
  return room.outline.flatMap((begin, i) => {
    const end = room.outline[(i + 1) % room.outline.length] ?? begin;
    return freeParts([begin, end], walls);
  });
}

/** What is left of an edge without the walls that lie on it. */
function freeParts([begin, end]: Edge, walls: Plan["walls"]): Edge[] {
  const edge = { id: "", kind: "railing" as const, begin, end };
  const length = wallLength(edge);
  if (length < 0.05) return [];
  const [ux, uy] = wallDirection(edge);
  const covered = walls
    .filter((wall) => {
      const [vx, vy] = wallDirection(wall);
      const away = (wall.begin.x - begin.x) * -uy + (wall.begin.y - begin.y) * ux;
      return Math.abs(ux * vy - uy * vx) < 0.02 && Math.abs(away) < 0.2;
    })
    .map((wall) => {
      const ends = [wall.begin, wall.end].map(
        ({ x, y }) => (x - begin.x) * ux + (y - begin.y) * uy,
      );
      return [Math.min(...ends), Math.max(...ends)] as const;
    })
    .sort(([a], [b]) => a - b);
  const at = (along: number): PlanPoint => ({ x: begin.x + ux * along, y: begin.y + uy * along });
  const parts: Edge[] = [];
  let from = 0;
  for (const [low, high] of [...covered, [length, length] as const]) {
    // The end of a wall reaches a little further than its middle.
    if (Math.min(low, length) - from > 0.2) parts.push([at(from), at(Math.min(low, length))]);
    from = Math.max(from, high);
  }
  return parts;
}

/** Whether all of its corners are square, whatever way it is turned. */
function isRectangle(outline: readonly PlanPoint[]): boolean {
  const [a, b, c, d] = outline;
  if (!a || !b || !c || !d || outline.length !== 4) return false;
  const isSquare = (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y);
  return (
    Math.abs(isSquare) < 0.01 && Math.hypot(a.x + c.x - b.x - d.x, a.y + c.y - b.y - d.y) < 0.01
  );
}

const directionOf = (from: PlanPoint, to: PlanPoint): Point => {
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  return [(to.x - from.x) / length, (to.y - from.y) / length];
};
const moved = ({ x, y }: PlanPoint, [ux, uy]: Point, by: number): PlanPoint => ({
  x: roundMm(x + ux * by),
  y: roundMm(y + uy * by),
});
const SMALLEST = 0.3;

/** Moves one side outwards or inwards. The sides next to it stay as straight as they were. */
export function moveOutlineEdge(
  outline: readonly PlanPoint[],
  index: number,
  to: Point,
  free = false,
): readonly PlanPoint[] {
  const count = outline.length;
  const [before, a, b, after] = [-1, 0, 1, 2].map((i) => outline[(index + i + count) % count]);
  if (!before || !a || !b || !after) return outline;
  const [ux, uy] = directionOf(a, b);
  const across = (to[0] - a.x) * -uy + (to[1] - a.y) * ux;
  const by = free ? across : snapGrid(across);
  const [sideA, sideB] = [directionOf(before, a), directionOf(after, b)];
  // Along the sides next to it, which need not be square to it.
  const share = ([vx, vy]: Point): number => {
    const climb = vx * -uy + vy * ux;
    return Math.abs(climb) < 0.2 ? 0 : by / climb;
  };
  const [stepA, stepB] = [share(sideA), share(sideB)];
  const isGone = (from: PlanPoint, corner: PlanPoint, step: number) =>
    Math.hypot(corner.x - from.x, corner.y - from.y) + step < SMALLEST;
  if (isGone(before, a, stepA) || isGone(after, b, stepB)) return outline;
  return outline.map((point) =>
    point === a ? moved(a, sideA, stepA) : point === b ? moved(b, sideB, stepB) : point,
  );
}

/** Moves a corner. A rectangle stays one, unless `free` is set. */
export function moveOutlineCorner(
  outline: readonly PlanPoint[],
  index: number,
  to: Point,
  free = false,
): readonly PlanPoint[] {
  if (!free && isRectangle(outline)) {
    const once = moveOutlineEdge(outline, index, to);
    return moveOutlineEdge(once, (index + outline.length - 1) % outline.length, to);
  }
  const at = free ? roundMm : (value: number) => snapGrid(value);
  return outline.map((point, i) => (i === index ? { x: at(to[0]), y: at(to[1]) } : point));
}
