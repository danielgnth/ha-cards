export type Vec3 = readonly [x: number, y: number, z: number];
/** Column by column, as WebGL wants it. */
export type Matrix = Float32Array;

export const subtract = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, by: number): Vec3 => [a[0] * by, a[1] * by, a[2] * by];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const normalize = (a: Vec3): Vec3 => scale(a, 1 / (Math.hypot(...a) || 1));

export function multiply(a: Matrix, b: Matrix): Matrix {
  const result = new Float32Array(16);
  for (let column = 0; column < 4; column++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let i = 0; i < 4; i++) sum += (a[i * 4 + row] ?? 0) * (b[column * 4 + i] ?? 0);
      result[column * 4 + row] = sum;
    }
  }
  return result;
}

export function lookAt(eye: Vec3, target: Vec3): Matrix {
  const back = normalize(subtract(eye, target));
  const right = normalize(cross([0, 1, 0], back));
  const up = cross(back, right);
  return new Float32Array([
    ...[right[0], up[0], back[0], 0],
    ...[right[1], up[1], back[1], 0],
    ...[right[2], up[2], back[2], 0],
    ...[-dot(right, eye), -dot(up, eye), -dot(back, eye), 1],
  ]);
}

export function perspective(angle: number, ratio: number, near: number, far: number): Matrix {
  const focus = 1 / Math.tan(angle / 2);
  const depth = near - far;
  return new Float32Array([
    ...[focus / ratio, 0, 0, 0],
    ...[0, focus, 0, 0],
    ...[0, 0, (near + far) / depth, -1],
    ...[0, 0, (2 * near * far) / depth, 0],
  ]);
}

/** Without perspective, for the shadows of the sun. */
export const orthographic = (radius: number, depth: number): Matrix =>
  new Float32Array([
    ...[1 / radius, 0, 0, 0],
    ...[0, 1 / radius, 0, 0],
    ...[0, 0, -2 / depth, 0],
    ...[0, 0, -1, 1],
  ]);

/** Where a point is on the screen, from -1 to 1, or nothing if it is behind the camera. */
export function project(matrix: Matrix, [x, y, z]: Vec3): readonly [number, number] | null {
  const at = (row: number): number =>
    (matrix[row] ?? 0) * x +
    (matrix[4 + row] ?? 0) * y +
    (matrix[8 + row] ?? 0) * z +
    (matrix[12 + row] ?? 0);
  const w = at(3);
  return w > 0 ? [at(0) / w, at(1) / w] : null;
}
