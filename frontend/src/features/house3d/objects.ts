import type { ObjectKind, PlanObject } from "#shared/domain";
import { stepsOf } from "#shared/house";
import {
  CANVAS,
  CAR,
  CUSHION,
  DARK,
  EARTH,
  FABRIC,
  LEAVES,
  LINEN,
  METAL,
  NEEDLES,
  RUG,
  SAND,
  TRUNK,
  WALLS,
  WATER,
  WHITE,
  WOOD,
} from "./colors";
import { Frame, type Paint, type Shapes } from "./shapes";

/** Half the width, half the depth, and the height. */
interface Extent {
  readonly w: number;
  readonly d: number;
  readonly h: number;
}

type Build = (mesh: Shapes, frame: Frame, size: Extent) => void;

/** From the left, the back and the ground, as shares of the size, from 0 to 1. */
type Part = readonly [
  left: number,
  right: number,
  back: number,
  front: number,
  from: number,
  to: number,
  color: Paint,
];

const parts =
  (...list: readonly Part[]): Build =>
  (mesh, frame, { w, d, h }) => {
    for (const [left, right, back, front, from, to, color] of list) {
      mesh.box(
        frame,
        [(left * 2 - 1) * w, from * h, (back * 2 - 1) * d],
        [(right * 2 - 1) * w, to * h, (front * 2 - 1) * d],
        color,
      );
    }
  };

const together =
  (...builds: readonly Build[]): Build =>
  (mesh, frame, size) => {
    for (const build of builds) build(mesh, frame, size);
  };

/** A top on four legs. */
const legs =
  (color: Paint, top = 0.05): Build =>
  (mesh, frame, { w, d, h }) => {
    const leg = Math.min(0.03, w, d);
    mesh.box(frame, [-w, h - top, -d], [w, h, d], color);
    for (const x of [-w + 2 * leg, w - 2 * leg]) {
      for (const z of [-d + 2 * leg, d - 2 * leg]) {
        mesh.box(frame, [x - leg, 0, z - leg], [x + leg, h - top, z + leg], color);
      }
    }
  };

const cylinder =
  (color: Paint, from: number, to: number, below = 1, above = below): Build =>
  (mesh, frame, { w, h }) =>
    mesh.round(frame, [0, 0], [from * h, to * h], [below * w, above * w], color, 20);

const block = (color: Paint): Build => parts([0, 1, 0, 1, 0, 1, color]);

const spiral: Build = (mesh, frame, { w, h }) => {
  const steps = 14;
  mesh.round(frame, [0, 0], [0, h], [0.06, 0.06], METAL, 8);
  for (let i = 0; i < steps; i++) {
    const turned = frame.turned((i / steps) * 330);
    const y = ((i + 1) / steps) * h;
    mesh.box(turned, [0.05, y - 0.05, -w * 0.22], [w, y, w * 0.22], WOOD);
  }
};

const tree: Build = (mesh, frame, { w, h }) => {
  mesh.round(frame, [0, 0], [0, h * 0.5], [0.13, 0.08], TRUNK, 8);
  mesh.ball(frame, [0, h * 0.72, 0], Math.min(w * 0.8, h * 0.28), LEAVES);
  mesh.ball(frame, [w * 0.4, h * 0.64, w * 0.25], w * 0.62, LEAVES, 8);
  mesh.ball(frame, [-w * 0.4, h * 0.67, -w * 0.1], w * 0.62, LEAVES, 8);
};

const conifer: Build = (mesh, frame, { w, h }) => {
  mesh.round(frame, [0, 0], [0, h * 0.15], [0.12, 0.12], TRUNK, 8);
  mesh.round(frame, [0, 0], [h * 0.1, h * 0.55], [w, w * 0.35], NEEDLES, 10);
  mesh.round(frame, [0, 0], [h * 0.35, h * 0.78], [w * 0.78, w * 0.22], NEEDLES, 10);
  mesh.round(frame, [0, 0], [h * 0.6, h], [w * 0.52, 0], NEEDLES, 10);
};

