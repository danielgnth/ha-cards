import type { Plan, Roof, RoofPart } from "#shared/domain";
import {
  chimneySize,
  type Ground,
  PANEL,
  PUT_UP,
  type RoofShape,
  type RoofSpot,
  rowStep,
  turnOfPart,
} from "#shared/house";
import { CHOSEN, DARK, FRAME, GLASS, METAL, PANELS, ROOFS, WALLS } from "./colors";
import type { Vec3 } from "./shapes";
import { Frame, type Paint, type Place, type Shapes } from "./shapes";

/** So that the light in a room does not shine through the roof. */
const NOWHERE = [-1e5, -1e5] as const;

/** Something on the roof, with its place. */
export interface PlacedPart {
  readonly part: RoofPart;
  readonly spot: RoofSpot;
  readonly isChosen: boolean;
}

/** The small ones of a plan, those of its building, and what is on them. */
export function buildRoofs(
  { solid, clear }: { readonly solid: Shapes; readonly clear: Shapes },
  plan: Plan,
  roofs: readonly RoofShape[],
  onRoof: readonly PlacedPart[],
  ground: Ground,
): void {
  solid.litFrom = NOWHERE;
  for (const roof of plan.roofs) {
    solid.lift = ground.on(roof.x, roof.y);
    buildRoof(solid, roof);
  }
  solid.lift = 0;
  for (const roof of roofs) buildRoof(solid, roof, roof.over - 0.1);
  for (const placed of onRoof) buildRoofPart({ solid, clear }, placed);
}

const ROOF_THICKNESS = 0.14;

/** A plate whose corners are counterclockwise from above. */
function plate(mesh: Shapes, top: readonly Vec3[], color: Paint): void {
  const below = top.map(([x, y, z]): Vec3 => [x, y - ROOF_THICKNESS, z]);
  mesh.polygon(top, color);
  mesh.polygon([...below].reverse(), color);
  top.forEach((a, i) => {
    const next = (i + 1) % top.length;
    const [b, c, d] = [top[next], below[next], below[i]];
    if (b && c && d) mesh.polygon([d, c, b, a], color);
  });
}

/** That of a building needs walls up to it, this far inside of its edges. */
function buildRoof(mesh: Shapes, roof: Roof, over?: number): void {
  const { kind, x, y, angle, base, rise } = roof;
  const frame = new Frame(x, y, angle, base);
  const w = roof.width / 2;
  const d = roof.depth / 2;
  const color = ROOFS[roof.color ?? (kind === "flat" ? "gray" : "brown")];
  const at = (px: number, py: number, pz: number): Vec3 => frame.at(px, py, pz);
  if (roof.has_posts) {
    for (const side of [-1, 1]) {
      const post = side * (w - 0.1);
      mesh.box(frame, [post - 0.05, -base, d - 0.15], [post + 0.05, 0, d - 0.05], FRAME);
    }
  }
  if (kind === "flat") {
    mesh.box(frame, [-w, 0, -d], [w, Math.max(rise, 0.05), d], color);
    return;
  }
  if (kind === "shed") {
    plate(mesh, [at(-w, 0, d), at(w, 0, d), at(w, rise, -d), at(-w, rise, -d)], color);
    if (over !== undefined) closeShed(mesh, frame, w, d, rise, over);
    return;
  }
  const ridge = kind === "hip" ? Math.max(0, w - d) : w;
  plate(mesh, [at(-w, 0, d), at(w, 0, d), at(ridge, rise, 0), at(-ridge, rise, 0)], color);
  plate(mesh, [at(w, 0, -d), at(-w, 0, -d), at(-ridge, rise, 0), at(ridge, rise, 0)], color);
  if (kind === "hip") {
    plate(mesh, [at(w, 0, d), at(w, 0, -d), at(ridge, rise, 0)], color);
    plate(mesh, [at(-w, 0, -d), at(-w, 0, d), at(-ridge, rise, 0)], color);
    return;
  }
  // The wall below the ridge stands back, because the roof reaches over it.
  closeGable(mesh, at, w, d, rise, over ?? Math.min(0.4, w / 4, d / 4));
}

function closeGable(
  mesh: Shapes,
  at: (x: number, y: number, z: number) => Vec3,
  w: number,
  d: number,
  rise: number,
  over: number,
): void {
  const low = (rise * over) / d - ROOF_THICKNESS;
  for (const side of [-1, 1]) {
    const px = side * (w - over);
    const inner = px - side * 0.2;
    const front = d - over;
    const gable = (z: number): Vec3[] => [
      at(z, -0.3, side * front),
      at(z, -0.3, -side * front),
      at(z, low, -side * front),
      at(z, rise - ROOF_THICKNESS, 0),
      at(z, low, side * front),
    ];
    mesh.polygon(gable(px), WALLS.outer);
    mesh.polygon(gable(inner).reverse(), WALLS.outer);
  }
}

