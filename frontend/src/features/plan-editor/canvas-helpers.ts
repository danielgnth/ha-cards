import type { House, ObjectKind, Plan, PlanObject, PlanPoint, Roof } from "#shared/domain";
import {
  chimneysOn,
  clamp,
  findOpeningPlacement,
  isStairs,
  moveBuildingPlans,
  moveOutlineCorner,
  moveOutlineEdge,
  moveWallEndInPlan,
  moveWallInPlan,
  OBJECT_SIZES,
  openingGeometry,
  type Point,
  resizeOpening,
  roundMm,
  setOutline,
  snapAngle15,
  snapBalconyToWall,
  snapBoxToWalls,
  snapGrid,
  snapObjectToWall,
  snapPorchRoof,
  turnBuilding,
  updateChimney,
  updateGroundPoint,
  updateObjectInPlan,
  updateOpening,
  updatePlanItem,
  updateRoofInPlan,
  type WallMove,
  wallsAtCorner,
} from "#shared/house";
import type { DrawingGhost } from "./canvas-render";
import {
  type EditorToolState,
  itemKindOfDevice,
  openingKindOfDoor,
  type RoofVariant,
} from "./types";

export interface Camera {
  readonly cx: number;
  readonly cy: number;
  readonly scale: number;
}

/** What has a place, a size and a direction, and is pulled and turned in the same way. */
export type RectTarget = "object" | "roof" | "chimney";

export type DragMode =
  | { readonly kind: "pan"; readonly startClient: Point; readonly startCam: Camera }
  | { readonly kind: "wall-drag"; readonly begin: PlanPoint }
  | {
      readonly kind: "rect-drag";
      readonly begin: PlanPoint;
      readonly target: "wall" | "ground" | "hole";
    }
  | {
      readonly kind: "move-wall";
      readonly id: string;
      readonly startWorld: Point;
      readonly startHouse: House;
    }
  | {
      readonly kind: "wall-end";
      readonly id: string;
      readonly end: "begin" | "end";
      readonly startHouse: House;
    }
  | { readonly kind: "move-opening"; readonly id: string; readonly startHouse: House }
  | { readonly kind: "move-item"; readonly id: string; readonly startHouse: House }
  | {
      readonly kind: "move-rect";
      readonly target: RectTarget;
      readonly id: string;
      readonly offset: Point;
      readonly startHouse: House;
    }
  | { readonly kind: "move-ground"; readonly id: string; readonly startHouse: House }
  | { readonly kind: "ground-reach"; readonly id: string; readonly startHouse: House }
  | {
      readonly kind: "move-building";
      readonly id: string;
      readonly startWorld: Point;
      readonly startHouse: House;
    }
  | {
      readonly kind: "turn-building";
      readonly id: string;
      readonly center: PlanPoint;
      readonly startHouse: House;
    }
  | {
      readonly kind: "rect-resize";
      readonly target: RectTarget;
      readonly id: string;
      readonly corner: string;
      readonly startHouse: House;
    }
  | {
      readonly kind: "rect-rotate";
      readonly target: RectTarget;
      readonly id: string;
      readonly startHouse: House;
    }
  | { readonly kind: "cone-reach"; readonly id: string; readonly startHouse: House }
  | { readonly kind: "cone-angle"; readonly id: string; readonly startHouse: House }
  | { readonly kind: "circle-reach"; readonly id: string; readonly startHouse: House }
  | {
      readonly kind: "poly-vertex" | "poly-edge";
      readonly roomId: string;
      readonly index: number;
      readonly startHouse: House;
    }
  | {
      readonly kind: "move-room";
      readonly id: string;
      readonly startWorld: Point;
      readonly startHouse: House;
    }
  | {
      readonly kind: "opening-end";
      readonly id: string;
      readonly end: "begin" | "end";
      readonly startHouse: House;
    };

export type WallSnapper = (
  world: Point,
  free: boolean,
  anchor?: PlanPoint,
  excluded?: ReadonlySet<string>,
) => { readonly point: PlanPoint };

