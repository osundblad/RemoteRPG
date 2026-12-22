import { afterEach, describe, expect, it, vi } from 'vitest';
import { recordingContext } from '../../testing/recording-context';
import { BagLook, bagScene, bagsPixels, drawBags, PlacedBag, SUNKEN_RISE } from './bag-picture';
import { BagCut } from './cloth-bag';
import { channels } from './object-generator';

const K = 2;
const W = 120;
const H = 100;
const LINEN: BagLook = {
  color: '#b0a080',
  cloth: 'smooth',
  grain: 0,
  rumpled: 0,
  wear: 0,
  seed: 5,
};
const CUT: BagCut = { width: 1.4, height: 1, fill: 1, loose: 0.1, seed: 1 };
const bag = (more: Partial<PlacedBag> = {}, look: Partial<BagLook> = {}): PlacedBag => ({
  cut: CUT,
  look: { ...LINEN, ...look },
  x: W / 2,
  y: H / 2,
  width: 70,
  height: 50,
  turn: 0,
  ...more,
});

/** The pictures drawn, each once however many tests look at it: a tenth of a second or two each. */
const drawnBefore = new Map<string, Uint8ClampedArray>();
function picture(bags: PlacedBag[]): Uint8ClampedArray {
  const key = JSON.stringify(bags);
  let pixels = drawnBefore.get(key);
  if (!pixels) {
    pixels = bagsPixels(bags, W * K, H * K, K);
    drawnBefore.set(key, pixels);
  }
  return pixels;
}
/** The pixel at a place, given in the bags' pixels: its color, opacity and brightness. */
function pixel(pixels: Uint8ClampedArray, x: number, y: number) {
  const p = (Math.round(y * K) * W * K + Math.round(x * K)) * 4;
  const [r, g, b, a] = pixels.subarray(p, p + 4);
  return { r, g, b, a, bright: r + g + b };
}
/** The mean brightness of the bag's pixels in a box of the picture. */
function brightness(pixels: Uint8ClampedArray, x: number, y: number, w: number, h: number): number {
  let sum = 0;
  let count = 0;
  for (let j = y; j < y + h; j++) {
    for (let i = x; i < x + w; i++) {
      const at = pixel(pixels, i, j);
      if (at.a === 255) {
        sum += at.bright;
        count++;
      }
    }
  }
  return sum / count;
}
const near = (p: { r: number; g: number; b: number }, color: string) => {
  const [r, g, b] = channels(color);
  // Of the same hue, whatever the light on it.
  const k = (p.r + p.g + p.b) / (r + g + b);
  return Math.hypot(p.r / k - r, p.g / k - g, p.b / k - b);
};

