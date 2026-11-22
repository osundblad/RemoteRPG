import { describe, expect, it } from 'vitest';
import { random } from './noise';
import { PX_PER_SQUARE, Settings } from './object-generator';
import { lightCount, mugInside, plankCount, TABLES, tableLayout, Thing } from './tables';
import { recordingContext } from '../../testing/recording-context';

const SEEDS = Array.from({ length: 200 }, (_, i) => i * 7919 + 1);

/** The table's settings: its defaults, with these changed. */
const table = (changes: Settings = {}): Settings => ({ ...TABLES.defaults, ...changes });

const kinds = (things: Thing[], kind: Thing['kind']) => things.filter((t) => t.kind === kind);

describe('table planks', () => {
  /** A top wide enough that rounding to whole planks hardly moves the width they get. */
  const breadth = 8 * PX_PER_SQUARE;
  const widths = SEEDS.map((seed) => breadth / plankCount(breadth, seed) / PX_PER_SQUARE);

  it('are between half the old width and the old width, a third of a square', () => {
    for (const width of widths) {
      expect(width).toBeGreaterThanOrEqual(0.33 / 2 - 0.005);
      expect(width).toBeLessThanOrEqual(0.33 + 0.01);
    }
  });

  it('get a new width with each new design, over the whole range', () => {
    expect(Math.min(...widths)).toBeLessThan(0.19);
    expect(Math.max(...widths)).toBeGreaterThan(0.3);
    expect(new Set(widths).size).toBeGreaterThan(10);
  });

  it('keep the same width for the same design', () => {
    for (const seed of SEEDS.slice(0, 10)) {
      expect(plankCount(breadth, seed)).toBe(plankCount(breadth, seed));
    }
  });

  it('are at least two on a narrow top', () => {
    for (const seed of SEEDS) {
      expect(plankCount(PX_PER_SQUARE * 0.2, seed)).toBe(2);
    }
  });

  it('are drawn as many as the design picks, across the top only, with chairs too', () => {
    for (const chairs of [false, true]) {
      for (const seed of SEEDS.slice(0, 10)) {
        const settings = table({ width: 3, height: 2, chairs });
        const w = 3 * PX_PER_SQUARE;
        const h = 2 * PX_PER_SQUARE;
        const { ctx, calls } = recordingContext(w, h);
        TABLES.draw(ctx, settings, seed);
        // Each plank is a rectangle the top's length, running along its longer side.
        const planks = calls.filter(
          (c) => c.name === 'fillRect' && c.args[2] === w && (c.args[3] as number) < h,
        );
        expect(planks).toHaveLength(plankCount(h, seed));
      }
    }
  });
});

describe('table chairs', () => {
  it('make the object larger, the top keeping the width and depth set', () => {
    for (const shape of ['rectangle', 'round']) {
      const without = TABLES.spec(table({ shape, width: 3, height: 2 }));
      const withChairs = TABLES.spec(table({ shape, width: 3, height: 2, chairs: true }));
      expect(withChairs.width).toBeCloseTo(without.width + 0.6);
      expect(withChairs.height).toBeCloseTo(without.height + 0.6);
      const layout = tableLayout(table({ shape, width: 3, height: 2, chairs: true }), 1);
      expect(layout.top.w).toBe(3 * PX_PER_SQUARE);
      expect(layout.top.h).toBe((shape === 'round' ? 3 : 2) * PX_PER_SQUARE);
      expect(layout.w).toBeCloseTo(withChairs.width * PX_PER_SQUARE);
      expect(layout.h).toBeCloseTo(withChairs.height * PX_PER_SQUARE);
    }
  });

  it('can be had on the smallest table, one a side', () => {
    expect(TABLES.fields.find((f) => f.key === 'chairs')?.showIf).toBeUndefined();
    const layout = tableLayout(table({ width: 0.5, height: 0.5, chairs: true }), 1);
    expect(layout.seats).toHaveLength(4);
  });

  /** The share of chairs pushed in, over many designs. */
  const pushedShare = (things: boolean) => {
    const seats = SEEDS.flatMap(
      (seed) => tableLayout(table({ width: 3, height: 2, chairs: true, things }), seed).seats,
    );
    return seats.filter((s) => s.pushed).length / seats.length;
  };

  it('are now and then pushed in, very often when nothing is on the table', () => {
    const dressed = pushedShare(true);
    const bare = pushedShare(false);
    expect(dressed).toBeGreaterThan(0.15);
    expect(dressed).toBeLessThan(0.45);
    expect(bare).toBeGreaterThan(0.75);
  });

  it('pushed in, have their seat under the top and their back outside it', () => {
    for (const seed of SEEDS.slice(0, 20)) {
      const layout = tableLayout(table({ width: 3, height: 2, chairs: true }), seed);
      const { margin, w, h } = layout;
      for (const seat of layout.seats) {
        const under =
          seat.x > margin && seat.x < w - margin && seat.y > margin && seat.y < h - margin;
        expect(under).toBe(seat.pushed);
        // The back is on the side away from the table, 0.53 of a chair's depth from its middle.
        const back = 0.53 * 0.3 * PX_PER_SQUARE;
        const bx = seat.x - Math.cos(seat.facing) * back;
        const by = seat.y - Math.sin(seat.facing) * back;
        expect(bx < margin || bx > w - margin || by < margin || by > h - margin).toBe(true);
      }
    }
  });

  it('are drawn before the top, so it covers those pushed in', () => {
    const settings = table({ width: 3, height: 2, chairs: true });
    const seats = tableLayout(settings, 1).seats;
    const { ctx, calls } = recordingContext(3.6 * PX_PER_SQUARE, 2.6 * PX_PER_SQUARE);
    TABLES.draw(ctx, settings, 1);
    // Without dishes or lights, each chair is the only thing turned.
    const turns = calls.flatMap((c, i) => (c.name === 'rotate' ? [i] : []));
    const firstPlank = calls.findIndex((c) => c.name === 'fillRect');
    expect(turns).toHaveLength(seats.length);
    expect(Math.max(...turns)).toBeLessThan(firstPlank);
  });
});