export function coord(value: number, free: boolean): number {
  return free ? roundMm(value) : snapGrid(value);
}

/** Purely computes the updated house during any active selection or grip drag. */
export function applyCanvasDrag(
  drag: DragMode,
  planId: string,
  world: Point,
  free: boolean,
  snapWall: WallSnapper,
  wallMove: WallMove,
): House | undefined {
  switch (drag.kind) {
    case "move-wall":
      return moveWallInPlan(
        drag.startHouse,
        planId,
        drag.id,
        world[0] - drag.startWorld[0],
        world[1] - drag.startWorld[1],
        wallMove,
      );
    case "wall-end":
      return applyWallEndDrag(drag, planId, world, free, snapWall);
    case "move-opening":
      return applyOpeningDrag(drag, planId, world, free);
    case "move-item":
      return updatePlanItem(drag.startHouse, planId, drag.id, {
        x: coord(world[0], free),
        y: coord(world[1], free),
      });
    case "move-rect":
      return applyRectMoveDrag(drag, planId, world, free);
    case "move-ground":
      return updateGroundPoint(drag.startHouse, planId, drag.id, {
        x: coord(world[0], free),
        y: coord(world[1], free),
      });
    case "ground-reach":
      return applyGroundReachDrag(drag, planId, world);
    case "move-building":
      return moveBuildingPlans(
        drag.startHouse,
        drag.id,
        coord(world[0] - drag.startWorld[0], free),
        coord(world[1] - drag.startWorld[1], free),
      );
    case "turn-building":
      return turnBuilding(
        drag.startHouse,
        drag.id,
        snapAngle15(turnOf(drag.center, world) - 180, free),
      );
    case "rect-resize":
      return applyRectResizeDrag(drag, planId, world, free);
    case "rect-rotate":
      return applyRectRotateDrag(drag, planId, world, free);
    case "cone-reach":
    case "cone-angle":
    case "circle-reach":
      return applyCoverageGripDrag(drag, planId, world);
    case "poly-vertex":
      return setOutline(drag.startHouse, planId, drag.roomId, (outline) =>
        moveOutlineCorner(outline, drag.index, world, free),
      );
    case "poly-edge":
      return setOutline(drag.startHouse, planId, drag.roomId, (outline) =>
        moveOutlineEdge(outline, drag.index, world, free),
      );
    case "move-room":
      return applyRoomMoveDrag(drag, planId, world, free);
    case "opening-end":
      return applyOpeningEndDrag(drag, planId, world, free);
    default:
      return undefined;
  }
}

/** In degrees, clockwise from above. */
const turnOf = ({ x, y }: PlanPoint, [toX, toY]: Point): number =>
  (Math.atan2(toX - x, y - toY) * 180) / Math.PI;

function applyWallEndDrag(
  drag: Extract<DragMode, { readonly kind: "wall-end" }>,
  planId: string,
  world: Point,
  free: boolean,
  snapWall: WallSnapper,
): House {
  const startPlan = drag.startHouse.plans.find((p) => p.id === planId);
  const wall = startPlan?.walls.find((w) => w.id === drag.id);
  if (!startPlan || !wall) return drag.startHouse;
  // Whatever moves along must not be what it snaps to.
  const moving = wallsAtCorner(startPlan, wall[drag.end]);
  const other = moving.size === 1 ? wall[drag.end === "begin" ? "end" : "begin"] : undefined;
  const { point } = snapWall(world, free, other, moving);
  return moveWallEndInPlan(drag.startHouse, planId, drag.id, drag.end, point, free);
}

