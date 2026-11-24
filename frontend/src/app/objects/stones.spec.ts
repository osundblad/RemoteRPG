import { describe, expect, it } from 'vitest';
import { recordingContext } from '../../testing/recording-context';
import { DEFAULT_SHAPE, makeRock } from './gl-rock/rock-mesh';
import { random } from './noise';
import { PX_PER_SQUARE, Settings } from './object-generator';
import {
  convexHull,
  layout,
  lookOf,
  RockLook,
  rockPixels,
  shapeOf,
  STONES,
  topView,
  varied,
} from './stones';
import { ROCK_TYPES, rockTypeSettings } from './rock-types';

const sphere = makeRock({ ...DEFAULT_SHAPE, scrapeCount: 0, noiseStrength: 0 }, 1);
const look = (more: Partial<RockLook> = {}): RockLook => ({ ...lookOf(STONES.defaults), ...more });

/** The mean red, green and blue of the opaque pixels. */
function mean(pixels: Uint8ClampedArray): [number, number, number] {
  const sum = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] === 255) {
      sum[0] += pixels[i];
      sum[1] += pixels[i + 1];
      sum[2] += pixels[i + 2];
      n++;
    }
  }
  return sum.map((s) => s / n) as [number, number, number];
}

describe('the view from above', () => {
  it('sees a sphere as a disc, highest in the middle, its normal pointing up there', () => {
    const view = topView(sphere, 100);
    const covered = view.covered.reduce((sum, c) => sum + c, 0);
    expect(covered / (Math.PI * 49 * 49)).toBeCloseTo(1, 1);
    const middle = 50 * 100 + 50;
    expect(view.height[middle]).toBeCloseTo(1, 1);
    expect(view.normal[middle * 3 + 1]).toBeGreaterThan(0.99);
    expect(view.covered[0]).toBe(0);
    expect(view.low).toBeCloseTo(-1, 9);
    expect(view.high).toBeCloseTo(1, 9);
  });

  it('turns the rock about its upright axis', () => {
    const long = makeRock(
      { ...DEFAULT_SHAPE, scrapeCount: 0, noiseStrength: 0, scale: [2, 1, 1] },
      1,
    );
    const across = topView(long, 60, 0);
    const along = topView(long, 60, Math.PI / 2);
    // Lying across, it covers the middle row end to end; turned, the middle column.
    expect(across.covered[30 * 60 + 2]).toBe(1);
    expect(across.covered[2 * 60 + 30]).toBe(0);
    expect(along.covered[2 * 60 + 30]).toBe(1);
  });
});

describe('the pixels of a rock', () => {
  const pixels = rockPixels(sphere, look(), 40, 3);

  it('are see-through beyond the rock, opaque on it, soft at its edge', () => {
    expect(pixels).toHaveLength(40 * 40 * 4);
    expect(pixels[3]).toBe(0);
    expect(pixels[(20 * 40 + 20) * 4 + 3]).toBe(255);
    const alphas = new Set(Array.from({ length: 1600 }, (_, i) => pixels[i * 4 + 3]));
    expect([...alphas].some((a) => a > 0 && a < 255)).toBe(true);
    expect(rockPixels(sphere, look(), 40, 3)).toEqual(pixels);
    expect(rockPixels(sphere, look(), 40, 4)).not.toEqual(pixels);
  });

  it('are lit from the top left', () => {
    const at = (x: number, y: number) => {
      const k = (y * 40 + x) * 4;
      return pixels[k] + pixels[k + 1] + pixels[k + 2];
    };
    expect(at(12, 12)).toBeGreaterThan(at(28, 28));
  });

  it('take their colors from the palette', () => {
    const red = rockPixels(
      sphere,
      look({ a: [0.6, 0, 0], b: [0.8, 0.1, 0.1], c: [1, 0.2, 0.2], cracksStrength: 0 }),
      40,
      3,
    );
    const [r, g, b] = mean(red);
    expect(r).toBeGreaterThan(g * 2);
    expect(r).toBeGreaterThan(b * 2);
  });

  it('grow moss green, snow white, and are darker wet', () => {
    const [r0, g0, b0] = mean(pixels);
    const [, gm, bm] = mean(rockPixels(sphere, look({ moss: 1 }), 40, 3));
    expect(gm - bm).toBeGreaterThan(g0 - b0 + 20);
    const snowy = mean(rockPixels(sphere, look({ snow: 1 }), 40, 3));
    expect(snowy[0] + snowy[1] + snowy[2]).toBeGreaterThan(r0 + g0 + b0 + 60);
    const wet = mean(rockPixels(sphere, look({ wet: true }), 40, 3));
    expect(wet[0] + wet[1] + wet[2]).toBeLessThan(r0 + g0 + b0);
    const lichen = mean(rockPixels(sphere, look({ lichen: 1 }), 40, 3));
    expect(lichen).not.toEqual([r0, g0, b0]);
  });
});

