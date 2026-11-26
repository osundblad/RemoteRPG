import { describe, expect, it } from 'vitest';
import { furniturePiece } from '../../testing/furniture-piece';
import { recordingContext } from '../../testing/recording-context';
import { CLOTH } from './carpets';
import { chairParts, drawChair } from './chairs';
import { boxOf, Part } from './parts';
import { chairOf, FURNITURE } from './furniture';
import { channels, Settings } from './object-generator';
import {
  cornerParts,
  cornersOf,
  jewelOf,
  JEWELS,
  matchingJewel,
  SeatDecor,
  seatDecoration,
  SeatLayout,
} from './seat-decoration';

const SEEDS = Array.from({ length: 12 }, (_, i) => i * 7919 + 1);
const MANY = Array.from({ length: 400 }, (_, i) => i * 7919 + 1);
const LEVELS = Array.from({ length: 21 }, (_, i) => i / 20);
const NICE = ['leaf', 'sun', 'fish'];
const HORRIBLE = ['skull', 'claw'];
const layout = (more: Partial<SeatLayout> = {}): SeatLayout => ({
  u: 140,
  left: 0,
  right: 140,
  back: { left: 24, right: 116, rear: 7, front: 31 },
  arms: [
    { x: 8, w: 14, rear: 31, front: 118 },
    { x: 118, w: 14, rear: 31, front: 118 },
  ],
  rear: [
    { x: 14, y: 19 },
    { x: 126, y: 19 },
  ],
  fronts: [
    { x: 15, y: 120 },
    { x: 125, y: 120 },
  ],
  middleTaken: false,
  sidesTaken: false,
  ...more,
});
const decor = (more: Partial<SeatDecor> = {}): SeatDecor => ({
  level: 1,
  mood: 0,
  jewel: JEWELS[0],
  seed: 5,
  ...more,
});
const seat = (kind: 'highSeat' | 'throne', more: Settings = {}, seed = 3) =>
  chairOf(
    {
      ...FURNITURE.adjust!('chairType', { ...FURNITURE.defaults, ...furniturePiece(kind) }),
      wear: 0,
      ...more,
    },
    seed,
  );
const middle = (p: Part) => {
  const b = boxOf(p.shape);
  return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
};

