import type { PlanPoint } from "#shared/domain";
import { cross, normalize, subtract, type Vec3 } from "./vector";

export type Color = readonly [red: number, green: number, blue: number, alpha?: number];

/**
 * How a wall gets out of the way when one looks into a floor: an outer wall while one looks at it
 * from outside (its direction outwards), an inner one always.
 */
export type Yielding = readonly [x: number, z: number];
export const ALWAYS_STANDS: Yielding = [0, 0];
export const ALWAYS_YIELDS: Yielding = [9, 0];

/** Position, normal, color, where its light comes from, how it yields. */
export const FLOATS_PER_VERTEX = 14;
/** How far from a surface its light is looked up, so that it is not inside a wall. */
const OFF_SURFACE = 0.12;

/** A place on the plan with a direction. Objects are described relative to it. */
export class Frame {
  readonly x: number;
  readonly z: number;
  readonly y: number;
  readonly degrees: number;
  private readonly cos: number;
  private readonly sin: number;

  constructor(x: number, z: number, degrees = 0, y = 0) {
    this.x = x;
    this.z = z;
    this.y = y;
    this.degrees = degrees;
    this.cos = Math.cos((degrees * Math.PI) / 180);
    this.sin = Math.sin((degrees * Math.PI) / 180);
  }

  /** The same place, turned further. */
  turned(degrees: number): Frame {
    return new Frame(this.x, this.z, this.degrees + degrees, this.y);
  }

  /** Another place, seen from this one. */
  moved(x: number, y: number, z: number): Frame {
    const [toX, toY, toZ] = this.at(x, y, z);
    return new Frame(toX, toZ, this.degrees, toY);
  }

  at(x: number, y: number, z: number): Vec3 {
    return [this.x + x * this.cos - z * this.sin, this.y + y, this.z + x * this.sin + z * this.cos];
  }
}

/** Whatever can say where a point that is described relative to it is. */
export interface Place {
  at(x: number, y: number, z: number): Vec3;
}

/** Triangles in the making. */
export class Mesh {
  private readonly data: number[] = [];
  yielding: Yielding = ALWAYS_STANDS;
  /** Where light is looked up for all that follows, such as inside for the panes of a window. */
  litFrom: readonly [x: number, z: number] | null = null;
  /** How high the ground is below all that follows. */
  lift = 0;

  get vertices(): Float32Array {
    return new Float32Array(this.data);
  }

  /** Its corners counterclockwise, as seen from outside. */
  polygon(corners: readonly Vec3[], color: Color): void {
    const [a, b, c] = corners;
    if (!a || !b || !c) return;
    const normal = normalize(cross(subtract(b, a), subtract(c, a)));
    for (let i = 1; i < corners.length - 1; i++) {
      for (const corner of [a, corners[i], corners[i + 1]]) {
        if (corner) this.vertex(corner, normal, color);
      }
    }
  }

  /** A triangle of something round, whose corners know where it faces. */
  smooth(corners: readonly (readonly [at: Vec3, normal: Vec3])[], color: Color): void {
    for (const [at, normal] of corners) this.vertex(at, normal, color);
  }

