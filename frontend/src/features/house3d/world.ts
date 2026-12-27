import {
  Color,
  DirectionalLight,
  FogExp2,
  HemisphereLight,
  MathUtils,
  type Object3D,
  PCFShadowMap,
  type PerspectiveCamera,
  Scene,
  type Sphere,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from "three";
import { Look } from "./materials";
import { Sky } from "./sky";
import { type Sun, skyOf } from "./sun";

const SHADOW_SIZE = 4096;
/** Without its ceiling, a room must not be as dark as it is under one. */
const SHADOW_INDOORS = 0.6;

const NIGHT = { sky: new Color(0x5b6a94), ground: new Color(0x2a2f40), light: 0.85 } as const;
const DAY = { sky: new Color(0xe6eefa), ground: new Color(0x8f8a80), light: 1.8 } as const;
const MOON = new Color(0x8b9ccc);
const LOW_SUN = new Color(0xffa45c);
const HIGH_SUN = new Color(0xfff6ea);

/** What decides how everything is lit. */
export interface Weather {
  readonly sun: Sun;
  readonly hasSky: boolean;
  readonly isIndoors: boolean;
}

/** The scene with its light. Draws a picture when asked to, and never by itself. */
export class World {
  readonly look = new Look();
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly sky = new Sky();
  private readonly sun = new DirectionalLight();
  private readonly dome = new HemisphereLight();
  private content?: Object3D | undefined;

  /** Throws if the browser cannot do it. */
  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    // Only the camera moves most of the time, and that changes no shadow.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.localClippingEnabled = true;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.setScalar(SHADOW_SIZE);
    this.sun.shadow.normalBias = 0.04;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.radius = 1.6;
    this.scene.add(this.sky, this.sun, this.sun.target, this.dome);
  }

  /** The sharpest look at something from the side. */
  get sharpness(): number {
    return this.renderer.capabilities.getMaxAnisotropy();
  }

  show(content: Object3D): void {
    if (this.content) this.scene.remove(this.content);
    this.content = content;
    this.scene.add(content);
    this.castShadows();
  }

  /** Something moved, so its shadow did as well. */
  castShadows(): void {
    this.renderer.shadowMap.needsUpdate = true;
  }

  /** `reach` is as far as shadows have to go. */
  light({ sun, hasSky, isIndoors }: Weather, { center, radius }: Sphere, reach: number): void {
    const { day, high } = sun;
    const { sky, dome } = this;
    const direction = new Vector3(...sun.direction);
    const size = radius * reach;
    this.sun.position.copy(center).addScaledVector(direction, 2 * size);
    this.sun.target.position.copy(center);
    this.sun.color.lerpColors(MOON, LOW_SUN.clone().lerp(HIGH_SUN, high), day);
    this.sun.intensity = MathUtils.lerp(0.3, MathUtils.lerp(1.8, 2.9, high), day);
    this.sun.shadow.intensity = isIndoors ? SHADOW_INDOORS : 1;
    const { camera } = this.sun.shadow;
    [camera.left, camera.right, camera.bottom, camera.top] = [-size, size, -size, size];
    [camera.near, camera.far] = [0, 4 * size];
    camera.updateProjectionMatrix();
    dome.color.lerpColors(NIGHT.sky, DAY.sky, day);
    dome.groundColor.lerpColors(NIGHT.ground, DAY.ground, day);
    dome.intensity = MathUtils.lerp(NIGHT.light, DAY.light, day) * (isIndoors ? 1.3 : 1);
    this.look.glow.value = MathUtils.lerp(1.35, 0.85, day);
    sky.visible = hasSky;
    sky.follow(sun);
    this.scene.fog = hasSky
      ? new FogExp2(new Color().setRGB(...skyOf(sun).haze, SRGBColorSpace), 1 / 1100)
      : null;
    this.castShadows();
  }

  draw(camera: PerspectiveCamera, width: number, height: number): void {
    const density = Math.min(2, devicePixelRatio);
    const { renderer } = this;
    if (renderer.getPixelRatio() !== density) renderer.setPixelRatio(density);
    const size = renderer.domElement;
    if (size.width !== Math.floor(width * density) || size.height !== Math.floor(height * density))
      renderer.setSize(width, height, false);
    renderer.render(this.scene, camera);
  }

  /** Frees everything. Browsers only allow a few of these at a time. */
  dispose(): void {
    this.sky.dispose();
    this.look.dispose();
    this.sun.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

/** Frees what an object has on the graphics card. */
export function free(object: Object3D): void {
  object.traverse((part) => {
    if ("geometry" in part) (part.geometry as { dispose(): void }).dispose();
    if ("material" in part) (part.material as { dispose(): void }).dispose();
  });
  object.removeFromParent();
}