/** The pixels as one number (FNV-1a). */
function checksum(pixels: Uint8ClampedArray): number {
  let h = 0x811c9dc5;
  for (const byte of pixels) {
    h = Math.imul(h ^ byte, 0x01000193) >>> 0;
  }
  return h;
}

describe('boulders from before there were patterns', () => {
  // What the code drew then: bare, and with moss, lichen, snow and wet.
  it.each([
    ['granite', 4095767657, 2837519490],
    ['sandstone', 3260781586, 636361618],
    ['basalt', 775139976, 1944625451],
    ['limestone', 2903599554, 3672349870],
    ['slate', 1951068016, 1497460687],
    ['marble', 3189107071, 1220465605],
  ])('look as they did: %s', (type, bare, covered) => {
    const { aColor, bColor, cColor, colorStrength, cracksStrength } = rockTypeSettings(type);
    const { pattern, patternColor, patternScale, patternStrength, gloss, ...before } =
      STONES.defaults;
    expect([pattern, patternColor, patternScale, patternStrength, gloss]).not.toContain(undefined);
    const settings = {
      ...before,
      rockType: type,
      aColor,
      bColor,
      cColor,
      colorStrength,
      cracksStrength,
    };
    const mesh = makeRock(shapeOf(settings), 5);
    const draw = (more: Settings) =>
      checksum(rockPixels(mesh, lookOf({ ...settings, ...more }), 48, 5, 0.7));
    expect(draw({})).toBe(bare);
    expect(draw({ moss: 0.5, lichen: 0.6, snow: 0.4, wet: true })).toBe(covered);
  });
});

describe('patterns and gloss on a rock', () => {
  const bright = (pixels: Uint8ClampedArray) => mean(pixels).reduce((sum, v) => sum + v, 0);

  it('show the pattern, beneath what lies on the rock', () => {
    const plain = look({ pattern: 'plain' });
    const speckled = look({ pattern: 'speckles', patternStrength: 1 });
    expect(rockPixels(sphere, speckled, 40, 3)).not.toEqual(rockPixels(sphere, plain, 40, 3));
    // Granite's dark grains are hidden by much snow on top.
    const top = (l: RockLook) => {
      const pixels = rockPixels(sphere, { ...l, snow: 1 }, 40, 3);
      return pixels[(20 * 40 + 20) * 4];
    };
    expect(Math.abs(top(speckled) - top(plain))).toBeLessThan(8);
  });

  it('shine with gloss, less where moss or snow lies', () => {
    const gain = (more: Partial<RockLook>) =>
      bright(rockPixels(sphere, look({ ...more, gloss: 1 }), 40, 3)) -
      bright(rockPixels(sphere, look({ ...more, gloss: 0 }), 40, 3));
    expect(gain({})).toBeGreaterThan(3);
    expect(gain({ snow: 1 })).toBeLessThan(gain({}) * 0.5);
    expect(gain({ moss: 1 })).toBeLessThan(gain({}) * 0.5);
  });

  it('are plain and dull when the settings have an unknown pattern or no gloss', () => {
    expect(lookOf({ ...STONES.defaults, pattern: 'stripes' }).pattern).toBe('plain');
    expect(lookOf({ rockType: 'obsidian' })).toMatchObject({ pattern: 'plain', gloss: 0 });
  });
});

