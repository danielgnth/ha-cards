import type {
  AreaInfo,
  Building,
  EntityStates,
  Plan,
  PlanHouse,
  PlanPoint,
  PlanRoom,
  Tracker,
  Wall,
} from "#shared/domain";
import {
  type Box,
  isIndoorRoom,
  type Point,
  pointInPolygon,
  polygonArea,
  polygonBounds,
  polygonLabelPoint,
} from "./geometry";
import { onLot } from "./lot";
import { type IconClusterPlacement, type OpeningGeometry, planOpenings } from "./openings";

export interface RoomLabelPlacement {
  readonly roomId: string;
  readonly areaId: string | null;
  readonly name: string | undefined;
  readonly center: Point;
  readonly presence: Point;
  readonly width: number;
  readonly height: number;
  readonly isOutdoors: boolean;
}

export interface TrackerPlacement {
  readonly tracker: Tracker;
  readonly roomId: string;
  readonly areaId: string | null;
  readonly center: Point;
}

export interface BuildingSilhouette {
  readonly building: Building;
  readonly groundPlan: Plan;
  readonly outerWalls: readonly Wall[];
  readonly openings: readonly OpeningGeometry[];
  readonly rooms: readonly PlanRoom[];
  readonly bounds: Box;
  readonly labelCenter: Point;
}

function pickRepresentativeRooms(rooms: readonly PlanRoom[]): PlanRoom[] {
  const bestByArea = new Map<string, { readonly room: PlanRoom; readonly area: number }>();
  const unlinked: PlanRoom[] = [];
  for (const room of rooms) {
    if ((room.outline?.length ?? 0) < 3) continue;
    if (!room.area) {
      if (room.name?.trim()) unlinked.push(room);
      continue;
    }
    const area = polygonArea(room.outline);
    const prev = bestByArea.get(room.area);
    if (!prev || area > prev.area) bestByArea.set(room.area, { room, area });
  }
  return [...[...bestByArea.values()].map((v) => v.room), ...unlinked];
}

/** Computes label and presence icon positions for rooms/grounds on `plan`. */
export function roomLabelPlacements(
  plan: Plan,
  iconClusters: readonly IconClusterPlacement[] = [],
  buildings: readonly BuildingSilhouette[] = [],
): RoomLabelPlacement[] {
  // The lawn goes on below the house, where its label would be on top of the one of the house.
  const covered = buildings.map(({ bounds: { x, y, width, height } }) => [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ]);
  const chosenRooms = pickRepresentativeRooms(plan.rooms ?? []);
  const placements: RoomLabelPlacement[] = [];

  for (const room of chosenRooms) {
    const box = polygonBounds(room.outline);
    if (!box) continue;
    const baseCenter = polygonLabelPoint(room.outline, covered);
    const center = avoidNearbyPoints(baseCenter, room.outline, plan, iconClusters);

    const presence: Point = [
      box.x + Math.min(0.55, box.width * 0.22),
      box.y + Math.min(0.55, box.height * 0.22),
    ];
    const safePresence: Point = pointInPolygon(presence, room.outline, false)
      ? presence
      : [center[0], center[1] - Math.min(0.45, box.height * 0.22)];

    placements.push({
      roomId: room.id,
      areaId: room.area,
      name: room.name,
      center,
      presence: safePresence,
      width: box.width,
      height: box.height,
      isOutdoors: !isIndoorRoom(room),
    });
  }
  return placements;
}

const TRACKER_WIDTH = 0.65;
const BELOW_LABEL = 0.7;

/** Half of what a label takes up in a room of usual size, together with half an icon. */
const LABEL_ACROSS = 1.15;
const LABEL_UP = 0.62;
const ASIDE = [
  ...[0, 0.75, -0.75, 1.3, -1.3].map((dy) => [0, dy] as const),
  ...[1.5, -1.5].flatMap((dx) => [0, 0.75, -0.75].map((dy) => [dx, dy] as const)),
];

/** Moves a label aside if an icon would cover it, as far as the room has space. */
function avoidNearbyPoints(
  [x, y]: Point,
  outline: readonly PlanPoint[],
  plan: Plan,
  clusters: readonly IconClusterPlacement[],
): Point {
  const icons = [
    ...(plan.items ?? []).map((item): Point => [item.x, item.y]),
    ...clusters.map(({ center }) => center),
  ];
  const isFree = ([px, py]: Point): boolean =>
    pointInPolygon([px, py], outline, false) &&
    !icons.some(([ix, iy]) => Math.abs(ix - px) < LABEL_ACROSS && Math.abs(iy - py) < LABEL_UP);
  return ASIDE.map(([dx, dy]): Point => [x + dx, y + dy]).find(isFree) ?? [x, y];
}