describe("a seat's decoration", () => {
  it('is none when plain, and more the kitschier, never fewer, where it was', () => {
    for (const seed of SEEDS) {
      expect(seatDecoration(layout(), decor({ level: 0, seed }))).toEqual([]);
      const places = (level: number) =>
        seatDecoration(layout(), decor({ level, seed })).map((p) => {
          const m = middle(p);
          return `${p.ornament === 'gem'} ${m.x.toFixed(2)} ${m.y.toFixed(2)}`;
        });
      for (let i = 1; i < LEVELS.length; i++) {
        const next = new Set(places(LEVELS[i]));
        expect(places(LEVELS[i - 1]).every((place) => next.has(place))).toBe(true);
        expect(places(LEVELS[i]).length).toBeGreaterThanOrEqual(places(LEVELS[i - 1]).length);
      }
      expect(places(1).length).toBeGreaterThan(20);
    }
  });

  it('is carved in the wood, with only a few gems: nothing else has a color of its own', () => {
    for (const seed of SEEDS) {
      for (const level of LEVELS) {
        const parts = seatDecoration(layout(), decor({ level, seed }));
        const gems = parts.filter((p) => p.ornament === 'gem');
        expect(parts.filter((p) => p.tint !== undefined)).toEqual(gems);
        expect(gems.length).toBeLessThanOrEqual(6);
      }
      expect(
        seatDecoration(layout(), decor({ level: 0.35, seed })).some((p) => p.ornament === 'gem'),
      ).toBe(false);
      expect(seatDecoration(layout(), decor({ seed })).some((p) => p.ornament === 'gem')).toBe(
        true,
      );
    }
  });

  it('has gems of one kind, each a little its own shade', () => {
    for (const jewel of JEWELS) {
      const tints = seatDecoration(layout(), decor({ jewel })).flatMap((p) => p.tint ?? []);
      expect(new Set(tints).size).toBeGreaterThan(1);
      for (const tint of tints) {
        expect(matchingJewel(tint)).toBe(jewel);
      }
    }
  });

  it('is on the back and the rear half of the sides first', () => {
    for (const seed of SEEDS) {
      for (const level of LEVELS.filter((l) => l < 0.66)) {
        for (const p of seatDecoration(layout(), decor({ level, seed }))) {
          expect(p.ornament === 'groove' || middle(p).y < 31 + (118 - 31) * 0.5).toBe(true);
        }
      }
    }
  });

  it('lies within the seat, on its back or an arm, the same motifs on both sides', () => {
    for (const seed of SEEDS) {
      for (const mood of [0, 0.5, 1]) {
        const parts = seatDecoration(layout(), decor({ seed, mood }));
        for (const p of parts) {
          const m = middle(p);
          const box = boxOf(p.shape);
          // Turned, it is as long across as it is down.
          const reach = p.angle === Math.PI / 2 ? box.h / 2 : box.w / 2;
          expect(m.x - reach).toBeGreaterThanOrEqual(0);
          expect(m.x + reach).toBeLessThanOrEqual(140);
          expect(['back', 'arm0', 'arm1']).toContain(p.group);
        }
        const on = (group: string) => parts.filter((p) => p.group === group).map((p) => p.ornament);
        expect(on('arm0')).toEqual(on('arm1'));
      }
    }
  });

  it('leaves the middle of the back and the rear of the arms to what is there already', () => {
    const at = (parts: Part[], x: number, y: number) =>
      parts.filter(
        (p) => p.ornament !== 'groove' && Math.hypot(middle(p).x - x, middle(p).y - y) < 2,
      );
    const taken = seatDecoration(layout({ middleTaken: true, sidesTaken: true }), decor());
    const free = seatDecoration(layout(), decor());
    expect(at(free, 70, 19).length).toBeGreaterThan(0);
    expect(at(taken, 70, 19)).toHaveLength(0);
    expect(at(free, 15, 31 + 87 * 0.17).length).toBeGreaterThan(0);
    expect(at(taken, 15, 31 + 87 * 0.17)).toHaveLength(0);
  });

  describe('its mood', () => {
    const designs = (mood: number, seed: number) =>
      seatDecoration(layout(), decor({ mood, seed })).map((p) => String(p.ornament));

    it('goes from leaves, suns and fish to skulls and claws', () => {
      const nice = new Set(MANY.slice(0, 60).flatMap((seed) => designs(0, seed)));
      const horrible = new Set(MANY.slice(0, 60).flatMap((seed) => designs(1, seed)));
      expect([...nice].sort()).toEqual([...NICE, 'gem', 'groove', 'vine'].sort());
      expect([...horrible].sort()).toEqual([...HORRIBLE, 'gem', 'groove', 'thorns'].sort());
      const between = new Set(MANY.slice(0, 60).flatMap((seed) => designs(0.5, seed)));
      expect(between).toContain('scroll');
      expect(between).toContain('shell');
    });

    it('changes one motif after another: nothing horrible turns nice again, and nothing moves', () => {
      const rank = (d: string) =>
        NICE.includes(d) || d === 'vine' ? 0 : [...HORRIBLE, 'thorns'].includes(d) ? 2 : 1;
      for (const seed of SEEDS) {
        let last = designs(0, seed);
        const changes: number[] = [];
        for (const mood of LEVELS.slice(1)) {
          const now = designs(mood, seed);
          expect(now).toHaveLength(last.length);
          now.forEach((d, i) => {
            if (!['gem', 'groove'].includes(d)) {
              expect(rank(d)).toBeGreaterThanOrEqual(rank(last[i]));
            }
          });
          changes.push(now.filter((d, i) => d !== last[i]).length);
          last = now;
        }
        // Not all at once.
        expect(Math.max(...changes)).toBeLessThan(last.length * 0.8);
        expect(changes.filter((c) => c > 0).length).toBeGreaterThan(2);
      }
    });
  });

  it.each(['highSeat', 'throne'] as const)('decorates a %s only as the slider says', (kind) => {
    const ornaments = (decoration: number) =>
      chairParts(seat(kind, { decoration })).filter((p) => p.role === 'ornament').length;
    expect(ornaments(0)).toBe(0);
    expect(ornaments(0.3)).toBeGreaterThan(2);
    expect(ornaments(1)).toBeGreaterThan(ornaments(0.5));
    const shown = (decoration: number) =>
      FURNITURE.fields
        .filter((f) => f.showIf?.({ ...FURNITURE.defaults, ...furniturePiece(kind), decoration }))
        .map((f) => f.key);
    expect(shown(0.5)).toContain('mood');
    expect(shown(0)).not.toContain('mood');
  });

  it('is drawn the same for the same design, its gems dirtied by wear', () => {
    const calls = (more: Settings) => {
      const c = seat('throne', { decoration: 1, ...more });
      const recording = recordingContext(c.width, c.height);
      drawChair(recording.ctx, c);
      return recording.calls;
    };
    expect(calls({ mood: 1 })).toEqual(calls({ mood: 1 }));
    expect(calls({ mood: 1 })).not.toEqual(calls({ mood: 0 }));
    const gem = chairParts(seat('throne', {})).find((p) => p.ornament === 'gem')!.tint!;
    const fills = (wear: number) =>
      calls({ wear })
        .filter((c) => c.name === 'set fillStyle')
        .map((c) => c.args[0]);
    expect(fills(0)).toContain(gem);
    expect(fills(0.6)).not.toContain(gem);
  });
});

