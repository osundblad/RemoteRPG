import { describe, expect, it } from 'vitest';
import { random } from './noise';
import { channels, PX_PER_SQUARE, Settings, shade } from './object-generator';
import { plankCount, TABLES, tableChair, tableGrime, tableLayout } from './tables';
import { mugInside, rimShadow } from './tableware';
import {
  benchRuns,
  BOWL_FILLINGS,
  CLOTH_COLORS,
  clothColor,
  clothPatternChance,
  lightCount,
  lightPlaces,
  mugFill,
  plateColor,
  STAIN_COLORS,
  stainChance,
  TableLayout,
  tablePlaces,
  Thing,
} from './table-layout';
import { chairParts } from './chairs';
import { pathPoints, recordingContext } from '../../testing/recording-context';
import { wornColor, wornPlain } from './worn-wood';

const SEEDS = Array.from({ length: 200 }, (_, i) => i * 7919 + 1);

/** The table's settings: its defaults, with these changed. */
const table = (changes: Settings = {}): Settings => ({ ...TABLES.defaults, ...changes });

const kinds = (things: Thing[], kind: Thing['kind']) => things.filter((t) => t.kind === kind);

/** The sum of a color's red, green and blue: higher the lighter. */
const brightness = (color: string) =>
  [1, 3, 5].reduce((sum, i) => sum + parseInt(color.slice(i, i + 2), 16), 0);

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
  const pushedShare = (things: boolean, messiness = 0.5) => {
    const seats = SEEDS.flatMap(
      (seed) =>
        tableLayout(table({ width: 3, height: 2, chairs: true, things, messiness }), seed).seats,
    );
    return seats.filter((s) => s.state === 'pushed').length / seats.length;
  };

  it('are pushed in now and then, very often when nothing is on the table', () => {
    const dressed = pushedShare(true);
    const bare = pushedShare(false);
    expect(dressed).toBeGreaterThan(0.08);
    expect(dressed).toBeLessThan(0.25);
    expect(bare).toBeGreaterThan(0.85);
  });

  it('pushed in, have their seat under the top and their back outside it', () => {
    for (const seed of SEEDS.slice(0, 20)) {
      const layout = tableLayout(table({ width: 3, height: 2, chairs: true }), seed);
      const { margin, w, h } = layout;
      for (const seat of layout.seats) {
        const under =
          seat.x > margin && seat.x < w - margin && seat.y > margin && seat.y < h - margin;
        expect(under).toBe(seat.state === 'pushed');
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
    const { benches } = tableLayout(settings, 1);
    // Without dishes or lights, each chair and bench is the only thing turned.
    const turns = calls.flatMap((c, i) => (c.name === 'rotate' ? [i] : []));
    const firstPlank = calls.findIndex(
      (c) => c.name === 'fillRect' && c.args[2] === 3 * PX_PER_SQUARE,
    );
    expect(turns).toHaveLength(seats.length + benches.length);
    expect(Math.max(...turns)).toBeLessThan(firstPlank);
  });

  it("are the Furniture tab's wooden chairs, all alike, of the table's wood, each turned to face the table", () => {
    const settings = table({ width: 3, height: 2, chairs: true, messiness: 0.3 });
    const wood = TABLES.spec(settings).color;
    const chair = tableChair(wood, 0.3, 4);
    expect(chair).toMatchObject({ kind: 'chair', material: wood, paint: null, cushion: false });
    expect(chair.wear).toBeCloseTo(0.09, 9);
    expect(chair.width).toBe(0.3 * PX_PER_SQUARE);
    // Their backs come with the design.
    expect(new Set(SEEDS.slice(0, 40).map((seed) => tableChair(wood, 0, seed).back))).toEqual(
      new Set(['slats', 'spindles', 'solid']),
    );
    const { ctx, calls } = recordingContext(3.6 * PX_PER_SQUARE, 2.6 * PX_PER_SQUARE);
    TABLES.draw(ctx, settings, 4);
    const turns = calls.filter((c) => c.name === 'rotate').map((c) => c.args[0] as number);
    // Drawn with its back at the top: turned a quarter less than the way it faces.
    for (const seat of tableLayout(settings, 4).seats.filter((s) => s.state !== 'fallen')) {
      expect(turns.some((t) => Math.abs(t - (seat.facing - Math.PI / 2)) < 1e-9)).toBe(true);
    }
  });

  it('are as dark as their table, darker the messier it is, a broken one no darker than the rest', () => {
    expect([0, 0.5, 1].map(tableGrime)).toEqual([0, 0.25, 1]);
    for (const mess of [0, 0.4, 1]) {
      const chair = tableChair('#a8743f', mess, 7);
      expect(chair.grime).toBe(tableGrime(mess));
      expect({ ...chair, wear: 1 }.grime).toBe(chair.grime);
    }
    const oak = TABLES.spec(table({})).color;
    const fills = (messiness: number) => {
      const settings = table({ width: 3, height: 2, chairs: true, messiness });
      const { ctx, calls } = recordingContext(3.6 * PX_PER_SQUARE, 2.6 * PX_PER_SQUARE);
      TABLES.draw(ctx, settings, 4);
      return calls.filter((c) => c.name === 'set fillStyle').map((c) => c.args[0]);
    };
    // Neat, of its own color; messy, the top and the chairs round it both darker.
    expect(fills(0)).toContain(oak);
    expect(fills(1)).not.toContain(oak);
    expect(fills(1)).toContain(wornPlain(oak, 1));
    expect(fills(1)).toContain(wornColor(oak, 1));
  });

  it("have backs of their own choosing: the cloth's margin does not tell what back they have", () => {
    const settings = table({ width: 3, height: 2, chairs: true, cloth: true });
    const wood = TABLES.spec(settings).color;
    const insets = (back: string) =>
      SEEDS.filter((seed) => tableChair(wood, 0, seed).back === back).map(
        (seed) => tableLayout(settings, seed).tableCloth!.x,
      );
    // Drawn from one stream, slats came with the narrowest margins and solid backs with the widest.
    expect(Math.max(...insets('slats'))).toBeGreaterThan(Math.min(...insets('solid')));
  });

  it('breaks a broken chair as a chair nearly broken is: parts snapped off and lying aside', () => {
    const chair = tableChair('#a8743f', 1, 7);
    expect(chairParts(chair).some((p) => p.move)).toBe(false);
    expect(chairParts({ ...chair, wear: 1 }).some((p) => p.move)).toBe(true);
  });
});

