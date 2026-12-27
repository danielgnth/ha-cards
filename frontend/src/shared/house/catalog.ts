import type {
  ItemKind,
  ObjectKind,
  OpeningKind,
  PlanObject,
  RoomKind,
  WallKind,
} from "#shared/domain";

/** Everything here is in metres. */
export interface WallSize {
  readonly thickness: number;
  /** Nothing for walls that reach up to the next floor. */
  readonly height?: number;
}

export const WALL_SIZES: Readonly<Record<WallKind, WallSize>> = {
  outer: { thickness: 0.3 },
  inner: { thickness: 0.12 },
  half: { thickness: 0.12, height: 1.1 },
  railing: { thickness: 0.05, height: 1 },
  fence: { thickness: 0.05, height: 1.2 },
  hedge: { thickness: 0.5, height: 1.6 },
  divider: { thickness: 0, height: 0 },
};

export interface OpeningSize {
  readonly width: number;
  readonly sill: number;
  readonly height: number;
}

export const OPENING_SIZES: Readonly<Record<OpeningKind, OpeningSize>> = {
  window: { width: 1.2, sill: 0.9, height: 1.3 },
  door: { width: 0.9, sill: 0, height: 2.1 },
  garage: { width: 2.5, sill: 0, height: 2.2 },
  passage: { width: 1, sill: 0, height: 2.1 },
};

export type ObjectGroup = "living" | "kitchen" | "bath" | "building" | "garden";

export interface ObjectSize {
  readonly group: ObjectGroup;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
}

const size = (group: ObjectGroup, width: number, depth: number, height: number): ObjectSize => ({
  group,
  width,
  depth,
  height,
});

/** Without an angle, the back of an object is at the top of the plan. */
export const OBJECT_SIZES: Readonly<Record<ObjectKind, ObjectSize>> = {
  sofa: size("living", 2.2, 0.95, 0.8),
  armchair: size("living", 0.9, 0.9, 0.8),
  table: size("living", 1.6, 0.9, 0.75),
  round_table: size("living", 1.1, 1.1, 0.75),
  chair: size("living", 0.5, 0.5, 0.85),
  desk: size("living", 1.4, 0.7, 0.75),
  bed: size("living", 1.8, 2.1, 0.5),
  wardrobe: size("living", 1.8, 0.6, 2),
  shelf: size("living", 1, 0.35, 1.8),
  tv: size("living", 1.4, 0.35, 1.1),
  rug: size("living", 2.4, 1.6, 0.02),
  plant: size("living", 0.5, 0.5, 1.2),
  fireplace: size("living", 0.8, 0.5, 1.2),
  piano: size("living", 1.5, 0.6, 1.2),
  counter: size("kitchen", 2.4, 0.6, 0.9),
  stove: size("kitchen", 0.6, 0.6, 0.9),
  sink: size("kitchen", 0.8, 0.6, 0.9),
  fridge: size("kitchen", 0.6, 0.65, 1.8),
  bathtub: size("bath", 1.7, 0.75, 0.55),
  shower: size("bath", 0.9, 0.9, 2),
  toilet: size("bath", 0.4, 0.6, 0.45),
  washbasin: size("bath", 0.8, 0.5, 0.85),
  washer: size("bath", 0.6, 0.6, 0.85),
  stairs: size("building", 1, 3, 2.5),
  quarter_stairs: size("building", 2.2, 2.4, 2.5),
  half_stairs: size("building", 2.2, 2.6, 2.5),
  curved_stairs: size("building", 2.2, 2.2, 2.5),
  spiral_stairs: size("building", 1.8, 1.8, 2.5),
  chimney: size("building", 0.6, 0.6, 2.5),
  tree: size("garden", 3, 3, 5),
  conifer: size("garden", 2, 2, 6),
  bush: size("garden", 1.2, 1.2, 1.1),
  car: size("garden", 1.8, 4.4, 1.5),
  bicycle: size("garden", 0.5, 1.8, 1),
  garden_table: size("garden", 1.8, 1, 0.75),
  lounger: size("garden", 0.7, 2, 0.4),
  parasol: size("garden", 2.6, 2.6, 2.4),
  grill: size("garden", 1.1, 0.6, 1.1),
  hot_tub: size("garden", 2, 2, 0.85),
  trampoline: size("garden", 3, 3, 0.8),
  sandpit: size("garden", 1.5, 1.5, 0.25),
  swing: size("garden", 2.6, 1.4, 2.2),
  bin: size("garden", 0.6, 0.7, 1.1),
  charger: size("garden", 0.4, 0.25, 1.4),
  post: size("garden", 0.12, 0.12, 2.3),
};

export interface ItemSize {
  readonly reach?: number;
  /** In degrees. Without one, it reaches all around. */
  readonly angle?: number;
  readonly height: number;
}

export const ITEM_SIZES: Readonly<Record<ItemKind, ItemSize>> = {
  light: { reach: 3.5, height: 2.3 },
  motion: { reach: 6, angle: 110, height: 2.2 },
  presence: { reach: 6, angle: 120, height: 1.6 },
  bluetooth: { reach: 7, height: 1 },
  thermostat: { height: 1.5 },
  sensor: { height: 1.5 },
  camera: { reach: 8, angle: 90, height: 2.5 },
  device: { height: 1 },
  panel: { height: 1.4 },
};

/** The parts of the garden, in the order in which they lie on top of each other. */
export const GROUNDS = [
  "lawn",
  "gravel",
  "flowerbed",
  "path",
  "driveway",
  "terrace",
  "pool",
  "balcony",
] as const satisfies readonly RoomKind[];

/**
 * Objects from the lowest to the highest one, as they are drawn: rugs below all else, and large
 * ones below small ones. So each can be touched, whenever it was placed.
 */
export function stacked(objects: readonly PlanObject[]): PlanObject[] {
  const size = ({ kind, width, depth }: PlanObject): number =>
    kind === "rug" ? Number.POSITIVE_INFINITY : width * depth;
  return [...objects].sort((a, b) => {
    const [sizeA, sizeB] = [size(a), size(b)];
    if (sizeA !== sizeB) return sizeB > sizeA ? 1 : -1;
    // Of two rugs, the smaller one lies on top as well.
    return b.width * b.depth - a.width * a.depth;
  });
}
