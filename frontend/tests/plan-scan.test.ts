import { describe, expect, test } from "vitest";
import { drawFromScan } from "../src/features/drawing-import/edits";
import { type Picture, type ScannedWall, scanPlan } from "../src/features/drawing-import/scan";
import { scanChimneys } from "../src/features/drawing-import/scan-chimneys";
import { midnightOf } from "../src/features/house3d/house-view";
import type { House } from "../src/shared/domain";
import { chimneysOn, moveBuildingPlans } from "../src/shared/house";
import { sampleHouse } from "./sample-house";

const SCALE = 100;

/** A sheet of paper to draw on, in metres. */
class Sheet implements Picture {
  readonly width: number;
  readonly height: number;
  readonly dark: Uint8Array;

  constructor(width: number, height: number) {
    this.width = width * SCALE;
    this.height = height * SCALE;
    this.dark = new Uint8Array(this.width * this.height);
  }

  fill(x0: number, y0: number, x1: number, y1: number, shade = 230): void {
    for (let y = Math.round(y0 * SCALE); y < Math.round(y1 * SCALE); y++) {
      for (let x = Math.round(x0 * SCALE); x < Math.round(x1 * SCALE); x++) {
        this.dark[y * this.width + x] = shade;
      }
    }
  }

  /** Only its edges. */
  outline(x0: number, y0: number, x1: number, y1: number): void {
    const line = 0.03;
    this.fill(x0, y0, x1, y0 + line);
    this.fill(x0, y1 - line, x1, y1);
    this.fill(x0, y0, x0 + line, y1);
    this.fill(x1 - line, y0, x1, y1);
  }

  /** From a direction through a quarter, in degrees, clockwise from the right. */
  arc(x: number, y: number, radius: number, from: number): void {
    for (let i = 0; i <= 900; i++) {
      const angle = ((from + i / 10) * Math.PI) / 180;
      const [px, py] = [x + Math.cos(angle) * radius, y + Math.sin(angle) * radius];
      this.fill(px - 0.01, py - 0.01, px + 0.01, py + 0.01);
    }
  }
}

/** Two rooms of 5 by 4 metres, with a window at the top, a door between and one at the bottom. */
function drawing(wall: "fill" | "outline"): Sheet {
  const sheet = new Sheet(12, 7);
  const walls = [
    [1, 1, 11, 1.3],
    [1, 5.2, 11, 5.5],
    [1, 1, 1.3, 5.5],
    [10.7, 1, 11, 5.5],
    [5.9, 1.3, 6.1, 5.2],
  ] as const;
  for (const [x0, y0, x1, y1] of walls) sheet[wall](x0, y0, x1, y1);
  if (wall === "outline")
    for (const [x0, y0, x1, y1] of walls) sheet.fill(x0 + 0.03, y0 + 0.03, x1 - 0.03, y1 - 0.03, 0);
  // A window: four lines in the wall.
  sheet.fill(2.5, 1, 4, 1.3, 0);
  for (const y of [1, 1.1, 1.17, 1.28]) sheet.fill(2.5, y, 4, y + 0.02);
  // A door in the wall between, which hangs at the top and opens to the right.
  sheet.fill(5.9, 2.5, 6.1, 3.4, 0);
  sheet.arc(6.1, 2.5, 0.9, 0);
  sheet.fill(6.1, 2.49, 7, 2.51);
  // The front door hangs on the left and opens inwards.
  sheet.fill(8, 5.2, 9, 5.5, 0);
  sheet.arc(8, 5.2, 1, 270);
  // Furniture, stairs and a dimension.
  sheet.outline(1.4, 3.5, 3.4, 4.4);
  for (let i = 0; i < 8; i++) sheet.fill(7.5, 1.6 + i * 0.27, 8.5, 1.62 + i * 0.27);
  sheet.fill(1, 0.5, 11, 0.52);
  return sheet;
}

const straightLength = ({ x0, y0, x1, y1 }: ScannedWall): number => Math.hypot(x1 - x0, y1 - y0);

describe.each(["fill", "outline"] as const)("walls that are drawn with %s", (wall) => {
  const walls = scanPlan(drawing(wall), 1 / SCALE);

  test("are found along their middle, without furniture", () => {
    expect(walls).toHaveLength(5);
    const lengths = walls.map(straightLength).sort((a, b) => a - b);
    for (const [i, length] of [4.2, 4.2, 4.2, 9.7, 9.7].entries())
      expect(Math.abs((lengths[i] ?? 0) - length)).toBeLessThan(0.08);
  });

  test("have their windows and doors", () => {
    const openings = walls.flatMap((w) => w.openings);
    expect(openings.map(({ kind }) => kind).sort()).toEqual(["door", "door", "window"]);
    const window = openings.find(({ kind }) => kind === "window");
    expect(window?.width).toBeCloseTo(1.5, 1);
    expect(window?.at).toBeCloseTo(3.25 - 1.15, 1);
  });
});

