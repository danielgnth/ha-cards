import {
  Box3,
  CanvasTexture,
  Float32BufferAttribute,
  Group,
  type Material,
  Mesh,
  type Object3D,
  type Sphere,
  Vector3,
} from "three";
import { isContactOpen, lightLiveState, shutterClosedPercent } from "#features/floorplan";
import type {
  EntityStates,
  House,
  Opening,
  Plan,
  PlanPoint,
  PlanRoom,
  Surroundings,
} from "#shared/domain";
import {
  buildingRoofs,
  chimneysOn,
  footprintOf,
  type Ground,
  LEVEL,
  lightReachOutline,
  onLot,
  spotOfPart,
} from "#shared/house";
import {
  buildCeiling,
  buildOpenings,
  buildPlan,
  contains,
  elevationOf,
  isOutdoors,
  lowestAlong,
  type OpeningState,
} from "./building";
import { type Subject, subjectOf, type Viewpoint } from "./camera";
import { Layer, meshOf } from "./layer";
import type { Lit, MapArea } from "./light-map";
import { holeMask, type Look, materialOf, painted } from "./materials";
import type { PlacedPart } from "./roofs";
import { Shapes, type Vec3 } from "./shapes";
import { type Backdrop, buildNeighbours, buildTerrain, cutsOf, drawGround } from "./terrain";
import { free } from "./world";

const USUAL_REACH = 3.5;
/** So far down that nothing is dark because of it. */
const DEEP = 1000;
/** How much of the plot has to be free, seen from the camera. */
const IN_THE_WAY = 0.6;

interface Neighbour {
  readonly mesh: Mesh;
  readonly sphere: Sphere;
  readonly material: Material;
  readonly pale: Material;
}

/** What a model is built from. */
export interface Setting {
  readonly house: House;
  /** The floor one looks into, or nothing for all of it with its roofs. */
  readonly opened: Plan | undefined;
  readonly ground: Ground;
  readonly backdrop: Backdrop;
  readonly surroundings: Surroundings | null | undefined;
  readonly chosenPart: string | undefined;
}

type Footprints = Map<string, readonly (readonly PlanPoint[])[]>;

/** On a floor, its walls are straight. From outside, a building stands as it does on the plot. */
export const shownHouse = (house: House, opened: Plan | undefined): House =>
  opened ? house : onLot(house);

/** The house, or one floor of it, and what is around, as objects of three.js. */
export class Model {
  readonly group = new Group();
  readonly subject: Subject;
  readonly hasHorizon: boolean;
  private readonly setting: Setting;
  private readonly house: House;
  private readonly look: Look;
  private readonly plans: readonly Plan[];
  private readonly footprints: Footprints;
  private readonly holes: readonly PlanRoom[];
  private readonly layers: readonly Layer[];
  private neighbours: readonly Neighbour[] = [];
  private paint?: CanvasTexture;

  constructor(setting: Setting, look: Look, sharpness: number) {
    this.setting = setting;
    this.look = look;
    const { house, opened, ground, backdrop } = setting;
    this.house = shownHouse(house, opened);
    this.hasHorizon = backdrop !== "studio" && !opened;
    // Cellars may look out of the ground if it is not level.
    this.plans = opened
      ? [opened]
      : this.house.plans.filter((plan) => isOutdoors(plan) || plan.level >= 0 || !ground.isLevel);
    this.footprints = new Map(this.plans.map((plan) => [plan.id, footprintOf(plan)]));
    this.subject = subjectOf(boxOf(this.house, this.plans, opened !== undefined));
    look.shineOutdoors(look.dark, { x: 0, y: 0, width: 1, height: 1 });
    const hasTerrain = !opened && (this.hasHorizon || !ground.isLevel);
    this.holes = opened?.rooms.filter(({ kind }) => kind === "hole") ?? [];
    const below = this.below();
    this.layers = [...this.build(hasTerrain), ...(below ? [below] : [])];
    if (hasTerrain) this.group.add(this.around(sharpness));
  }