describe('table dishes', () => {
  const layouts = SEEDS.slice(0, 60).map((seed) =>
    tableLayout(table({ width: 3, height: 2, things: true }), seed),
  );

  it('stay on the top without overlapping, cutlery and handles included', () => {
    for (const layout of layouts) {
      const { things, margin, w, h } = layout;
      for (const [i, t] of things.entries()) {
        expect(t.x - t.room).toBeGreaterThan(margin);
        expect(t.x + t.room).toBeLessThan(w - margin);
        expect(t.y - t.room).toBeGreaterThan(margin);
        expect(t.y + t.room).toBeLessThan(h - margin);
        for (const other of things.slice(i + 1)) {
          expect(Math.hypot(t.x - other.x, t.y - other.y)).toBeGreaterThan(t.room + other.room);
        }
      }
    }
  });

  it('are about as many plates as mugs, though plates need more room', () => {
    const all = layouts.flatMap((l) => l.things);
    const plates = kinds(all, 'plate').length;
    const mugs = kinds(all, 'mug').length;
    // Left to chance, plates were a quarter of the dishes: they rarely found room.
    expect(plates / (plates + mugs)).toBeGreaterThan(0.35);
    expect(mugs / (plates + mugs)).toBeGreaterThan(0.35);
  });

  it('have no candle among them unless the lighting says so', () => {
    for (const layout of layouts) {
      expect(kinds(layout.things, 'candle')).toHaveLength(0);
      expect(layout.chandelier).toBeNull();
    }
  });

  it('have mugs some full and some not, down to empty', () => {
    const fills = layouts.flatMap((l) =>
      l.things.flatMap((t) => (t.kind === 'mug' ? [t.fill] : [])),
    );
    expect(fills.some((f) => f === 1)).toBe(true);
    expect(fills.some((f) => f < 0.3)).toBe(true);
    expect(fills.filter((f) => f < 1).length).toBeGreaterThan(fills.length * 0.3);
    for (const fill of fills) {
      expect(fill).toBeGreaterThanOrEqual(0);
      expect(fill).toBeLessThanOrEqual(1);
    }
  });

  it('show a mug darker inside the less there is in it', () => {
    const brightness = (color: string) =>
      [1, 3, 5].reduce((sum, i) => sum + parseInt(color.slice(i, i + 2), 16), 0);
    const levels = [1, 0.7, 0.4, 0.1].map((fill) => brightness(mugInside(fill)));
    for (let i = 1; i < levels.length; i++) {
      expect(levels[i]).toBeLessThan(levels[i - 1]);
    }
    expect(mugInside(1)).toBe('#c99a3a');
    expect(mugInside(0)).not.toBe(mugInside(0.1));
  });

  it('draw each mug with what is inside it', () => {
    const settings = table({ width: 3, height: 2, things: true });
    for (const seed of SEEDS.slice(0, 10)) {
      const mugs = tableLayout(settings, seed).things.flatMap((t) =>
        t.kind === 'mug' ? [t.fill] : [],
      );
      const { ctx, calls } = recordingContext(3 * PX_PER_SQUARE, 2 * PX_PER_SQUARE);
      TABLES.draw(ctx, settings, seed);
      const colors = calls.filter((c) => c.name === 'set fillStyle').map((c) => c.args[0]);
      for (const fill of mugs) {
        expect(colors).toContain(mugInside(fill));
      }
    }
  });

  it('have plates with food on them, and cutlery on or by some of them', () => {
    const plates = layouts.flatMap((l) => l.things.flatMap((t) => (t.kind === 'plate' ? [t] : [])));
    expect(plates.length).toBeGreaterThan(50);
    for (const plate of plates) {
      expect(plate.food.length).toBeGreaterThanOrEqual(1);
      expect(plate.food.length).toBeLessThanOrEqual(3);
      for (const food of plate.food) {
        expect(Math.hypot(food.x - plate.x, food.y - plate.y) + food.size).toBeLessThan(plate.r);
      }
      for (const piece of plate.cutlery) {
        // Half a piece's length is 0.7 of the plate's radius: both its ends stay within the room the plate keeps.
        for (const end of [-1, 1]) {
          const ex = piece.x + Math.cos(piece.angle) * 0.7 * plate.r * end;
          const ey = piece.y + Math.sin(piece.angle) * 0.7 * plate.r * end;
          expect(Math.hypot(ex - plate.x, ey - plate.y)).toBeLessThanOrEqual(plate.room);
        }
      }
    }
    expect(new Set(plates.flatMap((p) => p.food.map((f) => f.kind))).size).toBe(5);
    const counts = plates.map((p) => p.cutlery.length);
    expect(counts.some((c) => c === 0)).toBe(true);
    expect(counts.some((c) => c >= 2)).toBe(true);
    const near = plates.flatMap((p) =>
      p.cutlery.map((c) => Math.hypot(c.x - p.x, c.y - p.y) / p.r),
    );
    expect(near.some((d) => d < 0.7)).toBe(true);
    expect(near.some((d) => d > 1)).toBe(true);
  });

  it('are where they were when the lighting changes', () => {
    for (const seed of SEEDS.slice(0, 20)) {
      const plain = tableLayout(table({ width: 4, height: 3, things: true }), seed);
      const lit = tableLayout(
        table({ width: 4, height: 3, things: true, lighting: 'chandelier' }),
        seed,
      );
      expect(lit.things).toEqual(plain.things);
    }
  });
});