const bush: Build = (mesh, frame, { w, h }) => {
  mesh.ball(frame, [0, h * 0.5, 0], Math.min(w, h * 0.5), LEAVES, 8);
  mesh.ball(frame, [w * 0.45, h * 0.35, w * 0.1], w * 0.5, LEAVES, 7);
  mesh.ball(frame, [-w * 0.4, h * 0.32, -w * 0.15], w * 0.5, LEAVES, 7);
};

const plant: Build = (mesh, frame, { w, h }) => {
  mesh.round(frame, [0, 0], [0, h * 0.28], [w * 0.55, w * 0.75], EARTH, 10);
  mesh.ball(frame, [0, h * 0.66, 0], Math.min(w * 1.1, h * 0.36), LEAVES, 7);
};

const car: Build = (mesh, frame, { w, d, h }) => {
  for (const x of [-w * 0.86, w * 0.86]) {
    for (const z of [-d * 0.62, d * 0.62]) {
      mesh.box(frame, [x - 0.12, 0, z - 0.32], [x + 0.12, h * 0.42, z + 0.32], DARK);
    }
  }
  parts(
    [0, 1, 0, 1, 0.16, 0.56, CAR],
    [0.08, 0.92, 0.24, 0.78, 0.56, 0.94, DARK],
    [0.1, 0.9, 0.3, 0.72, 0.94, 1, CAR],
  )(mesh, frame, { w, d, h });
};

const parasol: Build = (mesh, frame, { w, h }) => {
  mesh.round(frame, [0, 0], [0, 0.06], [0.28, 0.28], METAL, 12);
  mesh.round(frame, [0, 0], [0, h], [0.03, 0.03], METAL, 6);
  mesh.round(frame, [0, 0], [h * 0.8, h], [w, 0], CANVAS, 8);
};

const trampoline: Build = (mesh, frame, { w, h }) => {
  mesh.round(frame, [0, 0], [h * 0.9, h], [w, w], METAL, 20);
  mesh.round(frame, [0, 0], [h, h + 0.01], [w * 0.88, w * 0.88], DARK, 20);
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4 + 0.125) * 2 * Math.PI;
    const place = [Math.cos(angle) * w * 0.85, Math.sin(angle) * w * 0.85] as const;
    mesh.round(frame, place, [0, h * 0.9], [0.04, 0.04], METAL, 6);
  }
};

const swing: Build = (mesh, frame, { w, d, h }) => {
  for (const x of [-w, w]) {
    for (const z of [-d, d])
      mesh.box(frame, [x - 0.05, 0, z - 0.05], [x + 0.05, h, z + 0.05], WOOD);
  }
  mesh.box(frame, [-w, h - 0.1, -0.05], [w, h, 0.05], WOOD);
  for (const x of [-w * 0.45, w * 0.45]) {
    mesh.box(frame, [x - 0.22, 0.45, -0.1], [x + 0.22, 0.49, 0.1], DARK);
    for (const side of [-0.2, 0.2]) {
      mesh.box(frame, [x + side - 0.01, 0.49, -0.01], [x + side + 0.01, h - 0.1, 0.01], METAL);
    }
  }
};

const basin = (color: Paint, water: Paint): Build =>
  parts(
    [0, 1, 0, 0.1, 0, 1, color],
    [0, 1, 0.9, 1, 0, 1, color],
    [0, 0.07, 0.1, 0.9, 0, 1, color],
    [0.93, 1, 0.1, 0.9, 0, 1, color],
    [0.07, 0.93, 0.1, 0.9, 0, 0.72, water],
  );

/** Those are built step by step, see below. */
const ofSteps: Build = () => undefined;

