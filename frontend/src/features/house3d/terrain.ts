import { Vector3 } from "three";
import type { House, Plan, PlanPoint, RoomKind, Surroundings } from "#shared/domain";
import {
  boxOf,
  GROUNDS,
  type Ground,
  type GroundBox,
  hasFloor,
  isLevelGround,
  turner,
} from "#shared/house";
import { FLOORS, GROUND, MEADOW, NEIGHBOUR, NEIGHBOUR_ROOF, SLAB, styleOf } from "./colors";
import type { MapArea } from "./light-map";
import { type Paint, Shapes, type Vec3 } from "./shapes";

/** What is around the house: nothing as in a studio, plain ground, or a landscape with a sky. */
export type Backdrop = "studio" | "ground" | "sky";

/** Where a building stands, so that no ground comes through its floor. */
export interface Cut {
  readonly outline: readonly PlanPoint[];
  readonly box: GroundBox;
  /** Higher ground covers it. */
  readonly top: number;
}

/** The picture of the ground has the colors. */
const PLAIN: Paint = [1, 1, 1];

/** How far one can see. */
export const HORIZON = 3000;
const MARGIN = 4;
const GROWTH = 1.32;
/** Fine enough to hide the edge of the ground in a wall. */
const PARTS = 8;

/** Lines across the plot, close to each other on it and ever farther apart around it. */
function linesOf(from: number, to: number, step: number, isEndless: boolean): number[] {
  const count = Math.max(1, Math.ceil((to - from) / step));
  const lines = Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);
  if (!isEndless) return lines;
  for (let [away, width] = [0, step]; away < HORIZON; width *= GROWTH) {
    away += width;
    lines.push(to + away);
    lines.unshift(from - away);
  }
  return lines;
}

type Corner = readonly [at: Vec3, normal: Vec3];

/** The ground, and the sides of the block it is on, unless it goes on to the horizon. */
export interface TerrainShapes {
  readonly top: Shapes;
  readonly sides: Shapes;
}

/** The ground, up to the horizon, or like the base of a model. */
export function buildTerrain(
  ground: Ground,
  plot: MapArea,
  cuts: readonly Cut[],
  isEndless: boolean,
): TerrainShapes {
  const top = new Shapes();
  const sides = new Shapes();
  const margin = isEndless ? MARGIN : 0;
  const size = Math.max(plot.width, plot.height) + 2 * margin;
  const step = ground.isLevel ? Math.max(1.5, size / 40) : Math.max(0.5, size / 70);
  const xs = linesOf(plot.x - margin, plot.x + plot.width + margin, step, isEndless);
  const zs = linesOf(plot.y - margin, plot.y + plot.height + margin, step, isEndless);
  // Below the lowest slab, or both would flicker.
  const at = (x: number, z: number): number => ground.at(x, z) - 0.004;
  const corners = zs.map((z, row) =>
    xs.map((x, column): Corner => {
      const near = Math.min(
        (xs[column + 1] ?? x + step) - x,
        (zs[row + 1] ?? z + step) - z,
        20 * step,
      );
      const slope = (a: number, b: number): number => (a - b) / (2 * near);
      return [
        [x, at(x, z), z],
        ground.isLevel
          ? [0, 1, 0]
          : new Vector3(
              slope(at(x - near, z), at(x + near, z)),
              1,
              slope(at(x, z - near), at(x, z + near)),
            )
              .normalize()
              .toArray(),
      ];
    }),
  );
  for (let row = 0; row + 1 < zs.length; row++) {
    for (let column = 0; column + 1 < xs.length; column++) {
      const [a, b] = [corners[row]?.[column], corners[row]?.[column + 1]];
      const [d, c] = [corners[row + 1]?.[column], corners[row + 1]?.[column + 1]];
      if (a && b && c && d) buildCell(top, [a, b, c, d], cuts);
    }
  }
  if (!isEndless) buildEdge(sides, corners);
  return { top, sides };
}

/** Its corners are at the top left, then clockwise. */
type Cell = readonly [Corner, Corner, Corner, Corner];

function buildCell(mesh: Shapes, [a, b, c, d]: Cell, cuts: readonly Cut[]): void {
  const near = cuts.filter(
    ({ box }) => a[0][0] < box.x1 && c[0][0] > box.x0 && a[0][2] < box.y1 && c[0][2] > box.y0,
  );
  if (near.length === 0) {
    mesh.smooth([a, d, c], PLAIN);
    mesh.smooth([a, c, b], PLAIN);
    return;
  }
  const between = (u: number, v: number): Corner => {
    // On the same two triangles as an uncut cell.
    const mix = (i: 0 | 1, k: 0 | 1 | 2): number => {
      const [pa, pb, pc, pd] = [a[i][k], b[i][k], c[i][k], d[i][k]];
      return u > v ? pa + (pb - pa) * u + (pc - pb) * v : pa + (pd - pa) * v + (pc - pd) * u;
    };
    return [
      [mix(0, 0), mix(0, 1), mix(0, 2)],
      [mix(1, 0), mix(1, 1), mix(1, 2)],
    ];
  };
  for (let row = 0; row < PARTS; row++) {
    for (let column = 0; column < PARTS; column++) {
      const [middle] = between((column + 0.5) / PARTS, (row + 0.5) / PARTS);
      if (near.some((cut) => isCut(cut, middle))) continue;
      const corner = (dx: number, dy: number): Corner =>
        between((column + dx) / PARTS, (row + dy) / PARTS);
      mesh.smooth([corner(0, 0), corner(0, 1), corner(1, 1)], PLAIN);
      mesh.smooth([corner(0, 0), corner(1, 1), corner(1, 0)], PLAIN);
    }
  }
}

