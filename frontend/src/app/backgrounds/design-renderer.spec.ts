import { describe, expect, it } from 'vitest';
import { BackgroundDesign, designOf, newFeature } from './design';
import { deepness, renderArea, renderDesign, smoothMin } from './design-renderer';
import { SHADOW_PER_HEIGHT } from './boundary-look';
import { compileDesign, reachOf } from './feature-field';
import { SQUARE } from './materials';

const base = {
  material: 'grass',
  patch: 'dirt',
  patchAmount: 0.4,
  widthSquares: 12,
  heightSquares: 10,
  seed: 5,
};
const pts = (...xy: number[]) =>
  Array.from({ length: xy.length / 2 }, (_, i) => ({ x: xy[2 * i], y: xy[2 * i + 1] }));
const lake = newFeature('lake', pts(2, 2, 7, 1.5, 8, 5, 4, 7, 1.5, 5), 'lake', 11)!;
const area = {
  ...newFeature('area', pts(6, 5, 10, 5.5, 9, 9, 6.5, 8.5), 'area', 12)!,
  material: 'sand',
} as BackgroundDesign['features'][number];
const river = newFeature('river', pts(-1, 9, 4, 8, 5.5, 5.5), 'river', 14)!;
const road = newFeature('road', pts(0, 3, 6, 9, 12, 7), 'road', 16)!;
const fence = {
  ...newFeature('boundary', pts(1, 1, 6, 0.5, 11, 2), 'fence', 17)!,
  style: 'fence',
  width: 0.2,
  height: 0.6,
} as BackgroundDesign['features'][number];
const design: BackgroundDesign = {
  ...designOf(base),
  features: [area, lake, river, road, fence],
};

/** A region of the design rendered on its own, in board pixels, a pixel every {@code step}. */
function render(
  d: BackgroundDesign,
  x0: number,
  y0: number,
  columns: number,
  rows: number,
  step = 1,
  cell?: number,
): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(columns * rows * 4);
  renderDesign(compileDesign(d, cell), pixels, x0, y0, columns, rows, step);
  return pixels;
}

/** The color of one pixel. */
const pixel = (d: BackgroundDesign, x: number, y: number) => [...render(d, x, y, 1, 1)].slice(0, 3);

describe('renderDesign', () => {
  it('renders the ground alone exactly as renderArea does', () => {
    const viaDesign = render(designOf(base), -13, 7, 40, 30, 2.5);
    const viaArea = new Uint8ClampedArray(40 * 30 * 4);
    renderArea(base, viaArea, -13, 7, 40, 30, 2.5);
    expect(viaDesign).toEqual(viaArea);
  });

  it('gives each pixel the same color whether rendered whole, in bands, or in pieces', () => {
    const [x0, y0, columns, rows, step] = [70, 90, 60, 50, 9];
    const whole = render(design, x0, y0, columns, rows, step);
    const banded = new Uint8ClampedArray(columns * rows * 4);
    const compiled = compileDesign(design);
    for (let row = 0; row < rows; row += 7) {
      renderDesign(compiled, banded, x0, y0, columns, rows, step, row, Math.min(rows, row + 7));
    }
    expect(banded).toEqual(whole);
    // A piece of the picture, rendered on its own, is that part of the whole.
    const piece = render(design, x0 + 20 * step, y0 + 10 * step, 15, 12, step);
    for (let row = 0; row < 12; row++) {
      for (let column = 0; column < 15; column++) {
        const at = ((row + 10) * columns + column + 20) * 4;
        const mine = (row * 15 + column) * 4;
        expect([...piece.slice(mine, mine + 4)]).toEqual([...whole.slice(at, at + 4)]);
      }
    }
  });

  it('renders the same through its grid as looking at every segment', () => {
    // All of the design and what is round it, every 28 pixels.
    expect(render(design, -140, -140, 40, 35, 28)).toEqual(
      render(design, -140, -140, 40, 35, 28, 1e9),
    );
  });

  it('changes nothing beyond a feature’s reach', () => {
    const ground = designOf(base);
    // Far from both: the ground as it is without them.
    const far = [11.5 * SQUARE, 0.5 * SQUARE];
    expect(pixel(design, far[0], far[1])).toEqual(pixel(ground, far[0], far[1]));
    // Just past the area's reach, to its right.
    const right = 10 * SQUARE + reachOf(area) + 1;
    expect(pixel(design, right, 5.5 * SQUARE)).toEqual(pixel(ground, right, 5.5 * SQUARE));
  });

  it('covers the ground wholly in the middle of an area and a lake', () => {
    const middleOfArea = [8.2 * SQUARE, 7 * SQUARE];
    expect(pixel(design, middleOfArea[0], middleOfArea[1])).not.toEqual(
      pixel(designOf(base), middleOfArea[0], middleOfArea[1]),
    );
    // The ground under the lake's deep middle does not show: another ground, the same water.
    const middleOfLake = [4.5 * SQUARE, 4 * SQUARE];
    const snow = { ...design, base: { ...base, material: 'snow', patch: null } };
    expect(pixel(design, middleOfLake[0], middleOfLake[1])).toEqual(
      pixel(snow, middleOfLake[0], middleOfLake[1]),
    );
  });

  it('draws a later feature over an earlier one', () => {
    const overlap = [7.2 * SQUARE, 5.6 * SQUARE];
    const lakeOver = pixel(design, overlap[0], overlap[1]);
    const areaOver = pixel(
      { ...design, features: [lake, { ...area, id: 'a2' }] },
      overlap[0],
      overlap[1],
    );
    // Water comes over the areas whatever the order; without the lake, the area shows there.
    expect(lakeOver).toEqual(areaOver);
    expect(pixel({ ...design, features: [area] }, overlap[0], overlap[1])).not.toEqual(lakeOver);
  });
});

