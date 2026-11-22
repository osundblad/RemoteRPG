import { describe, expect, it } from 'vitest';
import { recordingContext } from '../../testing/recording-context';
import { channels, PX_PER_SQUARE, Settings } from './object-generator';
import {
  Carpet,
  carpetBody,
  carpetOf,
  carpetPixels,
  CLOTH,
  fringeStrands,
  FURNITURE,
  inside,
} from './furniture';

const carpet = (more: Settings = {}, seed = 3): Carpet =>
  carpetOf({ ...FURNITURE.defaults, ...more }, seed);

/** A carpet's pixels at a fifth of its size, quick for tests. */
const small = (c: Carpet) => {
  const w = Math.round(c.width / 5);
  const h = Math.round(c.height / 5);
  return { w, h, pixels: carpetPixels(c, w, h) };
};

const at = (p: { w: number; pixels: Uint8ClampedArray }, x: number, y: number) => {
  const k = (y * p.w + x) * 4;
  return [...p.pixels.slice(k, k + 4)];
};

/** How far apart two colours are, channel by channel at most. */
const apart = (a: number[], b: number[]) =>
  Math.max(...[0, 1, 2].map((i) => Math.abs(a[i] - b[i])));

describe('the Furniture generator', () => {
  it('starts as a red rectangular carpet of three by five squares, with a gold border and a fringe', () => {
    expect(FURNITURE.defaults).toMatchObject({
      kind: 'carpet',
      shape: 'rectangle',
      color: 'red',
      pattern: 'border',
      fringe: true,
    });
    expect(FURNITURE.spec(FURNITURE.defaults)).toMatchObject({
      name: 'Carpet',
      width: 3,
      height: 5,
      round: false,
      image: true,
      overhead: false,
      blocksVision: false,
      color: CLOTH['red'].color,
    });
  });

  it('makes a round carpet as wide as it is long, without a fringe', () => {
    const settings = { ...FURNITURE.defaults, shape: 'round', width: 4, length: 9 };
    expect(FURNITURE.spec(settings)).toMatchObject({
      name: 'Round carpet',
      width: 4,
      height: 4,
      round: true,
    });
    expect(carpetOf(settings, 1).fringe).toBe(false);
    const shown = FURNITURE.fields.filter((f) => !f.showIf || f.showIf(settings)).map((f) => f.key);
    expect(shown).not.toContain('length');
    expect(shown).not.toContain('fringe');
  });

  it('shows the pattern settings the pattern has', () => {
    const shown = (pattern: string) =>
      FURNITURE.fields
        .filter((f) => !f.showIf || f.showIf({ ...FURNITURE.defaults, pattern }))
        .map((f) => f.key);
    expect(shown('plain')).not.toContain('patternColor');
    expect(shown('border')).toEqual(expect.arrayContaining(['patternColor', 'borderWidth']));
    expect(shown('border')).not.toContain('bandInset');
    expect(shown('band')).toEqual(expect.arrayContaining(['bandInset', 'bandWidth']));
    expect(shown('band')).not.toContain('borderWidth');
    expect(shown('both')).toEqual(expect.arrayContaining(['borderWidth', 'bandInset']));
  });

  it('keeps every colour matte: never bright', () => {
    for (const cloth of Object.values(CLOTH)) {
      const [r, g, b] = channels(cloth.color);
      expect(Math.max(r, g, b), cloth.label).toBeLessThan(225);
    }
  });

  it('keeps its kind, shape and size above the line, and picks the rest at Randomize', () => {
    expect(FURNITURE.randomizable).toBe(true);
    expect(FURNITURE.fields.filter((f) => f.fixed).map((f) => f.key)).toEqual([
      'kind',
      'shape',
      'width',
      'length',
    ]);
  });

  it('draws its shape where it cannot draw pixel by pixel', () => {
    const settings = FURNITURE.defaults;
    const { ctx, calls } = recordingContext(3 * PX_PER_SQUARE, 5 * PX_PER_SQUARE);
    FURNITURE.draw(ctx, settings, 2);
    expect(calls.filter((c) => c.name === 'lineTo').length).toBeGreaterThan(50);
    expect(calls.filter((c) => c.name === 'set fillStyle').map((c) => c.args[0])).toContain(
      CLOTH['red'].color,
    );
  });
});

