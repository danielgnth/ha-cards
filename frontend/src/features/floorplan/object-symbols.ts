import type { ObjectKind, PlanObject } from "#shared/domain";
import { isStairs, OBJECT_SIZES, stepsOf } from "#shared/house";

export interface ObjectSymbol {
  /** Primary outline / filled silhouette paths in a 0..100 x 0..100 box (back at y=0, front at y=100). */
  readonly fill: string;
  /** Thin architectural detail strokes drawn without fill. */
  readonly detail: string;
  /** Keep 1:1 aspect ratio inside the object box (for round/organic shapes like trees or parasols). */
  readonly preserveAspect?: boolean;
}

/** Each step, and the way up from the first to the last. */
function stairSymbol(
  stairs: Pick<PlanObject, "kind" | "width" | "depth" | "is_mirrored">,
): ObjectSymbol {
  const { width, depth } = stairs;
  const steps = stepsOf(stairs);
  const place = (x: number, y: number): string =>
    [x / width, y / depth].map((share) => ((share + 0.5) * 100).toFixed(1)).join(" ");
  const middles = steps.map((step) => ({
    x: step.reduce((sum, { x }) => sum + x, 0) / step.length,
    y: step.reduce((sum, { y }) => sum + y, 0) / step.length,
  }));
  const [before, last] = middles.slice(-2);
  let arrow = "";
  if (before && last) {
    const angle = Math.atan2(last.y - before.y, last.x - before.x);
    const side = (by: number): string =>
      place(last.x - Math.cos(angle + by) * 0.22, last.y - Math.sin(angle + by) * 0.22);
    arrow = `M${side(0.6)} L${place(last.x, last.y)} L${side(-0.6)}`;
  }
  return {
    fill: steps.map((step) => `M${step.map(({ x, y }) => place(x, y)).join(" L")} Z`).join(" "),
    detail: `M${middles.map(({ x, y }) => place(x, y)).join(" L")} ${arrow}`,
  };
}

function symbolOfSteps(kind: ObjectKind): ObjectSymbol {
  return stairSymbol({ kind, ...OBJECT_SIZES[kind] });
}

/**
 * Calm, consistent top-view architectural symbols for all catalogue objects.
 * Designed for thin strokes (`vector-effect="non-scaling-stroke"`) and subtle neutral fills.
 */
