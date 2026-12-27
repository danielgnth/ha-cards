import { BackSide, BoxGeometry, Mesh, ShaderMaterial, Vector3 } from "three";
import { type Sun, skyOf } from "./sun";

/** Always around whoever looks, and behind everything else. */
const VERTEX = /* glsl */ `
varying vec3 vRay;
void main() {
  vRay = position;
  gl_Position = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform vec3 above;
uniform vec3 haze;
uniform vec3 seen;
uniform vec3 towardsSun;
uniform float disc;
varying vec3 vRay;
void main() {
  vec3 ray = normalize(vRay);
  float up = max(ray.y, 0.0);
  vec3 color = mix(haze, above, 1.0 - exp(-up * 3.2));
  float towards = max(dot(ray, towardsSun), 0.0);
  float low = 1.0 - smoothstep(0.0, 0.35, abs(seen.y));
  float isUp = smoothstep(-0.12, 0.02, seen.y);
  // Red around a low sun, along the horizon.
  color += vec3(0.75, 0.30, 0.05) * low * isUp * pow(towards, 5.0) * exp(-up * 5.0) * 0.7;
  color += vec3(1.0, 0.86, 0.62) * isUp * pow(towards, 60.0) * 0.12;
  // The sun itself, unless it is drawn on its way over the plot.
  float glow = pow(towards, 900.0) * 0.35 + smoothstep(0.99975, 0.99993, towards);
  color += vec3(1.0, 0.9, 0.7) * isUp * glow * disc;
  gl_FragColor = vec4(color, 1.0);
}`;

export class Sky extends Mesh<BoxGeometry, ShaderMaterial> {
  constructor() {
    const material = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        above: { value: new Vector3() },
        haze: { value: new Vector3() },
        seen: { value: new Vector3() },
        towardsSun: { value: new Vector3(0, 1, 0) },
        disc: { value: 1 },
      },
      side: BackSide,
      depthTest: false,
      depthWrite: false,
    });
    super(new BoxGeometry(100, 100, 100), material);
    this.frustumCulled = false;
    this.renderOrder = -1;
  }

  follow(sun: Sun): void {
    const { above, haze } = skyOf(sun);
    const { uniforms } = this.material;
    for (const [name, value] of Object.entries({ above, haze, seen: sun.seen })) {
      uniforms[name]?.value.set(...value);
    }
  }

  /** Where the sun is drawn, as seen from the camera, if that is not where it really is. */
  glowTowards(direction: Vector3 | undefined): void {
    const { towardsSun, disc, seen } = this.material.uniforms;
    towardsSun?.value.copy(direction ?? seen?.value);
    if (disc) disc.value = direction ? 0 : 1;
  }

  override dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
