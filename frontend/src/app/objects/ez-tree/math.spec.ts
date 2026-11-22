import { describe, expect, it } from 'vitest';
import {
  axisAngle,
  cross,
  fromEuler,
  IDENTITY,
  lerp,
  multiply,
  normalize,
  Quat,
  rotate,
  slerp,
  toEuler,
  Vec3,
  vec3,
} from './math';

const close = (a: Vec3, b: Vec3) => {
  expect(a.x).toBeCloseTo(b.x, 9);
  expect(a.y).toBeCloseTo(b.y, 9);
  expect(a.z).toBeCloseTo(b.z, 9);
};

/** Whether two quaternions are the same rotation (q and -q are). */
const sameRotation = (a: Quat, b: Quat) => {
  const d = Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w);
  expect(d).toBeCloseTo(1, 9);
};

describe('3D math', () => {
  it('turns vectors about an axis by the right hand', () => {
    const quarter = axisAngle(vec3(0, 1, 0), Math.PI / 2);
    close(rotate(vec3(1, 0, 0), quarter), vec3(0, 0, -1));
    close(rotate(vec3(0, 1, 0), axisAngle(vec3(1, 0, 0), Math.PI / 2)), vec3(0, 0, 1));
    close(rotate(vec3(3, -2, 5), IDENTITY), vec3(3, -2, 5));
  });

  it('multiplies rotations as three.js does: a.multiply(b) turns by b first', () => {
    const a = axisAngle(vec3(0, 0, 1), 0.7);
    const b = axisAngle(normalize(vec3(1, 2, 3)), -1.1);
    const v = vec3(0.3, -1, 2);
    close(rotate(v, multiply(a, b)), rotate(rotate(v, b), a));
  });

  it('reads Euler angles in the XYZ order back from a rotation', () => {
    for (const e of [
      { x: 0.3, y: -0.4, z: 1.2 },
      { x: -2, y: 1.1, z: 0.05 },
      { x: 0, y: 0, z: 0 },
    ]) {
      const q = fromEuler(e);
      const back = toEuler(q);
      sameRotation(fromEuler(back), q);
      // XYZ: about x first, then y, then z, each about the fixed axes from the right.
      const v = vec3(1, 2, 3);
      const stepwise = rotate(
        rotate(rotate(v, axisAngle(vec3(0, 0, 1), e.z)), axisAngle(vec3(0, 1, 0), e.y)),
        axisAngle(vec3(1, 0, 0), e.x),
      );
      close(rotate(v, q), stepwise);
    }
  });

  it('reads the angles of a rotation turned a quarter about y, where XYZ angles are ambiguous', () => {
    const q = fromEuler({ x: 0.4, y: Math.PI / 2, z: 0 });
    sameRotation(fromEuler(toEuler(q)), q);
  });

  it('interpolates rotations along the shortest arc, from the first at 0 to the second at 1', () => {
    const a = axisAngle(vec3(0, 1, 0), 0.2);
    const b = axisAngle(vec3(0, 1, 0), 1.4);
    sameRotation(slerp(a, b, 0), a);
    sameRotation(slerp(a, b, 1), b);
    sameRotation(slerp(a, b, 0.5), axisAngle(vec3(0, 1, 0), 0.8));
    // The same rotation written negated still interpolates the short way.
    const negated = { x: -b.x, y: -b.y, z: -b.z, w: -b.w };
    sameRotation(slerp(a, negated, 0.5), axisAngle(vec3(0, 1, 0), 0.8));
    sameRotation(slerp(a, a, 0.3), a);
  });

  it('has the vector helpers growth needs', () => {
    close(cross(vec3(1, 0, 0), vec3(0, 1, 0)), vec3(0, 0, 1));
    close(lerp(vec3(0, 0, 0), vec3(2, 4, -6), 0.25), vec3(0.5, 1, -1.5));
    close(normalize(vec3(0, 3, 4)), vec3(0, 0.6, 0.8));
    close(normalize(vec3(0, 0, 0)), vec3(0, 0, 0));
  });
});