  private outlineOf(plan: Plan): readonly (readonly PlanPoint[])[] {
    return this.footprints.get(plan.id) ?? [];
  }

  private build(hasTerrain: boolean): Layer[] {
    const { house, opened, ground } = this.setting;
    const roofs = opened ? undefined : buildingRoofs(house, true);
    const onRoofs = roofs ? this.partsOn(roofs) : [];
    return this.plans.map((plan) => {
      const footprint = this.outlineOf(plan);
      const fixed = buildPlan(
        plan,
        this.house.openings,
        footprint,
        roofs && (roofs.get(plan.id) ?? []),
        onRoofs.filter(({ spot }) => spot.planId === plan.id),
        {
          ...{ ground, hasTerrain, foot: opened ? 0 : this.footOf(plan) },
          ...{ chimneys: chimneysOn(this.house, plan), hasHoles: this.holes.length > 0 },
        },
      );
      const elevation = opened ? 0 : elevationOf(house, plan);
      const stand = { elevation, ground: opened ? () => 0 : ground.at };
      const layer = new Layer(plan, stand, lampAreaOf(plan), this.look, fixed);
      if (opened) layer.shade(buildCeiling(plan, footprint), this.look);
      this.group.add(layer.group);
      return layer;
    });
  }

  /** Through a hole in the floor, one sees the one below. */
  private below(): Layer | undefined {
    const { house, opened } = this.setting;
    if (!opened || this.holes.length === 0) return undefined;
    const mask = new Shapes();
    for (const { outline } of this.holes) mask.area(outline, 0.001, [0, 0, 0]);
    const hole = new Mesh(mask.geometry(), holeMask());
    // Before the floor, which leaves these places out.
    hole.renderOrder = -1;
    this.group.add(hole);
    const [plan] = house.plans
      .filter(({ building, level }) => building === opened.building && level < opened.level)
      .sort((a, b) => b.level - a.level);
    if (!plan) return undefined;
    const footprint = footprintOf(plan);
    this.footprints.set(plan.id, footprint);
    const fixed = buildPlan(plan, house.openings, footprint, undefined, [], {
      ...{ ground: LEVEL, hasTerrain: false, foot: 0 },
      chimneys: chimneysOn(house, plan),
    });
    const stand = { elevation: -plan.height, ground: () => -plan.height, isBelow: true };
    const layer = new Layer(plan, stand, lampAreaOf(plan), this.look, fixed);
    this.group.add(layer.group);
    return layer;
  }

  /** How far the walls of the lowest floor have to go on, so that no building floats. */
  private footOf(plan: Plan): number {
    const { house, ground } = this.setting;
    const isLowest = !this.plans.some((p) => p.building === plan.building && p.level < plan.level);
    if (isOutdoors(plan) || !isLowest || ground.isLevel) return 0;
    const lowest = Math.min(...this.outlineOf(plan).map((line) => lowestAlong(line, ground)));
    return Number.isFinite(lowest) ? Math.max(0, elevationOf(house, plan) - lowest + 0.3) : 0;
  }

  private partsOn(roofs: ReturnType<typeof buildingRoofs>): PlacedPart[] {
    const { buildings, plans } = this.house;
    return buildings.flatMap((building) => {
      const own = plans.filter((plan) => plan.building === building.id);
      return (building.roof?.parts ?? []).flatMap((part) => {
        const spot = spotOfPart(part, roofs, own);
        return spot ? [{ part, spot, isChosen: part.id === this.setting.chosenPart }] : [];
      });
    });
  }

