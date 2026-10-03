import { describe, expect, it } from 'vitest';
import { distanceToPolyline, distanceToSegment, initials, parseColor } from './geometry';

describe('geometry', () => {
  it('measures the distance to a segment, including past its ends', () => {
    expect(distanceToSegment(5, 3, 0, 0, 10, 0)).toBe(3);
    expect(distanceToSegment(13, 4, 0, 0, 10, 0)).toBe(5);
  });

  it('measures the distance to a polyline and to a single dot', () => {
    expect(distanceToPolyline(5, 5, [0, 0, 10, 0, 10, 10])).toBe(5);
    expect(distanceToPolyline(3, 4, [0, 0])).toBe(5);
    expect(distanceToPolyline(0, 0, [])).toBe(Infinity);
  });

  it('parses colours with and without alpha', () => {
    expect(parseColor('#ff0000')).toEqual({ color: 0xff0000, alpha: 1 });
    expect(parseColor('#00ff0080').alpha).toBeCloseTo(0.5, 1);
    expect(parseColor('nonsense')).toEqual({ color: 0xffffff, alpha: 1 });
  });

  it('builds initials', () => {
    expect(initials('Goblin')).toBe('GO');
    expect(initials('Sir Lancelot')).toBe('SL');
    expect(initials('  ')).toBe('?');
  });
});
