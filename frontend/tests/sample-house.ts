import {
  type House,
  OBJECT_SIZES,
  type ObjectKind,
  type Plan,
  type PlanObject,
  type PlanPoint,
  type PlanRoom,
  type RoomKind,
  type Wall,
  type WallKind,
} from "#domain";

/** A house with two floors, a garage and a garden, for tests and for looking at it. */

let count = 0;
const id = (kind: string): string => `${kind}_${++count}`;

const rectangle = (x: number, y: number, width: number, height: number): PlanPoint[] => [
  { x, y },
  { x: x + width, y },
  { x: x + width, y: y + height },
  { x, y: y + height },
];

const wall = (
  kind: WallKind,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  key?: string,
): Wall => ({
  id: key ?? id("wall"),
  kind,
  begin: { x: x0, y: y0 },
  end: { x: x1, y: y1 },
});

const room = (kind: RoomKind, area: string | null, outline: PlanPoint[]): PlanRoom => ({
  id: id("room"),
  kind,
  area,
  outline,
});

const put = (kind: ObjectKind, x: number, y: number, angle = 0): PlanObject => {
  const { width, depth } = OBJECT_SIZES[kind];
  return { id: id("object"), kind, x, y, width, depth, angle };
};

const ground: Plan = {
  id: "ground",
  name: "Ground floor",
  building: "house",
  floor: "ground",
  level: 0,
  height: 2.6,
  walls: [
    wall("outer", 0, 0, 10, 0, "north"),
    wall("outer", 10, 0, 10, 8, "east"),
    wall("outer", 10, 8, 0, 8, "south"),
    wall("outer", 0, 8, 0, 0, "west"),
    wall("inner", 6, 0, 6, 8, "middle"),
    wall("inner", 6, 4.5, 10, 4.5, "bath"),
    wall("divider", 0, 4.5, 6, 4.5),
  ],
  rooms: [
    room("room", "living_room", rectangle(0, 0, 6, 4.5)),
    room("room", "kitchen", rectangle(0, 4.5, 6, 3.5)),
    room("room", "bathroom", rectangle(6, 0, 4, 4.5)),
    room("room", "hallway", rectangle(6, 4.5, 4, 3.5)),
  ],
  items: [
    { id: "ceiling", kind: "light", entity: "light.ceiling", x: 3, y: 2.2, reach: 4.5 },
    { id: "kitchen", kind: "light", entity: "light.kitchen", x: 3, y: 6.2, reach: 4 },
    { id: "bath", kind: "light", entity: "light.bath", x: 8, y: 2.2 },
    { id: "motion", kind: "motion", entity: "binary_sensor.motion", x: 9.7, y: 7.7 },
    { id: "radar", kind: "presence", entity: "binary_sensor.radar", x: 0.3, y: 0.4 },
  ],
  objects: [
    put("sofa", 1.6, 3.8, 180),
    put("rug", 1.8, 2.2),
    put("tv", 1.7, 0.35),
    put("armchair", 4.2, 3.4, 200),
    put("plant", 5.4, 0.6),
    put("shelf", 5.7, 2.4, 90),
    put("counter", 1.4, 7.55, 180),
    put("stove", 2.95, 7.55, 180),
    put("sink", 3.7, 7.55, 180),
    put("fridge", 0.5, 5.2, 270),
    put("table", 4.2, 6),
    put("chair", 3.8, 5.35),
    put("chair", 4.6, 5.35),
    put("chair", 3.8, 6.65, 180),
    put("chair", 4.6, 6.65, 180),
    put("bathtub", 8.95, 0.6),
    put("toilet", 6.4, 1.2, 270),
    put("washbasin", 6.4, 2.6, 270),
    put("shower", 9.35, 3.8, 90),
    put("stairs", 6.65, 6.2),
  ],
  roofs: [
    {
      ...{ id: "porch", kind: "shed", x: 8.4, y: 8.7, width: 2, depth: 1.2, angle: 0 },
      ...{ base: 2.3, rise: 0.35, has_posts: true },
    },
  ],
};

const upper: Plan = {
  id: "upper",
  name: "Upper floor",
  building: "house",
  floor: "upper",
  level: 1,
  height: 2.6,
  walls: [
    wall("outer", 0, 0, 10, 0, "upper_north"),
    wall("outer", 10, 0, 10, 8, "upper_east"),
    wall("outer", 10, 8, 0, 8, "upper_south"),
    wall("outer", 0, 8, 0, 0, "upper_west"),
    wall("inner", 5, 0, 5, 8, "upper_middle"),
    wall("railing", 0.5, 8, 0.5, 9.4),
    wall("railing", 0.5, 9.4, 4.5, 9.4),
    wall("railing", 4.5, 9.4, 4.5, 8),
  ],
  rooms: [
    room("room", "bedroom", rectangle(0, 0, 5, 8)),
    room("room", "office", rectangle(5, 0, 5, 8)),
    room("balcony", null, rectangle(0.5, 8, 4, 1.4)),
  ],
  items: [
    { id: "bedroom", kind: "light", entity: "light.bedroom", x: 2.5, y: 4, reach: 5 },
    { id: "office", kind: "light", entity: "light.office", x: 7.5, y: 4 },
  ],
  objects: [put("bed", 2.5, 1.3), put("wardrobe", 0.5, 5.5, 270), put("desk", 9.5, 3, 90)],
  roofs: [
    {
      ...{ id: "roof", kind: "gable", x: 5, y: 4, width: 11, depth: 9.2, angle: 0 },
      ...{ base: 2.5, rise: 2.6 },
    },
  ],
};