test("takes them over with rooms, and doors that open as they are drawn", () => {
  const walls = scanPlan(drawing("fill"), 1 / SCALE);
  const [floor] = sampleHouse.plans.filter(({ building }) => building !== null);
  if (!floor) throw new Error("No floor");
  const empty: House = {
    ...sampleHouse,
    openings: [],
    plans: [{ ...floor, walls: [], rooms: [], items: [] }],
  };
  const reading = {
    width: null,
    rooms: [
      { name: "Wohnen", area: "living", x: 3 / 12, y: 3 / 7 },
      { name: "Bad", area: null, x: 9 / 12, y: 3 / 7 },
      { name: "Garten", area: null, x: 0.01, y: 0.01 },
    ],
  };
  const house = drawFromScan(empty, floor.id, {
    walls,
    width: 12,
    height: 7,
    reading,
    image: "a".repeat(32),
  });
  const [plan] = house.plans;
  expect(plan?.walls.map(({ kind }) => kind).filter((kind) => kind === "outer")).toHaveLength(5);
  expect(plan?.rooms.map(({ area, name }) => area ?? name).sort()).toEqual(["Bad", "living"]);
  expect(plan?.picture).toMatchObject({ width: 12, height: 7 });
  // Between the rooms, seen from the right one, it hangs on the right, where the wall begins at the top.
  const doors = house.openings.filter(({ kind }) => kind === "door");
  expect(doors).toHaveLength(2);
  const between = doors.find(({ place }) => (place?.at ?? 0) < 3);
  expect(between?.place?.side).toBe("left");
  expect(between?.hinge).toBe("right");
  // Again, everything is replaced.
  const again = drawFromScan(house, floor.id, { walls, width: 12, height: 7 });
  expect(again.openings).toHaveLength(3);
  expect(again.plans[0]?.walls).toHaveLength(5);
});

test("an empty sheet has no walls", () => {
  expect(scanPlan(new Sheet(5, 5), 1 / SCALE)).toEqual([]);
});

test("a wrong length does not fill the memory", () => {
  const paper = { width: 4200, height: 3000, dark: new Uint8Array(0) };
  expect(scanPlan(paper, 20)).toEqual([]);
  expect(scanPlan(paper, 0.0001)).toEqual([]);
});

test("the drawing moves with its building", () => {
  const picture = { image: "a".repeat(32), x: 1, y: 2, width: 10, height: 8 };
  const plans = sampleHouse.plans.map((plan) => ({ ...plan, picture }));
  const building = sampleHouse.buildings[0]?.id ?? "";
  const moved = moveBuildingPlans({ ...sampleHouse, plans }, building, 3, -1);
  const own = moved.plans.find((plan) => plan.building === building);
  expect(own?.picture).toEqual({ ...picture, x: 4, y: 1 });
});

test("a day begins at midnight everywhere", () => {
  for (const [zone, time] of [
    ["Europe/Berlin", "2026-06-14T22:00:00Z"],
    ["Pacific/Honolulu", "2026-06-15T10:00:00Z"],
    ["Pacific/Kiritimati", "2026-06-14T10:00:00Z"],
    ["UTC", "2026-06-15T00:00:00Z"],
  ] as const)
    expect(midnightOf("2026-06-15", zone)).toBe(Date.parse(time));
});

describe("chimneys", () => {
  /** A box that is crossed out from one corner to the other, or half filled. */
  const box = (sheet: Sheet, x: number, y: number, size: number, isHalf = false): void => {
    sheet.outline(x, y, x + size, y + size);
    for (let i = 0; i < size * 100; i++) {
      const at = i / 100;
      sheet.fill(x + at, isHalf ? y : y + at, x + at + 0.02, y + at + 0.02);
    }
  };

  test("are small boxes that are crossed out or half filled", () => {
    const sheet = drawing("fill");
    expect(scanChimneys(sheet, 1 / SCALE)).toEqual([]);
    box(sheet, 3, 1.3, 0.5);
    box(sheet, 6.1, 4.4, 0.6, true);
    // A shower, and a cupboard without a line through it.
    box(sheet, 9.6, 1.4, 0.95);
    sheet.outline(1.5, 2, 2.1, 2.5);
    const found = scanChimneys(sheet, 1 / SCALE).sort((a, b) => a.x - b.x);
    expect(found).toHaveLength(2);
    expect(found[0]?.x).toBeCloseTo(3.25, 1);
    expect(found[0]?.y).toBeCloseTo(1.55, 1);
    expect(found[0]?.width).toBeCloseTo(0.5, 1);
    // It touches a wall, so it may seem a little wider.
    expect(Math.abs((found[1]?.width ?? 0) - 0.6)).toBeLessThan(0.1);
  });

  test("are only there once, whichever floors are read from drawings", () => {
    const sheet = drawing("fill");
    box(sheet, 3, 1.3, 0.5);
    const scan = {
      ...{ walls: scanPlan(sheet, 1 / SCALE), chimneys: scanChimneys(sheet, 1 / SCALE) },
      ...{ width: 12, height: 7 },
    };
    let house = drawFromScan(sampleHouse, "ground", scan);
    house = drawFromScan(house, "upper", scan);
    for (const id of ["ground", "upper"]) {
      const plan = house.plans.find((p) => p.id === id);
      expect(plan && chimneysOn(house, plan)).toHaveLength(1);
    }
  });
});
