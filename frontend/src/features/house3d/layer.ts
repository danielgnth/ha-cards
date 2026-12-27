import {
  CanvasTexture,
  Group,
  LinearFilter,
  Mesh,
  type MeshStandardMaterial,
  type Object3D,
} from "three";
import type { Plan } from "#shared/domain";
import type { Parts } from "./building";
import { drawLightMap, type Lit, type MapArea } from "./light-map";
import { drawOnly, type Look, materialOf, painted } from "./materials";
import type { Footing, Shapes } from "./shapes";
import { free } from "./world";

/** What stands in the light and casts a shadow, and what one sees through. */
export function meshOf(
  shapes: Shapes,
  material: MeshStandardMaterial,
  isSolid = true,
  footing?: Footing,
): Mesh {
  const mesh = new Mesh(shapes.geometry(footing), material);
  mesh.castShadow = isSolid;
  mesh.receiveShadow = true;
  return mesh;
}

/** Walls below a floor never get out of the way. Drawn last, once it is known where the holes are. */
function keepWhole(mesh: Mesh): void {
  const { yields } = mesh.geometry.attributes;
  if (yields) yields.array.fill(0);
  mesh.renderOrder = 2;
}

/** How high a plan is, and the ground around it. */
interface Stand {
  readonly elevation: number;
  readonly ground: Footing;
  /** One only sees it through the holes in the floor above. */
  readonly isBelow?: boolean;
}

/** One plan of the house: what stands still, what moves, and the light of its lamps. */
export class Layer {
  readonly plan: Plan;
  readonly group = new Group();
  private readonly solid: MeshStandardMaterial;
  private readonly glass: MeshStandardMaterial;
  private readonly canvas = document.createElement("canvas");
  private readonly area: MapArea;
  /** How high the ground is, seen from the floor of the plan. */
  private readonly footing: Footing;
  private readonly isBelow: boolean;
  private readonly lamps: CanvasTexture;
  private moving: Object3D = new Group();
  private position = "";
  private light = "";

  constructor(plan: Plan, stand: Stand, area: MapArea, look: Look, fixed: Parts) {
    const { elevation, ground, isBelow = false } = stand;
    this.plan = plan;
    this.area = area;
    this.group.position.y = elevation;
    this.footing = (x, z) => ground(x, z) - elevation;
    drawLightMap(this.canvas, area, []);
    this.lamps = painted(new CanvasTexture(this.canvas));
    this.lamps.generateMipmaps = false;
    this.lamps.minFilter = LinearFilter;
    const isGarden = plan.building === null;
    if (isGarden) look.shineOutdoors(this.lamps, area);
    // Outdoors has that light already, and must not be lit twice.
    const light = look.lampsOf(isGarden ? look.dark : this.lamps, area);
    this.solid = materialOf(look, light);
    this.glass = materialOf(look, light, "glass");
    this.isBelow = isBelow;
    if (isBelow) for (const material of [this.solid, this.glass]) drawOnly(material, "in holes");
    this.group.add(this.objectOf(fixed), this.moving);
    if (fixed.floor) {
      const material = materialOf(look, light);
      drawOnly(material, "around holes");
      this.group.add(meshOf(fixed.floor, material, true, this.footing));
    }
  }

  /** Something that is not drawn, but keeps the sun out. */
  shade(shapes: Shapes, look: Look): void {
    const material = materialOf(look, look.garden);
    material.colorWrite = false;
    material.depthWrite = false;
    this.group.add(meshOf(shapes, material));
  }

  /** `key` tells whether doors and shutters are still where they were. Returns if they moved. */
  move(key: string, build: () => Parts): boolean {
    if (key === this.position) return false;
    this.position = key;
    this.moving.traverse((part) => {
      if (part instanceof Mesh) part.geometry.dispose();
    });
    this.moving.removeFromParent();
    this.moving = this.objectOf(build());
    this.group.add(this.moving);
    return true;
  }

  shine(key: string, lights: () => readonly Lit[]): void {
    if (key === this.light) return;
    this.light = key;
    drawLightMap(this.canvas, this.area, lights());
    this.lamps.needsUpdate = true;
  }

  dispose(): void {
    free(this.group);
    this.lamps.dispose();
  }

  private objectOf({ solid, clear }: Parts): Object3D {
    const meshes = [
      meshOf(solid, this.solid, true, this.footing),
      meshOf(clear, this.glass, false, this.footing),
    ];
    if (this.isBelow) for (const mesh of meshes) keepWhole(mesh);
    return new Group().add(...meshes);
  }
}