describe('the Stones generator', () => {
  it("starts as one granite boulder of two squares, beneath the tokens, with gl-rock's mesh settings", () => {
    expect(STONES.defaults).toMatchObject({
      rockType: 'granite',
      count: 1,
      size: 2,
      overhead: false,
    });
    expect(shapeOf(STONES.defaults)).toEqual({ ...DEFAULT_SHAPE, scale: [1.5, 1.1, 1.3] });
    expect(STONES.spec(STONES.defaults)).toMatchObject({
      name: 'Boulder',
      round: true,
      width: 2,
      image: true,
      overhead: false,
      color: ROCK_TYPES['granite'].b,
    });
    expect(STONES.spec({ ...STONES.defaults, count: 3 }).name).toBe('Boulders');
  });

  it.each(Object.keys(ROCK_TYPES))(
    'sets the texture of %s when it is picked, and nothing else',
    (type) => {
      const settings = STONES.adjust!('rockType', {
        ...STONES.defaults,
        rockType: type,
        aColor: '#000000',
      });
      expect(settings).toMatchObject(rockTypeSettings(type));
      expect(settings['aColor']).toBe(ROCK_TYPES[type].a);
      expect(settings).toEqual({ ...STONES.defaults, rockType: type, ...rockTypeSettings(type) });
      // Other settings change nothing else.
      const changed = { ...settings, aColor: '#123456' };
      expect(STONES.adjust!('aColor', changed)).toBe(changed);
    },
  );

  it('reads the look and shape within their bounds', () => {
    const shape = shapeOf({ ...STONES.defaults, scrapeCount: 99.6, scaleY: 0, noiseScale: 'x' });
    expect(shape.scrapeCount).toBe(15);
    expect(shape.scale[1]).toBe(1);
    expect(shape.noiseScale).toBe(DEFAULT_SHAPE.noiseScale);
    const custom = lookOf({ ...STONES.defaults, aColor: '#ff0000', bColor: 'red', moss: 3 });
    expect(custom.a).toEqual([1, 0, 0]);
    expect(custom.b).toEqual([0x8e / 255, 0x8a / 255, 0x84 / 255]);
    expect(custom.moss).toBe(1);
  });

  it('lays boulders together inside the picture, each its own, the larger drawn last', () => {
    for (let seed = 0; seed < 20; seed++) {
      for (const count of [1, 2, 5]) {
        const boulders = layout(DEFAULT_SHAPE, count, 100, 80, seed);
        expect(boulders).toHaveLength(count);
        for (const b of boulders) {
          expect(Math.hypot(b.x - 100, b.y - 100) + b.r).toBeLessThanOrEqual(80 + 1e-9);
        }
        expect(boulders.map((b) => b.r)).toEqual(
          [...boulders.map((b) => b.r)].sort((x, y) => x - y),
        );
        expect(new Set(boulders.map((b) => b.seed)).size).toBe(count);
      }
    }
    expect(layout(DEFAULT_SHAPE, 1, 100, 80, 3)[0]).toMatchObject({ x: 100, y: 100, r: 80 });
  });

  it('varies a shape a little, as gl-rock does, within the bounds', () => {
    const rand = random(1);
    for (let i = 0; i < 50; i++) {
      const v = varied({ ...DEFAULT_SHAPE, scrapeCount: 15, scale: [2, 1, 1.5] }, rand);
      expect(v.scrapeCount).toBeLessThanOrEqual(15);
      expect(v.scrapeCount).toBeGreaterThanOrEqual(13);
      expect(v.scale.every((s) => s >= 1 && s <= 2)).toBe(true);
      expect(Math.abs(v.noiseScale - DEFAULT_SHAPE.noiseScale)).toBeLessThanOrEqual(0.05);
    }
  });

  it('outlines its boulders where it cannot draw them pixel by pixel', () => {
    const px = 2 * PX_PER_SQUARE;
    const { ctx, calls } = recordingContext(px, px);
    STONES.draw(ctx, { ...STONES.defaults, count: 3 }, 5);
    expect(calls.filter((c) => c.name === 'fill')).toHaveLength(3);
  });

  it('finds the convex hull of points', () => {
    const hull = convexHull([
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 1, y: 1 },
      { x: 2, y: 2 },
      { x: 0, y: 2 },
    ]);
    expect(hull).toHaveLength(4);
    expect(hull).not.toContainEqual({ x: 1, y: 1 });
  });
});