function isCut({ outline, box, top }: Cut, [x, height, z]: Vec3): boolean {
  if (height >= top || x < box.x0 || x > box.x1 || z < box.y0 || z > box.y1) return false;
  let isIn = false;
  let a = outline[outline.length - 1];
  for (const b of outline) {
    if (a && a.y > z !== b.y > z && x < ((b.x - a.x) * (z - a.y)) / (b.y - a.y) + a.x) isIn = !isIn;
    a = b;
  }
  return isIn;
}

/** The sides of the block that the plot is on. */
function buildEdge(mesh: Shapes, rows: readonly (readonly Corner[])[]): void {
  const first = rows[0] ?? [];
  const last = rows[rows.length - 1] ?? [];
  const lowest = Math.min(...rows.flat().map(([at]) => at[1])) - 0.5;
  const side = (corners: readonly (Corner | undefined)[]): void => {
    for (let i = 0; i + 1 < corners.length; i++) {
      const [a, b] = [corners[i]?.[0], corners[i + 1]?.[0]];
      if (a && b) mesh.polygon([[b[0], lowest, b[2]], [a[0], lowest, a[2]], a, b], SLAB);
    }
  };
  side(first);
  side([...last].reverse());
  side(rows.map((row) => row[row.length - 1]));
  side(rows.map((row) => row[0]).reverse());
}

const PIXELS_PER_METRE = 48;
const LARGEST = 2048;

/** What the ground looks like on the plot: lawns, paths and so on, seen from above. */
export function drawGround(canvas: HTMLCanvasElement, plan: Plan | undefined, area: MapArea): void {
  const pixels = Math.min(PIXELS_PER_METRE, LARGEST / Math.max(area.width, area.height));
  canvas.width = Math.max(1, Math.ceil(area.width * pixels));
  canvas.height = Math.max(1, Math.ceil(area.height * pixels));
  const context = canvas.getContext("2d");
  if (!context) return;
  // What is not painted lies on beyond the edge.
  context.fillStyle = styleOf(MEADOW);
  context.fillRect(0, 0, canvas.width, canvas.height);
  if (!plan) return;
  context.scale(canvas.width / area.width, canvas.height / area.height);
  context.translate(-area.x, -area.y);
  const order = (kind: RoomKind): number => (GROUNDS as readonly RoomKind[]).indexOf(kind);
  const rooms = plan.rooms
    .filter((room) => order(room.kind) >= 0 && !isLevelGround(room) && room.kind !== "balcony")
    .sort((a, b) => order(a.kind) - order(b.kind));
  for (const room of rooms) {
    context.fillStyle = styleOf(
      room.floor && hasFloor(room) ? FLOORS[room.floor] : GROUND[room.kind],
    );
    context.beginPath();
    for (const { x, y } of room.outline) context.lineTo(x, y);
    context.closePath();
    context.fill();
  }
}

/** The houses next door, as far as maps know them. */
export function buildNeighbours(surroundings: Surroundings, north: number): Shapes[] {
  const turn = turner(north, { x: 0, y: 0 });
  return surroundings.neighbours.map(({ base, roof }) => {
    const mesh = new Shapes();
    const edges = new Map<string, readonly [Vec3, Vec3]>();
    for (let i = 0; i + 8 < roof.length; i += 9) {
      const corner = (at: number): Vec3 => {
        const { x, y } = turn({ x: roof[i + at] ?? 0, y: roof[i + at + 1] ?? 0 });
        return [x + surroundings.x, roof[i + at + 2] ?? 0, y + surroundings.y];
      };
      const face = upwards([corner(0), corner(3), corner(6)]);
      mesh.polygon(face, NEIGHBOUR_ROOF);
      face.forEach((a, k) => {
        const b = face[(k + 1) % 3] ?? a;
        // An edge that two faces share is not the end of the roof.
        if (!edges.delete(keyOf(b, a))) edges.set(keyOf(a, b), [a, b]);
      });
    }
    for (const [a, b] of edges.values()) {
      mesh.polygon([[a[0], base, a[2]], [b[0], base, b[2]], b, a], NEIGHBOUR);
    }
    return mesh;
  });
}

const keyOf = (a: Vec3, b: Vec3): string => [...a, ...b].map((v) => Math.round(v * 20)).join();

/** Its corners counterclockwise from above. */
function upwards(face: readonly [Vec3, Vec3, Vec3]): readonly [Vec3, Vec3, Vec3] {
  const [a, b, c] = face;
  const turnsLeft = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) > 0;
  return turnsLeft ? face : [a, c, b];
}

/** Where buildings stand in the ground, and where cellars look out of it. */
export function cutsOf(
  house: House,
  footprints: ReadonlyMap<string, readonly (readonly PlanPoint[])[]>,
  elevation: (plan: Plan) => number,
): Cut[] {
  return house.plans.flatMap((plan) => {
    if (plan.building === null || plan.level > 0) return [];
    const top = elevation(plan) + plan.height;
    return (footprints.get(plan.id) ?? []).map((outline) => ({
      outline,
      box: boxOf(outline),
      top,
    }));
  });
}
