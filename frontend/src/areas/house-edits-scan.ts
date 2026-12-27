import {
  footprintOf,
  type House,
  type Opening,
  type Plan,
  type PlanPicture,
  type PlanPoint,
  type PlanReading,
  pointInPolygon,
  roundMm,
  syncRooms,
  unassignedRoomFaces,
  WALL_SIZES,
  type Wall,
} from "#domain";
import { makeId, removePlacesOn, updatePlan } from "./house-edits";
import { assignFaceToRoom, placeNewOpeningOnPlan } from "./house-edits-plan";
import type { ScannedOpening, ScannedWall } from "./plan-scan";

export interface Scan {
  readonly walls: readonly ScannedWall[];
  /** Of the picture, in metres. */
  readonly width: number;
  readonly height: number;
  readonly reading?: PlanReading | undefined;
  /** The id of the picture in Home Assistant, to trace what was not found. */
  readonly image?: string | undefined;
}

const OUTER = 0.2;

/** Draws what was found in a picture in place of the walls and rooms of a floor. */
export function drawFromScan(house: House, planId: string, scan: Scan): House {
  const plan = house.plans.find(({ id }) => id === planId);
  if (!plan) return house;
  const place = placeOf(house, plan, scan);
  const walls = scan.walls.map((found) => ({ found, wall: wallFrom(found, place) }));
  const picture: PlanPicture | undefined = scan.image
    ? {
        image: scan.image,
        x: roundMm(place.x),
        y: roundMm(place.y),
        width: roundMm(scan.width),
        height: roundMm(scan.height),
      }
    : undefined;
  let next = updatePlan(removePlacesOn(house, planId), planId, (before) =>
    syncRooms({
      ...before,
      walls: walls.map(({ wall }) => wall),
      rooms: before.rooms.filter(({ kind }) => kind !== "room"),
      ...(picture && { picture }),
    }),
  );
  for (const { found, wall } of walls) {
    for (const opening of found.openings) next = withOpening(next, planId, wall, opening);
  }
  return nameRooms(next, planId, scan, place);
}

/** On top of the other floors of the building, or where this one has been before. */
function placeOf(house: House, plan: Plan, { walls }: Scan): PlanPoint {
  const own = house.plans
    .filter(({ building, walls }) => building === plan.building && walls.length > 0)
    .sort((a, b) => distance(a, plan) - distance(b, plan));
  const [closest] = own;
  const outline = closest && footprintOf(closest).flat();
  const target = outline?.length
    ? middleOf(outline)
    : closest && middleOf(closest.walls.flatMap(({ begin, end }) => [begin, end]));
  if (walls.length === 0) return target ?? { x: 0, y: 0 };
  const ends = walls.flatMap(({ x0, y0, x1, y1 }) => [
    { x: x0, y: y0 },
    { x: x1, y: y1 },
  ]);
  if (target) {
    const middle = middleOf(ends);
    return { x: target.x - middle.x, y: target.y - middle.y };
  }
  return { x: -Math.min(...ends.map(({ x }) => x)), y: -Math.min(...ends.map(({ y }) => y)) };
}

/** The floor itself first, then the ones next to it. */
const distance = (a: Plan, b: Plan): number => Math.abs(a.level - b.level);

function middleOf(points: readonly PlanPoint[]): PlanPoint {
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  return {
    x: (Math.min(...xs) + Math.max(...xs)) / 2,
    y: (Math.min(...ys) + Math.max(...ys)) / 2,
  };
}

const wallFrom = ({ x0, y0, x1, y1, thickness }: ScannedWall, { x, y }: PlanPoint): Wall => ({
  id: makeId("wall"),
  kind: thickness >= OUTER ? "outer" : "inner",
  begin: { x: roundMm(x0 + x), y: roundMm(y0 + y) },
  end: { x: roundMm(x1 + x), y: roundMm(y1 + y) },
});

function withOpening(house: House, planId: string, wall: Wall, found: ScannedOpening): House {
  const { kind, at, width, hangsAt, opensTo = "right" } = found;
  const place = {
    plan: planId,
    wall: wall.id,
    at: roundMm(at),
    width: roundMm(width),
    side: opensTo,
  };
  const { house: next, opening } = placeNewOpeningOnPlan(house, kind, place, null);
  if (!hangsAt) return next;
  // Seen from the room that it opens into, where a wall begins is on the left if the room is on its right.
  const hinge = (hangsAt === "begin") === (opensTo === "right") ? "left" : "right";
  const hung: Opening = { ...opening, hinge };
  return { ...next, openings: next.openings.map((o) => (o.id === opening.id ? hung : o)) };
}

function nameRooms(house: House, planId: string, scan: Scan, place: PlanPoint): House {
  const taken = new Set(house.plans.flatMap(({ rooms }) => rooms.map(({ area }) => area)));
  return (scan.reading?.rooms ?? []).reduce((next, { name, area, x, y }) => {
    const plan = next.plans.find(({ id }) => id === planId);
    const point = [x * scan.width + place.x, y * scan.height + place.y] as const;
    const face =
      plan && unassignedRoomFaces(plan).find(({ outline }) => pointInPolygon(point, outline));
    if (!face) return next;
    const known = area !== null && !taken.has(area) ? area : null;
    if (known) taken.add(known);
    return assignFaceToRoom(next, planId, face.outline, { area: known, name }).house;
  }, house);
}

/** How wide walls are drawn, which is not always how thick they are. */
export const drawnWidth = ({ thickness }: ScannedWall): number =>
  thickness >= OUTER ? WALL_SIZES.outer.thickness : WALL_SIZES.inner.thickness;
