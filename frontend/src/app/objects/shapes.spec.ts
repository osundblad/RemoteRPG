import { describe, expect, it } from 'vitest';
import { random } from './noise';
import { recordingContext } from '../../testing/recording-context';
import { along, chaikin, cloud, inside, offset, perimeter, shore, traceLobed } from './shapes';

const square = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 10 },
  { x: 0, y: 10 },
];

describe('shapes', () => {
  it('cuts corners with Chaikin: twice the points each round, inside the original', () => {
    const smooth = chaikin(square, 2);

    expect(smooth).toHaveLength(16);
    expect(smooth.every((p) => p.x >= 0 && p.x <= 10 && p.y >= 0 && p.y <= 10)).toBe(true);
    expect(smooth.some((p) => p.x === 0 && p.y === 0)).toBe(false);
  });

  it('offsets outward for a positive distance and inward for a negative one', () => {
    const circle = Array.from({ length: 36 }, (_, i) => ({
      x: 50 + Math.cos((i / 36) * Math.PI * 2) * 20,
      y: 50 + Math.sin((i / 36) * Math.PI * 2) * 20,
    }));

    expect(perimeter(offset(circle, 5))).toBeGreaterThan(perimeter(circle));
    expect(perimeter(offset(circle, -5))).toBeLessThan(perimeter(circle));
    expect(Math.hypot(offset(circle, 5)[0].x - 50, offset(circle, 5)[0].y - 50)).toBeCloseTo(25, 0);
  });

  it('knows what is inside a polygon', () => {
    expect(inside(square, 5, 5)).toBe(true);
    expect(inside(square, 15, 5)).toBe(false);
    expect(inside(square, -1, -1)).toBe(false);
  });

  it('spaces points evenly along the outline', () => {
    const points = along(square, 5);

    expect(points).toHaveLength(8);
    expect(points[0]).toEqual({ x: 0, y: 0 });
    expect(points[1]).toEqual({ x: 5, y: 0 });
  });

  it('makes a shore that stays in its ellipse, is the same for the same seed, and is irregular', () => {
    const outline = shore(100, 80, 80, 60, 7, random(7));
    const again = shore(100, 80, 80, 60, 7, random(7));
    const other = shore(100, 80, 80, 60, 8, random(8));

    expect(again).toEqual(outline);
    expect(other).not.toEqual(outline);
    // Within the ellipse plus the largest bulge allowed (12% of the shorter radius).
    expect(outline.every((p) => ((p.x - 100) / 87.2) ** 2 + ((p.y - 80) / 67.2) ** 2 <= 1.01)).toBe(
      true,
    );
    const distances = outline.map((p) => Math.hypot((p.x - 100) / 80, (p.y - 80) / 60));
    expect(Math.max(...distances) - Math.min(...distances)).toBeGreaterThan(0.05);
  });

  it('traces a lobed cloud with one curve per lobe, all near its radius', () => {
    const shape = cloud(50, 50, 20, 8, 1, random(3));
    const { ctx, calls } = recordingContext(100, 100);

    traceLobed(ctx, shape);

    expect(shape.curves).toHaveLength(8);
    expect(calls.filter((c) => c.name === 'quadraticCurveTo')).toHaveLength(8);
    for (const { control, end } of shape.curves) {
      expect(Math.hypot(end.x - 50, end.y - 50)).toBeCloseTo(16.4, 5);
      expect(Math.hypot(control.x - 50, control.y - 50)).toBeLessThanOrEqual(20 * 1.08);
    }
  });
});