function closeShed(
  mesh: Shapes,
  frame: Frame,
  w: number,
  d: number,
  rise: number,
  over: number,
): void {
  const [right, front] = [w - over, d - over];
  const under = (z: number): number => (rise * (d - z)) / (2 * d) - ROOF_THICKNESS;
  const both = (corners: readonly Vec3[]): void => {
    mesh.polygon(corners, WALLS.outer);
    mesh.polygon([...corners].reverse(), WALLS.outer);
  };
  for (const x of [-right, right]) {
    both([
      frame.at(x, -0.3, front),
      frame.at(x, -0.3, -front),
      frame.at(x, under(-front), -front),
      frame.at(x, under(front), front),
    ]);
  }
  both([
    frame.at(right, -0.3, -front),
    frame.at(-right, -0.3, -front),
    frame.at(-right, under(-front), -front),
    frame.at(right, under(-front), -front),
  ]);
}

/** On a slope: x goes across it, y away from it, and z down. */
class Slope implements Place {
  private readonly from: Vec3;
  private readonly falls: number;
  private readonly slope: number;

  constructor(from: Vec3, falls: number, slope: number) {
    this.from = from;
    this.falls = (falls * Math.PI) / 180;
    this.slope = (slope * Math.PI) / 180;
  }

  at(x: number, y: number, z: number): Vec3 {
    const [cos, sin] = [Math.cos(this.falls), Math.sin(this.falls)];
    const flat = z * Math.cos(this.slope) + y * Math.sin(this.slope);
    return [
      this.from[0] + x * sin + flat * cos,
      this.from[1] + y * Math.cos(this.slope) - z * Math.sin(this.slope),
      this.from[2] - x * cos + flat * sin,
    ];
  }
}

function buildRoofPart(
  { solid, clear }: { readonly solid: Shapes; readonly clear: Shapes },
  { part, spot, isChosen }: PlacedPart,
): void {
  const { x, y, kind } = part;
  const { height, falls, slope } = spot;
  const rim = isChosen ? CHOSEN : METAL;
  if (kind === "chimney") {
    const top = part.height ?? 0.9;
    const frame = new Frame(x, y, turnOfPart(part, spot), height);
    const { width, depth } = chimneySize(part);
    const [w, d] = [width / 2, depth / 2];
    solid.box(frame, [-w, -1.2, -d], [w, top, d], isChosen ? CHOSEN : WALLS.outer);
    solid.box(frame, [-w - 0.06, top, -d - 0.06], [w + 0.06, top + 0.08, d + 0.06], DARK);
    return;
  }
  if (kind === "skylight") {
    const place = new Slope([x, height, y], falls, slope);
    solid.box(place, [-0.4, -0.05, -0.6], [0.4, 0.07, 0.6], isChosen ? CHOSEN : DARK);
    clear.box(place, [-0.33, 0.07, -0.53], [0.33, 0.09, 0.53], GLASS);
    solid.box(place, [-0.33, 0.069, -0.53], [0.33, 0.075, 0.53], PANELS);
    return;
  }
  buildPanels(solid, part, spot, rim);
}

function buildPanels(solid: Shapes, part: RoofPart, spot: RoofSpot, rim: Paint): void {
  const { x, y } = part;
  const { height, falls, slope } = spot;
  const { columns = 1, rows = 1, is_landscape } = part;
  const [wide, high] = is_landscape ? [PANEL.height, PANEL.width] : [PANEL.width, PANEL.height];
  const isPutUp = slope < 3;
  const step = isPutUp ? rowStep(high) : high;
  const [cos, sin] = [Math.cos((falls * Math.PI) / 180), Math.sin((falls * Math.PI) / 180)];
  for (let row = 0; row < rows; row++) {
    const down = (row - (rows - 1) / 2) * step;
    const lift = isPutUp ? (high / 2) * Math.sin((PUT_UP * Math.PI) / 180) + 0.08 : 0;
    // On a slope, all rows lie in the same plane.
    const place = isPutUp
      ? new Slope([x + cos * down, height + lift, y + sin * down], falls, PUT_UP)
      : new Slope([x, height, y], falls, slope);
    const middle = isPutUp ? 0 : down;
    for (let column = 0; column < columns; column++) {
      const left = (column - columns / 2) * wide + 0.01;
      const [from, to] = [middle - high / 2 + 0.01, middle + high / 2 - 0.01];
      solid.box(place, [left, 0.05, from], [left + wide - 0.02, 0.1, to], rim);
      solid.box(
        place,
        [left + 0.03, 0.1, from + 0.03],
        [left + wide - 0.05, 0.106, to - 0.03],
        PANELS,
      );
    }
  }
}
