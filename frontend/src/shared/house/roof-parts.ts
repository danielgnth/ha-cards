import type { Building, Plan, PlanPoint, RoofPart, RoofPartKind } from "#shared/domain";
import { turner } from "./lot";
import { type RoofShape, type RoofSpot, roofAt } from "./roof";

/** Of one solar panel, upright, with the gap to the next one. */
export const PANEL = { width: 1.15, height: 1.77 } as const;
/** On a flat roof, panels are put up a little, and each row must not shade the next one. */
export const PUT_UP = 12;
export const ROW_GAP = 0.45;

/** How far it is from one row to the next where panels are put up. */
export const rowStep = (high: number): number =>
  high * Math.cos((PUT_UP * Math.PI) / 180) + ROW_GAP;

/** How much of a floor a chimney takes. */
export const chimneySize = ({ width = 0.6, depth = 0.6 }: RoofPart) => ({ width, depth });

/** Which way it is turned. A chimney stands upright, so it need not follow the slope. */
export const turnOfPart = ({ kind, angle }: RoofPart, { falls }: RoofSpot): number =>
  kind === "chimney" ? (angle ?? falls) : falls;

/** How much of the ground it covers, across the slope and along it. */
function roofPartSize(part: RoofPart, slope: number): readonly [width: number, length: number] {
  if (part.kind === "chimney") {
    const { width, depth } = chimneySize(part);
    return [depth, width];
  }
  const flat = Math.cos((slope * Math.PI) / 180);
  if (part.kind === "skylight") return [0.8, 1.2 * flat];
  const { columns = 1, rows = 1, is_landscape } = part;
  const [wide, high] = is_landscape ? [PANEL.height, PANEL.width] : [PANEL.width, PANEL.height];
  return [columns * wide, slope > 0 ? rows * high * flat : rows * rowStep(high)];
}

export const newRoofPart = (id: string, kind: RoofPartKind, { x, y }: PlanPoint): RoofPart => ({
  id,
  kind,
  x,
  y,
  ...(kind === "solar" && { columns: 4, rows: 2 }),
});

/** Where the part lies. Outside of the roof, it is not shown. */
export function spotOfPart(
  part: RoofPart,
  roofs: ReadonlyMap<string, readonly RoofShape[]>,
  plans: readonly Plan[],
): RoofSpot | undefined {
  const spot = roofAt(roofs, plans, part);
  if (!spot || spot.slope > 0) return spot;
  return { ...spot, falls: part.angle ?? 90 };
}

/** The part that is under a point on the roof, the last one first. */
export function roofPartAt(
  parts: readonly RoofPart[],
  roofs: ReadonlyMap<string, readonly RoofShape[]>,
  plans: readonly Plan[],
  { x, y }: PlanPoint,
): RoofPart | undefined {
  return [...parts].reverse().find((part) => {
    const spot = spotOfPart(part, roofs, plans);
    if (!spot) return false;
    const falls = (turnOfPart(part, spot) * Math.PI) / 180;
    const [dx, dy] = [x - part.x, y - part.y];
    const down = dx * Math.cos(falls) + dy * Math.sin(falls);
    const across = dy * Math.cos(falls) - dx * Math.sin(falls);
    const [width, length] = roofPartSize(part, spot.slope);
    return Math.abs(across) < width / 2 + 0.1 && Math.abs(down) < length / 2 + 0.1;
  });
}

/** From the plot to the plans of a building, which are drawn as if it was not turned. */
export const fromLot = ({ angle, pivot }: Building, point: PlanPoint): PlanPoint =>
  angle && pivot ? turner(-angle, pivot)(point) : point;
