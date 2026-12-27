import type { MapArea } from "./light-map";
import { FLOATS_PER_VERTEX, type Mesh } from "./mesh";
import { lookAt, type Matrix, multiply, orthographic, type Vec3 } from "./vector";

const HEAD = "#version 300 es\nprecision highp float;\n";

/** Walls sink into the floor when they are in the way. The shadows have to agree. */
const PLACE = `
uniform mat4 view;
uniform float elevation;
uniform vec2 eye;
uniform vec3 heights;
float cut = 0.0;
layout(location = 0) in vec3 position;
layout(location = 4) in vec2 yielding;
vec3 place() {
  float limit = 1e3;
  if (heights.x > 0.0 && yielding != vec2(0.0)) {
    bool isInner = yielding.x > 2.0;
    limit = isInner
      ? heights.y
      : mix(heights.x, heights.z, smoothstep(-0.05, 0.3, dot(normalize(yielding), eye)));
    // What is in a wall ends a little below it, or both would flicker.
    if (length(yielding) < (isInner ? 8.5 : 0.95)) limit -= 0.02;
    cut = step(limit + 0.001, position.y);
  }
  return vec3(position.x, min(position.y, limit) + elevation, position.z);
}`;

const VERTEX = `${HEAD}${PLACE}
uniform mat4 shadowView;
uniform vec4 mapArea;
uniform vec4 gardenArea;
layout(location = 1) in vec3 normal;
layout(location = 2) in vec4 color;
layout(location = 3) in vec2 litFrom;
out vec3 vNormal;
out vec4 vColor;
out vec2 vLight;
out vec2 vGarden;
out vec3 vShadow;
out float vAbove;
out float vHeight;
out float vCut;
out vec3 vAt;
void main() {
  vec3 at = place();
  vAt = at;
  vCut = cut;
  vNormal = normal;
  vColor = color;
  vLight = (litFrom - mapArea.xy) / mapArea.zw;
  vGarden = (litFrom - gardenArea.xy) / gardenArea.zw;
  vHeight = at.y;
  vShadow = (shadowView * vec4(at + normal * 0.04, 1.0)).xyz * 0.5 + 0.5;
  vAbove = elevation > 0.0 ? 1.0 : at.y;
  gl_Position = view * vec4(at, 1.0);
}`;

const FRAGMENT = `${HEAD}
uniform highp sampler2DShadow shadows;
uniform sampler2D lights;
uniform sampler2D garden;
uniform vec3 sun;
uniform float day;
uniform float indoors;
uniform float high;
uniform float isGround;
uniform sampler2D paint;
uniform vec4 paintArea;
uniform vec3 from;
uniform vec3 middle;
uniform vec4 haze;
uniform vec2 fade;
uniform vec4 opening;
in vec3 vNormal;
in vec4 vColor;
in vec2 vLight;
in vec2 vGarden;
in vec3 vShadow;
in float vAbove;
in float vHeight;
in float vCut;
in vec3 vAt;
out vec4 result;
void main() {
  // Whatever stands between the plot and whoever looks at it is left out.
  if (dot(vAt - from, opening.xyz) < opening.w) discard;
  float shade = 0.0;
  float facing = max(dot(vNormal, sun), 0.0);
  if (facing > 0.0) {
    for (int x = -1; x <= 1; x++) {
      for (int y = -1; y <= 1; y++) {
        shade += texture(shadows, vec3(vShadow.xy + vec2(x, y) / 2048.0, vShadow.z - 0.0012));
      }
    }
    shade /= 9.0;
    // Nothing that is farther away than the plot casts a shadow.
    vec2 off = abs(vShadow.xy - 0.5);
    shade = mix(shade, 1.0, smoothstep(0.47, 0.5, max(off.x, max(off.y, abs(vShadow.z - 0.5)))));
    // The rest of a wall that is cut off shades the cut, but nobody sees by what.
    if (vNormal.y > 0.9) shade = max(shade, step(0.99, vCut));
    // Without the ceiling, a room must not be as dark as it is under one.
    shade = mix(shade, 1.0, 0.45 * indoors);
  }
  float sky = 0.72 + 0.28 * vNormal.y;
  float corner = vNormal.y > 0.5 ? 1.0 : mix(0.84, 1.0, smoothstep(0.0, 0.7, vAbove));
  vec3 ambient = mix(vec3(0.21, 0.23, 0.30), vec3(0.62, 0.64, 0.68), day) * sky * corner
    * (1.0 + 0.16 * indoors * day);
  vec3 sunlight = mix(vec3(0.62, 0.36, 0.17), vec3(0.50, 0.47, 0.41), high);
  vec3 direct = mix(vec3(0.10, 0.12, 0.18), sunlight, day) * facing * shade;
  // The lamps outdoors shine on the houses as well, but not up to the roof.
  vec3 lamp = texture(lights, vLight).rgb
    + texture(garden, vGarden).rgb * (1.0 - smoothstep(1.2, 4.5, vHeight) * (1.0 - isGround));
  vec3 lamps = lamp * mix(1.05, 0.62, day) * (vNormal.y < -0.5 ? 0.35 : 1.0);
  vec4 painted = texture(paint, (vAt.xz - paintArea.xy) / paintArea.zw);
  vec3 color = mix(vColor.rgb, painted.rgb + vColor.rgb * (1.0 - painted.a), isGround);
  vec3 lit = color * (ambient + direct + lamps);
  float alpha = vColor.a;
  if (alpha < 0.99) {
    lit += lamp * 0.75 * (1.0 - 0.4 * day);
    alpha = min(1.0, alpha + max(lamp.r, max(lamp.g, lamp.b)) * 0.5);
  }
  lit = mix(lit, haze.rgb, haze.a * (1.0 - exp(-length(vAt - from) / 900.0)));
  // Without a sky, the ground ends in nothing.
  alpha *= 1.0 - isGround * smoothstep(fade.x, fade.y, length(vAt.xz - middle.xz));
  result = vec4(lit * alpha, alpha);
}`;

