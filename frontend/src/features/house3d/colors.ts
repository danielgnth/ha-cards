import { Color } from "three";
import type { FloorKind, ObjectKind, RoofColor, RoomKind, WallKind } from "#shared/domain";
import { STAIRS } from "#shared/house";
import type { Paint } from "./shapes";

const hex = (value: number, alpha = 1): Paint => {
  const { r, g, b } = new Color(value);
  return [r, g, b, alpha];
};

/** To paint with it on a canvas. */
export const styleOf = ([red, green, blue]: Paint): string =>
  new Color(red, green, blue).getStyle();

const WALL = hex(0xd9d6d0);
/** The cut through a wall, a little darker, so that the shape of the rooms stands out. */
export const WALL_TOP = hex(0xf1efeb);
export const WALLS: Readonly<Record<WallKind, Paint>> = {
  outer: WALL,
  inner: WALL,
  half: WALL,
  railing: hex(0x8f9296),
  fence: hex(0x9b8b78),
  hedge: hex(0x5f7d57),
  divider: WALL,
};

export const GROUND: Readonly<Record<RoomKind, Paint>> = {
  room: hex(0xb7ab9b),
  balcony: hex(0xa8a39b),
  terrace: hex(0xaaa196),
  lawn: hex(0x6d8b61),
  path: hex(0x99958e),
  driveway: hex(0x84868a),
  flowerbed: hex(0x77664f),
  gravel: hex(0xa39e95),
  pool: hex(0x5d9fc0),
  hole: hex(0xa9a69f),
};

/** Around everything that has been drawn. */
export const MEADOW = hex(0x71806a);
export const NEIGHBOUR = hex(0xbdbbb6);
export const NEIGHBOUR_ROOF = hex(0x98928c);

export const SLAB = hex(0xa9a69f);
export const FRAME = hex(0xf4f3f0);
export const GLASS = hex(0xa9c8d8, 0.34);
export const DOOR = hex(0xc4b8a6);
export const GATE = hex(0xc9cacb);
export const SHUTTER = hex(0x8e9296);
export const ROOFS: Readonly<Record<RoofColor, Paint>> = {
  brown: hex(0x86756b),
  red: hex(0xa8664f),
  anthracite: hex(0x4d5156),
  gray: hex(0x9a9995),
  green: hex(0x6f9284),
  light: hex(0xcdc8be),
};
export const FLOORS: Readonly<Record<FloorKind, Paint>> = {
  stone: hex(0xa8a39b),
  wood: hex(0xa98a68),
  tiles: hex(0xc2bbb0),
};
export const PANELS = hex(0x26364f);
export const CHOSEN = hex(0x3d9fd0);

export const FABRIC = hex(0xa3adb5);
export const CUSHION = hex(0xb9c2c8);
export const WOOD = hex(0xb79f82);
export const LINEN = hex(0xe6e3dd);
export const WHITE = hex(0xe9e8e5);
export const METAL = hex(0x8d9195);
export const DARK = hex(0x45484b);
export const LEAVES = hex(0x6b8f62);
export const NEEDLES = hex(0x567a5b);
export const TRUNK = hex(0x8a735c);
export const WATER = hex(0x74aeca);
export const CANVAS = hex(0xd8cdb8);
export const EARTH = hex(0xa1886c);
export const SAND = hex(0xd8c79f);
export const RUG = hex(0x9fa7ab);
export const CAR = hex(0xa4adb6);

/** What is cut off like the walls while one looks into a floor. */
export const TALL: ReadonlySet<ObjectKind> = new Set(["chimney", ...STAIRS]);