/** A balcony slides along the walls and changes over to the next one. */
function applyRoomMoveDrag(
  drag: Extract<DragMode, { readonly kind: "move-room" }>,
  planId: string,
  world: Point,
  free: boolean,
): House | undefined {
  const plan = drag.startHouse.plans.find((p) => p.id === planId);
  const room = plan?.rooms.find(({ id }) => id === drag.id);
  if (!plan || !room) return undefined;
  const [a, b, c] = room.outline;
  if (room.kind === "balcony" && !free && a && b && c && room.outline.length === 4) {
    const width = Math.hypot(b.x - a.x, b.y - a.y);
    const depth = Math.hypot(c.x - b.x, c.y - b.y);
    const place = snapBalconyToWall(plan, world, width, depth);
    if (place) return setOutline(drag.startHouse, planId, drag.id, () => place.outline);
  }
  const [first] = room.outline;
  if (!first) return undefined;
  const dx = coord(first.x + world[0] - drag.startWorld[0], free) - first.x;
  const dy = coord(first.y + world[1] - drag.startWorld[1], free) - first.y;
  return setOutline(drag.startHouse, planId, drag.id, (outline) =>
    outline.map(({ x, y }) => ({ x: roundMm(x + dx), y: roundMm(y + dy) })),
  );
}

function applyOpeningEndDrag(
  drag: Extract<DragMode, { readonly kind: "opening-end" }>,
  planId: string,
  world: Point,
  free: boolean,
): House | undefined {
  const { startHouse, id, end } = drag;
  const plan = startHouse.plans.find((p) => p.id === planId);
  const opening = startHouse.openings.find((o) => o.id === id);
  if (!plan || !opening) return undefined;
  const place = resizeOpening(plan, startHouse.openings, opening, end, world, free);
  return place ? updateOpening(startHouse, id, { place }) : undefined;
}

function applyOpeningDrag(
  drag: Extract<DragMode, { readonly kind: "move-opening" }>,
  planId: string,
  world: Point,
  free: boolean,
): House | undefined {
  const startPlan = drag.startHouse.plans.find((p) => p.id === planId);
  const opening = drag.startHouse.openings.find((o) => o.id === drag.id);
  if (!startPlan || !opening) return undefined;
  const cand = findOpeningPlacement(startPlan, drag.startHouse.openings, opening.kind, world, {
    width: opening.place?.width,
    excludeOpeningId: opening.id,
    maxDistance: 2.5,
    free,
  });
  if (!cand) return undefined;
  return updateOpening(drag.startHouse, opening.id, { place: cand.place, area: cand.area });
}

type Rect = Pick<PlanObject, "x" | "y" | "width" | "depth" | "angle">;

export function rectOf(
  house: House,
  planId: string,
  target: RectTarget,
  id: string,
): Rect | undefined {
  const plan = house.plans.find((p) => p.id === planId);
  if (!plan) return undefined;
  if (target === "chimney") return chimneysOn(house, plan).find((c) => c.id === id);
  return (target === "object" ? plan.objects : plan.roofs).find((r) => r.id === id);
}

export function changeRect(
  house: House,
  planId: string,
  target: RectTarget,
  id: string,
  patch: Partial<Rect>,
): House {
  if (target === "object") return updateObjectInPlan(house, planId, id, patch);
  if (target === "roof") return updateRoofInPlan(house, planId, id, patch);
  const building = house.plans.find((p) => p.id === planId)?.building;
  return building ? updateChimney(house, building, id, patch) : house;
}

/** Furniture stands with its back to a wall that is near. Stairs and chimneys are never turned. */
export function placeOfObject(
  plan: Plan,
  kind: ObjectKind,
  at: Point,
  free: boolean,
  { width, depth, angle = 0 }: Partial<Rect> & Pick<Rect, "width" | "depth"> = OBJECT_SIZES[kind],
): Pick<Rect, "x" | "y" | "angle"> {
  if (isStairs(kind) || kind === "chimney")
    return { ...snapBoxToWalls(plan, at, { width, depth, angle }, free), angle };
  const { x, y, angle: turned } = snapObjectToWall(plan, at, depth, angle, free);
  return { x, y, angle: turned };
}