  private around(sharpness: number): Object3D {
    const { look, subject, setting, hasHorizon } = this;
    const { house, ground, backdrop, surroundings } = setting;
    const { min, max } = subject.box;
    const area: MapArea = {
      x: min.x - 1,
      y: min.z - 1,
      width: max.x - min.x + 2,
      height: max.z - min.z + 2,
    };
    const cuts = cutsOf(this.house, this.footprints, (plan) => elevationOf(house, plan));
    const { top, sides } = buildTerrain(ground, area, cuts, hasHorizon);
    const canvas = document.createElement("canvas");
    drawGround(canvas, this.plans.find(isOutdoors), area);
    this.paint = painted(new CanvasTexture(canvas));
    this.paint.anisotropy = sharpness;
    const dark = look.lampsOf(look.dark, area);
    const material = materialOf(look, dark, "ground");
    material.map = this.paint;
    const terrain = meshOf(top, material, false);
    const across = top.corners.flatMap((value, i) => {
      if (i % 3 === 0) return [(value - area.x) / area.width];
      return i % 3 === 2 ? [(value - area.y) / area.height] : [];
    });
    terrain.geometry.setAttribute("uv", new Float32BufferAttribute(across, 2));
    // Before everything that one can see through.
    terrain.renderOrder = -1;
    const { center, radius } = subject.sphere;
    const isPlain = backdrop === "ground";
    look.fade.value.set(
      center.x,
      center.z,
      isPlain ? radius * 1.5 : 1e8,
      isPlain ? radius * 9 : 2e8,
    );
    const group = new Group().add(
      terrain,
      meshOf(sides, materialOf(look, dark), true, () => -DEEP),
    );
    if (surroundings && hasHorizon) {
      const material = materialOf(look, dark);
      // One sees through it, and still where its shadow comes from.
      const pale = materialOf(look, dark);
      pale.transparent = true;
      pale.opacity = 0.26;
      pale.depthWrite = false;
      this.neighbours = buildNeighbours(surroundings, house.north).flatMap((shapes) => {
        const mesh = meshOf(shapes, material, true, ground.at);
        mesh.geometry.computeBoundingSphere();
        const sphere = mesh.geometry.boundingSphere;
        return sphere ? [{ mesh, sphere, material, pale }] : [];
      });
      for (const { mesh } of this.neighbours) group.add(mesh);
    }
    return group;
  }

  /** Brings doors, shutters and light up to date. Returns whether something moved. */
  follow(states: EntityStates): boolean {
    let hasMoved = false;
    for (const layer of this.layers) {
      const { plan } = layer;
      const openings = this.house.openings.filter(({ place }) => place?.plan === plan.id);
      const now = new Map(openings.map((opening) => [opening.id, stateOf(opening, states)]));
      const isNew = layer.move(JSON.stringify([...now]), () =>
        buildOpenings(
          plan,
          openings,
          this.outlineOf(plan),
          (opening) => now.get(opening.id) ?? stateOf(opening, states),
          this.setting.ground,
        ),
      );
      hasMoved ||= isNew;
      const lights = plan.items.flatMap((item) => {
        if (item.kind !== "light" || !item.entity) return [];
        const { isOn, color, opacity } = lightLiveState(item.entity, states);
        return isOn ? [{ item, color, strength: opacity }] : [];
      });
      layer.shine(JSON.stringify(lights), () => {
        const walls = this.wallsOf(plan);
        return lights.map(
          (light): Lit => ({
            ...light,
            outline: lightReachOutline(light.item, light.item.reach ?? USUAL_REACH, walls),
          }),
        );
      });
    }
    return hasMoved;
  }

  /** What stops light on a plan. Outdoors, those are the houses as well. */
  private wallsOf(plan: Plan): (readonly [PlanPoint, PlanPoint])[] {
    const plans = isOutdoors(plan)
      ? [plan, ...this.house.plans.filter(({ building, level }) => building && level === 0)]
      : [plan];
    return plans.flatMap(({ walls }) =>
      walls
        .filter(({ kind }) => kind === "outer" || kind === "inner")
        .map(({ begin, end }) => [begin, end] as const),
    );
  }

