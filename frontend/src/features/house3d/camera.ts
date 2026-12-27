import { type Box3, MathUtils, PerspectiveCamera, Sphere, Spherical, Vector3 } from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const VIEW_ANGLE = 28;
/** How close to the ground one may look, in radians. With a horizon there is something to see. */
const LOWEST = 0.16;
const LOWEST_WITH_SKY = 0.04;
const FLIGHT_TIME = 360;
const FROM_THE_LEFT = 0.6;

/** What has to fit into the picture. */
export interface Subject {
  readonly box: Box3;
  readonly sphere: Sphere;
}

export const subjectOf = (box: Box3): Subject => {
  const sphere = box.getBoundingSphere(new Sphere());
  sphere.radius = Math.max(2, sphere.radius);
  return { box, sphere };
};

/** Where one looks from, around what is in the middle. */
export interface Pose {
  readonly around: Spherical;
  readonly target: Vector3;
}

interface Flight {
  readonly from: Pose;
  readonly to: Pose;
  readonly begin: number;
}

/** So far away that everything fits, however it is turned. */
const distanceOf = ({ sphere }: Subject, ratio: number): number =>
  sphere.radius / Math.sin(MathUtils.degToRad(VIEW_ANGLE / 2)) / Math.min(1, ratio);

/**
 * The first look at something, as close as it fits. `pitch` goes from the horizon up. `others` are
 * points above it that have to fit as well.
 */
export function poseOf(
  subject: Subject,
  pitch: number,
  ratio: number,
  others: readonly Vector3[] = [],
): Pose {
  const target = subject.sphere.center.clone();
  const { min, max } = subject.box;
  const highest = Math.max(max.y, ...others.map(({ y }) => y));
  if (others.length > 0) target.y = MathUtils.lerp(min.y, highest, 0.42);
  const corners = [min.x, max.x].flatMap((x) =>
    [min.y, max.y].flatMap((y) => [min.z, max.z].map((z) => new Vector3(x, y, z))),
  );
  const distance = distanceOf(subject, ratio);
  const around = new Spherical(distance, Math.PI / 2 - pitch, FROM_THE_LEFT);
  const camera = new PerspectiveCamera(VIEW_ANGLE, ratio);
  // What is near grows faster than what is far away, so the first guess is a little off.
  for (let i = 0; i < 4; i++) {
    place(camera, { around, target });
    const farthest = Math.max(
      ...[...corners, ...others].flatMap((point) => {
        const { x, y } = point.clone().project(camera);
        return [Math.abs(x), Math.abs(y)];
      }),
    );
    const next = (around.radius * farthest) / 0.9;
    around.radius = MathUtils.clamp(next, distance / 3, distance / 0.5);
  }
  return { around, target };
}

function place(camera: PerspectiveCamera, { around, target }: Pose): void {
  camera.position.setFromSpherical(around).add(target);
  camera.lookAt(target);
  camera.updateMatrixWorld();
}

const between = (a: Pose, b: Pose, share: number): Pose => ({
  around: new Spherical(
    MathUtils.lerp(a.around.radius, b.around.radius, share),
    MathUtils.lerp(a.around.phi, b.around.phi, share),
    MathUtils.lerp(a.around.theta, b.around.theta, share),
  ),
  target: a.target.clone().lerp(b.target, share),
});

/** The camera and the fingers that move it. */
export class Viewpoint {
  readonly camera = new PerspectiveCamera(VIEW_ANGLE);
  private readonly controls: OrbitControls;
  private flight?: Flight | undefined;
  private subject?: Subject;

  /** `moved` is called whenever a new picture is needed. */
  constructor(canvas: HTMLCanvasElement, moved: () => void) {
    this.controls = new OrbitControls(this.camera, canvas);
    // Two fingers move the plot, and never lift it.
    this.controls.screenSpacePanning = false;
    this.controls.minPolarAngle = 0.02;
    this.controls.addEventListener("change", moved);
    this.controls.addEventListener("start", () => {
      this.flight = undefined;
    });
  }

  get isPlaced(): boolean {
    return this.subject !== undefined;
  }

  /** Towards whoever looks, from the middle of the picture. */
  get towards(): Vector3 {
    return this.camera.position.clone().sub(this.controls.target).normalize();
  }

  /** How far away the middle is. */
  get distance(): number {
    return this.controls.getDistance();
  }

  /** Says what there is to see, and how far one may look around it. */
  frame(subject: Subject, ratio: number, hasHorizon: boolean): void {
    const { controls, camera } = this;
    const { center, radius } = subject.sphere;
    const distance = distanceOf(subject, ratio);
    controls.cursor.copy(center);
    controls.maxTargetRadius = radius;
    controls.minDistance = distance / 8;
    controls.maxDistance = distance / 0.35;
    controls.maxPolarAngle = Math.PI / 2 - (hasHorizon ? LOWEST_WITH_SKY : LOWEST);
    camera.near = hasHorizon ? Math.max(0.1, distance / 200) : Math.max(0.1, distance / 60);
    camera.far = hasHorizon ? 6000 : distance * 5;
    camera.updateProjectionMatrix();
    this.subject = subject;
  }

  /** Flies there, unless there is nowhere to come from yet, or somebody prefers it calm. */
  flyTo(pose: Pose, isAtOnce: boolean): void {
    if (isAtOnce) {
      this.stand(pose);
      return;
    }
    const { target } = this.controls;
    const offset = this.camera.position.clone().sub(target);
    const from = { around: new Spherical().setFromVector3(offset), target: target.clone() };
    this.flight = { from, to: pose, begin: performance.now() };
  }

  /** Takes the next step on the way. Returns whether there are more. */
  proceed(): boolean {
    if (!this.flight) return false;
    const { from, to, begin } = this.flight;
    const share = Math.min(1, (performance.now() - begin) / FLIGHT_TIME);
    if (share === 1) this.flight = undefined;
    this.stand(between(from, to, 1 - (1 - share) ** 3));
    return share < 1;
  }

  private stand(pose: Pose): void {
    this.controls.target.copy(pose.target);
    place(this.camera, pose);
    this.controls.update();
  }

  /** A narrower picture needs a greater distance to show the same. */
  resize(ratio: number): void {
    const { camera, controls } = this;
    if (camera.aspect === ratio) return;
    const by = Math.min(1, camera.aspect) / Math.min(1, ratio);
    camera.aspect = ratio;
    camera.updateProjectionMatrix();
    if (!this.isPlaced) return;
    controls.minDistance *= by;
    controls.maxDistance *= by;
    camera.position.sub(controls.target).multiplyScalar(by).add(controls.target);
    controls.update();
  }

  /** Nobody can look out of the ground. */
  stayAbove(ground: (x: number, z: number) => number): void {
    const { position } = this.camera;
    const lowest = ground(position.x, position.z) + 1;
    if (position.y >= lowest) return;
    position.y = lowest;
    this.camera.lookAt(this.controls.target);
    this.camera.updateMatrixWorld();
  }

  dispose(): void {
    this.controls.dispose();
  }
}