function applyRectMoveDrag(
  drag: Extract<DragMode, { readonly kind: "move-rect" }>,
  planId: string,
  world: Point,
  free: boolean,
): House | undefined {
  const { startHouse, target, id, offset } = drag;
  const plan = startHouse.plans.find((p) => p.id === planId);
  const rect = rectOf(startHouse, planId, target, id);
  if (!plan || !rect) return undefined;
  const at: Point = [world[0] - offset[0], world[1] - offset[1]];
  const kind =
    target === "object" ? plan.objects.find((o) => o.id === id)?.kind : ("chimney" as const);
  const place =
    target === "roof" || !kind
      ? { x: coord(at[0], free), y: coord(at[1], free) }
      : placeOfObject(plan, kind, at, free, rect);
  return changeRect(startHouse, planId, target, id, place);
}

function applyRectResizeDrag(
  { startHouse, target, id }: Extract<DragMode, { readonly kind: "rect-resize" }>,
  planId: string,
  world: Point,
  free: boolean,
): House | undefined {
  const rect = rectOf(startHouse, planId, target, id);
  if (!rect) return undefined;
  const rad = (-rect.angle * Math.PI) / 180;
  const dx = world[0] - rect.x;
  const dy = world[1] - rect.y;
  const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
  const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
  // The usual grid is too coarse for a chimney.
  const sized = (half: number): number =>
    target === "chimney" && !free ? Math.round(half * 40) / 20 : coord(half * 2, free);
  const width = Math.max(0.25, sized(Math.abs(lx)));
  const depth = Math.max(0.25, sized(Math.abs(ly)));
  return changeRect(startHouse, planId, target, id, { width, depth });
}

function applyRectRotateDrag(
  { startHouse, target, id }: Extract<DragMode, { readonly kind: "rect-rotate" }>,
  planId: string,
  world: Point,
  free: boolean,
): House | undefined {
  const rect = rectOf(startHouse, planId, target, id);
  if (!rect) return undefined;
  const angle = snapAngle15(turnOf(rect, world), free);
  return changeRect(startHouse, planId, target, id, { angle });
}

function applyCoverageGripDrag(
  drag: Extract<DragMode, { readonly kind: "cone-reach" | "cone-angle" | "circle-reach" }>,
  planId: string,
  world: Point,
): House | undefined {
  const startPlan = drag.startHouse.plans.find((p) => p.id === planId);
  const item = startPlan?.items.find((i) => i.id === drag.id);
  if (!item) return undefined;
  if (drag.kind === "circle-reach") {
    const reach = clamp(snapGrid(Math.hypot(world[0] - item.x, world[1] - item.y)), 0.5, 20);
    return updatePlanItem(drag.startHouse, planId, drag.id, { reach });
  }
  if (drag.kind === "cone-reach") {
    const reach = clamp(snapGrid(Math.hypot(world[0] - item.x, world[1] - item.y)), 0.5, 20);
    const dir = Math.round((Math.atan2(world[1] - item.y, world[0] - item.x) * 180) / Math.PI);
    return updatePlanItem(drag.startHouse, planId, drag.id, { reach, direction: dir });
  }
  const ptrAngle = (Math.atan2(world[1] - item.y, world[0] - item.x) * 180) / Math.PI;
  const diff = Math.abs(((ptrAngle - (item.direction ?? 0) + 540) % 360) - 180);
  const angle = clamp(Math.round((diff * 2) / 5) * 5, 15, 175);
  return updatePlanItem(drag.startHouse, planId, drag.id, { angle });
}

function applyGroundReachDrag(
  { startHouse, id }: Extract<DragMode, { readonly kind: "ground-reach" }>,
  planId: string,
  world: Point,
): House | undefined {
  const plan = startHouse.plans.find((p) => p.id === planId);
  const point = plan?.ground?.find((g) => g.id === id);
  if (!point) return undefined;
  const away = Math.hypot(world[0] - point.x, world[1] - point.y);
  const reach = clamp(Math.round(away * 2) / 2, 1, 200);
  return updateGroundPoint(startHouse, planId, id, { reach });
}