const garage: Plan = {
  id: "garage",
  name: "Garage",
  building: "garage",
  floor: null,
  level: 0,
  height: 2.5,
  walls: [
    wall("outer", 12, 2, 15.5, 2),
    wall("outer", 15.5, 2, 15.5, 8),
    wall("outer", 15.5, 8, 12, 8, "gate"),
    wall("outer", 12, 8, 12, 2),
  ],
  rooms: [room("room", "garage", rectangle(12, 2, 3.5, 6))],
  items: [],
  objects: [put("car", 13.7, 5)],
  roofs: [
    {
      ...{ id: "garage_roof", kind: "flat", x: 13.75, y: 5, width: 3.9, depth: 6.4, angle: 0 },
      ...{ base: 2.5, rise: 0.2 },
    },
  ],
};

const outdoors: Plan = {
  id: "outdoors",
  name: "Outdoors",
  building: null,
  floor: null,
  level: 0,
  height: 2.5,
  walls: [
    wall("hedge", -4, -5, 19, -5),
    wall("fence", -4, -5, -4, 15),
    wall("fence", -4, 15, 11, 15),
  ],
  rooms: [
    room("lawn", "garden", rectangle(-4, -5, 23, 20)),
    room("terrace", "terrace", rectangle(-3, 1, 3, 5)),
    room("driveway", null, rectangle(12, 8, 3.5, 7)),
    room("path", null, rectangle(7.8, 8, 1.2, 7)),
    room("pool", null, rectangle(2, -4, 5, 2.5)),
  ],
  items: [
    { id: "terrace", kind: "light", entity: "light.terrace", x: -1.5, y: 3.5, reach: 5 },
    {
      ...{ id: "flood", kind: "light", entity: "light.flood", x: 13.7, y: 8.3 },
      ...{ shape: "beam", angle: 80, direction: 90, reach: 7 },
    },
  ],
  objects: [
    put("tree", -1, 11),
    put("tree", 17, -1),
    put("conifer", 17.3, 12.5),
    put("bush", 5, 12),
    put("bush", 2, 9.5),
    put("garden_table", -1.5, 3.5, 90),
    put("parasol", -1.5, 1.6),
    put("lounger", 8.2, -2.6, 90),
    put("trampoline", 3.5, 12.5),
    put("grill", -2.6, 5.4),
    put("car", 13.7, 12),
    put("bin", 11.4, 8.4),
  ],
  roofs: [],
};

export const sampleHouse: House = {
  plugins: ["lights", "heating", "openings", "presence", "schedules"],
  areas: {},
  groups: [],
  openings: [
    {
      ...{ id: "window", kind: "window", area: "living_room", contact: "binary_sensor.window" },
      ...{ shutter: "cover.living_room", is_double: true, hinge: "left" },
      place: { plan: "ground", wall: "north", at: 3, width: 2, side: "right" },
    },
    {
      ...{ id: "terrace_door", kind: "door", area: "living_room", is_double: true },
      ...{ contact: "binary_sensor.terrace_door", shutter: "cover.terrace" },
      place: { plan: "ground", wall: "west", at: 5.5, width: 1.8, side: "right" },
    },
    {
      ...{ id: "kitchen_window", kind: "window", area: "kitchen", shutter: "cover.kitchen" },
      place: { plan: "ground", wall: "south", at: 7, width: 1.4, side: "right" },
    },
    {
      ...{ id: "front_door", kind: "door", area: "hallway", contact: "binary_sensor.front_door" },
      place: { plan: "ground", wall: "south", at: 1.6, width: 1, side: "right" },
    },
    {
      ...{ id: "bath_door", kind: "door", area: "bathroom" },
      place: { plan: "ground", wall: "bath", at: 1.4, width: 0.9, side: "left" },
    },
    {
      ...{ id: "passage", kind: "passage", area: "hallway" },
      place: { plan: "ground", wall: "middle", at: 5.4, width: 1.1, side: "left" },
    },
    {
      ...{ id: "bath_window", kind: "window", area: "bathroom" },
      place: { plan: "ground", wall: "east", at: 2, width: 0.9, side: "right" },
    },
    {
      ...{ id: "balcony_door", kind: "door", area: "bedroom", is_double: true },
      place: { plan: "upper", wall: "upper_south", at: 7.5, width: 1.8, side: "right" },
    },
    {
      ...{ id: "office_window", kind: "window", area: "office", shutter: "cover.office" },
      place: { plan: "upper", wall: "upper_south", at: 2.5, width: 1.6, side: "right" },
    },
    {
      ...{ id: "office_east", kind: "window", area: "office" },
      place: { plan: "upper", wall: "upper_east", at: 4, width: 1.6, side: "right" },
    },
    {
      ...{ id: "gate", kind: "garage", area: "garage", shutter: "cover.gate" },
      place: { plan: "garage", wall: "gate", at: 1.75, width: 2.6, side: "right" },
    },
  ],
  buildings: [
    { id: "house", name: "House", kind: "house" },
    { id: "garage", name: "Garage", kind: "garage" },
  ],
  plans: [ground, upper, garage, outdoors],
  trackers: [],
  presets: {},
  by_hand: { minutes: 120, end: "duration" },
  north: 0,
  schedules: [
    { id: "normal", name: "Normal", color: null, is_enabled: true, condition: null, rows: {} },
  ],
  alarm: null,
};