describe('rivers', () => {
  const ground = designOf(base);
  const alone = (...features: BackgroundDesign['features']) => ({ ...ground, features });

  it('run into a lake with one shore: water all along the river into it', () => {
    // Along the river's last span, from its middle into the lake: water all the way, no strip of land between.
    for (let t = 0; t <= 1; t += 0.05) {
      const x = (4 + 1.5 * t) * SQUARE;
      const y = (8 - 2.5 * t) * SQUARE;
      const both = pixel(alone(lake, river), x, y);
      expect(both).not.toEqual(pixel(ground, x, y));
    }
  });

  it('are as wide as they are at each point, eased between', () => {
    const narrow = newFeature('river', pts(0, 5, 11, 5), 'narrow', 15)!;
    const widening = {
      ...narrow,
      curve: {
        ...narrow.curve,
        points: [
          { x: 0, y: 5, width: 2 },
          { x: 11, y: 5, width: 6 },
        ],
      },
    } as BackgroundDesign['features'][number];
    // Two squares off its line at its far end: dry beside the river two squares wide, water beside the widened one.
    const beside = [10.5 * SQUARE, 7 * SQUARE] as const;
    expect(pixel(alone(narrow), ...beside)).toEqual(pixel(ground, ...beside));
    expect(pixel(alone(widening), ...beside)).not.toEqual(pixel(ground, ...beside));
  });

  it('are deep only where they are wider than their shallows: a stream stays shallow', () => {
    const shallowPx = 0.5 * SQUARE;
    expect(deepness(-0.2 * SQUARE, shallowPx)).toBe(0);
    expect(deepness(-2 * SQUARE, shallowPx)).toBe(1);
    expect(deepness(-0.5 * SQUARE, shallowPx)).toBeGreaterThan(0);
    expect(deepness(-0.5 * SQUARE, 0)).toBe(1);
    // A stream half a square wide is never more than a quarter of a square from its edge.
    expect(deepness(-0.25 * SQUARE, shallowPx)).toBe(0);
  });
});

describe('roads', () => {
  const ground = designOf(base);
  const alone = (...features: BackgroundDesign['features']) => ({ ...ground, features });
  /** A straight road, not ragged, from (x0, y0) to (x1, y1) in squares. */
  const straight = (
    id: string,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    material = 'dirt',
  ) =>
    ({
      ...newFeature('road', pts(x0, y0, x1, y1), id, 20 + id.length)!,
      material,
      roughness: 0,
    }) as BackgroundDesign['features'][number];

  it('cover the ground along them, wear it beside them, and change nothing beyond their reach', () => {
    const r = straight('r', 0, 5, 12, 5);
    const at = (squaresOff: number) => [6 * SQUARE, 5 * SQUARE + squaresOff * SQUARE] as const;
    expect(pixel(alone(r), ...at(0))).not.toEqual(pixel(ground, ...at(0)));
    // In the verge, half a square past the edge of a road two squares wide.
    expect(pixel(alone(r), ...at(1.25))).not.toEqual(pixel(ground, ...at(1.25)));
    const beyond = 5 * SQUARE + reachOf(r) + 1;
    expect(pixel(alone(r), 6 * SQUARE, beyond)).toEqual(pixel(ground, 6 * SQUARE, beyond));
  });

  it('of one material merge where they meet; another material is drawn over', () => {
    const a = straight('a', 0, 5, 12, 5);
    const b = straight('bb', 6, 0, 6, 10);
    // In the corner where they cross, a little outside both: covered where they are one road.
    const corner = [6 * SQUARE + SQUARE + 3, 5 * SQUARE + SQUARE + 3] as const;
    const merged = pixel(alone(a, b), ...corner);
    expect(merged).not.toEqual(pixel(alone(a), ...corner));
    expect(merged).not.toEqual(pixel(alone(b), ...corner));
    // Cobblestones crossing dirt: the later one on top in the middle of the crossing.
    const cobbled = straight('bb', 6, 0, 6, 10, 'cobblestones');
    const middle = [6 * SQUARE, 5 * SQUARE] as const;
    expect(pixel(alone(a, cobbled), ...middle)).toEqual(pixel(alone(cobbled), ...middle));
  });

  it('cross water as a ford: shallow water over the road', () => {
    const water = newFeature('river', pts(6, 0, 6, 10), 'water', 30)!;
    const r = straight('r', 0, 5, 12, 5);
    const crossing = [6 * SQUARE, 5 * SQUARE] as const;
    const ford = pixel(alone(water, r), ...crossing);
    expect(ford).not.toEqual(pixel(alone(water), ...crossing));
    expect(ford).not.toEqual(pixel(alone(r), ...crossing));
  });
});