/** A small roof: above the door that is near, or one on posts for a car. */
export function buildPlacedRoof(
  plan: Plan,
  house: House,
  variant: RoofVariant,
  world: Point,
  free: boolean,
): Omit<Roof, "id"> {
  const place = { x: coord(world[0], free), y: coord(world[1], free), angle: 0 };
  if (variant === "carport")
    return { ...place, kind: "flat", width: 3, depth: 5.5, base: 2.3, rise: 0.15, has_posts: true };
  const size = { width: 1.6, depth: 1, base: 2.4, rise: 0.35, has_posts: false };
  return snapPorchRoof(plan, house.openings, world) ?? { ...place, ...size, kind: "shed" };
}

/** Builds the hover ghost for non-wall placement tools. */
export function buildPlacementGhost(
  house: House,
  plan: Plan,
  toolState: EditorToolState,
  world: Point,
  free: boolean,
  polyPoints: readonly PlanPoint[],
): DrawingGhost | undefined {
  switch (toolState.active) {
    case "door":
    case "window":
      return buildOpeningGhost(house, plan, toolState, world, free);
    case "device": {
      const { kind } = itemKindOfDevice(toolState.device);
      return {
        kind: "device",
        device: { x: coord(world[0], free), y: coord(world[1], free), kind },
      };
    }
    case "structure":
      return toolState.structure === "hole"
        ? undefined
        : buildFurnitureGhost(plan, toolState.structure, world, free);
    case "furniture":
      return buildFurnitureGhost(plan, toolState.furniture, world, free);
    case "outdoors":
      return buildOutdoorsGhost(plan, toolState.outdoors, world, free, polyPoints);
    case "roof":
      return { kind: "roof", roof: buildPlacedRoof(plan, house, toolState.roof, world, free) };
    default:
      return undefined;
  }
}

function buildOpeningGhost(
  house: House,
  plan: Plan,
  toolState: EditorToolState,
  world: Point,
  free: boolean,
): DrawingGhost | undefined {
  const spec =
    toolState.active === "door"
      ? openingKindOfDoor(toolState.door)
      : { kind: "window" as const, is_double: toolState.window === "double" };
  const cand = findOpeningPlacement(plan, house.openings, spec.kind, world, { free });
  if (!cand) return undefined;
  const geom = openingGeometry(
    {
      id: "__ghost__",
      kind: spec.kind,
      area: cand.area,
      place: cand.place,
      ...(spec.is_double && { is_double: true }),
    },
    plan,
  );
  return geom ? { kind: "opening", opening: geom } : undefined;
}

function buildFurnitureGhost(
  plan: Plan,
  kind: ObjectKind,
  world: Point,
  free: boolean,
): DrawingGhost {
  const { width, depth } = OBJECT_SIZES[kind];
  const place = placeOfObject(plan, kind, world, free);
  return { kind: "object", object: { id: "__ghost__", kind, width, depth, ...place } };
}

function buildOutdoorsGhost(
  plan: Plan,
  variant: EditorToolState["outdoors"],
  world: Point,
  free: boolean,
  polyPoints: readonly PlanPoint[],
): DrawingGhost | undefined {
  if (variant.kind === "balcony") {
    const balc = snapBalconyToWall(plan, world);
    return balc ? { kind: "balcony", balcony: balc } : undefined;
  }
  if (variant.kind === "object") {
    const size = OBJECT_SIZES[variant.object];
    return {
      kind: "object",
      object: {
        id: "__ghost__",
        kind: variant.object,
        x: coord(world[0], free),
        y: coord(world[1], free),
        width: size.width,
        depth: size.depth,
        angle: 0,
      },
    };
  }
  if (variant.kind === "height") return undefined;
  if (variant.mode === "poly" && polyPoints.length > 0) {
    return {
      kind: "poly",
      points: polyPoints,
      end: { x: coord(world[0], free), y: coord(world[1], free) },
    };
  }
  return undefined;
}