describe('table lighting', () => {
  it('is an option of its own, none by default', () => {
    const field = TABLES.fields.find((f) => f.key === 'lighting');
    expect(field?.type).toBe('select');
    expect(TABLES.defaults['lighting']).toBe('none');
    const layout = tableLayout(table({ things: true }), 1);
    expect(kinds(layout.things, 'candle')).toHaveLength(0);
  });

  it('has from one candle to one a square, as the design rolls', () => {
    const counts = SEEDS.map((seed) => lightCount('candles', 8, random(seed)));
    expect(Math.min(...counts)).toBe(1);
    expect(Math.max(...counts)).toBe(8);
    const placed = SEEDS.slice(0, 40).map(
      (seed) =>
        kinds(
          tableLayout(table({ width: 4, height: 2, lighting: 'candles' }), seed).things,
          'candle',
        ).length,
    );
    expect(Math.min(...placed)).toBeGreaterThanOrEqual(1);
    expect(Math.max(...placed)).toBeLessThanOrEqual(8);
    expect(new Set(placed).size).toBeGreaterThan(3);
  });

  it('has a lantern for every two squares, at least one', () => {
    expect(lightCount('lanterns', 1, random(1))).toBe(1);
    expect(lightCount('lanterns', 2, random(1))).toBe(1);
    expect(lightCount('lanterns', 8, random(1))).toBe(4);
    for (const seed of SEEDS.slice(0, 20)) {
      const layout = tableLayout(
        table({ width: 4, height: 2, lighting: 'lanterns', things: true }),
        seed,
      );
      expect(kinds(layout.things, 'lantern')).toHaveLength(4);
    }
  });

  it('counts a round top by its area', () => {
    for (const seed of SEEDS.slice(0, 20)) {
      // A round table 4 across is about 12.6 squares: six lanterns.
      const layout = tableLayout(table({ shape: 'round', width: 4, lighting: 'lanterns' }), seed);
      expect(kinds(layout.things, 'lantern')).toHaveLength(6);
    }
  });

  it('has one chandelier, near the middle of the table, at any size', () => {
    for (const [width, height] of [
      [0.5, 0.5],
      [2, 1],
      [8, 8],
    ]) {
      for (const seed of SEEDS.slice(0, 20)) {
        const layout = tableLayout(table({ width, height, lighting: 'chandelier' }), seed);
        const c = layout.chandelier!;
        expect(Math.abs(c.x - layout.w / 2)).toBeLessThanOrEqual(layout.top.w * 0.08);
        expect(Math.abs(c.y - layout.h / 2)).toBeLessThanOrEqual(layout.top.h * 0.08);
        expect(layout.things).toHaveLength(0);
      }
    }
  });

  it('draws every option at once, the same for the same design', () => {
    for (const lighting of ['candles', 'lanterns', 'chandelier']) {
      for (const shape of ['rectangle', 'round']) {
        const settings = table({
          shape,
          width: 3,
          height: 2,
          things: true,
          chairs: true,
          lighting,
        });
        const spec = TABLES.spec(settings);
        const w = spec.width * PX_PER_SQUARE;
        const h = spec.height * PX_PER_SQUARE;
        const first = recordingContext(w, h);
        const again = recordingContext(w, h);
        TABLES.draw(first.ctx, settings, 7);
        TABLES.draw(again.ctx, settings, 7);
        expect(again.calls).toEqual(first.calls);
      }
    }
  });
});