function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function matchesLabel(trimmed: string, stateSlug: string, label: string | undefined): boolean {
  if (!label) return false;
  return trimmed === label.trim().toLowerCase() || stateSlug === slugify(label);
}

function matchesRoomState(
  rawState: string,
  room: PlanRoom,
  areasById: ReadonlyMap<string, AreaInfo>,
): boolean {
  const trimmed = rawState.trim().toLowerCase();
  if (!trimmed || trimmed === "unknown" || trimmed === "unavailable" || trimmed === "not_home") {
    return false;
  }
  const stateSlug = slugify(rawState);
  if (room.area) {
    if (matchesLabel(trimmed, stateSlug, room.area)) return true;
    if (matchesLabel(trimmed, stateSlug, areasById.get(room.area)?.name)) return true;
  }
  return matchesLabel(trimmed, stateSlug, room.name);
}

/** Places trackers whose entity state matches an area/room on `plan` (case-insensitive id, name, or slug). */
export function resolveTrackerPlacements(
  house: PlanHouse,
  plan: Plan,
  labels: readonly RoomLabelPlacement[],
  areas: readonly AreaInfo[],
  states: Pick<EntityStates, "get">,
): TrackerPlacement[] {
  const trackers = house.trackers ?? [];
  if (trackers.length === 0) return [];
  const areasById = new Map(areas.map((a) => [a.id, a]));
  const rooms = (plan.rooms ?? []).filter((r) => (r.outline?.length ?? 0) >= 3);

  const byRoom = new Map<string, { readonly room: PlanRoom; readonly trackers: Tracker[] }>();
  for (const tracker of trackers) {
    const stateVal = states.get(tracker.entity)?.state;
    if (!stateVal) continue;
    const room = rooms.find((r) => matchesRoomState(stateVal, r, areasById));
    if (!room) continue;
    const entry = byRoom.get(room.id) ?? { room, trackers: [] };
    entry.trackers.push(tracker);
    byRoom.set(room.id, entry);
  }

  const result: TrackerPlacement[] = [];
  for (const { room, trackers: roomTrackers } of byRoom.values()) {
    const label = labels.find(({ roomId }) => roomId === room.id)?.center;
    const [x, y] = label ?? polygonLabelPoint(room.outline);
    // In a row below the name of the room, or above it if the room ends there.
    const row = [BELOW_LABEL, -BELOW_LABEL].find((dy) =>
      pointInPolygon([x, y + dy], room.outline, false),
    );
    roomTrackers.forEach((tracker, index) => {
      const center: Point = [
        x + (index - (roomTrackers.length - 1) / 2) * TRACKER_WIDTH,
        y + (row ?? BELOW_LABEL),
      ];
      result.push({ tracker, roomId: room.id, areaId: room.area, center });
    });
  }
  return result;
}

/** Returns ground-floor silhouettes for every building, to display & drag on the Outdoors plan. */
export function buildingSilhouettes(source: PlanHouse): BuildingSilhouette[] {
  const house = onLot(source);
  const result: BuildingSilhouette[] = [];
  for (const building of house.buildings ?? []) {
    const plans = house.plans.filter((p) => p.building === building.id);
    if (plans.length === 0) continue;
    const ground =
      plans.find((p) => p.level === 0) ??
      [...plans].sort((a, b) => Math.abs(a.level) - Math.abs(b.level))[0];
    if (!ground) continue;

    const outerWalls = (ground.walls ?? []).filter((w) => w.kind === "outer");
    const outerIds = new Set(outerWalls.map((w) => w.id));
    const openings = planOpenings(ground, house.openings).filter((g) => outerIds.has(g.wall.id));
    const rooms = (ground.rooms ?? []).filter(isIndoorRoom);

    const pts: PlanPoint[] = [];
    for (const w of outerWalls) pts.push(w.begin, w.end);
    for (const r of rooms) pts.push(...r.outline);
    const bounds = polygonBounds(pts);
    if (!bounds) continue;

    result.push({
      building,
      groundPlan: ground,
      outerWalls,
      openings,
      rooms,
      bounds,
      labelCenter: [bounds.x + bounds.width / 2, bounds.y + bounds.height / 2],
    });
  }
  return result;
}
