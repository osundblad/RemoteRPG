import { describe, expect, it } from 'vitest';
import { angleFrom, normalizeDegrees, turnedAngle } from './turn-angle';

describe('turn angle', () => {
  it('normalizes degrees to 0 (inclusive) to 360 (exclusive)', () => {
    expect(normalizeDegrees(370)).toBe(10);
    expect(normalizeDegrees(-90)).toBe(270);
    expect(normalizeDegrees(360)).toBe(0);
    expect(Object.is(normalizeDegrees(-0), 0)).toBe(true);
  });

  it('measures a direction clockwise from straight up', () => {
    const centre = { x: 100, y: 100 };
    expect(angleFrom(centre, { x: 100, y: 0 })).toBeCloseTo(0);
    expect(angleFrom(centre, { x: 200, y: 100 })).toBeCloseTo(90);
    expect(angleFrom(centre, { x: 100, y: 200 })).toBeCloseTo(180);
    expect(angleFrom(centre, { x: 0, y: 100 })).toBeCloseTo(270);
  });

  it('turns by as much as the pointer went round since the grab', () => {
    expect(turnedAngle(30, 90, 135, false)).toBe(75);
    expect(turnedAngle(350, 0, 20, false)).toBe(10);
    expect(turnedAngle(0, 0, 12.3456, false)).toBe(12.35);
  });

  it('turns in steps of 15 degrees with snapping', () => {
    expect(turnedAngle(0, 0, 22, true)).toBe(15);
    expect(turnedAngle(0, 0, 23, true)).toBe(30);
    expect(turnedAngle(0, 0, -8, true)).toBe(345);
  });
});