export const OBJECT_SYMBOLS: Readonly<Record<ObjectKind, ObjectSymbol>> = {
  sofa: {
    fill: "M6 12 Q6 6 12 6 H88 Q94 6 94 12 V88 Q94 94 88 94 H12 Q6 94 6 88 Z",
    detail: "M16 28 H84 M16 6 V94 M84 6 V94 M39 28 V94 M61 28 V94",
  },
  armchair: {
    fill: "M10 12 Q10 6 16 6 H84 Q90 6 90 12 V86 Q90 92 84 92 H16 Q10 92 10 86 Z",
    detail: "M22 30 H78 M22 6 V92 M78 6 V92",
  },
  table: {
    fill: "M6 12 Q6 8 10 8 H90 Q94 8 94 12 V88 Q94 92 90 92 H10 Q6 92 6 88 Z",
    detail: "M14 16 H86 V84 H14 Z",
  },
  round_table: {
    fill: "M50 6 A44 44 0 1 1 49.99 6 Z",
    detail: "M50 15 A35 35 0 1 1 49.99 15 Z",
    preserveAspect: true,
  },
  chair: {
    fill: "M14 24 Q14 18 20 18 H80 Q86 18 86 24 V82 Q86 90 78 90 H22 Q14 90 14 82 Z",
    detail: "M14 14 Q50 8 86 14 V24 H14 Z",
  },
  desk: {
    fill: "M6 10 Q6 6 10 6 H90 Q94 6 94 10 V90 Q94 94 90 94 H10 Q6 94 6 90 Z",
    detail: "M30 16 H70 M34 52 H66 V76 H34 Z",
  },
  bed: {
    fill: "M6 10 Q6 6 10 6 H90 Q94 6 94 10 V90 Q94 94 90 94 H10 Q6 94 6 90 Z",
    detail: "M6 15 H94 M12 20 H46 V38 H12 Z M54 20 H88 V38 H54 Z M6 48 H94 M6 56 H94",
  },
  wardrobe: {
    fill: "M6 8 H94 V92 H6 Z",
    detail: "M6 82 H94 M50 82 V92 M14 45 H86",
  },
  shelf: {
    fill: "M6 12 H94 V88 H6 Z",
    detail: "M24 12 V88 M44 12 V88 M68 12 V88 M6 50 H94",
  },
  tv: {
    fill: "M6 14 Q6 10 10 10 H90 Q94 10 94 14 V86 Q94 90 90 90 H10 Q6 90 6 86 Z",
    detail: "M12 28 H88 M42 28 V42 H58 V28",
  },
  rug: {
    fill: "M5 5 H95 V95 H5 Z",
    detail: "M13 13 H87 V87 H13 Z",
  },
  plant: {
    fill: "M50 22 A28 28 0 1 1 49.99 22 Z",
    detail:
      "M50 50 Q30 18 18 22 M50 50 Q70 18 82 22 M50 50 Q16 48 12 62 M50 50 Q84 48 88 62 M50 50 Q38 80 30 88 M50 50 Q62 80 70 88",
    preserveAspect: true,
  },
  fireplace: {
    fill: "M6 8 H94 V90 H6 Z",
    detail: "M18 20 H82 V76 H18 Z M34 62 Q50 32 66 62 M36 68 H64",
  },
  piano: {
    fill: "M6 8 H94 V64 H88 V92 H12 V64 H6 Z",
    detail: "M12 64 H88 M18 64 V86 M30 64 V86 M42 64 V86 M54 64 V86 M66 64 V86 M78 64 V86",
  },
  counter: {
    fill: "M4 6 H96 V94 H4 Z",
    detail: "M4 14 H96 M4 86 H96",
  },
  stove: {
    fill: "M6 6 H94 V94 H6 Z",
    detail:
      "M30 17 A13 13 0 1 1 29.99 17 Z M70 19 A11 11 0 1 1 69.99 19 Z M30 53 A11 11 0 1 1 29.99 53 Z M70 51 A13 13 0 1 1 69.99 51 Z M12 85 H88",
  },
  sink: {
    fill: "M6 6 H94 V94 H6 Z",
    detail:
      "M14 20 Q14 14 20 14 H80 Q86 14 86 20 V78 Q86 84 80 84 H20 Q14 84 14 78 Z M50 10 V30 M50 48 A5 5 0 1 1 49.99 48 Z",
  },
  fridge: {
    fill: "M8 8 Q8 6 10 6 H90 Q92 6 92 8 V90 Q92 92 90 92 H10 Q8 92 8 90 Z",
    detail: "M8 80 H92 M72 86 H86",
  },
  bathtub: {
    fill: "M6 8 Q6 6 8 6 H92 Q94 6 94 8 V92 Q94 94 92 94 H8 Q6 94 6 92 Z",
    detail:
      "M14 20 Q14 14 20 14 H80 Q86 14 86 20 V80 Q86 86 80 86 H20 Q14 86 14 80 Z M26 46 A4 4 0 1 1 25.99 46 Z M10 50 H18",
  },
  shower: {
    fill: "M6 6 H94 V94 H6 Z",
    detail:
      "M13 13 H87 V87 H13 Z M13 13 L44 44 M87 13 L56 44 M13 87 L44 56 M87 87 L56 56 M50 44 A6 6 0 1 1 49.99 44 Z",
  },
  toilet: {
    fill: "M16 8 Q16 6 18 6 H82 Q84 6 84 8 V28 H16 Z M20 28 H80 V62 A30 30 0 0 1 20 62 Z",
    detail: "M28 36 H72 V60 A22 22 0 0 1 28 60 Z",
  },
  washbasin: {
    fill: "M8 8 H92 V86 Q92 92 86 92 H14 Q8 92 8 86 Z",
    detail:
      "M20 24 Q20 18 26 18 H74 Q80 18 80 24 V70 Q80 80 50 80 Q20 80 20 70 Z M50 10 V24 M50 46 A4 4 0 1 1 49.99 46 Z",
  },
  washer: {
    fill: "M8 8 H92 V92 H8 Z",
    detail: "M8 20 H92 M50 30 A25 25 0 1 1 49.99 30 Z M50 39 A16 16 0 1 1 49.99 39 Z",
  },
  stairs: symbolOfSteps("stairs"),
  quarter_stairs: symbolOfSteps("quarter_stairs"),
  half_stairs: symbolOfSteps("half_stairs"),
  curved_stairs: symbolOfSteps("curved_stairs"),
  spiral_stairs: {
    fill: "M50 5 A45 45 0 1 1 49.99 5 Z",
    detail:
      "M50 41 A9 9 0 1 1 49.99 41 Z M50 5 V41 M82 18 L56 44 M95 50 H59 M82 82 L56 56 M50 95 V59 M18 82 L44 56 M5 50 H41 M18 18 L44 44",
    preserveAspect: true,
  },
  chimney: {
    fill: "M10 10 H90 V90 H10 Z",
    detail: "M24 24 H76 V76 H24 Z M24 24 L76 76 M76 24 L24 76",
  },
  tree: {
    fill: "M50 8 C66 8 76 18 82 28 C92 36 94 54 86 68 C80 82 66 92 50 92 C34 92 20 82 14 68 C6 54 8 36 18 28 C24 18 34 8 50 8 Z",
    detail: "M50 45 A5 5 0 1 1 49.99 45 Z M50 50 L30 30 M50 50 L72 34 M50 50 L48 76",
    preserveAspect: true,
  },
  conifer: {
    fill: "M50 6 L61 24 L80 20 L76 39 L94 50 L76 61 L80 80 L61 76 L50 94 L39 76 L20 80 L24 61 L6 50 L24 39 L20 20 L39 24 Z",
    detail: "M50 45 A5 5 0 1 1 49.99 45 Z M50 18 V82 M18 50 H82",
    preserveAspect: true,
  },
  bush: {
    fill: "M34 18 A22 22 0 1 1 66 18 A22 22 0 1 1 78 62 A24 24 0 1 1 22 62 A22 22 0 1 1 34 18 Z",
    detail: "M38 42 Q50 32 62 42 M32 58 Q50 68 68 58",
    preserveAspect: true,
  },
  car: {
    fill: "M22 8 Q50 2 78 8 Q88 12 88 26 V74 Q88 88 78 92 Q50 98 22 92 Q12 88 12 74 V26 Q12 12 22 8 Z",
    detail:
      "M22 30 Q50 24 78 30 L74 44 H26 Z M26 66 H74 L78 78 Q50 82 22 78 Z M26 44 V66 M74 44 V66 M6 32 H12 M88 32 H94",
  },
  bicycle: {
    fill: "M42 8 H58 V30 H42 Z M42 70 H58 V92 H42 Z",
    detail: "M50 18 V82 M20 30 Q50 22 80 30 M40 54 Q50 64 60 54 Z",
  },
  garden_table: {
    fill: "M6 10 Q6 6 10 6 H90 Q94 6 94 10 V90 Q94 94 90 94 H10 Q6 94 6 90 Z",
    detail: "M6 26 H94 M6 42 H94 M6 58 H94 M6 74 H94 M50 45 A5 5 0 1 1 49.99 45 Z",
  },
  lounger: {
    fill: "M16 8 Q16 5 20 5 H80 Q84 5 84 8 V92 Q84 95 80 95 H20 Q16 95 16 92 Z",
    detail: "M16 32 H84 M24 14 H76 M24 22 H76 M24 44 H76 M24 58 H76 M24 72 H76 M24 84 H76",
  },
  parasol: {
    fill: "M50 6 L81 19 L94 50 L81 81 L50 94 L19 81 L6 50 L19 19 Z",
    detail: "M50 6 V94 M6 50 H94 M19 19 L81 81 M81 19 L19 81 M50 45 A5 5 0 1 1 49.99 45 Z",
    preserveAspect: true,
  },
  grill: {
    fill: "M6 24 H22 V76 H6 Z M78 24 H94 V76 H78 Z M22 14 H78 V86 H22 Z",
    detail: "M30 22 V78 M40 22 V78 M50 22 V78 M60 22 V78 M70 22 V78",
  },
  hot_tub: {
    fill: "M8 14 Q8 8 14 8 H86 Q92 8 92 14 V86 Q92 92 86 92 H14 Q8 92 8 86 Z",
    detail:
      "M18 24 Q18 18 24 18 H76 Q82 18 82 24 V76 Q82 82 76 82 H24 Q18 82 18 76 Z M28 32 H72 M28 68 H72",
    preserveAspect: true,
  },
  trampoline: {
    fill: "M50 6 A44 44 0 1 1 49.99 6 Z",
    detail: "M50 18 A32 32 0 1 1 49.99 18 Z M44 50 H56 M50 44 V56",
    preserveAspect: true,
  },
  sandpit: {
    fill: "M8 8 H92 V92 H8 Z",
    detail: "M18 18 H82 V82 H18 Z M8 26 L26 8 M74 8 L92 26 M8 74 L26 92 M74 92 L92 74",
  },
  swing: {
    fill: "M28 38 H44 V62 H28 Z M56 38 H72 V62 H56 Z",
    detail: "M10 14 L10 86 M90 14 L90 86 M10 50 H90",
  },
  bin: {
    fill: "M14 14 Q14 10 18 10 H82 Q86 10 86 14 V84 Q86 90 80 90 H20 Q14 90 14 84 Z",
    detail: "M14 22 H86 M36 80 H64",
  },
  charger: {
    fill: "M14 14 Q14 10 18 10 H82 Q86 10 86 14 V86 Q86 90 82 90 H18 Q14 90 14 86 Z",
    detail: "M54 24 L36 52 H52 L46 76 L64 48 H48 Z",
  },
  post: {
    fill: "M24 24 H76 V76 H24 Z",
    detail: "M50 44 A6 6 0 1 1 49.99 44 Z",
    preserveAspect: true,
  },
};

const drawn = new WeakMap<PlanObject, ObjectSymbol>();

/** Stairs keep the width of their steps, whatever size they have. All others are stretched. */
export function symbolOf(object: PlanObject): ObjectSymbol {
  if (!isStairs(object.kind) || object.kind === "spiral_stairs") return OBJECT_SYMBOLS[object.kind];
  const symbol = drawn.get(object) ?? stairSymbol(object);
  drawn.set(object, symbol);
  return symbol;
}
