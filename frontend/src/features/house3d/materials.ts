import {
  DataTexture,
  EqualStencilFunc,
  FrontSide,
  type IUniform,
  type Material,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NotEqualStencilFunc,
  ReplaceStencilOp,
  SRGBColorSpace,
  type Texture,
  Vector2,
  Vector3,
  Vector4,
  type WebGLProgramParametersWithUniforms,
} from "three";
import type { MapArea } from "./light-map";

/** The light of lamps, as a picture of an area from above. */
export interface Lamps {
  readonly map: IUniform<Texture>;
  readonly area: IUniform<Vector4>;
}

const areaOf = ({ x, y, width, height }: MapArea): Vector4 => new Vector4(x, y, width, height);

/** What all materials look up, so that it only has to be set in one place. */
export class Look {
  /** From where one looks, seen from above. */
  readonly eye = { value: new Vector2(0, 1) };
  /**
   * How high walls are while one looks into a floor: those behind, inside, and in front. All 0 if
   * none has to get out of the way.
   */
  readonly heights = { value: new Vector3() };
  /** How much one sees of the lamps. */
  readonly glow = { value: 1 };
  /** Where the ground begins to vanish, and where it is gone, around the middle. */
  readonly fade = { value: new Vector4(0, 0, 1e8, 2e8) };
  readonly dark: Texture;
  /** Those outdoors shine on the houses as well. */
  readonly garden: Lamps;

  constructor() {
    this.dark = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    this.dark.needsUpdate = true;
    this.garden = this.lampsOf(this.dark, { x: 0, y: 0, width: 1, height: 1 });
  }

  lampsOf(map: Texture, area: MapArea): Lamps {
    return { map: { value: map }, area: { value: areaOf(area) } };
  }

  shineOutdoors(map: Texture, area: MapArea): void {
    this.garden.map.value = map;
    this.garden.area.value = areaOf(area);
  }

  dispose(): void {
    this.dark.dispose();
  }
}

/** Walls sink into the floor when they are in the way. Their shadows stay as they are. */
const YIELD = /* glsl */ `
#include <begin_vertex>
float limit = 1e3;
if (heights.x > 0.0 && yields != vec2(0.0)) {
  bool isInner = yields.x > 2.0;
  limit = isInner
    ? heights.y
    : mix(heights.x, heights.z, smoothstep(-0.05, 0.3, dot(normalize(yields), eye)));
  // What is in a wall ends a little below it, or both would flicker.
  if (length(yields) < (isInner ? 8.5 : 0.95)) limit -= 0.02;
}
transformed.y = min(position.y, limit);
vAt = (modelMatrix * vec4(transformed, 1.0)).xyz;
vUp = normal.y;
vAbove = transformed.y - footing;
vLamps = (litFrom - lampsArea.xy) / lampsArea.zw;
vGarden = (litFrom - gardenArea.xy) / gardenArea.zw;
`;

/** The rest of a wall would shade its own cut, but nobody sees by what. */
const SHADOW_OF_CUT = /* glsl */ `
#include <worldpos_vertex>
#ifdef USE_SHADOWMAP
if (normal.y > 0.9 && position.y > limit) worldPosition = modelMatrix * vec4(position, 1.0);
#endif
`;

const LAMPS = /* glsl */ `
#include <aomap_fragment>
// Less light from the sky gets to where a wall meets the ground.
if (vUp < 0.5) reflectedLight.indirectDiffuse *= mix(0.7, 1.0, smoothstep(0.0, 0.7, vAbove));
float reaches = 1.0;
#ifndef IS_GROUND
// The lamps outdoors do not shine up to the roof.
reaches -= smoothstep(1.2, 4.5, vAbove);
#endif
vec3 lamp = texture2D(lamps, vLamps).rgb + texture2D(garden, vGarden).rgb * reaches;
reflectedLight.indirectDiffuse += diffuseColor.rgb * lamp * glow * (vUp < -0.5 ? 0.35 : 1.0);
#ifdef IS_GLASS
totalEmissiveRadiance += lamp * glow * 0.6;
diffuseColor.a = min(1.0, diffuseColor.a + max(lamp.r, max(lamp.g, lamp.b)) * 0.5);
#endif
#ifdef IS_GROUND
// Without a sky, the ground ends in nothing.
diffuseColor.a *= 1.0 - smoothstep(fade.z, fade.w, length(vAt.xz - fade.xy));
#endif
`;

const VERTEX = /* glsl */ `
#include <common>
attribute vec2 litFrom;
attribute vec2 yields;
attribute float footing;
uniform vec2 eye;
uniform vec3 heights;
uniform vec4 lampsArea;
uniform vec4 gardenArea;
varying vec3 vAt;
varying vec2 vLamps;
varying vec2 vGarden;
varying float vUp;
varying float vAbove;
`;

const FRAGMENT = /* glsl */ `
#include <common>
uniform sampler2D lamps;
uniform sampler2D garden;
uniform float glow;
uniform vec4 fade;
varying vec3 vAt;
varying vec2 vLamps;
varying vec2 vGarden;
varying float vUp;
varying float vAbove;
`;

type Kind = "solid" | "glass" | "ground";

/** The material of three.js with walls that get out of the way, and with the light of lamps. */
export function materialOf(look: Look, lamps: Lamps, kind: Kind = "solid"): MeshStandardMaterial {
  const isGlass = kind === "glass";
  const isGround = kind === "ground";
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: isGlass ? 0.2 : 0.92,
    transparent: isGlass || isGround,
    depthWrite: !isGlass,
    // Nobody sees most shapes from below, so they have no lower side to cast a shadow.
    shadowSide: FrontSide,
  });
  if (isGlass) material.defines = { ...material.defines, IS_GLASS: "" };
  if (isGround) material.defines = { ...material.defines, IS_GROUND: "" };
  const uniforms: Record<string, IUniform> = {
    eye: look.eye,
    heights: look.heights,
    glow: look.glow,
    fade: look.fade,
    lamps: lamps.map,
    lampsArea: lamps.area,
    garden: look.garden.map,
    gardenArea: look.garden.area,
  };
  material.onBeforeCompile = (shader) => extend(shader, uniforms);
  return material;
}

const HOLE = 1;

/** Marks where holes in a floor are, without drawing anything. */
export function holeMask(): MeshBasicMaterial {
  return new MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
    stencilWrite: true,
    stencilRef: HOLE,
    stencilZPass: ReplaceStencilOp,
    stencilZFail: ReplaceStencilOp,
  });
}

/** A floor is only drawn where it has no hole, and what is below it only in there. */
export function drawOnly(material: Material, where: "in holes" | "around holes"): void {
  material.stencilWrite = true;
  material.stencilRef = HOLE;
  material.stencilFunc = where === "in holes" ? EqualStencilFunc : NotEqualStencilFunc;
}

function extend(
  shader: WebGLProgramParametersWithUniforms,
  uniforms: Readonly<Record<string, IUniform>>,
): void {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", VERTEX)
    .replace("#include <begin_vertex>", YIELD)
    .replace("#include <worldpos_vertex>", SHADOW_OF_CUT);
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", FRAGMENT)
    .replace("#include <aomap_fragment>", LAMPS);
}

/** Everything painted on a canvas has the colors of the screen. */
export function painted<T extends Texture>(texture: T): T {
  texture.colorSpace = SRGBColorSpace;
  // Its first row is where the plan begins.
  texture.flipY = false;
  return texture;
}
