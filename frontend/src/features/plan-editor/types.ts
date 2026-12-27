import type {
  ItemKind,
  ObjectKind,
  OpeningKind,
  PlanPoint,
  RoomKind,
  WallKind,
} from "#shared/domain";
import type { STAIRS } from "#shared/house";

/** Turns everything on the plot against the grid, around a building if there is one. */
export interface PlotTurn {
  readonly degrees: number;
  readonly building?: string | undefined;
}

export type EditorTool =
  | "select"
  | "wall"
  | "door"
  | "window"
  | "structure"
  | "device"
  | "furniture"
  | "outdoors"
  | "roof";

export type WallVariant = WallKind | "outer_rect";
export type DoorVariant = "door" | "double_door" | "garage" | "passage";
export type WindowVariant = "single" | "double";
export type DeviceVariant = ItemKind | "spotlight";
export type GroundKind = Exclude<RoomKind, "room" | "balcony" | "hole">;
export type GroundDrawMode = "rect" | "poly";
/** What belongs to a building, but is neither a wall nor in one. */
export type StructureVariant = (typeof STAIRS)[number] | "hole" | "chimney";
/** The roof of a building follows its walls. These are the small ones next to it. */
export type RoofVariant = "porch" | "carport";

export type OutdoorsVariant =
  | { readonly kind: "ground"; readonly ground: GroundKind; readonly mode: GroundDrawMode }
  | { readonly kind: "balcony" }
  /** How high the ground is. */
  | { readonly kind: "height" }
  | { readonly kind: "object"; readonly object: ObjectKind };

export interface EditorToolState {
  readonly active: EditorTool;
  readonly wall: WallVariant;
  readonly door: DoorVariant;
  readonly window: WindowVariant;
  readonly device: DeviceVariant;
  readonly structure: StructureVariant;
  readonly furniture: ObjectKind;
  readonly outdoors: OutdoorsVariant;
  readonly roof: RoofVariant;
}

export const DEFAULT_TOOL_STATE: EditorToolState = {
  active: "select",
  wall: "outer",
  door: "door",
  window: "single",
  device: "light",
  structure: "stairs",
  furniture: "sofa",
  outdoors: { kind: "ground", ground: "lawn", mode: "rect" },
  roof: "porch",
};

export type EditorSelection =
  | { readonly kind: "wall"; readonly id: string }
  | {
      readonly kind: "face";
      readonly faceId: string;
      readonly outline: readonly PlanPoint[];
      readonly area: number;
    }
  | { readonly kind: "room"; readonly id: string }
  | { readonly kind: "opening"; readonly id: string; readonly justPlaced?: boolean }
  | { readonly kind: "item"; readonly id: string; readonly justPlaced?: boolean }
  | { readonly kind: "object"; readonly id: string }
  | { readonly kind: "roof"; readonly id: string }
  /** One of the building, which every floor shows. */
  | { readonly kind: "chimney"; readonly id: string }
  | { readonly kind: "ground"; readonly id: string }
  | { readonly kind: "building"; readonly id: string };

export function openingKindOfDoor(variant: DoorVariant): {
  readonly kind: OpeningKind;
  readonly is_double: boolean;
} {
  switch (variant) {
    case "door":
      return { kind: "door", is_double: false };
    case "double_door":
      return { kind: "door", is_double: true };
    case "garage":
      return { kind: "garage", is_double: false };
    case "passage":
      return { kind: "passage", is_double: false };
  }
}

export function itemKindOfDevice(variant: DeviceVariant): {
  readonly kind: ItemKind;
  readonly shape?: "round" | "beam";
} {
  if (variant === "light") return { kind: "light", shape: "round" };
  if (variant === "spotlight") return { kind: "light", shape: "beam" };
  return { kind: variant };
}

const ROOF_PLAN = "roof:";

/** The roof of a building is chosen like another floor, but it is not one. */
export const roofPlanId = (building: string): string => ROOF_PLAN + building;

export const roofBuilding = (planId: string): string | undefined =>
  planId.startsWith(ROOF_PLAN) ? planId.slice(ROOF_PLAN.length) : undefined;

/** Within its limits, as the whole house could not be saved with a sofa of no width. */
export function numberIn(input: HTMLInputElement): number | undefined {
  const value = Number(input.value);
  if (input.value.trim() === "" || !Number.isFinite(value)) return undefined;
  const { min, max } = input;
  return Math.min(
    max === "" ? value : Number(max),
    Math.max(min === "" ? value : Number(min), value),
  );
}
