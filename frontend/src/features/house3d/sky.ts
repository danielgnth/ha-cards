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
varying vec3 vRay;
void main() {
  vec3 ray = normalize(vRay);
  float up = max(ray.y, 0.0);
  vec3 color = mix(haze, above, 1.0 - exp(-up * 3.2));
  float towards = max(dot(ray, seen), 0.0);
  float low = 1.0 - smoothstep(0.0, 0.35, abs(seen.y));
  float isUp = smoothstep(-0.12, 0.02, seen.y);
  // Red around a low sun, along the horizon.
  color += vec3(0.75, 0.30, 0.05) * low * isUp * pow(towards, 5.0) * exp(-up * 5.0) * 0.7;
  float disc = pow(towards, 420.0) * 0.45 + smoothstep(0.99985, 0.99992, towards);
  gl_FragColor = vec4(color + vec3(1.0, 0.86, 0.62) * isUp * disc, 1.0);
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

  override dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