  /** From one corner to the opposite one. */
  box(
    frame: Place,
    [x0, y0, z0]: Vec3,
    [x1, y1, z1]: Vec3,
    color: Color,
    top: Color = color,
  ): void {
    if (x1 - x0 < 1e-4 || y1 - y0 < 1e-4 || z1 - z0 < 1e-4) return;
    const p = (x: number, y: number, z: number): Vec3 => frame.at(x, y, z);
    this.polygon([p(x0, y1, z0), p(x0, y1, z1), p(x1, y1, z1), p(x1, y1, z0)], top);
    this.polygon([p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1)], color);
    this.polygon([p(x1, y0, z0), p(x0, y0, z0), p(x0, y1, z0), p(x1, y1, z0)], color);
    this.polygon([p(x0, y0, z0), p(x0, y0, z1), p(x0, y1, z1), p(x0, y1, z0)], color);
    this.polygon([p(x1, y0, z1), p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1)], color);
  }

  /** Round, or a cone if both radii differ. */
  round(
    frame: Frame,
    [x, z]: readonly [number, number],
    [from, to]: readonly [number, number],
    [below, above]: readonly [number, number],
    color: Color,
    sides = 14,
  ): void {
    const corner = (i: number, y: number, radius: number): Vec3 => {
      const angle = (i / sides) * 2 * Math.PI;
      return frame.at(x + Math.cos(angle) * radius, y, z + Math.sin(angle) * radius);
    };
    const top: Vec3[] = [];
    for (let i = 0; i < sides; i++) {
      const low = [corner(i + 1, from, below), corner(i, from, below)];
      const high = [corner(i, to, above), corner(i + 1, to, above)];
      // The point of a cone has no area, so its triangle begins at the other end.
      if (below > 0 && above > 0) this.polygon([...low, ...high], color);
      else if (above > 0) this.polygon([corner(i, from, below), ...high], color);
      else this.polygon([...low, corner(i, to, above)], color);
      top.unshift(corner(i, to, above));
    }
    if (above > 0) this.polygon(top, color);
  }

  /** A ball that is a little angular, for the crowns of trees. */
  ball(frame: Frame, [x, y, z]: Vec3, radius: number, color: Color, sides = 9): void {
    const rings = 5;
    const point = (ring: number, i: number): Vec3 => {
      const up = (ring / rings) * Math.PI;
      const around = ((i + (ring % 2) / 2) / sides) * 2 * Math.PI;
      const flat = Math.sin(up) * radius;
      return frame.at(
        x + Math.cos(around) * flat,
        y - Math.cos(up) * radius,
        z + Math.sin(around) * flat,
      );
    };
    for (let ring = 0; ring < rings; ring++) {
      for (let i = 0; i < sides; i++) {
        const shift = ring % 2;
        const a = point(ring, i);
        const b = point(ring, i + 1);
        const c = point(ring + 1, i + shift);
        const d = point(ring + 1, i - 1 + shift);
        this.polygon([b, a, c], color);
        this.polygon([a, d, c], color);
      }
    }
  }

  /** A level area with an outline of any shape, and its edge down to the ground. */
  slab(outline: readonly PlanPoint[], from: number, to: number, color: Color, edge = color): void {
    const corners = clockwise(outline);
    for (const triangle of triangles(corners)) {
      this.polygon(triangle.map(({ x, y }): Vec3 => [x, to, y]).reverse(), color);
    }
    if (to - from < 1e-4) return;
    corners.forEach((a, i) => {
      const b = corners[(i + 1) % corners.length] ?? a;
      this.polygon(
        [
          [b.x, from, b.y],
          [a.x, from, a.y],
          [a.x, to, a.y],
          [b.x, to, b.y],
        ],
        edge,
      );
    });
  }

  private vertex(at: Vec3, normal: Vec3, [red, green, blue, alpha = 1]: Color): void {
    const [lightX, lightZ] = this.litFrom ?? [
      at[0] + normal[0] * OFF_SURFACE,
      at[2] + normal[2] * OFF_SURFACE,
    ];
    const [x, y, z] = at;
    this.data.push(
      x,
      y + this.lift,
      z,
      ...normal,
      red,
      green,
      blue,
      alpha,
      lightX,
      lightZ,
      ...this.yielding,
    );
  }
}

const turn = (a: PlanPoint, b: PlanPoint, c: PlanPoint): number =>
  (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

/** As seen from above, where y points down. */
function clockwise(outline: readonly PlanPoint[]): PlanPoint[] {
  const area = outline.reduce((sum, a, i) => {
    const b = outline[(i + 1) % outline.length] ?? a;
    return sum + a.x * b.y - b.x * a.y;
  }, 0);
  return area > 0 ? [...outline] : [...outline].reverse();
}

/** Cuts off one corner after the other that has no other corner inside. */
export function triangles(outline: readonly PlanPoint[]): PlanPoint[][] {
  const left = clockwise(outline);
  const result: PlanPoint[][] = [];
  while (left.length >= 3) {
    const count = left.length;
    const ear = left.findIndex((b, i) => {
      const a = left[(i + count - 1) % count];
      const c = left[(i + 1) % count];
      return (
        a !== undefined &&
        c !== undefined &&
        turn(a, b, c) > 1e-9 &&
        !left.some((p) => p !== a && p !== b && p !== c && isInside(p, a, b, c))
      );
    });
    // Only corners in line are left, or the outline crosses itself.
    const at = Math.max(ear, 0);
    const corner = [left[(at + count - 1) % count], left[at], left[(at + 1) % count]];
    if (ear >= 0) result.push(corner.filter((p) => p !== undefined));
    left.splice(at, 1);
  }
  return result;
}

/** Whether another corner is in the way, also right on the edge. */
const isInside = (p: PlanPoint, a: PlanPoint, b: PlanPoint, c: PlanPoint): boolean =>
  ![a, b, c].some(({ x, y }) => Math.hypot(x - p.x, y - p.y) < 1e-6) &&
  turn(a, b, p) >= 0 &&
  turn(b, c, p) >= 0 &&
  turn(c, a, p) >= 0;
