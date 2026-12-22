import { describe, expect, it } from 'vitest';
import { inPolygon } from '../board/floor-geometry';
import { BackgroundDesign, designOf, Feature, newFeature } from './design';
import {
  areaEdge,
  compileDesign,
  lakeAmplitude,
  Nearest,
  nearestFeatures,
  reachOf,
  riverAmplitude,
  roadAmplitude,
  ROAD_FRAY,
  rowCrossings,
  SHORE_FRAY,
  SMOOTH,
} from './feature-field';
import { SQUARE } from './materials';

const base = {
  material: 'grass',
  patch: null,
  patchAmount: 0.3,
  widthSquares: 12,
  heightSquares: 10,
  seed: 3,
};
const pts = (...xy: number[]) =>
  Array.from({ length: xy.length / 2 }, (_, i) => ({ x: xy[2 * i], y: xy[2 * i + 1] }));
const lake = newFeature('lake', pts(2, 2, 7, 1.5, 8, 5, 4, 7, 1.5, 5), 'lake', 11)!;
const area = newFeature('area', pts(6, 5, 10, 5.5, 9, 9, 6.5, 8.5), 'area', 12)!;
const road = newFeature('road', pts(0, 8, 5, 6, 11, 9), 'road', 13)!;
const design: BackgroundDesign = { ...designOf(base), features: [lake, area, road] };

/** Points over the design and its margin, a third of a square apart. */
function* samples(): Generator<[number, number]> {
  for (let y = -2 * SQUARE; y < 12 * SQUARE; y += SQUARE / 3) {
    for (let x = -2 * SQUARE; x < 14 * SQUARE; x += SQUARE / 3) {
      yield [x + 0.37, y + 0.71];
    }
  }
}

describe('the feature field', () => {
  it('leaves out hidden features, and lines too short to draw', () => {
    const hidden: Feature = { ...road, hidden: true };
    const compiled = compileDesign({ ...design, features: [lake, hidden] });
    expect(compiled.features.map((f) => f.feature.id)).toEqual(['lake']);
    expect(compileDesign(designOf(base)).features).toEqual([]);
  });

  it('reaches as far as each kind of feature changes anything', () => {
    const edge = areaEdge(area as Feature & { kind: 'area' });
    expect(reachOf(area)).toBe(edge.soft + edge.amplitude + 2);
    expect(reachOf(lake)).toBe(
      Math.max(1.5 * SQUARE, 1.4 * 0.4 * SQUARE, 0.15 * SQUARE) +
        lakeAmplitude(lake as Feature & { kind: 'lake' }) +
        SHORE_FRAY +
        SMOOTH +
        4,
    );
    // A river reaches its half width, then its bank (or wet ground), as far as its banks stray.
    const river = newFeature('river', pts(0, 1, 9, 2), 'river', 14)!;
    expect(reachOf(river)).toBe(
      SQUARE +
        Math.max(1.4 * 0.4 * SQUARE, 0.15 * SQUARE) +
        riverAmplitude(river as Feature & { kind: 'river' }) +
        SHORE_FRAY +
        SMOOTH +
        4,
    );
    // A road reaches its half width, its verge (and its ragged edge), and as far as its own edges stray.
    expect(reachOf(road)).toBeCloseTo(
      SQUARE +
        1.3 * 0.5 * SQUARE +
        roadAmplitude(road as Feature & { kind: 'road' }) +
        ROAD_FRAY +
        SMOOTH +
        4,
      9,
    );
  });

  it('finds the same nearest places through its grid as by looking at every segment', () => {
    const fast = compileDesign(design);
    const slow = compileDesign(design, 1e9);
    const nearest = (): Nearest[] => design.features.map(() => ({ distance: 0, segment: 0, t: 0 }));
    const [a, b] = [nearest(), nearest()];
    const [foundA, foundB]: number[][] = [[], []];
    let checked = 0;
    for (const [x, y] of samples()) {
      nearestFeatures(fast, x, y, a, foundA);
      nearestFeatures(slow, x, y, b, foundB);
      for (let f = 0; f < design.features.length; f++) {
        const reach = fast.features[f].reach;
        const withinA = foundA.includes(f) ? Math.min(a[f].distance, reach) : reach;
        const withinB = foundB.includes(f) ? Math.min(b[f].distance, reach) : reach;
        expect(withinA).toBe(withinB);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(3000);
  });

  it('knows which points are inside a closed outline, as inPolygon does', () => {
    const compiled = compileDesign(design);
    const crossings: number[][] = compiled.features.map(() => []);
    let insides = 0;
    for (const [x, y] of samples()) {
      rowCrossings(compiled, y, crossings);
      compiled.features.forEach((f, i) => {
        if (!f.flat.closed) {
          expect(crossings[i]).toEqual([]);
          return;
        }
        const outline = Array.from(f.flat.xs, (px, k) => ({ x: px, y: f.flat.ys[k] }));
        const odd = crossings[i].filter((c) => c <= x).length % 2 === 1;
        expect(odd).toBe(inPolygon(outline, { x, y }));
        insides += odd ? 1 : 0;
      });
    }
    expect(insides).toBeGreaterThan(100);
  });
});
