/**
 * The bit of 3D math growing a tree needs: points, rotations as quaternions, and Euler angles in the XYZ order, with
 * the same conventions as three.js (which ez-tree was written against), so the ported growth behaves as the original.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** A rotation: a unit quaternion. */
export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

/** A rotation as angles about x, then y, then z (three.js's "XYZ" order), in radians. */
export interface Euler {
  x: number;
  y: number;
  z: number;
}

export const vec3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });

export const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });

export const scale = (a: Vec3, k: number): Vec3 => ({ x: a.x * k, y: a.y * k, z: a.z * k });

export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;

export const cross = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});

export const length = (a: Vec3): number => Math.hypot(a.x, a.y, a.z);

export function normalize(a: Vec3): Vec3 {
  const n = length(a) || 1;
  return { x: a.x / n, y: a.y / n, z: a.z / n };
}

/** The point a fraction {@code t} of the way from a to b. */
export const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  z: a.z + (b.z - a.z) * t,
});

export const IDENTITY: Quat = { x: 0, y: 0, z: 0, w: 1 };

/** The rotation by {@code angle} radians about the unit vector {@code axis}. */
export function axisAngle(axis: Vec3, angle: number): Quat {
  const s = Math.sin(angle / 2);
  return { x: axis.x * s, y: axis.y * s, z: axis.z * s, w: Math.cos(angle / 2) };
}

/** The rotation a then b, applied to a vector as b first (three.js's {@code a.multiply(b)}). */
export function multiply(a: Quat, b: Quat): Quat {
  return {
    x: a.x * b.w + a.w * b.x + a.y * b.z - a.z * b.y,
    y: a.y * b.w + a.w * b.y + a.z * b.x - a.x * b.z,
    z: a.z * b.w + a.w * b.z + a.x * b.y - a.y * b.x,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

/** The vector turned by the rotation. */
export function rotate(v: Vec3, q: Quat): Vec3 {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x + q.w * tx + q.y * tz - q.z * ty,
    y: v.y + q.w * ty + q.z * tx - q.x * tz,
    z: v.z + q.w * tz + q.x * ty - q.y * tx,
  };
}

/** The rotation a fraction {@code t} of the way from a to b, along the shortest arc. */
export function slerp(a: Quat, b: Quat, t: number): Quat {
  let cos = a.w * b.w + a.x * b.x + a.y * b.y + a.z * b.z;
  let to = b;
  if (cos < 0) {
    to = { x: -b.x, y: -b.y, z: -b.z, w: -b.w };
    cos = -cos;
  }
  if (cos >= 1) {
    return a;
  }
  const sinSq = 1 - cos * cos;
  if (sinSq <= Number.EPSILON) {
    const s = 1 - t;
    const q = {
      x: s * a.x + t * to.x,
      y: s * a.y + t * to.y,
      z: s * a.z + t * to.z,
      w: s * a.w + t * to.w,
    };
    const n = Math.hypot(q.x, q.y, q.z, q.w) || 1;
    return { x: q.x / n, y: q.y / n, z: q.z / n, w: q.w / n };
  }
  const sin = Math.sqrt(sinSq);
  const half = Math.atan2(sin, cos);
  const ka = Math.sin((1 - t) * half) / sin;
  const kb = Math.sin(t * half) / sin;
  return {
    x: a.x * ka + to.x * kb,
    y: a.y * ka + to.y * kb,
    z: a.z * ka + to.z * kb,
    w: a.w * ka + to.w * kb,
  };
}

/** The rotation the Euler angles describe. */
export function fromEuler(e: Euler): Quat {
  const c1 = Math.cos(e.x / 2);
  const c2 = Math.cos(e.y / 2);
  const c3 = Math.cos(e.z / 2);
  const s1 = Math.sin(e.x / 2);
  const s2 = Math.sin(e.y / 2);
  const s3 = Math.sin(e.z / 2);
  return {
    x: s1 * c2 * c3 + c1 * s2 * s3,
    y: c1 * s2 * c3 - s1 * c2 * s3,
    z: c1 * c2 * s3 + s1 * s2 * c3,
    w: c1 * c2 * c3 - s1 * s2 * s3,
  };
}

/** The Euler angles of a rotation, by way of its rotation matrix as three.js does. */
export function toEuler(q: Quat): Euler {
  const { x, y, z, w } = q;
  const m11 = 1 - 2 * (y * y + z * z);
  const m12 = 2 * (x * y - w * z);
  const m13 = 2 * (x * z + w * y);
  const m22 = 1 - 2 * (x * x + z * z);
  const m23 = 2 * (y * z - w * x);
  const m32 = 2 * (y * z + w * x);
  const m33 = 1 - 2 * (x * x + y * y);
  const ey = Math.asin(Math.max(-1, Math.min(1, m13)));
  return Math.abs(m13) < 0.9999999
    ? { x: Math.atan2(-m23, m33), y: ey, z: Math.atan2(-m12, m11) }
    : { x: Math.atan2(m32, m22), y: ey, z: 0 };
}
