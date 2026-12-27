import {
  AdditiveBlending,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  Float32BufferAttribute,
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  Sprite,
  SpriteMaterial,
  TubeGeometry,
  Vector3,
} from "three";
import { type Sun, type SunPlace, sunOf } from "./sun";

const LOW = new Color(0xffa866);
const HIGH = new Color(0xfff0cf);

/** In shares of how far away from the middle the sun is drawn. */
const SUN = 0.22;
const LINE = 0.0011;
/** The line comes out of the horizon, up to this height. */
const FADE = 0.22;
const SUMMER = 0.9;
/** How much of its way has to be in the first picture, or the house would be tiny. */
const SHOWN = 0.5;

/** A small bright disc without an edge, in a glow that gets lost in the sky. */
function paintSun(): CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (context) {
    const half = size / 2;
    const glow = context.createRadialGradient(half, half, 0, half, half, half);
    for (const [at, alpha] of [
      [0, 1],
      [0.075, 0.95],
      [0.115, 0.42],
      [0.2, 0.2],
      [0.38, 0.07],
      [0.65, 0.018],
      [1, 0],
    ] as const) {
      glow.addColorStop(at, `rgba(255,255,255,${alpha})`);
    }
    context.fillStyle = glow;
    context.fillRect(0, 0, size, size);
  }
  return new CanvasTexture(canvas);
}

/**
 * The sun over the plot, on its way through the day. The real one is so far up that nobody who
 * looks at a house from above would ever see it. From the middle, it is in the same direction.
 */
export class SunPath extends Group {
  private readonly picture = paintSun();
  private readonly sun = new Sprite(
    new SpriteMaterial({
      map: this.picture,
      blending: AdditiveBlending,
      depthWrite: false,
      fog: false,
    }),
  );
  private readonly line = new MeshBasicMaterial({
    color: HIGH,
    vertexColors: true,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    fog: false,
  });
  private readonly way = new Group();
  private reach = 1;

  constructor() {
    super();
    this.add(this.way, this.sun);
  }

  /** Where the sun is drawn, or nothing if it is not. */
  get place(): Vector3 | undefined {
    const isDrawn = this.visible && this.sun.visible;
    return isDrawn ? this.sun.position.clone().add(this.position) : undefined;
  }

  /** Draws the way of a whole day around `center`. Returns what has to fit into the picture. */
  draw(day: readonly SunPlace[], north: number, center: Vector3, reach: number): Vector3[] {
    this.clearWay();
    this.position.copy(center);
    this.reach = reach;
    this.sun.scale.setScalar(SUN * reach);
    const places = day.map((place) =>
      new Vector3(...sunOf(place, north).seen).multiplyScalar(reach),
    );
    for (const part of stretchesOf(places)) {
      const curve = new CatmullRomCurve3(part);
      const tube = new TubeGeometry(curve, part.length * 2, LINE * reach, 6);
      this.way.add(new Mesh(fadeOut(tube, FADE * reach), this.line));
    }
    if (day.length === 0) return [];
    // As high as in summer, so that it still fits when somebody chooses another day.
    const highest = new Vector3(0, reach * SUMMER, 0);
    return [...places.filter(({ y }) => y > 0), highest].map((at) =>
      at.clone().multiplyScalar(SHOWN).add(center),
    );
  }

  follow({ seen, high }: Sun): void {
    this.sun.visible = seen[1] > 0;
    this.sun.position.set(...seen).multiplyScalar(this.reach);
    this.sun.material.color.lerpColors(LOW, HIGH, high);
    // It comes up softly as well.
    this.sun.material.opacity = MathUtils.smoothstep(seen[1], 0, 0.06);
  }

  override dispose(): void {
    this.clearWay();
    this.sun.material.dispose();
    this.line.dispose();
    this.picture.dispose();
  }

  private clearWay(): void {
    for (const part of this.way.children) if (part instanceof Mesh) part.geometry.dispose();
    this.way.clear();
  }
}

/** Lets a line vanish towards the ground. */
function fadeOut(tube: TubeGeometry, height: number): TubeGeometry {
  const { position } = tube.attributes;
  const colors = Array.from({ length: position?.count ?? 0 }, (_, i) => [
    ...[1, 1, 1],
    MathUtils.smoothstep(position?.getY(i) ?? 0, 0, height),
  ]).flat();
  tube.setAttribute("color", new Float32BufferAttribute(colors, 4));
  return tube;
}

/** Above the horizon. Where the sun sets after midnight, those are two. */
function stretchesOf(places: readonly Vector3[]): Vector3[][] {
  const result: Vector3[][] = [];
  let part: Vector3[] = [];
  places.forEach((at, i) => {
    const before = places[i - 1];
    const isUp = at.y > 0;
    if (before && before.y > 0 !== isUp) {
      // Right on the horizon, or it would begin in the air.
      const share = before.y / (before.y - at.y);
      part.push(before.clone().lerp(at, share));
    }
    if (isUp) part.push(at);
    else if (part.length > 1) {
      result.push(part);
      part = [];
    }
  });
  if (part.length > 1) result.push(part);
  return result;
}