describe('a carpet', () => {
  it('lies inside its picture, its outline uneven but never past the edge', () => {
    for (const ragged of [0, 0.5, 1]) {
      for (const round of [false, true]) {
        const c = carpet({ ragged, shape: round ? 'round' : 'rectangle', fringe: false }, 7);
        const body = carpetBody(c);
        for (let x = 0; x <= c.width; x += 4) {
          for (const y of [0, c.height]) {
            expect(inside(c, body, x, y), `${ragged} ${round}`).toBeLessThan(0);
          }
        }
        expect(inside(c, body, c.width / 2, c.height / 2)).toBeGreaterThan(0);
      }
    }
  });

  it('is more ragged the more worn its edges', () => {
    const wobble = (ragged: number) => {
      const c = carpet({ ragged, fringe: false }, 5);
      const body = carpetBody(c);
      // Along the left edge, how far in from the straight line the outline lies, and how much that varies.
      const depths = Array.from({ length: 60 }, (_, i) =>
        inside(c, body, body.cx - body.hw + 2, body.cy - body.hh * 0.8 + (i / 60) * body.hh * 1.6),
      );
      return Math.max(...depths) - Math.min(...depths);
    };
    expect(wobble(1)).toBeGreaterThan(wobble(0) * 2);
  });

  it('is transparent beyond it, its cloth colour in the middle, the same for the same seed', () => {
    const c = carpet({ pattern: 'plain', fringe: false });
    const p = small(c);
    expect(at(p, 0, 0)[3]).toBe(0);
    const middle = at(p, Math.floor(p.w / 2), Math.floor(p.h / 2));
    expect(middle[3]).toBe(255);
    expect(apart(middle, channels(CLOTH['red'].color))).toBeLessThan(40);
    expect(carpetPixels(c, p.w, p.h)).toEqual(p.pixels);
    expect(carpetPixels(carpet({ pattern: 'plain', fringe: false }, 4), p.w, p.h)).not.toEqual(
      p.pixels,
    );
  });

  it('is not one flat colour: the light and the weave vary it', () => {
    const p = small(carpet({ pattern: 'plain', fringe: false, unevenness: 1 }));
    const colours = new Set<string>();
    for (let y = Math.floor(p.h * 0.3); y < p.h * 0.7; y++) {
      for (let x = Math.floor(p.w * 0.3); x < p.w * 0.7; x++) {
        colours.add(at(p, x, y).slice(0, 3).join());
      }
    }
    expect(colours.size).toBeGreaterThan(50);
  });

  it("has its border's inner edge about as uneven as its outline, however wide the border", () => {
    const black = channels(CLOTH['black'].color);
    const wine = channels(CLOTH['wine'].color);
    for (const seed of [3, 5, 8]) {
      // A neat carpet with a wide wine border round a black middle, at full size.
      const c = carpet(
        {
          pattern: 'border',
          borderWidth: 0.3,
          fringe: false,
          ragged: 0.1,
          color: 'black',
          patternColor: 'wine',
        },
        seed,
      );
      const w = Math.round(c.width);
      const h = Math.round(c.height);
      const p = { w, pixels: carpetPixels(c, w, h) };
      // Along each row in the middle: where the cloth starts, and where the border gives way to the middle (found
      // from the middle out, so the darker hem at the outline is not taken for the middle's colour).
      const outer: number[] = [];
      const inner: number[] = [];
      for (let y = Math.floor(h * 0.3); y < h * 0.7; y++) {
        let o = 0;
        while (o < w / 2 && at(p, o, y)[3] <= 128) {
          o++;
        }
        let x = Math.floor(w / 2);
        while (x > 0 && apart(at(p, x, y), black) < apart(at(p, x, y), wine)) {
          x--;
        }
        outer.push(o);
        inner.push(x);
      }
      const spread = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
      expect(spread(inner), `seed ${seed}`).toBeLessThanOrEqual(spread(outer) * 1.5 + 1);
    }
  });

  describe('leather', () => {
    /** A cushion of saddle leather, or of cloth of the same colour. */
    const cushion = (more: Partial<Carpet> = {}): Carpet => ({
      round: false,
      width: 80,
      height: 80,
      main: '#86552f',
      pattern: 'plain',
      patternColor: '#b8933f',
      borderWidth: 0.05,
      bandInset: 0.1,
      bandWidth: 0.03,
      fringe: false,
      fringeColor: '#86552f',
      unevenness: 0.3,
      ragged: 0,
      grain: 0.5,
      corner: 6,
      puff: 0.6,
      seed: 4,
      leather: true,
      ...more,
    });
    /** The brightness of each pixel of the cushion (red, green and blue added), from the darkest up. */
    const brightness = (c: Carpet) => {
      const p = carpetPixels(c, c.width, c.height);
      const values: number[] = [];
      for (let k = 0; k < p.length; k += 4) {
        if (p[k + 3] === 255) {
          values.push(p[k] + p[k + 1] + p[k + 2]);
        }
      }
      return values.sort((a, b) => a - b);
    };
    const share = (values: number[], at: number) => values[Math.floor(values.length * at)];

    it('shines where it tilts towards the light, as matte cloth does not; duller, worn', () => {
      /** How far its brightest above its middling brightness. */
      const highlight = (c: Carpet) => {
        const values = brightness(c);
        return share(values, 0.99) - share(values, 0.5);
      };
      expect(highlight(cushion())).toBeGreaterThan(highlight(cushion({ leather: false })) + 50);
      expect(highlight(cushion({ ragged: 0.9 }))).toBeLessThan(highlight(cushion()));
    });

    it('is creased the more worn: more of it darker than its own colour, in its wrinkles', () => {
      // In its middle, away from the shaded slopes of its edges.
      const creased = (c: Carpet) => {
        const p = carpetPixels(c, c.width, c.height);
        const values: number[] = [];
        for (let y = 24; y < 56; y++) {
          for (let x = 24; x < 56; x++) {
            const k = (y * c.width + x) * 4;
            values.push(p[k] + p[k + 1] + p[k + 2]);
          }
        }
        values.sort((a, b) => a - b);
        const median = share(values, 0.5);
        return values.filter((v) => v < median * 0.8).length / values.length;
      };
      expect(creased(cushion({ ragged: 0.9 }))).toBeGreaterThan(creased(cushion()) + 0.03);
    });

    it('is pebbled, even at its finest, where cloth is smooth; its pebbles larger the grainier', () => {
      /** How much a pixel differs from the one so far to its right, on average, in the middle of a flat piece. */
      const apart = (c: Carpet, distance: number) => {
        const p = carpetPixels(c, c.width, c.height);
        let sum = 0;
        let count = 0;
        for (let y = 20; y < 60; y++) {
          for (let x = 20; x < 60; x++) {
            sum += Math.abs(p[(y * c.width + x) * 4] - p[(y * c.width + x + distance) * 4]);
            count++;
          }
        }
        return sum / count;
      };
      const flat = (grain: number, leather = true) =>
        cushion({ unevenness: 0, puff: 0, grain, leather });
      expect(apart(flat(0), 1)).toBeGreaterThan(apart(flat(0, false), 1) * 5);
      // Larger pebbles: neighbouring pixels more alike, as on one pebble, than pixels two apart.
      const alike = (grain: number) => apart(flat(grain), 1) / apart(flat(grain), 2);
      expect(alike(1)).toBeLessThan(alike(0) - 0.1);
      expect(carpetPixels(cushion(), 80, 80)).toEqual(carpetPixels(cushion(), 80, 80));
    });
  });

  it('is grainier the coarser: its colour varies more from pixel to pixel', () => {
    /** How much each pixel differs from the next, on average, in the middle of the cloth. */
    const roughness = (grain: number) => {
      const p = small(carpet({ pattern: 'plain', fringe: false, unevenness: 0, grain }));
      let sum = 0;
      let count = 0;
      for (let y = Math.floor(p.h * 0.3); y < p.h * 0.7; y++) {
        for (let x = Math.floor(p.w * 0.3); x < p.w * 0.7; x++) {
          sum += Math.abs(at(p, x, y)[0] - at(p, x + 1, y)[0]);
          count++;
        }
      }
      return sum / count;
    };
    expect(roughness(0)).toBeLessThan(roughness(0.5));
    expect(roughness(0.5)).toBeLessThan(roughness(1));
    expect(FURNITURE.defaults['grain']).toBe(0.5);
    expect(FURNITURE.fields.find((f) => f.key === 'grain')).toMatchObject({
      type: 'slider',
      bottom: 'Smooth',
      top: 'Coarse',
    });
  });

  it('has its border at the edge and its band a little inside, in the pattern colour', () => {
    const gold = channels(CLOTH['gold'].color);
    const red = channels(CLOTH['red'].color);
    const across = (pattern: string) => {
      const c = carpet({
        pattern,
        borderWidth: 0.12,
        bandInset: 0.25,
        bandWidth: 0.08,
        fringe: false,
        ragged: 0,
      });
      const p = small(c);
      const y = Math.floor(p.h / 2);
      // From the left edge in to the middle: is each pixel nearer gold or red?
      return Array.from({ length: Math.floor(p.w / 2) }, (_, x) => at(p, x, y))
        .filter((px) => px[3] === 255)
        .map((px) => (apart(px, gold) < apart(px, red) ? 'g' : 'r'))
        .join('');
    };
    expect(across('plain')).toMatch(/^r+$/);
    expect(across('border')).toMatch(/^g+r+$/);
    expect(across('band')).toMatch(/^r+g+r+$/);
    expect(across('both')).toMatch(/^g+r+g+r+$/);
  });

  it('has a fringe of many thin strands on its two short ends only, bent every way, crossing', () => {
    const c = carpet({ width: 3, length: 5 });
    const body = carpetBody(c);
    expect(body.fringeAcross).toBe(false);
    const strands = fringeStrands(c, body);
    expect(strands.length).toBeGreaterThan(80);
    expect(fringeStrands(c, body)).toEqual(strands);
    for (const s of strands) {
      // Rooted under the cloth's top or bottom end, reaching out past it, within the picture.
      expect(Math.abs(s.from.y - body.cy)).toBeLessThan(body.hh);
      expect(Math.abs(s.to.y - body.cy)).toBeGreaterThan(body.hh);
      for (const p of [s.from, s.control, s.to]) {
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x).toBeLessThanOrEqual(c.width);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeLessThanOrEqual(c.height);
      }
      expect(s.width).toBeLessThan(3);
    }
    // Bent: many tips swung well aside from their roots, both ways.
    const swings = strands.map((s) => s.to.x - s.from.x);
    expect(swings.filter((d) => d > body.fringe * 0.3).length).toBeGreaterThan(10);
    expect(swings.filter((d) => d < -body.fringe * 0.3).length).toBeGreaterThan(10);
    // Crossing: some strands' straight spans cross another's.
    const crosses = (a: (typeof strands)[number], b: (typeof strands)[number]) => {
      const side = (
        p: { x: number; y: number },
        q: { x: number; y: number },
        r: { x: number; y: number },
      ) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
      return (
        side(a.from, a.to, b.from) !== side(a.from, a.to, b.to) &&
        side(b.from, b.to, a.from) !== side(b.from, b.to, a.to)
      );
    };
    let crossings = 0;
    for (let i = 0; i < strands.length; i++) {
      for (let j = i + 1; j < strands.length; j++) {
        crossings += crosses(strands[i], strands[j]) ? 1 : 0;
      }
    }
    expect(crossings).toBeGreaterThan(20);
    // A wide carpet has it on its left and right ends; none without a fringe, or on a round one.
    expect(carpetBody(carpet({ width: 5, length: 3 })).fringeAcross).toBe(true);
    expect(fringeStrands(carpet({ fringe: false }), carpetBody(carpet({ fringe: false })))).toEqual(
      [],
    );
    const round = carpet({ shape: 'round' });
    expect(fringeStrands(round, carpetBody(round))).toEqual([]);
  });

  it('has fewer strands, and more of them short, the more worn the carpet', () => {
    const strands = (ragged: number) => {
      const c = carpet({ width: 3, length: 5, ragged }, 8);
      const body = carpetBody(c);
      const list = fringeStrands(c, body);
      // How far each reaches past the cloth's end.
      const reach = list.map((s) => Math.abs(s.to.y - body.cy) - body.hh);
      return {
        count: list.length,
        short: reach.filter((r) => r < body.fringe * 0.5).length / list.length,
      };
    };
    const neat = strands(0);
    const worn = strands(1);
    expect(worn.count).toBeLessThan(neat.count * 0.8);
    expect(worn.short).toBeGreaterThan(neat.short + 0.15);
  });

  it('draws the fringe under the cloth: its strands first, each with a darker edge', () => {
    const { ctx, calls } = recordingContext(3 * PX_PER_SQUARE, 5 * PX_PER_SQUARE);
    FURNITURE.draw(ctx, FURNITURE.defaults, 3);
    const curves = calls.filter((c) => c.name === 'quadraticCurveTo').length;
    const c = carpet({}, 3);
    expect(curves).toBe(fringeStrands(c, carpetBody(c)).length * 2);
    const firstCurve = calls.findIndex((c) => c.name === 'quadraticCurveTo');
    const cloth = calls.findIndex(
      (c) => c.name === 'set fillStyle' && c.args[0] === CLOTH['red'].color,
    );
    expect(firstCurve).toBeLessThan(cloth);
  });
});
