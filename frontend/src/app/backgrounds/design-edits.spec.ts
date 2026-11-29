import { describe, expect, it } from 'vitest';
import { toBeziers } from './curves';
import { BackgroundDesign, designOf, Feature, MAX_FEATURES, newFeature } from './design';
import {
  addFeature,
  addPoint,
  changeFeature,
  deletePoint,
  insertPoint,
  moveFeature,
  moveHandle,
  movePoint,
  removeFeature,
  reorder,
  sameWidthAllAlong,
  setMode,
  setPointWidth,
  widthOf,
} from './design-edits';
import { split } from './curves';

const base = {
  material: 'grass',
  patch: null,
  patchAmount: 0.3,
  widthSquares: 30,
  heightSquares: 20,
  seed: 1,
};
const road = (id = 'r', ...xy: number[]): Feature =>
  newFeature(
    'road',
    Array.from({ length: (xy.length || 6) / 2 }, (_, i) =>
      xy.length ? { x: xy[2 * i], y: xy[2 * i + 1] } : { x: i * 4, y: i % 2 },
    ),
    id,
    7,
  )!;
const lake = (id = 'l'): Feature =>
  newFeature(
    'lake',
    [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 2, y: 3 },
    ],
    id,
    8,
  )!;
const with3 = (): BackgroundDesign => ({
  ...designOf(base),
  features: [road('a'), road('b'), lake('c')],
});

describe('the changes made to a design', () => {
  it('adds features on top, as many as it may', () => {
    const one = addFeature(designOf(base), road('a'));
    expect(one.features.map((f) => f.id)).toEqual(['a']);
    let full = designOf(base);
    for (let i = 0; i < MAX_FEATURES; i++) {
      full = addFeature(full, road(`r${i}`));
    }
    expect(addFeature(full, road('more'))).toBe(full);
  });

  it('changes, removes and moves a feature up or down the list, the design itself never', () => {
    const design = with3();
    const renamed = changeFeature(design, 'b', (f) => ({ ...f, name: 'Mill road' }));
    expect(renamed.features[1].name).toBe('Mill road');
    expect(design.features[1].name).toBe('');
    expect(changeFeature(design, 'zz', (f) => f)).toBe(design);
    expect(removeFeature(design, 'b').features.map((f) => f.id)).toEqual(['a', 'c']);
    expect(reorder(design, 'a', 1).features.map((f) => f.id)).toEqual(['b', 'a', 'c']);
    expect(reorder(design, 'c', -2).features.map((f) => f.id)).toEqual(['c', 'a', 'b']);
    expect(reorder(design, 'c', 1)).toBe(design);
    expect(reorder(design, 'zz', 1)).toBe(design);
  });

  it('adds points at the end, moves one, and moves the whole feature', () => {
    const r = road('a', 0, 0, 2, 0);
    expect(addPoint(r, 5, 1).curve.points.at(-1)).toEqual({ x: 5, y: 1 });
    const moved = movePoint(materialHandles(r), 1, 3, 3);
    expect(moved.curve.points[1]).toMatchObject({ x: 3, y: 3, in: expect.anything() });
    expect(moveFeature(r, 1, -1).curve.points).toEqual([
      { x: 1, y: -1 },
      { x: 3, y: -1 },
    ]);
  });

  it('turns the other handle the opposite way, keeping its length, unless the point is made a corner', () => {
    const r = materialHandles(road('a', 0, 0, 4, 2, 8, 0));
    const other = r.curve.points[1].out!;
    const length = Math.hypot(other.x, other.y);
    const mirrored = moveHandle(r, 1, 'in', { x: 0, y: -3 }, true).curve.points[1];
    expect(mirrored.in).toEqual({ x: 0, y: -3 });
    expect(mirrored.out!.x).toBeCloseTo(0, 12);
    expect(mirrored.out!.y).toBeCloseTo(length, 12);
    const corner = moveHandle(r, 1, 'in', { x: 0, y: -3 }, false).curve.points[1];
    expect(corner.out).toEqual(other);
  });

  it('puts a point into a Bézier curve without changing its shape', () => {
    const r = materialHandles(road('a', 0, 0, 4, 3, 9, -2, 12, 1));
    const [left, right] = split(toBeziers(r.curve, widthOf(r))[1], 0.4);
    const more = insertPoint(r, 1, 0.4);
    const spans = toBeziers(more.curve, widthOf(more));
    expect(more.curve.points).toHaveLength(5);
    for (const [got, want] of [
      [spans[1], left],
      [spans[2], right],
    ] as const) {
      for (const key of ['p0', 'p1', 'p2', 'p3'] as const) {
        expect(got[key].x).toBeCloseTo(want[key].x, 12);
        expect(got[key].y).toBeCloseTo(want[key].y, 12);
      }
    }
  });

  it('puts a point into a smooth curve where it ran, its width eased between its neighbours', () => {
    const r = setPointWidth(setPointWidth(road('a', 0, 0, 10, 0), 0, 2), 1, 4);
    const more = insertPoint(r, 0, 0.5);
    expect(more.curve.points[1]).toEqual({ x: 5, y: 0, width: 3 });
    // Without widths of their own, the new point has none either; a span that is not there changes nothing.
    expect(insertPoint(road('a', 0, 0, 10, 0), 0, 0.5).curve.points[1]).toEqual({ x: 5, y: 0 });
    expect(insertPoint(r, 4, 0.5)).toBe(r);
  });

  it('takes a point away, unless too few would be left', () => {
    expect(deletePoint(road('a', 0, 0, 1, 0, 2, 0), 1)!.curve.points).toEqual([
      { x: 0, y: 0 },
      { x: 2, y: 0 },
    ]);
    expect(deletePoint(road('a', 0, 0, 1, 0), 0)).toBeNull();
    expect(deletePoint(lake(), 0)).toBeNull();
  });

  it('gives a point a width of its own, takes it away, or makes the width the same all along', () => {
    const r = setPointWidth(road('a', 0, 0, 1, 0), 1, 3);
    expect(r.curve.points[1].width).toBe(3);
    expect(setPointWidth(r, 1, undefined).curve.points[1]).toEqual({ x: 1, y: 0 });
    expect(sameWidthAllAlong(r).curve.points.every((p) => p.width === undefined)).toBe(true);
    expect(widthOf(r)).toBe(2);
    expect(widthOf(lake())).toBe(0);
  });

  it('switches between smooth and handles, keeping the shape on the way to handles', () => {
    const r = road('a', 0, 0, 4, 3, 9, -2);
    const handled = setMode(r, 'bezier');
    expect(handled.curve.mode).toBe('bezier');
    expect(handled.curve.points.every((p) => p.in || p.out)).toBe(true);
    expect(setMode(handled, 'smooth')).toEqual(r);
  });
});

function materialHandles(feature: Feature): Feature {
  return setMode(feature, 'bezier');
}
