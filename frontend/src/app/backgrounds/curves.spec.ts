import { describe, expect, it } from 'vitest';
import {
  flatten,
  materialized,
  nearestOnFlat,
  pointAt,
  smoothed,
  spanCount,
  split,
  toBeziers,
} from './curves';
import { Curve } from './design';

const curve = (closed: boolean, ...xy: number[]): Curve => ({
  closed,
  mode: 'smooth',
  points: Array.from({ length: xy.length / 2 }, (_, i) => ({ x: xy[2 * i], y: xy[2 * i + 1] })),
});

/** The flattened curve's vertices, as pairs. */
const vertices = (c: Curve, scale = 1) => {
  const flat = flatten(c, 0, scale);
  return Array.from(flat.xs, (x, i) => [x, flat.ys[i]]);
};

describe('curves', () => {
  it('has a span between each two points, and back to the first when it goes round', () => {
    expect(spanCount(curve(false, 0, 0, 1, 1, 2, 0))).toBe(2);
    expect(spanCount(curve(true, 0, 0, 1, 1, 2, 0))).toBe(3);
    expect(spanCount(curve(false, 0, 0))).toBe(0);
  });

  it('runs smoothly through its points, as uniform Catmull-Rom where they are evenly spaced', () => {
    const square = curve(true, 0, 0, 4, 0, 4, 4, 0, 4);
    const [first] = toBeziers(square);
    expect(first.p0).toEqual({ x: 0, y: 0 });
    expect(first.p3).toEqual({ x: 4, y: 0 });
    // P1 + (P2 − P0) / 6 and P2 − (P3 − P1) / 6.
    expect(first.p1.x).toBeCloseTo(2 / 3, 9);
    expect(first.p1.y).toBeCloseTo(-2 / 3, 9);
    expect(first.p2.x).toBeCloseTo(10 / 3, 9);
    expect(first.p2.y).toBeCloseTo(-2 / 3, 9);
  });

  it('turns without a corner at each point, however unevenly they are spaced', () => {
    const spans = toBeziers(curve(false, 0, 0, 1, 0, 10, 5, 12, 0));
    for (let i = 1; i < spans.length; i++) {
      const point = spans[i].p0;
      const into = { x: point.x - spans[i - 1].p2.x, y: point.y - spans[i - 1].p2.y };
      const out = { x: spans[i].p1.x - point.x, y: spans[i].p1.y - point.y };
      expect(into.x * out.y - into.y * out.x).toBeCloseTo(0, 9);
      expect(into.x * out.x + into.y * out.y).toBeGreaterThan(0);
    }
  });

  it('follows its handles in Bézier mode, none meaning straight there', () => {
    const c: Curve = {
      closed: false,
      mode: 'bezier',
      points: [
        { x: 0, y: 0, out: { x: 1, y: 2 } },
        { x: 5, y: 0, width: 3 },
      ],
    };
    const [span] = toBeziers(c, 1);
    expect(span).toEqual({
      p0: { x: 0, y: 0 },
      p1: { x: 1, y: 2 },
      p2: { x: 5, y: 0 },
      p3: { x: 5, y: 0 },
      w0: 1,
      w3: 3,
    });
  });

  it('keeps its shape when it gets handles of its own, open or round, and drops them going smooth again', () => {
    for (const c of [curve(false, 0, 0, 2, 3, 7, 1, 9, 6), curve(true, 0, 0, 5, 1, 4, 6, -1, 4)]) {
      const handled = materialized(c);
      expect(handled.mode).toBe('bezier');
      const before = vertices(c, 70);
      const after = vertices(handled, 70);
      expect(after).toHaveLength(before.length);
      after.forEach(([x, y], i) => {
        expect(x).toBeCloseTo(before[i][0], 9);
        expect(y).toBeCloseTo(before[i][1], 9);
      });
      expect(materialized(handled)).toBe(handled);
      const back = smoothed(handled);
      expect(back).toEqual(c);
      expect(smoothed(back)).toBe(back);
    }
    // An open curve's ends get their other handle the opposite way.
    const [first] = materialized(curve(false, 0, 0, 4, 2, 8, 0)).points;
    expect(first.in!.x).toBeCloseTo(-first.out!.x, 12);
    expect(first.in!.y).toBeCloseTo(-first.out!.y, 12);
  });

  it('is flattened into short segments, measured along, its width eased between its points', () => {
    const c: Curve = {
      closed: false,
      mode: 'smooth',
      points: [
        { x: 0, y: 0, width: 2 },
        { x: 3, y: 0, width: 4 },
      ],
    };
    const flat = flatten(c, 1, 70);
    const last = flat.xs.length - 1;
    expect([flat.xs[0], flat.ys[0]]).toEqual([0, 0]);
    expect(flat.xs[last]).toBeCloseTo(210, 9);
    expect(flat.us[last]).toBeCloseTo(210, 9);
    expect(flat.hws[0]).toBeCloseTo(70, 9);
    expect(flat.hws[last]).toBeCloseTo(140, 9);
    // Eased: half way between at the middle, slowly at either end (a straight span runs evenly in t).
    const middle = Math.floor(last / 2);
    const t = middle / last;
    expect(flat.hws[middle]).toBeCloseTo(70 + 70 * t * t * (3 - 2 * t), 9);
    expect(flat.hws[1] - flat.hws[0]).toBeLessThan(flat.hws[middle + 1] - flat.hws[middle]);
    for (let i = 0; i < last; i++) {
      expect(flat.xs[i + 1] - flat.xs[i]).toBeLessThanOrEqual(6 + 1e-9);
      expect(flat.us[i + 1]).toBeGreaterThan(flat.us[i]);
    }
    expect(flat.segSpans.every((s) => s === 0)).toBe(true);
    expect(flat.segT0[0]).toBe(0);
    expect(flat.segT1[last - 1]).toBe(1);
  });

  it('ends a round curve where it began, and flattens a curve of one point to nothing', () => {
    const flat = flatten(curve(true, 0, 0, 2, 0, 1, 2));
    const last = flat.xs.length - 1;
    expect([flat.xs[last], flat.ys[last]]).toEqual([0, 0]);
    expect(flat.closed).toBe(true);
    expect(new Set(flat.segSpans)).toEqual(new Set([0, 1, 2]));
    expect(flatten(curve(false, 1, 1)).xs).toHaveLength(0);
  });

  it('is cut in two halves that together are the same curve', () => {
    const [span] = toBeziers(curve(false, 0, 0, 4, 3, 9, -2), 2);
    const [left, right] = split(span, 0.3);
    for (const t of [0, 0.25, 0.5, 1]) {
      const onLeft = pointAt(left, t);
      const was = pointAt(span, 0.3 * t);
      expect(onLeft.x).toBeCloseTo(was.x, 12);
      expect(onLeft.y).toBeCloseTo(was.y, 12);
      const onRight = pointAt(right, t);
      const wasRight = pointAt(span, 0.3 + 0.7 * t);
      expect(onRight.x).toBeCloseTo(wasRight.x, 12);
      expect(onRight.y).toBeCloseTo(wasRight.y, 12);
    }
    expect(left.w3).toBe(right.w0);
  });

  it('finds the place on it nearest to a point, and the span and where on it that is', () => {
    const flat = flatten(curve(false, 0, 0, 10, 0, 20, 0));
    const nearest = nearestOnFlat(flat, 15, 2)!;
    expect(nearest.distance).toBeCloseTo(2, 6);
    expect(nearest.span).toBe(1);
    expect(nearest.spanT).toBeCloseTo(0.5, 6);
    expect(nearestOnFlat(flatten(curve(false, 0, 0)), 1, 1)).toBeNull();
  });
});