/** The plates and bowls of the layouts. */
const dishesOf = (layouts: TableLayout[]) =>
  layouts.flatMap((l) =>
    l.things.flatMap((t) => (t.kind === 'plate' || t.kind === 'bowl' ? [t] : [])),
  );
const platesOf = (layouts: TableLayout[]) =>
  layouts.flatMap((l) => l.things.flatMap((t) => (t.kind === 'plate' ? [t] : [])));

describe('table dishes', () => {
  const layouts = SEEDS.slice(0, 60).map((seed) =>
    tableLayout(table({ width: 3, height: 2, things: true }), seed),
  );

  it('stay on the top without overlapping', () => {
    for (const messiness of [0, 0.5, 1]) {
      for (const seed of SEEDS.slice(0, 40)) {
        const layout = tableLayout(table({ width: 3, height: 2, things: true, messiness }), seed);
        const { things, margin, w, h } = layout;
        for (const [i, t] of things.entries()) {
          expect(t.x - t.r).toBeGreaterThan(margin);
          expect(t.x + t.r).toBeLessThan(w - margin);
          expect(t.y - t.r).toBeGreaterThan(margin);
          expect(t.y + t.r).toBeLessThan(h - margin);
          for (const other of things.slice(i + 1)) {
            expect(Math.hypot(t.x - other.x, t.y - other.y)).toBeGreaterThan(t.r + other.r);
          }
        }
      }
    }
  });

  it('put anywhere, keep their cutlery and handles clear of the others too', () => {
    for (const seed of SEEDS.slice(0, 40)) {
      const { things } = tableLayout(
        table({ width: 3, height: 2, things: true, messiness: 1 }),
        seed,
      );
      for (const [i, t] of things.entries()) {
        for (const other of things.slice(i + 1)) {
          expect(Math.hypot(t.x - other.x, t.y - other.y)).toBeGreaterThan(t.room + other.room);
        }
      }
    }
  });

  it('are about as many plates as mugs, though plates need more room', () => {
    const all = layouts.flatMap((l) => l.things);
    const plates = kinds(all, 'plate').length + kinds(all, 'bowl').length;
    const mugs = kinds(all, 'mug').length;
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
    expect(fills.filter((f) => f < 1).length).toBeGreaterThan(fills.length * 0.2);
    for (const fill of fills) {
      expect(fill).toBeGreaterThanOrEqual(0);
      expect(fill).toBeLessThanOrEqual(1);
    }
  });

  it('leave a drunk-from mug at any level, most often nearly full or nearly empty', () => {
    const fills = Array.from({ length: 1000 }, (_, i) => mugFill((i + 0.5) / 1000));
    const share = (from: number, to: number) =>
      fills.filter((f) => f >= from && f < to).length / fills.length;
    // Every tenth of the way between empty and full has some.
    for (let tenth = 0; tenth < 10; tenth++) {
      expect(share(tenth / 10, (tenth + 1) / 10)).toBeGreaterThan(0);
    }
    // A U: more at either end than in the middle; to the brim and empty both happen.
    expect(share(0, 0.2)).toBeGreaterThan(2 * share(0.4, 0.6));
    expect(share(0.8, 1.01)).toBeGreaterThan(2 * share(0.4, 0.6));
    expect(fills.filter((f) => f === 1).length).toBeGreaterThan(50);
    expect(fills.filter((f) => f === 0).length).toBeGreaterThan(50);
  });

  it("show how low a mug's drink is by the rim's shadow across it", () => {
    expect(rimShadow(1)).toBe(0);
    const levels = [0.9, 0.6, 0.3, 0].map(rimShadow);
    for (let i = 1; i < levels.length; i++) {
      expect(levels[i]).toBeGreaterThan(levels[i - 1]);
    }
    expect(rimShadow(0)).toBeLessThan(1);
  });

  it('show a mug darker inside the less there is in it', () => {
    const levels = [1, 0.7, 0.4, 0.1].map((fill) => brightness(mugInside(fill)));
    for (let i = 1; i < levels.length; i++) {
      expect(levels[i]).toBeLessThan(levels[i - 1]);
    }
    expect(mugInside(1)).toBe('#c99a3a');
    expect(mugInside(0)).not.toBe(mugInside(0.1));
  });

  it('draw each mug with what is inside it, each plate and bowl in its color', () => {
    const settings = table({ width: 3, height: 2, things: true, messiness: 0.9 });
    for (const seed of SEEDS.slice(0, 10)) {
      const { things } = tableLayout(settings, seed);
      const { ctx, calls } = recordingContext(3 * PX_PER_SQUARE, 2 * PX_PER_SQUARE);
      TABLES.draw(ctx, settings, seed);
      const colors = calls.filter((c) => c.name === 'set fillStyle').map((c) => c.args[0]);
      for (const t of things) {
        if (t.kind === 'mug') {
          expect(colors).toContain(mugInside(t.fill));
        } else if (t.kind === 'plate' || t.kind === 'bowl') {
          expect(colors).toContain(t.color);
        }
        if (t.kind === 'bowl' && t.contents) {
          expect(colors).toContain(t.contents);
        }
      }
    }
  });

  it('have plates with food on them, and cutlery on or by them', () => {
    const plates = platesOf(layouts);
    expect(plates.length).toBeGreaterThan(200);
    expect(plates.filter((p) => p.food.length > 0).length).toBeGreaterThan(plates.length / 2);
    for (const plate of plates) {
      expect(plate.food.length).toBeLessThanOrEqual(3);
      for (const food of plate.food) {
        expect(Math.hypot(food.x - plate.x, food.y - plate.y) + food.size).toBeLessThan(plate.r);
      }
    }
    for (const dish of dishesOf(layouts)) {
      for (const piece of dish.cutlery) {
        // Half a piece's length is 0.7 of the dish's radius: both its ends stay within the room the dish keeps.
        for (const end of [-1, 1]) {
          const ex = piece.x + Math.cos(piece.angle) * 0.7 * dish.r * end;
          const ey = piece.y + Math.sin(piece.angle) * 0.7 * dish.r * end;
          expect(Math.hypot(ex - dish.x, ey - dish.y)).toBeLessThanOrEqual(dish.room + 0.01);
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

  it('stains a table whatever the chandelier: where it hangs does not tell whether there are stains', () => {
    const layouts = SEEDS.map((seed) =>
      tableLayout(table({ messiness: 1, lighting: 'chandelier' }), seed),
    );
    const hanging = (stained: boolean) =>
      layouts.filter((l) => l.stains.length > 0 === stained).map((l) => l.chandelier!.x);
    // Drawn from one stream, every stained table had its chandelier further left than every clean one.
    expect(Math.max(...hanging(true))).toBeGreaterThan(Math.min(...hanging(false)));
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

describe('table messiness', () => {
  const at = (messiness: number, changes: Settings = {}, seed = 1) =>
    tableLayout(
      table({ width: 3, height: 2, things: true, chairs: true, messiness, ...changes }),
      seed,
    );
  const many = (messiness: number, changes: Settings = {}) =>
    SEEDS.map((seed) => at(messiness, changes, seed));

  it('is a slider from neat to messy, half way by default', () => {
    const field = TABLES.fields.find((f) => f.key === 'messiness');
    expect(field).toMatchObject({ type: 'slider', min: 0, max: 1, bottom: 'Neat', top: 'Messy' });
    expect(TABLES.defaults['messiness']).toBe(0.5);
    expect(at(0.37).mess).toBe(0.37);
  });

  describe('neat', () => {
    it('has every chair on its place, all out at a laid table and all pushed in at a bare one', () => {
      for (const seed of SEEDS.slice(0, 10)) {
        const laid = at(0, {}, seed);
        expect(laid.seats.map(({ x, y, facing }) => ({ x, y, facing }))).toEqual(
          laid.places.map(({ x, y, facing }) => ({ x, y, facing })),
        );
        expect(laid.benches).toEqual([]);
        expect(laid.seats.every((s) => s.state === 'standing')).toBe(true);
        expect(at(0, { things: false }, seed).seats.every((s) => s.state === 'pushed')).toBe(true);
      }
    });

    it('lays a plate in front of every place, the same way, with a full mug', () => {
      for (const seed of SEEDS.slice(0, 20)) {
        const layout = at(0, {}, seed);
        const plates = kinds(layout.things, 'plate');
        expect(plates).toHaveLength(layout.places.length);
        expect(kinds(layout.things, 'bowl')).toHaveLength(0);
        // Each plate lies in front of a place: straight ahead of it, towards the table.
        for (const place of layout.places) {
          const ahead = plates.some((p) => {
            const dx = p.x - place.x;
            const dy = p.y - place.y;
            const across = Math.abs(-Math.sin(place.facing) * dx + Math.cos(place.facing) * dy);
            return across < 0.01 && Math.cos(place.facing) * dx + Math.sin(place.facing) * dy > 0;
          });
          expect(ahead).toBe(true);
        }
        const mugs = layout.things.flatMap((t) => (t.kind === 'mug' ? [t] : []));
        expect(mugs.length).toBeGreaterThan(0);
        expect(mugs.every((m) => m.fill === 1)).toBe(true);
      }
    });

    it('serves every plate alike: one color, the same food or none, fork and knife (and a spoon by all or none)', () => {
      const tables = SEEDS.slice(0, 40).map((seed) => kinds(at(0, {}, seed).things, 'plate'));
      for (const plates of tables) {
        const plate = (t: Thing) => t as Extract<Thing, { kind: 'plate' }>;
        expect(new Set(plates.map((p) => plate(p).color)).size).toBe(1);
        expect(
          new Set(
            plates.map((p) =>
              plate(p)
                .food.map((f) => f.kind)
                .join(),
            ),
          ),
        ).toHaveProperty('size', 1);
        expect(
          new Set(
            plates.map((p) =>
              plate(p)
                .cutlery.map((c) => c.kind)
                .join(),
            ),
          ),
        ).toHaveProperty('size', 1);
        expect(['fork,knife', 'fork,knife,spoon']).toContain(
          plate(plates[0])
            .cutlery.map((c) => c.kind)
            .join(),
        );
      }
      // Some tables have food on their plates, some none.
      const served = tables.map(
        (plates) => (plates[0] as Extract<Thing, { kind: 'plate' }>).food.length > 0,
      );
      expect(served).toContain(true);
      expect(served).toContain(false);
    });

    it('is laid the same whatever the design, mirrored end to end', () => {
      const one = at(0, {}, 1);
      const other = at(0, {}, 2);
      const spots = (l: TableLayout) =>
        l.things.map((t) => [t.kind, t.x.toFixed(3), t.y.toFixed(3)].join());
      expect(spots(other)).toEqual(spots(one));
      // Turned half round about the middle, the plates are where plates were.
      for (const p of kinds(one.things, 'plate')) {
        const mirrored = kinds(one.things, 'plate').some(
          (q) => Math.abs(q.x - (one.w - p.x)) < 0.01 && Math.abs(q.y - (one.h - p.y)) < 0.01,
        );
        expect(mirrored).toBe(true);
      }
    });

    it('stands the lights evenly in a row along the middle, the lanterns square to the table', () => {
      for (const seed of SEEDS.slice(0, 20)) {
        const layout = at(0, { lighting: 'lanterns' }, seed);
        const lanterns = layout.things.flatMap((t) => (t.kind === 'lantern' ? [t] : []));
        expect(lanterns).toHaveLength(3);
        expect(lanterns.every((l) => l.angle === 0 && Math.abs(l.y - layout.h / 2) < 0.01)).toBe(
          true,
        );
        const xs = lanterns.map((l) => l.x).sort((a, b) => a - b);
        expect(xs[1] - xs[0]).toBeCloseTo(xs[2] - xs[1]);
        expect(xs[1]).toBeCloseTo(layout.w / 2);
      }
      // Many lights go in rows; a round table's go round its middle.
      const rows = lightPlaces(32, 1120, 1120, { w: 1120, h: 1120 }, false);
      expect(rows).toHaveLength(32);
      expect(new Set(rows.map((p) => p.y.toFixed(1))).size).toBeGreaterThan(1);
      const ring = lightPlaces(4, 420, 420, { w: 420, h: 420 }, true);
      for (const p of ring) {
        expect(Math.hypot(p.x - 210, p.y - 210)).toBeCloseTo(84);
      }
      expect(lightPlaces(1, 420, 420, { w: 420, h: 420 }, true)).toEqual([{ x: 210, y: 210 }]);
    });

    it('hangs the chandelier right over the middle, square to the table', () => {
      for (const seed of SEEDS.slice(0, 20)) {
        const layout = at(0, { lighting: 'chandelier' }, seed);
        expect(layout.chandelier).toMatchObject({ x: layout.w / 2, y: layout.h / 2, angle: 0 });
      }
    });

    it('has lighter plates the neater the table', () => {
      const shades = [0, 0.3, 0.6, 1].map((mess) => brightness(plateColor(mess, 0)));
      for (let i = 1; i < shades.length; i++) {
        expect(shades[i]).toBeLessThan(shades[i - 1]);
      }
      // Much darker messy than neat.
      expect(shades[3]).toBeLessThan(shades[0] * 0.6);
    });
  });

  describe('messy', () => {
    it('puts things anywhere, more of them the messier', () => {
      /** The share of the plates that are not where a neat table has its plates, give or take their nudge. */
      const strays = (messiness: number) => {
        const neat = kinds(at(0).things, 'plate');
        const nudge = 0.6 * 0.16 * PX_PER_SQUARE * messiness * Math.SQRT2 + 0.01;
        const plates = many(messiness)
          .slice(0, 60)
          .flatMap((l) => kinds(l.things, 'plate'));
        const laid = plates.filter((p) =>
          neat.some((n) => Math.hypot(p.x - n.x, p.y - n.y) <= nudge),
        );
        return 1 - laid.length / plates.length;
      };
      const shares = [0, 0.3, 0.7, 1].map(strays);
      expect(shares[0]).toBe(0);
      expect(shares[1]).toBeLessThan(shares[2]);
      expect(shares[2]).toBeLessThan(shares[3]);
      expect(shares[3]).toBeGreaterThan(0.5);
    });

    it('moves and turns the chairs more the messier, smoothly', () => {
      /** How far the standing chairs are from their places, on average. */
      const drift = (messiness: number) => {
        const seats = many(messiness, { things: false }).flatMap((l) =>
          l.seats.map((s, i) => ({ s, place: l.places[i] })),
        );
        const standing = seats.filter(({ s }) => s.state === 'standing' || s.state === 'pushed');
        return (
          standing.reduce(
            (sum, { s, place }) =>
              sum +
              Math.abs(s.facing - place.facing) +
              (s.state === 'standing' ? Math.hypot(s.x - place.x, s.y - place.y) : 0) / 100,
            0,
          ) / standing.length
        );
      };
      expect(drift(0)).toBe(0);
      expect(drift(0.25)).toBeGreaterThan(0);
      expect(drift(0.25)).toBeLessThan(drift(0.75));
      // The same design a little messier: each chair a little further along the same way.
      const a = at(0.6, {}, 9).seats;
      const b = at(0.61, {}, 9).seats;
      for (const [i, seat] of a.entries()) {
        if (seat.state === b[i].state && seat.state === 'standing') {
          expect(Math.hypot(seat.x - b[i].x, seat.y - b[i].y)).toBeLessThan(1);
        }
      }
    });

    it('knocks chairs over only past half way, and breaks them only from 0.8 on', () => {
      const states = (messiness: number) =>
        many(messiness).flatMap((l) => l.seats.map((s) => s.state));
      expect(states(0.5)).not.toContain('fallen');
      expect(states(0.79)).toContain('fallen');
      expect(states(0.79)).not.toContain('broken');
      expect(states(0.85)).toContain('broken');
      const messy = states(1);
      const share = (state: string) => messy.filter((s) => s === state).length / messy.length;
      expect(share('fallen')).toBeGreaterThan(0.1);
      expect(share('broken')).toBeGreaterThan(0.08);
      expect(share('standing') + share('pushed')).toBeGreaterThan(0.5);
    });

    it('stains a table only past 0.4, a small risk at first, four in five at the messiest; more stains the messier', () => {
      const stainedShare = (messiness: number) =>
        SEEDS.filter((seed) => tableLayout(table({ messiness }), seed).stains.length > 0).length /
        SEEDS.length;
      expect(stainedShare(0)).toBe(0);
      expect(stainedShare(0.4)).toBe(0);
      expect(stainedShare(0.5)).toBeGreaterThan(0);
      expect(stainedShare(0.5)).toBeLessThan(0.15);
      expect(stainedShare(1)).toBeGreaterThan(0.7);
      expect(stainedShare(1)).toBeLessThan(0.9);
      expect(stainChance(1)).toBeCloseTo(0.8, 9);
      const count = (messiness: number) =>
        SEEDS.reduce(
          (sum, seed) => sum + tableLayout(table({ messiness }), seed).stains.length,
          0,
        ) /
        Math.max(
          1,
          SEEDS.filter((seed) => tableLayout(table({ messiness }), seed).stains.length > 0).length,
        );
      expect(count(1)).toBeGreaterThan(count(0.6));
      expect(
        Math.max(...SEEDS.map((seed) => tableLayout(table({ messiness: 1 }), seed).stains.length)),
      ).toBeLessThanOrEqual(6);
    });

    it('keeps its stains on the top, where they are as the slider moves', () => {
      for (const shape of ['rectangle', 'round']) {
        for (const seed of SEEDS.slice(0, 60)) {
          const layout = tableLayout(
            table({ shape, width: 2, height: 2, messiness: 1, chairs: true }),
            seed,
          );
          const { top } = layout;
          for (const stain of layout.stains) {
            if (shape === 'round') {
              const off = Math.hypot(stain.x - top.x - top.w / 2, stain.y - top.y - top.h / 2);
              expect(off + stain.r).toBeLessThanOrEqual(top.w / 2 + 1e-9);
            } else {
              expect(stain.x - stain.r).toBeGreaterThanOrEqual(top.x - 1e-9);
              expect(stain.x + stain.r).toBeLessThanOrEqual(top.x + top.w + 1e-9);
              expect(stain.y - stain.r).toBeGreaterThanOrEqual(top.y - 1e-9);
              expect(stain.y + stain.r).toBeLessThanOrEqual(top.y + top.h + 1e-9);
            }
          }
          // Messier, the stains it had are still there, as they were.
          const fewer = tableLayout(
            table({ shape, width: 2, height: 2, messiness: 0.8, chairs: true }),
            seed,
          );
          expect(layout.stains.slice(0, fewer.stains.length)).toEqual(fewer.stains);
        }
      }
    });

    it('multiplies its stains in, always darker, over the cloth and under the dishes', () => {
      const seed = SEEDS.find(
        (s) => tableLayout(table({ messiness: 1, cloth: true, things: true }), s).stains.length > 1,
      )!;
      const settings = table({ messiness: 1, cloth: true, things: true });
      const layout = tableLayout(settings, seed);
      const { ctx, calls } = recordingContext(2 * PX_PER_SQUARE, PX_PER_SQUARE);
      TABLES.draw(ctx, settings, seed);
      const multiply = calls.findIndex(
        (c) => c.name === 'set globalCompositeOperation' && c.args[0] === 'multiply',
      );
      expect(multiply).toBeGreaterThan(0);
      const stainFills = calls
        .slice(multiply)
        .filter((c) => c.name === 'ellipse')
        .slice(0, layout.stains.length);
      expect(stainFills.map((c) => c.args[0])).toEqual(layout.stains.map((st) => st.x));
      // Every spill's color is darker than white in every channel: multiplied in, it can only darken.
      for (const color of STAIN_COLORS) {
        expect(Math.max(...channels(color))).toBeLessThan(200);
      }
      // After the cloth, before the first plate.
      const cloth = calls.findIndex(
        (c) => c.name === 'drawImage' || (c.name === 'set fillStyle' && c.args[0] === layout.cloth),
      );
      expect(multiply).toBeGreaterThan(cloth);
      const firstPlate = layout.things.find((t) => t.kind === 'plate');
      if (firstPlate) {
        const plate = calls.findIndex(
          (c) => c.name === 'arc' && c.args[0] === firstPlate.x && c.args[1] === firstPlate.y,
        );
        expect(plate).toBeGreaterThan(multiply);
      }
    });

    it('draws fallen and broken chairs within the picture', () => {
      for (const shape of ['rectangle', 'round']) {
        for (const width of [0.5, 3]) {
          for (const seed of SEEDS.slice(0, 15)) {
            const settings = table({ shape, width, height: width, chairs: true, messiness: 1 });
            const spec = TABLES.spec(settings);
            const w = spec.width * PX_PER_SQUARE;
            const h = spec.height * PX_PER_SQUARE;
            const { ctx, calls } = recordingContext(w, h);
            TABLES.draw(ctx, settings, seed);
            const off = pathPoints(calls).filter(
              (p) => p.x < -1 || p.x > w + 1 || p.y < -1 || p.y > h + 1,
            );
            expect(off).toEqual([]);
          }
        }
      }
    });

    it('has one plate color up to 0.4, then more, up to five', () => {
      const picks = Array.from({ length: 100 }, (_, i) => i / 100);
      const colors = (mess: number) => new Set(picks.map((pick) => plateColor(mess, pick))).size;
      expect(colors(0)).toBe(1);
      expect(colors(0.4)).toBe(1);
      expect(colors(0.55)).toBe(2);
      expect(colors(0.7)).toBe(3);
      expect(colors(1)).toBe(5);
      const onTables = new Set(dishesOf(many(1)).map((d) => d.color));
      expect(onTables.size).toBe(5);
      expect(new Set(dishesOf(many(0.3)).map((d) => d.color)).size).toBe(1);
    });

    it('has bowls among the plates only past 0.2, with something in most', () => {
      expect(
        kinds(
          many(0.2).flatMap((l) => l.things),
          'bowl',
        ),
      ).toHaveLength(0);
      const bowls = many(0.8).flatMap((l) =>
        l.things.flatMap((t) => (t.kind === 'bowl' ? [t] : [])),
      );
      expect(bowls.length).toBeGreaterThan(10);
      expect(bowls.filter((b) => b.contents !== null).length).toBeGreaterThan(bowls.length / 2);
      for (const bowl of bowls) {
        expect(bowl.contents === null || BOWL_FILLINGS.includes(bowl.contents)).toBe(true);
        expect(bowl.cutlery.every((c) => c.kind === 'spoon')).toBe(true);
      }
    });

    it('serves each plate its own way, and leaves mugs part drunk', () => {
      const plates = platesOf(many(1).slice(0, 60));
      expect(new Set(plates.map((p) => p.food.map((f) => f.kind).join())).size).toBeGreaterThan(10);
      const fills = many(1)
        .slice(0, 60)
        .flatMap((l) => l.things.flatMap((t) => (t.kind === 'mug' ? [t.fill] : [])));
      expect(fills.filter((f) => f < 1).length).toBeGreaterThan(fills.length * 0.4);
    });

    it('puts more on the table than was laid', () => {
      const count = (messiness: number) =>
        many(messiness, { width: 6, height: 4 })
          .slice(0, 30)
          .reduce((n, l) => n + l.things.length, 0);
      expect(count(1)).toBeGreaterThan(count(0));
    });

    it('moves the chandelier off the middle and turns it', () => {
      const chandeliers = SEEDS.slice(0, 20).map((seed) => at(1, { lighting: 'chandelier' }, seed));
      expect(chandeliers.some((l) => Math.abs(l.chandelier!.x - l.w / 2) > 5)).toBe(true);
      expect(chandeliers.some((l) => l.chandelier!.angle > 0.5)).toBe(true);
    });
  });

  describe('corners', () => {
    const corners = (messiness: number) =>
      SEEDS.map((seed) => tableLayout(table({ messiness }), seed).corner);

    it('may be rounded on a neat table, less often and less the messier, and are square from 0.2 on', () => {
      const neat = corners(0);
      const tidy = corners(0.1);
      expect(neat.every((c) => c > 0)).toBe(true);
      expect(tidy.some((c) => c === 0)).toBe(true);
      expect(tidy.some((c) => c > 0)).toBe(true);
      expect(Math.max(...tidy)).toBeLessThan(Math.max(...neat));
      expect(tidy.filter((c) => c > 0).length).toBeLessThan(neat.length);
      for (const messiness of [0.2, 0.5, 1]) {
        expect(corners(messiness).every((c) => c === 0)).toBe(true);
      }
    });

    it('are drawn as the layout has them', () => {
      for (const messiness of [0, 0.5]) {
        const settings = table({ messiness });
        const { ctx, calls } = recordingContext(2 * PX_PER_SQUARE, PX_PER_SQUARE);
        TABLES.draw(ctx, settings, 5);
        const radii = calls.filter((c) => c.name === 'roundRect').map((c) => c.args[4]);
        expect(radii).toContain(tableLayout(settings, 5).corner);
      }
    });
  });

  describe('cloth', () => {
    it('is a checkbox, off by default, and a cloth once saved by its color still shows', () => {
      expect(TABLES.fields.find((f) => f.key === 'cloth')?.type).toBe('checkbox');
      expect(TABLES.defaults['cloth']).toBe(false);
      expect(tableLayout(table(), 1).cloth).toBeNull();
      expect(tableLayout(table({ cloth: true }), 1).cloth).not.toBeNull();
      expect(tableLayout(table({ cloth: 'red' }), 1).cloth).not.toBeNull();
      expect(tableLayout(table({ cloth: 'none' }), 1).cloth).toBeNull();
    });

    it('comes in any color with the design, darker the messier, never white past 0.3', () => {
      const picks = Array.from({ length: 60 }, (_, i) => i / 60);
      const white = (mess: number) =>
        picks.some((pick) => clothColor(mess, pick) === shade(CLOTH_COLORS[0], -0.5 * mess));
      expect(white(0)).toBe(true);
      expect(white(0.3)).toBe(true);
      expect(white(0.31)).toBe(false);
      expect(white(1)).toBe(false);
      expect(brightness(clothColor(0.8, 0.5))).toBeLessThan(brightness(clothColor(0.4, 0.5)));
      const colors = new Set(SEEDS.map((seed) => tableLayout(table({ cloth: true }), seed).cloth));
      expect(colors.size).toBeGreaterThan(3);
    });
  });

  describe('cloth as a carpet', () => {
    const cloths = (changes: Settings) =>
      SEEDS.map((seed) => ({
        seed,
        layout: tableLayout(table({ cloth: true, ...changes }), seed),
      }));

    it('is a carpet without a fringe, the shape of the table, inside its top, a little smaller by a margin of its own', () => {
      for (const round of [false, true]) {
        const sizes = new Set<number>();
        for (const { layout } of cloths({
          shape: round ? 'round' : 'rectangle',
          width: 3,
          height: 2,
        }).slice(0, 40)) {
          const laid = layout.tableCloth!;
          expect(laid.carpet.round).toBe(round);
          expect(laid.carpet.fringe).toBe(false);
          expect(laid.carpet.main).toBe(layout.cloth);
          // Inside the top, which lies within the table's margin.
          expect(laid.x).toBeGreaterThan(layout.margin);
          expect(laid.y).toBeGreaterThan(layout.margin);
          expect(laid.x + laid.carpet.width).toBeLessThan(layout.w - layout.margin);
          expect(laid.y + laid.carpet.height).toBeLessThan(layout.h - layout.margin);
          if (round) {
            expect(laid.carpet.width).toBe(laid.carpet.height);
          }
          sizes.add(Math.round(laid.carpet.width));
        }
        // Slightly different from design to design.
        expect(sizes.size).toBeGreaterThan(5);
      }
      expect(tableLayout(table(), 1).tableCloth).toBeNull();
    });

    it('is as worn as the table is messy: neat on a neat table, ragged on a messy one', () => {
      for (const mess of [0, 0.4, 1]) {
        const laid = tableLayout(table({ cloth: true, messiness: mess }), 3).tableCloth!;
        expect(laid.carpet.ragged).toBe(mess);
        // Always smooth cloth, however messy.
        expect(laid.carpet.grain).toBe(0);
      }
    });

    it('has a pattern half the time on a neat table, falling off exponentially to one in fifty on a messy one', () => {
      expect(clothPatternChance(0)).toBe(0.5);
      expect(clothPatternChance(1)).toBeCloseTo(0.02, 9);
      // Exponentially: the same share lost over every equal step.
      expect(clothPatternChance(0.5) / clothPatternChance(0)).toBeCloseTo(
        clothPatternChance(1) / clothPatternChance(0.5),
        9,
      );
      const patterned = (mess: number) =>
        cloths({ messiness: mess }).filter(
          ({ layout }) => layout.tableCloth!.carpet.pattern !== 'plain',
        ).length / SEEDS.length;
      expect(patterned(0)).toBeGreaterThan(0.38);
      expect(patterned(0)).toBeLessThan(0.62);
      expect(patterned(1)).toBeLessThan(0.07);
      const patterns = new Set(
        cloths({ messiness: 0 }).map(({ layout }) => layout.tableCloth!.carpet.pattern),
      );
      expect(patterns).toEqual(new Set(['plain', 'border', 'band', 'both']));
    });

    it('rounds its corners as the table top does', () => {
      const rounded = cloths({ messiness: 0 }).find(({ layout }) => layout.corner > 0)!.layout;
      expect(rounded.tableCloth!.carpet.corner).toBeGreaterThanOrEqual(0);
      expect(rounded.tableCloth!.carpet.corner).toBeLessThan(rounded.corner);
    });
  });

  describe('benches', () => {
    it('take the place of two or three chairs on a side, only from half messy on', () => {
      const layouts = (messiness: number) => many(messiness, { things: false });
      expect(layouts(0.49).every((l) => l.benches.length === 0)).toBe(true);
      const benched = layouts(0.8).filter((l) => l.benches.length > 0);
      expect(benched.length).toBeGreaterThan(SEEDS.length / 2);
      for (const l of benched) {
        // The chairs and benches together take every place once.
        const spans = l.benches.map((b) => Math.round((b.length - 0.9 * 0.3 * PX_PER_SQUARE) / 1));
        expect(spans.every((s) => s > 0)).toBe(true);
        expect(l.seats.length).toBeLessThan(l.places.length);
      }
      const lengths = new Set(benched.flatMap((l) => l.benches.map((b) => Math.round(b.length))));
      expect(lengths.size).toBeGreaterThan(1);
      expect(many(1).filter((l) => l.benches.length > 0).length).toBeGreaterThan(
        many(0.55).filter((l) => l.benches.length > 0).length,
      );
    });

    it('run along one side, two or three places long', () => {
      const places = tablePlaces(
        3.6 * PX_PER_SQUARE,
        2.6 * PX_PER_SQUARE,
        0.3 * PX_PER_SQUARE + 9.8,
        false,
      );
      for (const seed of SEEDS) {
        for (const run of benchRuns(places, 1, random(seed))) {
          expect([2, 3]).toContain(run.length);
          expect(new Set(run.map((i) => places[i].side)).size).toBe(1);
          expect(run.every((i, k) => k === 0 || i === run[k - 1] + 1)).toBe(true);
        }
      }
      expect(benchRuns(places, 0.4, random(1))).toEqual([]);
    });

    it('are not put at a round table', () => {
      expect(many(1, { shape: 'round' }).every((l) => l.benches.length === 0)).toBe(true);
    });
  });

  it('keeps the places the same for chairs and settings, round the rim of a round table', () => {
    const places = tablePlaces(504, 504, 84 + 29.4, true);
    expect(places.length).toBeGreaterThanOrEqual(3);
    for (const p of places) {
      expect(Math.hypot(p.x - 252, p.y - 252)).toBeCloseTo(252 - (84 + 29.4 - 21));
    }
    expect(places[0].y).toBeLessThan(252);
  });
});