describe("a bag's picture", () => {
  it('is the same for the same bags', () => {
    expect(bagsPixels([bag()], W * K, H * K, K)).toEqual(picture([bag()]));
  });

  it('is lit from the top left, however the bag is turned or mirrored', () => {
    for (const [turn, mirrored] of [
      [0, false],
      [0, true],
      [1, false],
      [Math.PI / 2, true],
      [Math.PI, false],
      [4.2, true],
    ] as const) {
      const pixels = picture([bag({ turn, mirrored, width: 56, height: 56 })]);
      const lit = brightness(pixels, W / 2 - 16, H / 2 - 16, 8, 8);
      const shaded = brightness(pixels, W / 2 + 8, H / 2 + 8, 8, 8);
      expect(lit, `turned ${turn}, mirrored ${mirrored}`).toBeGreaterThan(shaded * 1.15);
    }
  });

  it('gets darker away from the light right across its middle, with no flat top as a slab has', () => {
    const pixels = picture([bag({ width: 80, height: 60 })]);
    // From inside its brightest spot, over the middle, where a slab is all one brightness.
    const steps = [-9, 0, 9, 18].map((d) => brightness(pixels, W / 2 + d - 3, H / 2 + d - 3, 6, 6));
    for (let i = 1; i < steps.length; i++) {
      expect(steps[i]).toBeLessThan(steps[i - 1] * 0.98);
    }
  });

  it('casts a soft shadow to the bottom right, gone before the edge of the picture', () => {
    const pixels = picture([bag()]);
    expect(pixel(pixels, W / 2, H / 2 + 28).a).toBeGreaterThan(40);
    expect(pixel(pixels, W / 2, H / 2 + 28).a).toBeLessThan(200);
    expect(pixel(pixels, W / 2 + 10, H / 2 + 27).a).toBeGreaterThan(
      pixel(pixels, W / 2 - 10, H / 2 - 28).a,
    );
    // One that reaches the edge fades out before it.
    const large = picture([bag({ width: 110, height: 92 })]);
    for (let i = 0; i < W * K; i++) {
      expect(large[(W * K * (H * K - 1) + i) * 4 + 3]).toBe(0);
    }
    expect(pixel(pixels, 2, 2).a).toBe(0);
  });

  it('casts a shorter shadow on what it sinks into', () => {
    const covered = (rise?: number) => {
      const pixels = bagsPixels([bag()], W * K, H * K, K, rise);
      return pixels.filter((v, i) => i % 4 === 3 && v > 12 && v < 255).length;
    };
    expect(covered(SUNKEN_RISE)).toBeLessThan(covered() * 0.8);
    // Hardly past the bag: it would lie on the floor beside the seat.
    const pixels = bagsPixels([bag()], W * K, H * K, K, SUNKEN_RISE);
    expect(pixel(pixels, W / 2, H / 2 + 25 + 12).a).toBeLessThan(12);
    expect(pixel(pixels, W / 2 - 35 - 12, H / 2).a).toBeLessThan(12);
  });

  it('lies on what is below it, sagging past its edge, and shades it', () => {
    const below = bag({ width: 40, height: 60, x: 40 }, { color: '#804020' });
    const above = bag({ width: 70, height: 34, x: 70 }, { color: '#204080' });
    const alone = bagScene([above], W * K, H * K, K);
    const stacked = bagScene([below, above], W * K, H * K, K);
    const at = (x: number) => H * K * 0.5 * W * K + x * K;
    // Over the lower bag it lies higher than by itself, past it as low as by itself.
    expect(stacked.bag[at(45)]).toBe(1);
    expect(stacked.z[at(45)]).toBeGreaterThan(alone.z[at(45)] + 8);
    expect(stacked.z[at(98)] - alone.z[at(98)]).toBeLessThan(4);
    expect(stacked.z[at(45)] - alone.z[at(45)]).toBeGreaterThan(
      stacked.z[at(72)] - alone.z[at(72)],
    );
    // The lower one is still seen beside it, darker right below its edge than without it.
    const unshaded = picture([below]);
    const shaded = picture([below, above]);
    expect(brightness(shaded, 38, 68, 12, 2)).toBeLessThan(
      brightness(unshaded, 38, 68, 12, 2) * 0.95,
    );
  });

  it("keeps a bag it lies on from showing through, though that one's top is higher", () => {
    const below = bag({ width: 44, height: 44, tall: 1.6 });
    const above = bag({ width: 90, height: 60, tall: 0.2 }, { color: '#204080' });
    const scene = bagScene([below, above], W * K, H * K, K);
    expect(scene.bag[(H / 2) * K * W * K + (W / 2) * K]).toBe(1);
  });

  describe('its look', () => {
    /** How many of the bag's pixels differ from a plain one's. */
    const changed = (look: Partial<BagLook>, more: Partial<PlacedBag> = {}) => {
      const a = picture([bag(more)]);
      const b = picture([bag(more, look)]);
      let count = 0;
      for (let p = 0; p < a.length; p += 4) {
        if (Math.abs(a[p] - b[p]) + Math.abs(a[p + 1] - b[p + 1]) > 12) {
          count++;
        }
      }
      return count / (70 * 50 * K * K);
    };

    it('is coarser in sacking than in linen, and the grainier', () => {
      expect(changed({ cloth: 'sacking', grain: 1 })).toBeGreaterThan(
        changed({ cloth: 'sacking', grain: 0.3 }),
      );
      expect(changed({ cloth: 'sacking', grain: 0.5 })).toBeGreaterThan(
        changed({ cloth: 'smooth', grain: 0.5 }),
      );
    });

    it('shines in leather, less the more worn', () => {
      const brightest = (look: Partial<BagLook>) => {
        const pixels = picture([bag({}, { color: '#503020', ...look })]);
        let most = 0;
        for (let p = 0; p < pixels.length; p += 4) {
          most = Math.max(most, pixels[p + 3] === 255 ? pixels[p] + pixels[p + 2] : 0);
        }
        return most;
      };
      expect(brightest({ cloth: 'leather' })).toBeGreaterThan(brightest({}) + 20);
      expect(brightest({ cloth: 'leather', wear: 1 })).toBeLessThan(
        brightest({ cloth: 'leather' }),
      );
    });

    it('has its stripes along it, its patch, hem, stitches and straps where they are said to be', () => {
      const red = '#a01010';
      const striped = picture([bag({}, { stripes: { color: red, at: [0.5], width: 4 } })]);
      expect(near(pixel(striped, W / 2, H / 2), red)).toBeLessThan(
        near(pixel(striped, W / 2 + 14, H / 2), red) / 2,
      );
      const patched = picture([bag({}, { patch: { color: red, x: 0.5, y: 0.5, w: 0.3, h: 0.3 } })]);
      expect(near(pixel(patched, W / 2, H / 2), red)).toBeLessThan(20);
      expect(near(pixel(patched, W / 2 + 20, H / 2), red)).toBeGreaterThan(60);
      const strapped = picture([bag({}, { straps: { color: red, at: [0.5], width: 8 } })]);
      expect(near(pixel(strapped, W / 2, H / 2 + 5), red)).toBeLessThan(25);
      for (const look of [
        { hem: 0.15 },
        { stitches: { color: '#101010', inset: 6 } },
        { rumpled: 1 },
        { wear: 1 },
      ] as Partial<BagLook>[]) {
        expect(changed(look), JSON.stringify(look)).toBeGreaterThan(0.002);
      }
      // A hem and stitches are lines, not the whole bag.
      expect(changed({ hem: 0.15 })).toBeLessThan(0.1);
      expect(changed({ stitches: { color: '#101010', inset: 6 } })).toBeLessThan(0.2);
    });

    it('has a cord round its neck, only where it is tied', () => {
      const cord = { cord: '#a01010' };
      const tied: BagCut = { width: 1, height: 1.6, fill: 1, heavy: 0.5, tied: 0.16, seed: 2 };
      expect(changed(cord)).toBe(0);
      expect(changed(cord, { cut: tied, width: 44, height: 70 })).toBeGreaterThan(0.005);
    });

    it("has its cord's ends hanging down from its neck", () => {
      const standing: BagCut = {
        width: 1.5,
        height: 1.4,
        fill: 1,
        standing: { open: false },
        seed: 1,
      };
      const more = { cut: standing, width: 60, height: 60 };
      const both = changed({ cord: '#101010', cordEnds: [0.08] }, more);
      const cord = changed({ cord: '#101010' }, more);
      expect(cord).toBeGreaterThan(0.005);
      expect(both).toBeGreaterThan(cord + 0.002);
      expect(both).toBeLessThan(cord + 0.05);
    });

    it('has a cord along its seam, all round it and lit as the bag is', () => {
      const gold = '#d0b040';
      const pixels = picture([
        bag({ width: 60, height: 60 }, { color: '#802020', piping: { color: gold, width: 5 } }),
      ]);
      const found = { left: 0, right: 0, top: 0, bottom: 0 };
      const bright = { left: 0, right: 0, top: 0, bottom: 0 };
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const at = pixel(pixels, x, y);
          if (at.a === 255 && near(at, gold) < 45) {
            const dx = x - W / 2;
            const dy = y - H / 2;
            const side =
              Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'top' : 'bottom';
            found[side]++;
            bright[side] += at.bright;
          }
        }
      }
      for (const side of ['left', 'right', 'top', 'bottom'] as const) {
        expect(found[side], side).toBeGreaterThan(60);
        bright[side] /= found[side];
      }
      expect(bright.left).toBeGreaterThan(bright.right);
      expect(bright.top).toBeGreaterThan(bright.bottom);
    });
  });
});