describe('the gems of a seat', () => {
  it('match a cloth by its hue; white, grey and black match none', () => {
    const [ruby, emerald, sapphire, amethyst, topaz] = JEWELS;
    expect(matchingJewel('#a03030')).toBe(ruby);
    expect(matchingJewel('#2f6b3d')).toBe(emerald);
    expect(matchingJewel('#305080')).toBe(sapphire);
    expect(matchingJewel('#5b3a7a')).toBe(amethyst);
    expect(matchingJewel('#c9a447')).toBe(topaz);
    for (const color of ['#ffffff', '#808080', '#101010', '#8b877c']) {
      expect(matchingJewel(color)).toBeNull();
    }
    expect(matchingJewel(CLOTH['red'].color)).toBe(ruby);
    expect(matchingJewel(CLOTH['blue'].color)).toBe(sapphire);
  });

  it('often, but not always, match the cushion; any kind without one, or a colorless one', () => {
    const matching = MANY.filter((seed) => jewelOf('#305080', seed) === JEWELS[2]).length;
    expect(matching / MANY.length).toBeGreaterThan(0.65);
    expect(matching / MANY.length).toBeLessThan(0.92);
    for (const cloth of [null, '#808080']) {
      const kinds = JEWELS.map((j) => MANY.filter((seed) => jewelOf(cloth, seed) === j).length);
      expect(Math.min(...kinds)).toBeGreaterThan(MANY.length * 0.1);
    }
    expect(jewelOf('#305080', 7)).toBe(jewelOf('#305080', 7));
  });

  it("are the throne's stone too, whatever the decoration", () => {
    for (const seed of SEEDS) {
      for (const decoration of [0, 1]) {
        const c = seat('throne', { decoration, color: 'blue' }, seed);
        const gems = chairParts(c).filter((p) => p.ornament === 'gem');
        expect(gems.find((p) => p.role === 'finial')!.tint).toBe(jewelOf(c.cloth, seed));
      }
    }
    expect(channels(JEWELS[0])).toHaveLength(3);
  });
});

describe("a seat's corners", () => {
  it('come in every shape, front and rear mostly alike, either the larger', () => {
    const all = MANY.map(cornersOf);
    for (const end of ['rear', 'front'] as const) {
      expect(new Set(all.map((c) => c[end].design))).toEqual(
        new Set(['ball', 'block', 'octagon', 'pyramid', 'disc', 'none']),
      );
      for (const c of all) {
        expect(c[end].size).toBeGreaterThanOrEqual(0.06);
        expect(c[end].size).toBeLessThanOrEqual(0.09);
      }
    }
    const share = (test: (c: ReturnType<typeof cornersOf>) => boolean) =>
      all.filter(test).length / all.length;
    expect(share((c) => c.rear.design === c.front.design)).toBeGreaterThan(0.55);
    expect(share((c) => c.rear.design !== c.front.design)).toBeGreaterThan(0.15);
    expect(share((c) => c.front.size > c.rear.size)).toBeGreaterThan(0.2);
    expect(share((c) => c.front.size < c.rear.size)).toBeGreaterThan(0.2);
    expect(share((c) => c.front.size === c.rear.size)).toBeGreaterThan(0.15);
    expect(share((c) => c.rear.design === 'ball')).toBeLessThan(0.45);
    // Never all four without.
    expect(all.some((c) => c.rear.design === 'none' && c.front.design === 'none')).toBe(false);
  });

  it('are as large as they are said to be, and nothing where there is none', () => {
    expect(cornerParts(50, 50, 10, 'none', 3, 'back')).toEqual([]);
    for (const design of ['ball', 'block', 'octagon', 'pyramid', 'disc'] as const) {
      const [part] = cornerParts(50, 50, 10, design, 3, 'back');
      const box = boxOf(part.shape);
      expect(middle(part).x).toBeCloseTo(50);
      expect(middle(part).y).toBeCloseTo(50);
      expect(box.w).toBeGreaterThan(17);
      expect(box.w).toBeLessThan(21);
      expect(part).toMatchObject({ corner: design, group: 'back', role: 'finial' });
    }
  });

  it.each(['highSeat', 'throne'] as const)(
    'are those of the design on a %s, plain or not',
    (kind) => {
      for (const seed of SEEDS) {
        const { rear, front } = cornersOf(seed);
        const count = (decoration: number) =>
          chairParts(seat(kind, { decoration }, seed)).filter((p) => p.corner).length;
        const there = (rear.design === 'none' ? 0 : 2) + (front.design === 'none' ? 0 : 2);
        expect(count(0)).toBe(there);
        expect(count(1)).toBe(there);
      }
    },
  );
});
