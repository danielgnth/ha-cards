import { BufferGeometry, Float32BufferAttribute, ShapeUtils, Vector2, Vector3 } from "three";
import type { PlanPoint } from "#shared/domain";

export type Vec3 = readonly [x: number, y: number, z: number];
/** In the linear space that three.js calculates with. */
export type Paint = readonly [red: number, green: number, blue: number, alpha?: number];

/**
 * How a wall gets out of the way when one looks into a floor: an outer wall while one looks at it
 * from outside (its direction outwards), an inner one always.
 */
export type Yielding = readonly [x: number, z: number];
export const ALWAYS_STANDS: Yielding = [0, 0];
export const ALWAYS_YIELDS: Yielding = [9, 0];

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

export type Footing = (x: number, z: number) => number;

/** Triangles in the making. */
export class Shapes {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly paints: number[] = [];
  private readonly lights: number[] = [];
  private readonly yields: number[] = [];
  yielding: Yielding = ALWAYS_STANDS;
  /** Where light is looked up for all that follows, such as inside for the panes of a window. */
  litFrom: readonly [x: number, z: number] | null = null;
  /** How high the ground is below all that follows. */
  lift = 0;

  /** How many corners all triangles have together. */
  get count(): number {
    return this.positions.length / 3;
  }

  /** All corners, one after the other. */
  get corners(): readonly number[] {
    return this.positions;
  }

  /**
   * For the graphics card. All but the first three are for our own materials. `footing` is how high
   * the ground is somewhere, as it is darker where walls meet it.
   */
  geometry(footing: Footing = () => 0): BufferGeometry {
    const geometry = new BufferGeometry();
    const { positions } = this;
    const grounds = Array.from({ length: this.count }, (_, i) =>
      footing(positions[i * 3] ?? 0, positions[i * 3 + 2] ?? 0),
    );
    const attributes = {
      position: new Float32BufferAttribute(this.positions, 3),
      normal: new Float32BufferAttribute(this.normals, 3),
      color: new Float32BufferAttribute(this.paints, 4),
      litFrom: new Float32BufferAttribute(this.lights, 2),
      yields: new Float32BufferAttribute(this.yields, 2),
      footing: new Float32BufferAttribute(grounds, 1),
    };
    for (const [name, attribute] of Object.entries(attributes)) {
      geometry.setAttribute(name, attribute);
    }
    return geometry;
  }

  /** Its corners counterclockwise, as seen from outside. */
  polygon(corners: readonly Vec3[], paint: Paint): void {
    const [a, b, c] = corners;
    if (!a || !b || !c) return;
    const normal = normalOf(a, b, c);
    for (let i = 1; i < corners.length - 1; i++) {
      for (const corner of [a, corners[i], corners[i + 1]]) {
        if (corner) this.vertex(corner, normal, paint);
      }
    }
  }

  /** A triangle of something round, whose corners know where it faces. */
  smooth(corners: readonly (readonly [at: Vec3, normal: Vec3])[], paint: Paint): void {
    for (const [at, normal] of corners) this.vertex(at, normal, paint);
  }

  /** From one corner to the opposite one. */
  box(
    frame: Place,
    [x0, y0, z0]: Vec3,
    [x1, y1, z1]: Vec3,
    paint: Paint,
    top: Paint = paint,
  ): void {
    if (x1 - x0 < 1e-4 || y1 - y0 < 1e-4 || z1 - z0 < 1e-4) return;
    const p = (x: number, y: number, z: number): Vec3 => frame.at(x, y, z);
    this.polygon([p(x0, y1, z0), p(x0, y1, z1), p(x1, y1, z1), p(x1, y1, z0)], top);
    this.polygon([p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1)], paint);
    this.polygon([p(x1, y0, z0), p(x0, y0, z0), p(x0, y1, z0), p(x1, y1, z0)], paint);
    this.polygon([p(x0, y0, z0), p(x0, y0, z1), p(x0, y1, z1), p(x0, y1, z0)], paint);
    this.polygon([p(x1, y0, z1), p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1)], paint);
  }

  /** Round, or a cone if both radii differ. */
  round(
    frame: Frame,
    [x, z]: readonly [number, number],
    [from, to]: readonly [number, number],
    [below, above]: readonly [number, number],
    paint: Paint,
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
      if (below > 0 && above > 0) this.polygon([...low, ...high], paint);
      else if (above > 0) this.polygon([corner(i, from, below), ...high], paint);
      else this.polygon([...low, corner(i, to, above)], paint);
      top.unshift(corner(i, to, above));
    }
    if (above > 0) this.polygon(top, paint);
  }

  /** A ball that is a little angular, for the crowns of trees. */
  ball(frame: Frame, [x, y, z]: Vec3, radius: number, paint: Paint, sides = 9): void {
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
        this.polygon([b, a, c], paint);
        this.polygon([a, d, c], paint);
      }
    }
  }

  /** A level area with an outline of any shape, and its edge down to the ground. */
  slab(outline: readonly PlanPoint[], from: number, to: number, paint: Paint, edge = paint): void {
    const corners = clockwise(outline);
    this.area(corners, to, paint);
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

  /** Only the upper side of a level area. */
  area(outline: readonly PlanPoint[], height: number, paint: Paint): void {
    for (const triangle of triangles(outline)) {
      this.polygon(triangle.map(({ x, y }): Vec3 => [x, height, y]).reverse(), paint);
    }
  }

  /** The edge of a hole in a level area, seen from inside. */
  rim(outline: readonly PlanPoint[], from: number, to: number, paint: Paint): void {
    const corners = clockwise(outline);
    corners.forEach((a, i) => {
      const b = corners[(i + 1) % corners.length] ?? a;
      this.polygon(
        [
          [a.x, from, a.y],
          [b.x, from, b.y],
          [b.x, to, b.y],
          [a.x, to, a.y],
        ],
        paint,
      );
    });
  }

  private vertex(at: Vec3, normal: Vec3, [red, green, blue, alpha = 1]: Paint): void {
    const [x, y, z] = at;
    this.positions.push(x, y + this.lift, z);
    this.normals.push(...normal);
    this.paints.push(red, green, blue, alpha);
    this.lights.push(
      ...(this.litFrom ?? [x + normal[0] * OFF_SURFACE, z + normal[2] * OFF_SURFACE]),
    );
    this.yields.push(...this.yielding);
  }
}

const first = new Vector3();
const second = new Vector3();

function normalOf(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  first.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  second.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
  return first.cross(second).normalize().toArray();
}

/** As seen from above, where y points down. */
function clockwise(outline: readonly PlanPoint[]): PlanPoint[] {
  return ShapeUtils.isClockWise(flat(outline)) ? [...outline].reverse() : [...outline];
}

/** An area of any shape in triangles, clockwise as seen from above. */
export function triangles(outline: readonly PlanPoint[]): PlanPoint[][] {
  const corners = clockwise(outline);
  return ShapeUtils.triangulateShape(flat(corners), []).map((triangle) =>
    clockwise(triangle.flatMap((i) => corners[i] ?? [])),
  );
}

const flat = (outline: readonly PlanPoint[]): Vector2[] =>
  outline.map(({ x, y }) => new Vector2(x, y));