describe('boundaries', () => {
  const ground = designOf({ ...base, patch: null });
  const wall = {
    ...newFeature('boundary', pts(0, 5, 12, 5), 'wall', 40)!,
    style: 'stone-wall',
    width: 0.5,
    height: 1,
  } as BackgroundDesign['features'][number];
  const walled = { ...ground, features: [wall] };
  const sum = (c: number[]) => c[0] + c[1] + c[2];

  it('are drawn along their line, and cast a shadow only away from the light', () => {
    const x = 6 * SQUARE;
    const y = 5 * SQUARE;
    expect(pixel(walled, x, y)).not.toEqual(pixel(ground, x, y));
    // Its shadow falls to the bottom right, the light coming from the top left.
    const offset = SHADOW_PER_HEIGHT;
    expect(sum(pixel(walled, x + offset, y + offset))).toBeLessThan(
      sum(pixel(ground, x + offset, y + offset)),
    );
    expect(pixel(walled, x - offset, y - offset)).toEqual(pixel(ground, x - offset, y - offset));
    // Beyond its reach and its shadow's, nothing.
    const beyond = y + reachOf(wall) + 1;
    expect(pixel(walled, x, beyond)).toEqual(pixel(ground, x, beyond));
  });

  it('cast a shadow from their foot to its full length, with no light between', () => {
    const x = 6 * SQUARE;
    const y = 5 * SQUARE;
    // Half its length off: past the wall's edge, and still in its shadow.
    const half = SHADOW_PER_HEIGHT / 2;
    expect(sum(pixel(walled, x + half, y + half))).toBeLessThan(
      sum(pixel(ground, x + half, y + half)),
    );
  });

  it("cast a fence's rail only its full length off, and its posts from their foot", () => {
    const fence = {
      ...newFeature('boundary', pts(0, 5, 12, 5), 'fence', 42)!,
      style: 'fence',
      width: 0.2,
      height: 1,
    } as BackgroundDesign['features'][number];
    const fenced = { ...ground, features: [fence] };
    const y = 5 * SQUARE;
    const between = 6 * SQUARE + SQUARE / 2;
    const post = 6 * SQUARE;
    const [half, full] = [SHADOW_PER_HEIGHT / 2, SHADOW_PER_HEIGHT];
    // Behind the rail between two posts: in shadow only as far off as the rail's shadow lies.
    expect(pixel(fenced, between + half, y + half)).toEqual(
      pixel(ground, between + half, y + half),
    );
    expect(sum(pixel(fenced, between + full, y + full))).toBeLessThan(
      sum(pixel(ground, between + full, y + full)),
    );
    // A post's shadow runs from its foot.
    expect(sum(pixel(fenced, post + half, y + half))).toBeLessThan(
      sum(pixel(ground, post + half, y + half)),
    );
  });

  it('cast none when the design has shadows turned off', () => {
    const plain = { ...walled, base: { ...walled.base, shadows: false } };
    const shade = [6 * SQUARE + SHADOW_PER_HEIGHT, 5 * SQUARE + SHADOW_PER_HEIGHT] as const;
    expect(pixel(plain, ...shade)).toEqual(pixel(ground, ...shade));
    expect(pixel(plain, 6 * SQUARE, 5 * SQUARE)).toEqual(pixel(walled, 6 * SQUARE, 5 * SQUARE));
  });

  it('are drawn over water and roads', () => {
    const water = newFeature('river', pts(6, 0, 6, 10), 'water', 41)!;
    const crossing = [6 * SQUARE, 5 * SQUARE] as const;
    expect(pixel({ ...ground, features: [water, wall] }, ...crossing)).toEqual(
      pixel({ ...ground, features: [wall] }, ...crossing),
    );
  });
});

describe('smoothMin', () => {
  it('is the smaller where the two are far apart, and rounds below both where they are close', () => {
    expect(smoothMin(3, 100)).toBe(3);
    expect(smoothMin(Infinity, 7)).toBe(7);
    expect(smoothMin(7, Infinity)).toBe(7);
    expect(smoothMin(5, 5)).toBeLessThan(5);
    expect(smoothMin(4, 6)).toBeCloseTo(smoothMin(6, 4), 12);
  });
});