const BUILDS: Readonly<Record<ObjectKind, Build>> = {
  sofa: parts(
    [0, 1, 0, 0.26, 0.1, 1, FABRIC],
    [0, 0.1, 0.26, 1, 0.1, 0.72, FABRIC],
    [0.9, 1, 0.26, 1, 0.1, 0.72, FABRIC],
    [0.1, 0.495, 0.26, 0.98, 0.1, 0.54, CUSHION],
    [0.505, 0.9, 0.26, 0.98, 0.1, 0.54, CUSHION],
  ),
  armchair: parts(
    [0, 1, 0, 0.26, 0.1, 1, FABRIC],
    [0, 0.18, 0.26, 1, 0.1, 0.72, FABRIC],
    [0.82, 1, 0.26, 1, 0.1, 0.72, FABRIC],
    [0.18, 0.82, 0.26, 0.98, 0.1, 0.54, CUSHION],
  ),
  table: legs(WOOD),
  round_table: together(
    cylinder(WOOD, 0.94, 1),
    cylinder(WOOD, 0.04, 0.94, 0.1),
    cylinder(WOOD, 0, 0.04, 0.5),
  ),
  chair: together(
    (mesh, frame, { w, d, h }) => legs(WOOD, 0.04)(mesh, frame, { w, d, h: h * 0.54 }),
    parts([0.04, 0.96, 0, 0.1, 0.54, 1, WOOD]),
  ),
  desk: legs(WOOD),
  bed: parts(
    [0, 1, 0, 0.04, 0, 1.9, WOOD],
    [0, 1, 0.04, 1, 0, 0.5, WOOD],
    [0.03, 0.97, 0.05, 0.98, 0.5, 0.92, LINEN],
    [0.03, 0.97, 0.36, 0.985, 0.6, 1, FABRIC],
    [0.09, 0.46, 0.07, 0.28, 0.92, 1.14, WHITE],
    [0.54, 0.91, 0.07, 0.28, 0.92, 1.14, WHITE],
  ),
  wardrobe: parts(
    [0, 0.495, 0, 1, 0, 1, WOOD],
    [0.505, 1, 0, 1, 0, 1, WOOD],
    [0.495, 0.505, 0, 0.9, 0, 0.99, DARK],
  ),
  shelf: parts(
    [0, 0.04, 0, 1, 0, 1, WOOD],
    [0.96, 1, 0, 1, 0, 1, WOOD],
    [0, 1, 0, 0.06, 0, 1, WOOD],
    ...[0, 0.24, 0.48, 0.72, 0.97].map((y): Part => [0.04, 0.96, 0.06, 1, y, y + 0.03, WOOD]),
    [0.1, 0.5, 0.2, 0.8, 0.27, 0.4, FABRIC],
    [0.4, 0.86, 0.2, 0.8, 0.51, 0.65, LINEN],
  ),
  tv: parts(
    [0, 1, 0, 1, 0, 0.36, WOOD],
    [0.05, 0.95, 0.3, 0.45, 0.4, 1, DARK],
    [0.4, 0.6, 0.3, 0.6, 0.36, 0.4, DARK],
  ),
  rug: block(RUG),
  plant,
  fireplace: parts(
    [0, 1, 0, 1, 0, 0.12, WHITE],
    [0, 0.14, 0, 1, 0.12, 0.8, WHITE],
    [0.86, 1, 0, 1, 0.12, 0.8, WHITE],
    [0.14, 0.86, 0, 0.5, 0.12, 0.8, DARK],
    [0, 1, 0, 1, 0.8, 1, WHITE],
  ),
  piano: parts(
    [0, 1, 0, 0.6, 0, 1, DARK],
    [0, 1, 0.6, 1, 0.5, 0.58, DARK],
    [0.05, 0.95, 0.62, 0.95, 0.58, 0.61, WHITE],
  ),
  counter: parts([0, 1, 0, 0.96, 0, 0.95, WHITE], [0, 1, 0, 1, 0.95, 1, WOOD]),
  stove: parts([0, 1, 0, 0.97, 0, 0.97, WHITE], [0, 1, 0, 1, 0.97, 1, DARK]),
  sink: parts(
    [0, 1, 0, 0.96, 0, 0.95, WHITE],
    [0, 1, 0, 1, 0.95, 1, WOOD],
    [0.15, 0.85, 0.2, 0.82, 1, 1.01, METAL],
    [0.48, 0.52, 0.08, 0.14, 1, 1.25, METAL],
  ),
  fridge: parts([0, 1, 0, 1, 0, 0.62, WHITE], [0, 1, 0, 1, 0.63, 1, WHITE]),
  bathtub: basin(WHITE, WATER),
  shower: parts(
    [0, 1, 0, 1, 0, 0.03, WHITE],
    [0, 0.02, 0, 1, 0.03, 1, [0.66, 0.78, 0.85, 0.3]],
    [0, 1, 0.98, 1, 0.03, 1, [0.66, 0.78, 0.85, 0.3]],
    [0.47, 0.53, 0, 0.06, 0.4, 1, METAL],
  ),
  toilet: parts(
    [0, 1, 0, 0.28, 0, 1.8, WHITE],
    [0.15, 0.85, 0.28, 0.9, 0, 0.85, WHITE],
    [0.05, 0.95, 0.28, 1, 0.85, 1, WHITE],
  ),
  washbasin: parts([0.2, 0.8, 0, 0.8, 0, 0.8, WOOD], [0, 1, 0, 1, 0.8, 1, WHITE]),
  washer: together(parts([0, 1, 0, 1, 0, 1, WHITE]), parts([0.2, 0.8, 1, 1.02, 0.25, 0.75, DARK])),
  stairs: ofSteps,
  quarter_stairs: ofSteps,
  half_stairs: ofSteps,
  curved_stairs: ofSteps,
  spiral_stairs: spiral,
  chimney: block(WALLS.outer),
  tree,
  conifer,
  bush,
  car,
  bicycle: parts(
    [0.42, 0.58, 0, 0.36, 0, 0.62, DARK],
    [0.42, 0.58, 0.64, 1, 0, 0.62, DARK],
    [0.44, 0.56, 0.2, 0.8, 0.5, 0.62, METAL],
    [0, 1, 0.76, 0.8, 0.94, 1, METAL],
    [0.3, 0.7, 0.2, 0.36, 0.86, 0.92, DARK],
  ),
  garden_table: legs(WOOD),
  lounger: parts([0, 1, 0.3, 1, 0.55, 0.8, CANVAS], [0, 1, 0, 0.32, 0.55, 1.7, CANVAS]),
  parasol,
  grill: parts(
    [0.05, 0.95, 0.1, 0.9, 0, 0.68, METAL],
    [0.2, 0.8, 0, 1, 0.68, 1, DARK],
    [0, 1, 0.1, 0.9, 0.66, 0.7, METAL],
  ),
  hot_tub: together(cylinder(WOOD, 0, 1), cylinder(WATER, 1, 1.01, 0.86)),
  trampoline,
  sandpit: parts(
    [0, 1, 0, 0.08, 0, 1, WOOD],
    [0, 1, 0.92, 1, 0, 1, WOOD],
    [0, 0.08, 0.08, 0.92, 0, 1, WOOD],
    [0.92, 1, 0.08, 0.92, 0, 1, WOOD],
    [0.08, 0.92, 0.08, 0.92, 0, 0.6, SAND],
  ),
  swing,
  bin: parts([0, 1, 0, 1, 0, 0.9, DARK], [-0.03, 1.03, -0.03, 1.05, 0.9, 1, METAL]),
  charger: parts([0.35, 0.65, 0.3, 0.7, 0, 0.6, METAL], [0, 1, 0, 1, 0.6, 1, WHITE]),
  post: block(WOOD),
};

export function buildObject(mesh: Shapes, object: PlanObject, height: number): void {
  const frame = new Frame(object.x, object.y, object.angle);
  buildSteps(mesh, frame, object, height);
  BUILDS[object.kind](mesh, frame, { w: object.width / 2, d: object.depth / 2, h: height });
}

const STEP_THICKNESS = 0.12;

function buildSteps(mesh: Shapes, frame: Frame, object: PlanObject, height: number): void {
  const steps = stepsOf(object);
  steps.forEach((step, i) => {
    const top = ((i + 1) / steps.length) * height;
    const outline = step.map(({ x, y }) => {
      const [atX, , atZ] = frame.at(x, 0, y);
      return { x: atX, y: atZ };
    });
    mesh.slab(outline, Math.max(0, top - height / steps.length - STEP_THICKNESS), top, WOOD);
  });
}
