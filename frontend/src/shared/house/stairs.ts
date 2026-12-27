import type { ObjectKind, PlanObject, PlanPoint } from "#shared/domain";

/** From the straight ones to those that need the least space. */
export const STAIRS = [
  "stairs",
  "quarter_stairs",
  "half_stairs",
  "curved_stairs",
  "spiral_stairs",
] as const satisfies readonly ObjectKind[];

export const isStairs = (kind: ObjectKind): boolean =>
  (STAIRS as readonly ObjectKind[]).includes(kind);

/** Stairs have about 15 of them from one floor to the next. */
const STEPS = 15;
/** Steps that share a corner. */
const FAN = 3;
/** How wide stairs are at most, if there is space for more. */
const WIDEST = 1.1;

type Step = readonly PlanPoint[];
type Way = (along: number, across: number) => PlanPoint;

const point = (x: number, y: number): PlanPoint => ({ x, y });

/** Straight on: `at` says where one is after some way, on either side. */
function flight(count: number, length: number, width: number, at: Way): Step[] {
  return Array.from({ length: count }, (_, i) => {
    const [from, to] = [(length * i) / count, (length * (i + 1)) / count];
    return [at(from, 0), at(from, width), at(to, width), at(to, 0)];
  });
}

/** Around a corner. `at` goes from the inner corner of a square along its two sides. */
function fan(size: number, at: Way): Step[] {
  const edge = (degrees: number): PlanPoint => {
    const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
    const reach = size / Math.max(cos, sin);
    return at(cos * reach, sin * reach);
  };
  return Array.from({ length: FAN }, (_, i) => {
    const [from, to] = [(90 * i) / FAN, (90 * (i + 1)) / FAN];
    const corner = from < 45 && to > 45 ? [at(size, size)] : [];
    return [at(0, 0), edge(from), ...corner, edge(to)];
  });
}

/** Up along the left side, and at the back to the right. */
function quarter(w: number, d: number): Step[] {
  const size = Math.min(WIDEST, w * 0.6, d * 0.6);
  const [first, second] = [d - size, w - size];
  const rest = STEPS - FAN;
  const below = Math.max(1, Math.min(rest - 1, Math.round((rest * first) / (first + second))));
  const [x, y] = [size - w / 2, size - d / 2];
  return [
    ...flight(below, first, size, (along, across) => point(across - w / 2, d / 2 - along)),
    ...fan(size, (a, b) => point(x - a, y - b)),
    ...flight(rest - below, second, size, (along, across) => point(x + along, y - across)),
  ];
}

/** Up along the left side, around at the back, and on the right to the front again. */
function half(w: number, d: number): Step[] {
  const size = Math.min(WIDEST, w / 2, d * 0.6);
  const gap = w - 2 * size;
  const length = d - size;
  const hasLanding = gap > 0.05;
  const rest = STEPS - 2 * FAN - (hasLanding ? 1 : 0);
  const below = Math.ceil(rest / 2);
  const [x, y] = [size - w / 2, size - d / 2];
  return [
    ...flight(below, length, size, (along, across) => point(across - w / 2, d / 2 - along)),
    ...fan(size, (a, b) => point(x - a, y - b)),
    ...(hasLanding ? flight(1, gap, size, (along, across) => point(x + along, y - across)) : []),
    ...fan(size, (a, b) => point(-x + b, y - a)),
    ...flight(rest - below, length, size, (along, across) => point(-x + across, y + along)),
  ];
}

/** A quarter of a ring, whose middle is at the front on the right. */
function curved(w: number, d: number): Step[] {
  const size = Math.min(WIDEST, w * 0.6, d * 0.6);
  const at = (step: number, inwards: number): PlanPoint => {
    const angle = Math.PI * (1 + step / STEPS / 2);
    return point(w / 2 + Math.cos(angle) * (w - inwards), d / 2 + Math.sin(angle) * (d - inwards));
  };
  return Array.from({ length: STEPS }, (_, i) => [
    at(i, size),
    at(i, 0),
    at(i + 1, 0),
    at(i + 1, size),
  ]);
}

const SHAPES: Readonly<Partial<Record<ObjectKind, (w: number, d: number) => Step[]>>> = {
  stairs: (w, d) => flight(STEPS, d, w, (along, across) => point(across - w / 2, d / 2 - along)),
  quarter_stairs: quarter,
  half_stairs: half,
  curved_stairs: curved,
};

/**
 * The steps of stairs from below to above, seen from there, around their middle. They begin at the
 * front. Nothing for spiral ones, which are round, and for whatever has no steps.
 */
export function stepsOf({
  kind,
  width,
  depth,
  is_mirrored,
}: Pick<PlanObject, "kind" | "width" | "depth" | "is_mirrored">): readonly Step[] {
  const steps = SHAPES[kind]?.(width, depth) ?? [];
  return is_mirrored ? steps.map((step) => step.map(({ x, y }) => point(-x, y))) : steps;
}
