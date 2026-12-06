import { describe, expect, it } from 'vitest';
import { furniturePiece } from '../../testing/furniture-piece';
import { recordingContext } from '../../testing/recording-context';
import { channels, PX_PER_SQUARE, randomized, Settings } from './object-generator';
import { carpetOf, FURNITURE, furnitureOfTable, migratedFurniture, tableOf } from './furniture';
import { Carpet, CLOTH, fringeStrands, heapStrands } from './carpets';
import { carpetPixels } from './carpet-pixels';
import { heapBend, heapLayers, heapOf, heapTop } from './carpet-heap';
import { carpetBody, foldsAt, inside } from './carpet-shape';
import { cornerFold, Fold, foldCorner, foldWithin, pastFold, turnedOver } from './carpet-fold';
import { random } from './noise';
import { TABLES } from './tables';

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

/** How far apart two colors are, channel by channel at most. */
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

  it('keeps every color matte: never bright', () => {
    for (const cloth of Object.values(CLOTH)) {
      const [r, g, b] = channels(cloth.color);
      expect(Math.max(r, g, b), cloth.label).toBeLessThan(225);
    }
  });

  it('keeps its kind, shape, size and how a carpet lies above the line, and picks the rest at Randomize', () => {
    expect(FURNITURE.randomizable).toBe(true);
    expect(FURNITURE.fields.filter((f) => f.fixed).map((f) => f.key)).toEqual([
      'kind',
      'chairType',
      'bedType',
      'shape',
      'width',
      'length',
      'tableWidth',
      'tableDepth',
      'lies',
    ]);
    // All of them first, so the line falls after them; the kind and its types before the rest.
    expect(FURNITURE.fields.slice(0, 9).every((f) => f.fixed)).toBe(true);
    expect(FURNITURE.fields.filter((f) => f.leading).map((f) => f.key)).toEqual([
      'kind',
      'chairType',
      'bedType',
    ]);
    const picked = { ...FURNITURE.defaults, ...furniturePiece('throne'), tableWidth: 3 };
    const next = randomized(FURNITURE, picked, new Set(), () => 0.999);
    for (const { key } of FURNITURE.fields.filter((f) => f.fixed)) {
      expect(next[key], key).toBe(picked[key as keyof typeof picked]);
    }
    expect(next['tableMessiness']).toBe(1);
  });

  it('is picked by kind, and by type where a kind has more than one', () => {
    const labels = (key: string) => {
      const field = FURNITURE.fields.find((f) => f.key === key);
      return field?.type === 'select' ? field.options.map((o) => o.label) : [];
    };
    expect(labels('kind')).toEqual(['Carpets', 'Chairs', 'Tables', 'Beds']);
    expect(labels('chairType')).toEqual(['Chair', 'Stool', 'High seat', 'Throne']);
    expect(labels('bedType')).toEqual([
      'Single bed',
      'Double bed',
      'Four-poster',
      'Bunk bed',
      'Cot',
      'Straw pallet',
      'Bedroll',
    ]);
    const types = (kind: string) =>
      FURNITURE.fields
        .filter((f) => f.label === 'Type' && f.showIf!({ ...FURNITURE.defaults, kind }))
        .map((f) => f.key);
    expect(types('carpet')).toEqual([]);
    expect(types('chair')).toEqual(['chairType']);
    expect(types('table')).toEqual([]);
    expect(types('bed')).toEqual(['bedType']);
  });

  it('keeps the type of each kind, and gives the piece its size when its kind or type is picked', () => {
    let s: Settings = { ...FURNITURE.defaults };
    const pick = (key: string, value: string) => {
      s = FURNITURE.adjust!(key, { ...s, [key]: value });
      const { name, width, height } = FURNITURE.spec(s);
      return [name, width, height];
    };
    expect(pick('kind', 'chair')).toEqual(['Chair', 0.6, 0.6]);
    expect(pick('chairType', 'throne')).toEqual(['Throne', 1.6, 1.8]);
    expect(pick('kind', 'bed')).toEqual(['Bed', 1, 2]);
    expect(pick('bedType', 'bunk')).toEqual(['Bunk bed', 1.2, 2]);
    expect(pick('kind', 'table')).toEqual(['Table', 2, 1]);
    expect(pick('kind', 'chair')).toEqual(['Throne', 1.6, 1.8]);
    expect(pick('kind', 'carpet')).toEqual(['Carpet', 3, 5]);
    // A size changed stays when anything else is.
    s = { ...s, width: 7 };
    expect(pick('color', 'blue')).toEqual(['Carpet', 7, 5]);
  });

  it.each(['constructor', 'toString', 'sofa'])('draws something for a kind or type %s', (name) => {
    for (const settings of [
      { kind: name },
      { kind: 'chair', chairType: name },
      { kind: 'bed', bedType: name },
    ]) {
      const all: Settings = Object.assign({}, FURNITURE.defaults, settings);
      const { ctx, calls } = recordingContext(5 * PX_PER_SQUARE, 5 * PX_PER_SQUARE);
      FURNITURE.draw(ctx, all, 2);
      expect(calls.length).toBeGreaterThan(0);
      expect(['Carpet', 'Chair', 'Bed']).toContain(FURNITURE.spec(all).name);
    }
  });

  describe('a table', () => {
    const own = [
      'tableWidth',
      'tableDepth',
      'wood',
      'cloth',
      'things',
      'lighting',
      'chairs',
      'tableMessiness',
    ];
    const shown = (more: Settings) =>
      FURNITURE.fields
        .filter((f) => !f.showIf || f.showIf({ ...FURNITURE.defaults, ...more }))
        .map((f) => f.key);

    it('has the settings of the tables, with their limits, and none of the other furniture', () => {
      expect(shown({ kind: 'table' })).toEqual(['kind', 'shape', ...own]);
      expect(shown({ kind: 'table', shape: 'round' })).not.toContain('tableDepth');
      for (const piece of ['carpet', 'throne', 'stool', 'fourPoster']) {
        expect(shown(furniturePiece(piece)).filter((key) => own.includes(key))).toEqual([]);
      }
      expect(FURNITURE.fields.find((f) => f.key === 'tableWidth')).toMatchObject({
        label: 'Width (squares)',
        min: 0.5,
        max: 8,
        step: 0.5,
      });
      expect(FURNITURE.defaults).toMatchObject({ tableMessiness: 0.5, messiness: 0.2 });
    });

    it('is drawn as the tables are, the same design for the same seed', () => {
      const table: Settings = {
        ...TABLES.defaults,
        shape: 'round',
        width: 3,
        wood: 'walnut',
        cloth: true,
        things: true,
        lighting: 'candles',
        chairs: true,
        messiness: 0.7,
      };
      const settings = { ...FURNITURE.defaults, ...furnitureOfTable(table) };
      expect(tableOf(settings)).toEqual(table);
      const spec = TABLES.spec(table);
      expect(FURNITURE.spec(settings)).toEqual(spec);
      const drawn = (draw: typeof TABLES.draw, s: Settings) => {
        const { ctx, calls } = recordingContext(
          spec.width * PX_PER_SQUARE,
          spec.height * PX_PER_SQUARE,
        );
        draw(ctx, s, 5);
        return calls;
      };
      expect(drawn(FURNITURE.draw, settings)).toEqual(drawn(TABLES.draw, table));
    });

    it('comes as furniture from the settings of the tab the tables had', () => {
      expect(
        furnitureOfTable({ shape: 'round', width: 4, height: 2, messiness: 0.9, wood: 'pine' }),
      ).toEqual({
        kind: 'table',
        shape: 'round',
        tableWidth: 4,
        tableDepth: 2,
        tableMessiness: 0.9,
        wood: 'pine',
      });
      // As tables without every setting were drawn: by their defaults.
      expect(tableOf(furnitureOfTable({ width: 4 }))).toEqual({ width: 4 });
    });
  });

  it('comes from settings saved when every piece was a kind', () => {
    expect(migratedFurniture({ kind: 'throne', width: 2 })).toEqual({
      kind: 'chair',
      chairType: 'throne',
      width: 2,
    });
    expect(migratedFurniture({ kind: 'bunk' })).toEqual({ kind: 'bed', bedType: 'bunk' });
    // Those whose kind is one still, and any others, as they are.
    for (const settings of [
      { kind: 'chair' },
      { kind: 'bed', bedType: 'cot' },
      { kind: 'carpet' },
      { kind: 'table' },
      { kind: 'constructor' },
      { kind: 3 },
      {},
    ] as Settings[]) {
      expect(migratedFurniture(settings)).toEqual(settings);
    }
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

  it('is transparent beyond it, its cloth color in the middle, the same for the same seed', () => {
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

  it('is not one flat color: the light and the weave vary it', () => {
    const p = small(carpet({ pattern: 'plain', fringe: false, unevenness: 1 }));
    const colors = new Set<string>();
    for (let y = Math.floor(p.h * 0.3); y < p.h * 0.7; y++) {
      for (let x = Math.floor(p.w * 0.3); x < p.w * 0.7; x++) {
        colors.add(at(p, x, y).slice(0, 3).join());
      }
    }
    expect(colors.size).toBeGreaterThan(50);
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
      // from the middle out, so the darker hem at the outline is not taken for the middle's color).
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
    // Three whole carpets drawn at full size: over the default 5 s on CI with coverage.
  }, 30_000);

  describe('leather', () => {
    /** A cushion of saddle leather, or of cloth of the same color. */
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

    it('is creased the more worn: more of it darker than its own color, in its wrinkles', () => {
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

  it('is grainier the coarser: its color varies more from pixel to pixel', () => {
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

  it('has its border at the edge and its band a little inside, in the pattern color', () => {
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

describe('a messy cloth', () => {
  /** A plain blanket as a single bed's is. */
  const blanket = (more: Partial<Carpet> = {}): Carpet => ({
    round: false,
    width: 136,
    height: 172,
    main: CLOTH['blue'].color,
    pattern: 'plain',
    patternColor: CLOTH['gold'].color,
    borderWidth: 0.08,
    bandInset: 0.14,
    bandWidth: 0.03,
    fringe: false,
    fringeColor: CLOTH['cream'].color,
    unevenness: 0.85,
    ragged: 0.1,
    grain: 0,
    corner: 4,
    puff: 0.12,
    seed: 3,
    ...more,
  });
  /** Each pixel's brightness (red, green and blue added) and place, well inside the cloth. */
  const pixelsOf = (c: Carpet) => {
    const p = carpetPixels(c, c.width, c.height);
    const found: { x: number; y: number; bright: number }[] = [];
    for (let y = Math.floor(c.height * 0.15); y < c.height * 0.85; y++) {
      for (let x = Math.floor(c.width * 0.15); x < c.width * 0.85; x++) {
        const k = (y * c.width + x) * 4;
        if (p[k + 3] === 255) {
          found.push({ x, y, bright: p[k] + p[k + 1] + p[k + 2] });
        }
      }
    }
    return found.sort((a, b) => a.bright - b.bright);
  };
  const share = <T>(values: T[], at: number) => values[Math.floor(values.length * at)];

  describe('crumpled', () => {
    it('has deep folds: far more light and shade across it than a cloth lying flat', () => {
      for (const seed of [3, 5, 8]) {
        const spread = (crumple: number) => {
          const values = pixelsOf(blanket({ crumple, seed }));
          return share(values, 0.95).bright - share(values, 0.05).bright;
        };
        expect(spread(1), `seed ${seed}`).toBeGreaterThan(spread(0) * 3);
        expect(spread(0.5), `seed ${seed}`).toBeGreaterThan(spread(0) * 1.5);
      }
    });

    it('is darkest beside its folds, in their shade and hollows, not where it lies flat', () => {
      for (const seed of [3, 5, 8]) {
        const c = blanket({ crumple: 1, seed });
        const body = carpetBody(c);
        const short = Math.min(body.hw, body.hh) * 2;
        const values = pixelsOf(c);
        const darkest = values.slice(0, Math.floor(values.length * 0.03));
        // Is there a fold's top within a fold's width?
        const nearFold = (x: number, y: number) => {
          for (let dy = -8; dy <= 8; dy += 2) {
            for (let dx = -8; dx <= 8; dx += 2) {
              if (foldsAt(c, x + dx, y + dy, short) > 0.3) {
                return true;
              }
            }
          }
          return false;
        };
        const beside = darkest.filter((p) => nearFold(p.x, p.y)).length;
        expect(beside / darkest.length, `seed ${seed}`).toBeGreaterThan(0.9);
      }
    });

    it('gathers its outline where its folds reach the edge, never past its picture', () => {
      const wobble = (crumple: number) => {
        const c = blanket({ crumple, seed: 5 });
        const body = carpetBody(c);
        // Along the left edge, how far in from the straight line the outline lies, and how much that varies.
        const depths = Array.from({ length: 60 }, (_, i) =>
          inside(
            c,
            body,
            body.cx - body.hw + 2,
            body.cy - body.hh * 0.8 + (i / 60) * body.hh * 1.6,
          ),
        );
        return Math.max(...depths) - Math.min(...depths);
      };
      expect(wobble(1)).toBeGreaterThan(wobble(0) * 1.5);
      for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
        for (const c of [
          blanket({ crumple: 1, seed }),
          blanket({ crumple: 1, seed, ragged: 1, width: 60, height: 300 }),
          carpet({ unevenness: 1, ragged: 1, fringe: false }, seed),
        ]) {
          const body = carpetBody(c);
          for (let t = 0; t <= 1; t += 0.01) {
            for (const [x, y] of [
              [t * c.width, 0],
              [t * c.width, c.height],
              [0, t * c.height],
              [c.width, t * c.height],
            ]) {
              expect(inside(c, body, x, y), `seed ${seed}`).toBeLessThan(0);
            }
          }
        }
      }
    });

    it('lies as before when not crumpled', () => {
      expect(carpetPixels(blanket({ crumple: 0 }), 68, 86)).toEqual(
        carpetPixels(blanket(), 68, 86),
      );
    });

    it('comes on a carpet past half way to Rumpled', () => {
      expect(carpet({ unevenness: 0.4 }).crumple).toBe(0);
      expect(carpet({ unevenness: 0.5 }).crumple).toBe(0);
      expect(carpet({ unevenness: 0.75 }).crumple).toBeCloseTo(0.5 ** 1.3, 9);
      expect(carpet({ unevenness: 1 }).crumple).toBe(1);
      expect(FURNITURE.fields.find((f) => f.key === 'unevenness')?.title).toContain(
        'crumpled in deep folds',
      );
    });
  });

  describe('turned back', () => {
    const LINEN = '#e6e1d4';
    /** The blanket with its top right corner thrown back, its underside linen (as a bed's with a sheet is). */
    const thrown = (more: Partial<Carpet> = {}, fold: Partial<Fold> = {}): Carpet => {
      const c = blanket(more);
      return {
        ...c,
        fold: { ...foldCorner(1, c.width * 0.8, 0, c.width, c.height), underside: LINEN, ...fold },
      };
    };
    const pixel = (c: Carpet, p: Uint8ClampedArray, x: number, y: number) => {
      const k = (Math.round(y) * c.width + Math.round(x)) * 4;
      return [...p.slice(k, k + 4)];
    };
    /** Points well inside the part turned over: within the cloth, past the fold's line. */
    const turnedPart = (c: Carpet) => {
      const body = carpetBody(c);
      const found: { x: number; y: number }[] = [];
      for (let y = 0; y < c.height; y += 3) {
        for (let x = 0; x < c.width; x += 3) {
          if (pastFold(c.fold!, x, y) > 6 && inside(c, body, x, y) > 6) {
            found.push({ x, y });
          }
        }
      }
      return found;
    };

    it('leaves nothing where the cloth was turned from, and lays it over the rest, underside up', () => {
      for (const crumple of [0, 1]) {
        const c = thrown({ crumple });
        const p = carpetPixels(c, c.width, c.height);
        // Blue, or the neutral linen (however lit, its blue no stronger than its red).
        const blueness = (color: number[]) => color[2] - color[0];
        const part = turnedPart(c);
        expect(part.length).toBeGreaterThan(100);
        for (const { x, y } of part) {
          expect(pixel(c, p, x, y)[3]).toBe(0);
          // Turned over: the flap there, linen.
          const over = turnedOver(c.fold!, x, y);
          const color = pixel(c, p, over.x, over.y);
          expect(color[3]).toBe(255);
          expect(blueness(color)).toBeLessThan(10);
        }
        // Below the flap, the blanket as it is.
        expect(blueness(pixel(c, p, c.width / 2, c.height * 0.9))).toBeGreaterThan(30);
      }
    });

    it("shows the cloth's own underside, a little darker, its pattern through it, with no color of its own", () => {
      const c = thrown(
        { unevenness: 0, puff: 0, pattern: 'border', borderWidth: 0.12, ragged: 0 },
        { underside: undefined },
      );
      const p = carpetPixels(c, c.width, c.height);
      const body = carpetBody(c);
      const short = Math.min(body.hw, body.hh) * 2;
      const gold = channels(CLOTH['gold'].color);
      const blue = channels(CLOTH['blue'].color);
      const bright = (color: number[]) => color[0] + color[1] + color[2];
      let flap = 0;
      let flapCount = 0;
      for (const point of turnedPart(c)) {
        const d = inside(c, body, point.x, point.y);
        const over = turnedOver(c.fold!, point.x, point.y);
        const color = pixel(c, p, over.x, over.y);
        if (d < short * 0.08) {
          // Its border, turned over with it.
          expect(apart(color, gold)).toBeLessThan(apart(color, blue));
        } else if (d > short * 0.16) {
          flap += bright(color);
          flapCount++;
        }
      }
      // The blanket below the flap (and above its border), lying as it is.
      const flat = bright(pixel(c, p, c.width / 2, c.height * 0.82));
      expect(flapCount).toBeGreaterThan(20);
      expect(flap / flapCount).toBeLessThan(flat * 0.95);
      expect(flap / flapCount).toBeGreaterThan(flat * 0.7);
    });

    it("shades the cloth beside the flap's edge, away from the light", () => {
      const c = thrown({ unevenness: 0, puff: 0 }, { underside: undefined });
      const p = carpetPixels(c, c.width, c.height);
      const body = carpetBody(c);
      const bright = (x: number, y: number) => {
        const color = pixel(c, p, x, y);
        return color[0] + color[1] + color[2];
      };
      /** Whether the flap lies at (x, y): on this side of the line, turned over from the cloth. */
      const onFlap = (x: number, y: number) => {
        const from = turnedOver(c.fold!, x, y);
        return pastFold(c.fold!, x, y) <= 0 && inside(c, body, from.x, from.y) > 0;
      };
      // The cloth just past the flap's edge, the flap between it and the light; and the same further on.
      let beside = 0;
      let away = 0;
      let count = 0;
      for (let y = 0; y < c.height - 30; y++) {
        for (let x = 0; x < c.width; x++) {
          const shaded = !onFlap(x, y) && onFlap(x - 1.4, y - 2) && inside(c, body, x, y) > 8;
          if (shaded && !onFlap(x, y + 20) && inside(c, body, x, y + 20) > 8) {
            beside += bright(x, y);
            away += bright(x, y + 20);
            count++;
          }
        }
      }
      expect(count).toBeGreaterThan(20);
      expect(beside).toBeLessThan(away * 0.9);
    });

    it('turned under another cloth, is only cut along its line', () => {
      const c = thrown({}, { hidden: true, underside: undefined });
      const p = carpetPixels(c, c.width, c.height);
      const blue = channels(CLOTH['blue'].color);
      for (const { x, y } of turnedPart(c)) {
        expect(pixel(c, p, x, y)[3]).toBe(0);
        const over = turnedOver(c.fold!, x, y);
        const color = pixel(c, p, over.x, over.y);
        expect(apart(color, blue)).toBeLessThan(40);
      }
    });

    it('keeps what it turns over within the picture, turning less and then less of it', () => {
      const rand = random(17);
      const w = 120;
      const h = 170;
      for (let i = 0; i < 200; i++) {
        const fold = foldWithin(
          { x: rand() * w, y: rand() * h, angle: (rand() * 2 - 1) * Math.PI },
          w,
          h,
        );
        for (const [x, y] of [
          [0, 0],
          [w, 0],
          [0, h],
          [w, h],
        ]) {
          if (pastFold(fold, x, y) > 0) {
            const over = turnedOver(fold, x, y);
            expect(over.x).toBeGreaterThanOrEqual(-0.5);
            expect(over.x).toBeLessThanOrEqual(w + 0.5);
            expect(over.y).toBeGreaterThanOrEqual(-0.5);
            expect(over.y).toBeLessThanOrEqual(h + 0.5);
          }
        }
      }
      // One that fits is kept as it is; one that would not is turned less first.
      const fits = { x: 60, y: 30, angle: -Math.PI / 2 };
      expect(foldWithin(fits, w, h)).toEqual(fits);
      const tilted = foldWithin({ x: 60, y: 70, angle: -Math.PI / 2 + 0.8 }, w, h, -Math.PI / 2);
      expect(Math.abs(tilted.angle + Math.PI / 2)).toBeLessThan(0.8);
    });

    it('turns over a corner on a carpet that lies so, its fringe with it, on top', () => {
      expect(carpet().fold).toBeUndefined();
      const field = FURNITURE.fields.find((f) => f.key === 'lies')!;
      expect(field.type === 'select' && field.options.map((o) => o.label)).toEqual([
        'Flat',
        'Corner turned over',
        'Thrown in a heap',
      ]);
      expect(FURNITURE.defaults['lies']).toBe('flat');
      for (const seed of [1, 2, 3, 4, 5, 6]) {
        const c = carpet({ lies: 'corner' }, seed);
        expect(c.fold).toEqual(cornerFold(false, c.width, c.height, seed));
        // One corner of the picture turned over, landing within it.
        const turned = [
          [0, 0],
          [c.width, 0],
          [0, c.height],
          [c.width, c.height],
        ].filter(([x, y]) => pastFold(c.fold!, x, y) > 0);
        expect(turned).toHaveLength(1);
        const round = carpet({ lies: 'corner', shape: 'round' }, seed);
        expect(round.fold).toEqual(cornerFold(true, round.width, round.height, seed));
      }
      // The strands of the corner turned over drawn after the cloth, turned over onto it.
      const c = carpet({ lies: 'corner', fringe: true }, 2);
      const { ctx, calls } = recordingContext(3 * PX_PER_SQUARE, 5 * PX_PER_SQUARE);
      FURNITURE.draw(ctx, { ...FURNITURE.defaults, lies: 'corner', fringe: true }, 2);
      const strands = fringeStrands(c, carpetBody(c));
      const turnedStrands = strands.filter((s) => pastFold(c.fold!, s.from.x, s.from.y) > 0);
      expect(turnedStrands.length).toBeGreaterThan(5);
      const cloth = calls.findIndex(
        (call) => call.name === 'set fillStyle' && call.args[0] === CLOTH['red'].color,
      );
      const after = calls.slice(cloth).filter((call) => call.name === 'quadraticCurveTo');
      expect(after).toHaveLength(turnedStrands.length * 2);
      for (const call of after) {
        const [, , x, y] = call.args as number[];
        expect(pastFold(c.fold!, x, y)).toBeLessThanOrEqual(c.width * 0.02);
      }
    });
  });

  describe('in a heap', () => {
    const heaped = (more: Settings = {}, seed = 3) =>
      carpet({ lies: 'heap', width: 2, length: 2.5, ...more }, seed);
    const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];

    it('is the carpet, half as large again, folded over itself until it lies within its picture', () => {
      for (const seed of SEEDS) {
        const c = heaped({}, seed);
        expect(c.heap).toBe(true);
        const heap = heapOf(c);
        expect(heap.rug.width, `seed ${seed}`).toBeGreaterThan(c.width * 1.15);
        expect(heap.folds.length, `seed ${seed}`).toBeGreaterThanOrEqual(3);
        // Each corner of the flat carpet, folded as the heap is, lies well within the picture.
        const b = heap.body;
        for (const [cx, cy] of [
          [b.cx - b.hw, b.cy - b.hh],
          [b.cx + b.hw, b.cy - b.hh],
          [b.cx - b.hw, b.cy + b.hh],
          [b.cx + b.hw, b.cy + b.hh],
        ]) {
          let p = { x: cx + heap.x, y: cy + heap.y };
          for (const fold of heap.folds) {
            if (pastFold(fold, p.x, p.y) > 0) {
              p = turnedOver(fold, p.x, p.y);
            }
          }
          expect(p.x).toBeGreaterThan(0);
          expect(p.x).toBeLessThan(c.width);
          expect(p.y).toBeGreaterThan(0);
          expect(p.y).toBeLessThan(c.height);
        }
      }
      expect(carpet().heap).toBeUndefined();
    });

    it('shows layers of the carpet over each other, some face down, its border among them; none at the edge', () => {
      const gold = channels(CLOTH['gold'].color);
      const red = channels(CLOTH['red'].color);
      let faceDown = 0;
      for (const seed of SEEDS) {
        const c = heaped({}, seed);
        const heap = heapOf(c);
        const w = Math.round(c.width / 2);
        const h = Math.round(c.height / 2);
        const p = carpetPixels(c, w, h);
        let covered = 0;
        let border = 0;
        const layers = new Set<number>();
        // Cloth all round a pixel, three pixels each way: well inside the heap, away from its outline.
        const within = (i: number, j: number) =>
          [-3, 0, 3].every((dj) =>
            [-3, 0, 3].every((di) => {
              const q = ((j + dj) * w + i + di) * 4 + 3;
              return i + di >= 0 && j + dj >= 0 && i + di < w && j + dj < h && p[q] === 255;
            }),
          );
        for (let j = 0; j < h; j++) {
          for (let i = 0; i < w; i++) {
            const k = (j * w + i) * 4;
            if (i === 0 || j === 0 || i === w - 1 || j === h - 1) {
              expect(p[k + 3], `seed ${seed}`).toBe(0);
            }
            if (p[k + 3] < 255) {
              continue;
            }
            covered++;
            const color = [p[k], p[k + 1], p[k + 2]];
            if (apart(color, gold) < apart(color, red) && within(i, j)) {
              border++;
            }
            const at = heapBend(c, (i + 0.5) * 2, (j + 0.5) * 2);
            const hit = heapTop(heap, at.x, at.y);
            if (hit) {
              layers.add(hit.layer);
              faceDown += hit.up ? 0 : 1;
            }
          }
        }
        // Most of its picture, the rest round it bare.
        expect(covered / (w * h), `seed ${seed}`).toBeGreaterThan(0.25);
        expect(covered / (w * h), `seed ${seed}`).toBeLessThan(0.8);
        expect(layers.size, `seed ${seed}`).toBeGreaterThanOrEqual(3);
        // Its border: on layers well inside it here and there, not only round it.
        expect(border / covered, `seed ${seed}`).toBeGreaterThan(0.02);
      }
      expect(faceDown).toBeGreaterThan(0);
    });

    it('finds its cloth as quickly as it can, but the same as looking everywhere', () => {
      for (const seed of [3, 9, 11]) {
        const c = heaped({}, seed);
        const heap = heapOf(c);
        const open = {
          ...heap,
          bounds: heap.bounds.map(() => ({ left: -1e9, top: -1e9, right: 1e9, bottom: 1e9 })),
        };
        for (let y = 1; y < c.height; y += 3) {
          for (let x = 1; x < c.width; x += 3) {
            expect(heapTop(heap, x, y)).toEqual(heapTop(open, x, y));
            expect(heapLayers(heap, x, y)).toBe(heapLayers(open, x, y));
          }
        }
      }
    });

    it('carries its fringe where its ends are folded, only where they lie on top; and casts a longer shadow', () => {
      const c = heaped({ fringe: true }, 4);
      const heap = heapOf(c);
      const all = fringeStrands(heap.rug, heap.body);
      const shown = heapStrands(c);
      expect(shown.length).toBeGreaterThan(10);
      expect(shown.length).toBeLessThan(all.length);
      for (const strand of shown) {
        for (const point of [strand.from, strand.to]) {
          expect(point.x).toBeGreaterThan(0);
          expect(point.x).toBeLessThan(c.width);
          expect(point.y).toBeGreaterThan(0);
          expect(point.y).toBeLessThan(c.height);
        }
      }
      const blur = (more: Settings) => {
        const { ctx, calls } = recordingContext(3 * PX_PER_SQUARE, 5 * PX_PER_SQUARE);
        FURNITURE.draw(ctx, { ...FURNITURE.defaults, ...more }, 4);
        return calls.find((call) => call.name === 'set shadowBlur')!.args[0] as number;
      };
      expect(blur({ lies: 'heap' })).toBeCloseTo(blur({}) * 4, 6);
    });
  });

  describe('fluffy', () => {
    it("frays its edge into fibres: more of its outline's pixels partly there", () => {
      const fraying = (pile: number) => {
        const c = blanket({ pile, crumple: 0 });
        const p = carpetPixels(c, c.width, c.height);
        let partly = 0;
        for (let k = 3; k < p.length; k += 4) {
          partly += p[k] > 10 && p[k] < 245 ? 1 : 0;
        }
        return partly;
      };
      expect(fraying(1)).toBeGreaterThan(fraying(0) * 2);
      expect(fraying(0.5)).toBeGreaterThan(fraying(0));
    });

    it('softens its folds and the light on them', () => {
      for (const seed of [3, 5, 8]) {
        const spread = (pile: number) => {
          const values = pixelsOf(blanket({ crumple: 0.8, pile, seed }));
          return share(values, 0.95).bright - share(values, 0.05).bright;
        };
        expect(spread(1), `seed ${seed}`).toBeLessThan(spread(0) * 0.85);
      }
    });

    it('is a flat weave as before with no pile; carpets and blankets have the slider', () => {
      expect(carpetPixels(blanket({ pile: 0 }), 68, 86)).toEqual(carpetPixels(blanket(), 68, 86));
      expect(FURNITURE.fields.find((f) => f.key === 'pile')).toMatchObject({
        type: 'slider',
        bottom: 'Flat-woven',
        top: 'Fluffy',
      });
      expect(FURNITURE.defaults['pile']).toBe(0);
      const shown = (kind: string, more: Settings = {}) => {
        const field = FURNITURE.fields.find((f) => f.key === 'pile')!;
        return field.showIf!({ ...FURNITURE.defaults, ...furniturePiece(kind), ...more });
      };
      expect(shown('carpet')).toBe(true);
      expect(shown('doubleBed')).toBe(true);
      expect(shown('doubleBed', { blanketPattern: 'none' })).toBe(false);
      expect(shown('chair')).toBe(false);
      expect(carpet({ pile: 0.6 }).pile).toBe(0.6);
      expect(carpet().pile).toBeUndefined();
    });
  });
});