describe('drawing bags', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('fills plain shapes where there is no offscreen canvas', () => {
    const { ctx, calls } = recordingContext(W, H);
    drawBags(ctx, [bag(), bag({ x: 30 }, { color: '#112233' })], 10, 20, W, H);
    expect(calls.filter((c) => c.name === 'roundRect')).toHaveLength(2);
    expect(calls.some((c) => c.name === 'set fillStyle' && c.args[0] === '#112233')).toBe(true);
    expect(calls.some((c) => c.name === 'translate' && c.args[0] === 40)).toBe(true);
  });

  it('draws the picture, finer than it is shown, and makes it once for the same bags', () => {
    const made: { width: number; height: number; data: Uint8ClampedArray }[] = [];
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        constructor(
          readonly width: number,
          readonly height: number,
        ) {}
        getContext() {
          return {
            createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
            putImageData: (image: { data: Uint8ClampedArray }) => {
              made.push({ width: this.width, height: this.height, data: image.data });
            },
          };
        }
      },
    );
    const { ctx, calls } = recordingContext(W, H);
    const drawn = [bag({ x: 61 })];
    drawBags(ctx, drawn, 3, 4, W, H);
    drawBags(ctx, drawn, 3, 4, W, H);
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ width: W * 2, height: H * 2 });
    expect(made[0].data.some((v) => v > 0)).toBe(true);
    const pictures = calls.filter((c) => c.name === 'drawImage');
    expect(pictures).toHaveLength(2);
    expect(pictures[0].args.slice(1)).toEqual([3, 4, W, H]);
    drawBags(ctx, [bag({ x: 62 })], 3, 4, W, H);
    expect(made).toHaveLength(2);
  });
});