const SKY_VERTEX = `${HEAD}
uniform mat3 look;
out vec3 vRay;
void main() {
  vec2 corner = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  vRay = look * vec3(corner, 1.0);
  gl_Position = vec4(corner, 0.0, 1.0);
}`;

const SKY_FRAGMENT = `${HEAD}
uniform vec3 above;
uniform vec3 haze;
uniform vec3 seen;
in vec3 vRay;
out vec4 result;
void main() {
  vec3 ray = normalize(vRay);
  float up = max(ray.y, 0.0);
  vec3 color = mix(haze, above, 1.0 - exp(-up * 3.2));
  float towards = max(dot(ray, seen), 0.0);
  float low = 1.0 - smoothstep(0.0, 0.35, abs(seen.y));
  float isUp = smoothstep(-0.12, 0.02, seen.y);
  // Red around a low sun, along the horizon.
  color += vec3(0.75, 0.30, 0.05) * low * isUp * pow(towards, 5.0) * exp(-up * 5.0) * 0.7;
  color += vec3(1.0, 0.86, 0.62) * isUp * (pow(towards, 420.0) * 0.45 + smoothstep(0.99985, 0.99992, towards));
  result = vec4(color, 1.0);
}`;

const SHADOW_VERTEX = `${HEAD}${PLACE}
void main() { gl_Position = view * vec4(place(), 1.0); }`;
const SHADOW_FRAGMENT = `${HEAD}void main() {}`;

const SHADOW_SIZE = 2048;

/** Triangles on the graphics card. */
export interface Batch {
  readonly array: WebGLVertexArrayObject;
  readonly buffer: WebGLBuffer;
  readonly count: number;
}

/** What belongs to one plan: how high it is, and its light. */
export interface Layer {
  readonly elevation: number;
  readonly solid: readonly Batch[];
  readonly clear: readonly Batch[];
  /** Only casts a shadow. */
  readonly shade?: Batch | undefined;
  readonly lights: WebGLTexture;
  readonly area: MapArea;
}

export interface Shot {
  readonly view: Matrix;
  /** From where one looks, seen from above. */
  readonly eye: readonly [x: number, z: number];
  /**
   * Of the walls while one looks into a floor: those behind, inside, and in front. All 0 if none
   * has to get out of the way.
   */
  readonly heights: Vec3;
  readonly sun: Vec3;
  /** From 0 at night to 1. */
  readonly day: number;
  /** From 0 at sunrise to 1, for the color of its light. */
  readonly high: number;
  readonly center: Vec3;
  readonly radius: number;
  /** Where one looks from. */
  readonly from: Vec3;
  readonly sky?: Sky | undefined;
  /** Where one looks, and how far away the neighbours begin. */
  readonly opening: readonly [x: number, y: number, z: number, away: number];
}

export interface Sky {
  /** From the middle of the picture, its right and its upper edge to where one looks there. */
  readonly look: readonly number[];
  readonly seen: Vec3;
  readonly above: Vec3;
  /** At the horizon. */
  readonly haze: Vec3;
}

/** The ground around everything, with a picture of what is on it. */
export interface Terrain {
  readonly batch: Batch;
  readonly neighbours?: Batch | undefined;
  readonly paint: WebGLTexture;
  readonly area: MapArea;
  /** Where it begins to vanish, and where it is gone, from the middle. */
  readonly fade: readonly [from: number, to: number];
}

