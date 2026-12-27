import {
  cross,
  lookAt,
  type Matrix,
  multiply,
  normalize,
  perspective,
  project,
  scale,
  subtract,
  type Vec3,
} from "./vector";

const VIEW_ANGLE = (28 * Math.PI) / 180;
const LOWEST = 0.16;
/** With a horizon there is something to see down there. */
const LOWEST_WITH_SKY = 0.04;
const HIGHEST = Math.PI / 2 - 0.02;

export interface Bounds {
  readonly center: Vec3;
  /** Half of what there is in each direction. */
  readonly half: Vec3;
  readonly radius: number;
}

export interface Pose {
  /** Around the house, 0 is in front of it, in radians. */
  readonly yaw: number;
  /** From the horizon up to the top. */
  readonly pitch: number;
  /** 1 fits everything from all sides. */
  readonly zoom: number;
  readonly target: Vec3;
}

/** The first look at the house, as close as it fits. */
export function poseOf(bounds: Bounds, pitch: number, ratio: number): Pose {
  const { center, half } = bounds;
  const pose = { yaw: 0.6, pitch, zoom: 1, target: center };
  const { matrix } = viewOf(pose, bounds, ratio);
  let farthest = 0;
  for (const x of [-half[0], half[0]]) {
    for (const y of [-half[1], half[1]]) {
      for (const z of [-half[2], half[2]]) {
        const place = project(matrix, [center[0] + x, center[1] + y, center[2] + z]);
        farthest = Math.max(farthest, ...(place ?? []).map(Math.abs));
      }
    }
  }
  return { ...pose, zoom: limited(0.9 / (farthest || 1), 0.6, 3) };
}

const limited = (value: number, least: number, most: number): number =>
  Math.max(least, Math.min(most, value));

export const turned = (pose: Pose, yaw: number, pitch: number, hasHorizon = false): Pose => ({
  ...pose,
  yaw: pose.yaw + yaw,
  pitch: limited(pose.pitch + pitch, hasHorizon ? LOWEST_WITH_SKY : LOWEST, HIGHEST),
});

/** Looks down a little more, as long as the eye is in the ground. */
export function aboveGround(
  pose: Pose,
  bounds: Bounds,
  ratio: number,
  ground: (x: number, z: number) => number,
): Pose {
  let result = pose;
  for (let i = 0; i < 60; i++) {
    const [x, y, z] = eyeOf(result, bounds, ratio);
    if (y > ground(x, z) + 1 || result.pitch >= HIGHEST) return result;
    result = { ...result, pitch: Math.min(HIGHEST, result.pitch + 0.02) };
  }
  return result;
}

export const zoomed = (pose: Pose, by: number): Pose => ({
  ...pose,
  zoom: limited(pose.zoom * by, 0.35, 8),
});

/** Moves what is in the middle, by shares of the height of the picture. */
export function moved(pose: Pose, bounds: Bounds, right: number, down: number): Pose {
  const size = 2 * distanceOf(pose, bounds, 1) * Math.tan(VIEW_ANGLE / 2);
  const [x, y, z] = pose.target;
  const cos = Math.cos(pose.yaw);
  const sin = Math.sin(pose.yaw);
  const forward = down / Math.max(0.35, Math.sin(pose.pitch));
  const [centerX, , centerZ] = bounds.center;
  const nextX = x - (right * cos + forward * sin) * size;
  const nextZ = z - (forward * cos - right * sin) * size;
  return {
    ...pose,
    target: [
      limited(nextX, centerX - bounds.radius, centerX + bounds.radius),
      y,
      limited(nextZ, centerZ - bounds.radius, centerZ + bounds.radius),
    ],
  };
}

export const between = (a: Pose, b: Pose, share: number): Pose => {
  const mix = (from: number, to: number): number => from + (to - from) * share;
  return {
    yaw: mix(a.yaw, b.yaw),
    pitch: mix(a.pitch, b.pitch),
    zoom: mix(a.zoom, b.zoom),
    target: [
      mix(a.target[0], b.target[0]),
      mix(a.target[1], b.target[1]),
      mix(a.target[2], b.target[2]),
    ],
  };
};

/** From the eye through a point of the picture, which goes from -1 to 1 in both directions. */
export function rayThrough(
  pose: Pose,
  bounds: Bounds,
  ratio: number,
  [x, y]: readonly [number, number],
): { readonly from: Vec3; readonly direction: Vec3 } {
  const from = eyeOf(pose, bounds, ratio);
  const forward = normalize(subtract(pose.target, from));
  const right = normalize(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  const reach = Math.tan(VIEW_ANGLE / 2);
  const [a, b] = [scale(right, x * reach * ratio), scale(up, y * reach)];
  const direction = normalize([
    forward[0] + a[0] + b[0],
    forward[1] + a[1] + b[1],
    forward[2] + a[2] + b[2],
  ]);
  return { from, direction };
}

function eyeOf(pose: Pose, bounds: Bounds, ratio: number): Vec3 {
  const distance = distanceOf(pose, bounds, ratio);
  const flat = Math.cos(pose.pitch) * distance;
  const [x, y, z] = pose.target;
  return [
    x + Math.sin(pose.yaw) * flat,
    y + Math.sin(pose.pitch) * distance,
    z + Math.cos(pose.yaw) * flat,
  ];
}

const distanceOf = ({ zoom }: Pose, { radius }: Bounds, ratio: number): number =>
  radius / Math.sin(VIEW_ANGLE / 2) / Math.min(1, ratio) / zoom;

export interface View {
  readonly matrix: Matrix;
  /** From where one looks, seen from above. */
  readonly eye: readonly [x: number, z: number];
  readonly from: Vec3;
  /** Straight ahead, and how far the middle is away. */
  readonly forward: Vec3;
  readonly distance: number;
  /** Turns a place in the picture into where one looks there, column by column. */
  readonly look: readonly number[];
}

export function viewOf(pose: Pose, bounds: Bounds, ratio: number, horizon = 0): View {
  const distance = distanceOf(pose, bounds, ratio);
  const eye = [Math.sin(pose.yaw), Math.cos(pose.yaw)] as const;
  const from = eyeOf(pose, bounds, ratio);
  const far = distance + 3 * bounds.radius + horizon;
  const near = Math.max(0.1, horizon ? distance * 0.05 : distance - 3 * bounds.radius);
  const forward = normalize(subtract(pose.target, from));
  const right = normalize(cross(forward, [0, 1, 0]));
  const reach = Math.tan(VIEW_ANGLE / 2);
  return {
    from,
    forward,
    distance,
    look: [...scale(right, reach * ratio), ...scale(cross(right, forward), reach), ...forward],
    matrix: multiply(perspective(VIEW_ANGLE, ratio, near, far), lookAt(from, pose.target)),
    eye,
  };
}
