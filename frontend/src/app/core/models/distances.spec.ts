import { describe, expect, it } from 'vitest';
import { CONE_ANGLES, coneDegrees } from './distances';

describe('coneDegrees', () => {
  it.each([
    ['DEGREES_15', 15],
    ['DEGREES_30', 30],
    ['DEGREES_45', 45],
    ['DEGREES_53', 53],
    ['DEGREES_60', 60],
    ['DEGREES_90', 90],
  ] as const)('gives %s as %i°', (cones, degrees) => {
    expect(coneDegrees(cones)).toBe(degrees);
  });

  it('lists the cones narrowest first', () => {
    const angles = Object.values(CONE_ANGLES);
    expect(angles).toEqual([...angles].sort((a, b) => a - b));
  });
});