class Program {
  readonly program: WebGLProgram;
  private readonly gl: WebGL2RenderingContext;
  private readonly places = new Map<string, WebGLUniformLocation | null>();

  constructor(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
    this.gl = gl;
    this.program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type);
      if (!shader) throw new Error("WebGL is not available");
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(this.program, shader);
    }
    gl.linkProgram(this.program);
    if (!gl.getProgramParameter(this.program, gl.LINK_STATUS) && !gl.isContextLost()) {
      const shaders = gl.getAttachedShaders(this.program) ?? [];
      throw new Error(shaders.map((shader) => gl.getShaderInfoLog(shader)).join("\n"));
    }
  }

  at(name: string): WebGLUniformLocation | null {
    let place = this.places.get(name);
    if (place === undefined) {
      place = this.gl.getUniformLocation(this.program, name);
      this.places.set(name, place);
    }
    return place;
  }
}

/** Draws a frame when asked to, and never by itself. */
export class Renderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly picture: Program;
  private readonly shadow: Program;
  private readonly sky: Program;
  private readonly shadowMap: WebGLTexture;
  private readonly shadowTarget: WebGLFramebuffer;
  /** A picture of no light at all. */
  private readonly dark: WebGLTexture;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { alpha: true, antialias: true });
    if (!gl) throw new Error("WebGL is not available");
    this.gl = gl;
    this.picture = new Program(gl, VERTEX, FRAGMENT);
    this.shadow = new Program(gl, SHADOW_VERTEX, SHADOW_FRAGMENT);
    this.sky = new Program(gl, SKY_VERTEX, SKY_FRAGMENT);
    this.shadowMap = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.shadowMap);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW_SIZE, SHADOW_SIZE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.shadowTarget = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowTarget);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowMap, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.dark = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.dark);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  /** Frees everything. Browsers only allow a few of these at a time. */
  dispose(): void {
    const { gl } = this;
    for (const { program } of [this.picture, this.shadow, this.sky]) gl.deleteProgram(program);
    for (const texture of [this.shadowMap, this.dark]) gl.deleteTexture(texture);
    gl.deleteFramebuffer(this.shadowTarget);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  batch(mesh: Mesh): Batch {
    const { gl } = this;
    const { vertices } = mesh;
    const array = gl.createVertexArray();
    const buffer = gl.createBuffer();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    let offset = 0;
    [3, 3, 4, 2, 2].forEach((size, index) => {
      gl.enableVertexAttribArray(index);
      gl.vertexAttribPointer(index, size, gl.FLOAT, false, FLOATS_PER_VERTEX * 4, offset * 4);
      offset += size;
    });
    gl.bindVertexArray(null);
    return { array, buffer, count: vertices.length / FLOATS_PER_VERTEX };
  }

  free({ array, buffer }: Batch): void {
    this.gl.deleteVertexArray(array);
    this.gl.deleteBuffer(buffer);
  }

  texture(source: HTMLCanvasElement, before?: WebGLTexture): WebGLTexture {
    const { gl } = this;
    const texture = before ?? gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    // Or the edge of what is painted would be mixed with black.
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  freeTexture(texture: WebGLTexture): void {
    this.gl.deleteTexture(texture);
  }

  /** `garden` is the light outdoors, if the houses are drawn with it. */
  draw(
    layers: readonly Layer[],
    garden: Layer | undefined,
    shot: Shot,
    terrain?: Terrain | undefined,
  ): void {
    const shadowView = this.drawShadows(layers, shot, terrain);
    this.begin(shot, shadowView, garden, terrain);
    this.gl.uniform1f(this.picture.at("indoors"), layers.some(({ shade }) => shade) ? 1 : 0);
    for (const part of ["solid", "clear"] as const) {
      this.drawPart(part, layers, garden);
      if (terrain && part === "solid") this.drawTerrain(terrain, shot);
    }
    this.gl.depthMask(true);
  }

  /** From where the sun is. Returns how to find a place in what it sees. */
  private drawShadows(layers: readonly Layer[], shot: Shot, terrain: Terrain | undefined): Matrix {
    const { gl } = this;
    const eye: Vec3 = [
      shot.center[0] + shot.sun[0] * shot.radius,
      shot.center[1] + shot.sun[1] * shot.radius,
      shot.center[2] + shot.sun[2] * shot.radius,
    ];
    const shadowView = multiply(
      orthographic(shot.radius, 2 * shot.radius),
      lookAt(eye, shot.center),
    );

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowTarget);
    gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    // Walls that are out of the way for whoever looks still keep the sun out.
    this.use(this.shadow, shadowView, { ...shot, heights: [0, 0, 0] });
    for (const layer of layers) {
      gl.uniform1f(this.shadow.at("elevation"), layer.elevation);
      this.drawBatches(layer.shade ? [...layer.solid, layer.shade] : layer.solid);
    }
    if (terrain) {
      gl.uniform1f(this.shadow.at("elevation"), 0);
      this.drawBatches(terrain.neighbours ? [terrain.batch, terrain.neighbours] : [terrain.batch]);
    }
    return shadowView;
  }

  /** Everything that is the same for all that is in the picture. */
  private begin(
    shot: Shot,
    shadowView: Matrix,
    garden: Layer | undefined,
    terrain: Terrain | undefined,
  ): void {
    const { gl, picture } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (shot.sky) this.drawSky(shot.sky);
    this.use(picture, shot.view, shot);
    gl.uniform1f(picture.at("high"), shot.high);
    gl.uniform3f(picture.at("from"), ...shot.from);
    gl.uniform3f(picture.at("middle"), ...shot.center);
    gl.uniform4f(picture.at("haze"), ...(shot.sky?.haze ?? [0, 0, 0]), shot.sky ? 1 : 0);
    gl.uniform1f(picture.at("isGround"), 0);
    gl.uniform4f(picture.at("opening"), 0, 0, 0, 0);
    gl.uniform1i(picture.at("paint"), 3);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, terrain?.paint ?? this.dark);
    this.setArea("paintArea", terrain?.area);
    gl.uniformMatrix4fv(picture.at("shadowView"), false, shadowView);
    gl.uniform3f(picture.at("sun"), ...shot.sun);
    gl.uniform1f(picture.at("day"), shot.day);
    gl.uniform1i(picture.at("shadows"), 0);
    gl.uniform1i(picture.at("lights"), 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowMap);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, garden?.lights ?? this.dark);
    gl.uniform1i(picture.at("garden"), 2);
    this.setArea("gardenArea", garden?.area);
    gl.activeTexture(gl.TEXTURE1);
  }

  private drawPart(
    part: "solid" | "clear",
    layers: readonly Layer[],
    garden: Layer | undefined,
  ): void {
    const { gl, picture } = this;
    const isClear = part === "clear";
    gl.depthMask(!isClear);
    if (isClear) gl.enable(gl.BLEND);
    else gl.disable(gl.BLEND);
    for (const layer of layers) {
      // Outdoors has it already, and must not be lit twice.
      gl.bindTexture(gl.TEXTURE_2D, layer === garden ? this.dark : layer.lights);
      gl.uniform1f(picture.at("elevation"), layer.elevation);
      this.setArea("mapArea", layer.area);
      this.drawBatches(layer[part]);
    }
  }

  private drawTerrain({ batch, neighbours, fade }: Terrain, { opening }: Shot): void {
    const { gl, picture } = this;
    gl.bindTexture(gl.TEXTURE_2D, this.dark);
    gl.uniform1f(picture.at("elevation"), 0);
    if (neighbours) {
      gl.uniform4f(picture.at("opening"), ...opening);
      this.drawBatches([neighbours]);
      gl.uniform4f(picture.at("opening"), 0, 0, 0, 0);
    }
    gl.uniform1f(picture.at("isGround"), 1);
    gl.uniform2f(picture.at("fade"), ...fade);
    this.drawBatches([batch]);
    gl.uniform1f(picture.at("isGround"), 0);
  }

  private drawSky({ look, seen, above, haze }: Sky): void {
    const { gl, sky } = this;
    gl.useProgram(sky.program);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    gl.uniformMatrix3fv(sky.at("look"), false, look);
    gl.uniform3f(sky.at("seen"), ...seen);
    gl.uniform3f(sky.at("above"), ...above);
    gl.uniform3f(sky.at("haze"), ...haze);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);
  }

  private setArea(name: string, area: MapArea = { x: 0, y: 0, width: 1, height: 1 }): void {
    const { x, y, width, height } = area;
    this.gl.uniform4f(this.picture.at(name), x, y, width, height);
  }

  private use(program: Program, view: Matrix, { eye, heights }: Shot): void {
    const { gl } = this;
    gl.useProgram(program.program);
    gl.uniformMatrix4fv(program.at("view"), false, view);
    gl.uniform2f(program.at("eye"), ...eye);
    gl.uniform3f(program.at("heights"), ...heights);
  }

  private drawBatches(batches: readonly Batch[]): void {
    const { gl } = this;
    for (const { array, count } of batches) {
      if (count === 0) continue;
      gl.bindVertexArray(array);
      gl.drawArrays(gl.TRIANGLES, 0, count);
    }
  }
}