  /** Lets one see through houses next door that stand between the camera and the plot. */
  lookFrom({ camera }: Viewpoint): void {
    const { center, radius } = this.subject.sphere;
    const plot = center.clone().sub(camera.position);
    const width = Math.asin(Math.min(1, (radius * IN_THE_WAY) / plot.length()));
    for (const { mesh, sphere, material, pale } of this.neighbours) {
      const way = sphere.center.clone().sub(camera.position);
      const isNear = way.length() < sphere.radius * 1.5;
      const own = Math.asin(Math.min(1, sphere.radius / (way.length() || 1)));
      const isBefore = way.length() < plot.length() && way.angleTo(plot) < width + own;
      mesh.material = isNear || isBefore ? pale : material;
    }
  }

  /** Whether no building stands between a point outdoors and whoever looks from there. */
  isSeen([x, y, z]: Vec3, towards: Vector3): boolean {
    if (this.setting.opened) return true;
    const flat = Math.hypot(towards.x, towards.z) || 1e-6;
    const climb = towards.y / flat;
    return !this.plans.some((plan) => {
      if (isOutdoors(plan)) return false;
      const top = elevationOf(this.setting.house, plan) + plan.height;
      if (top < y) return false;
      for (let away = 0.5; y + away * climb < top && away < 200; away += 0.5) {
        const point = { x: x + (towards.x / flat) * away, y: z + (towards.z / flat) * away };
        if (this.outlineOf(plan).some((outline) => contains(outline, point))) return true;
      }
      return false;
    });
  }

  dispose(): void {
    for (const layer of this.layers) layer.dispose();
    this.neighbours[0]?.material.dispose();
    this.neighbours[0]?.pale.dispose();
    free(this.group);
    this.paint?.dispose();
  }
}

function stateOf(opening: Opening, states: EntityStates): OpeningState {
  const isOpen = isContactOpen(opening.contact, states);
  const secondOpen = isContactOpen(opening.second_contact, states);
  const closed = opening.shutter
    ? shutterClosedPercent(opening, states) / 100
    : Number(!isOpen && !secondOpen);
  return { isOpen, secondOpen, closed };
}

/** What is drawn on a plan, seen from above. */
function extentOf(plan: Plan): Box3 {
  const box = new Box3();
  const points = [
    ...plan.rooms.flatMap(({ outline }) => outline),
    ...plan.walls.flatMap(({ begin, end }) => [begin, end]),
    ...plan.objects,
    ...plan.items,
  ];
  for (const { x, y } of points) box.expandByPoint(new Vector3(x, 0, y));
  return box.isEmpty() ? new Box3(new Vector3(), new Vector3(10, 0, 8)) : box;
}

/** A little more than the plan, and as far as its lamps shine if no wall stops them. */
function lampAreaOf(plan: Plan): MapArea {
  const box = extentOf(plan).expandByScalar(1);
  if (isOutdoors(plan)) {
    for (const { kind, x, y, reach = USUAL_REACH } of plan.items) {
      if (kind !== "light") continue;
      box.expandByPoint(new Vector3(x - reach, 0, y - reach));
      box.expandByPoint(new Vector3(x + reach, 0, y + reach));
    }
  }
  const { min, max } = box;
  return { x: min.x, y: min.z, width: max.x - min.x, height: max.z - min.z };
}

function boxOf(house: House, plans: readonly Plan[], isOpen: boolean): Box3 {
  const box = new Box3();
  for (const plan of plans) box.union(extentOf(plan));
  if (plans.length === 0) box.set(new Vector3(), new Vector3(10, 0, 8));
  [box.min.y, box.max.y] = [0, isOpen ? 0.6 : 0];
  if (isOpen) return box;
  for (const plan of plans) {
    if (isOutdoors(plan) || plan.level < 0) continue;
    const floor = elevationOf(house, plan);
    box.min.y = Math.min(box.min.y, floor);
    box.max.y = Math.max(box.max.y, floor + plan.height);
  }
  return box;
}
