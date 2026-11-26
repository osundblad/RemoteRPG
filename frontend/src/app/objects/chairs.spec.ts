import { describe, expect, it } from 'vitest';
import { furniturePiece } from '../../testing/furniture-piece';
import { placedPoints, recordingContext } from '../../testing/recording-context';
import {
  arcBack,
  Chair,
  CHAIR_KINDS,
  ChairKind,
  chairParts,
  drawChair,
  MATERIALS,
  paintChance,
  PAINTS,
} from './chairs';
import { cushionOf, drawParts } from './part-drawing';
import { woodPixels } from './wood-texture';
import { boxOf, Part } from './parts';
import { chairOf, FURNITURE } from './furniture';
import { LEATHERS } from './carpets';
import { PX_PER_SQUARE, Settings } from './object-generator';
import { wornColor } from './worn-wood';

const SEEDS = Array.from({ length: 200 }, (_, i) => i * 7919 + 1);

/** The settings of a chair of the type, sized as picking the type sizes it. */
const settingsOf = (kind: ChairKind, more: Settings = {}): Settings => ({
  ...FURNITURE.adjust!('chairType', { ...FURNITURE.defaults, ...furniturePiece(kind) }),
  ...more,
});
const chair = (kind: ChairKind, more: Settings = {}, seed = 3): Chair =>
  chairOf(settingsOf(kind, more), seed);

describe('chairs', () => {
  it('come in four types, each sized to fit when picked', () => {
    expect(Object.keys(CHAIR_KINDS)).toEqual(['chair', 'stool', 'highSeat', 'throne']);
    for (const [kind, k] of Object.entries(CHAIR_KINDS)) {
      const spec = FURNITURE.spec(settingsOf(kind as ChairKind));
      expect(spec).toMatchObject({
        name: k.name,
        width: k.width,
        height: k.length,
        image: true,
        overhead: false,
      });
    }
    expect(FURNITURE.spec(settingsOf('stool', { shape: 'round' }))).toMatchObject({
      name: 'Round stool',
      round: true,
    });
    // Back to a carpet, the carpet's size.
    expect(FURNITURE.adjust!('kind', { ...settingsOf('throne'), kind: 'carpet' })).toMatchObject({
      width: 3,
      length: 5,
    });
  });

  it.each(Object.keys(CHAIR_KINDS))('lays out a %s within its picture, at any wear', (kind) => {
    for (const wear of [0, 0.5, 0.79]) {
      const c = chair(kind as ChairKind, { wear, cushion: true });
      for (const part of chairParts(c)) {
        const box = boxOf(part.shape);
        expect(box.x, `${kind} ${part.role}`).toBeGreaterThanOrEqual(-0.5);
        expect(box.y).toBeGreaterThanOrEqual(-0.5);
        expect(box.x + box.w).toBeLessThanOrEqual(c.width + 0.5);
        expect(box.y + box.h).toBeLessThanOrEqual(c.height + 0.5);
        expect(part.move).toBeUndefined();
      }
    }
  });

  it("upholsters a cushion or a seat's cover in cloth or in leather, of leather's own colors", () => {
    const shown = (kind: string, more: Settings = {}) =>
      FURNITURE.fields
        .filter(
          (f) => !f.showIf || f.showIf({ ...FURNITURE.defaults, ...furniturePiece(kind), ...more }),
        )
        .map((f) => f.key);
    expect(shown('chair')).not.toContain('upholstery');
    expect(shown('chair', { cushion: true })).toEqual(
      expect.arrayContaining(['upholstery', 'color']),
    );
    expect(shown('chair', { cushion: true })).not.toContain('leatherColor');
    const leathern = shown('highSeat', { upholstery: 'leather' });
    expect(leathern).toContain('leatherColor');
    expect(leathern).not.toContain('color');
    expect(shown('highSeat', { upholstery: 'leather', cover: 'none' })).not.toContain('upholstery');
    expect(FURNITURE.defaults).toMatchObject({ upholstery: 'cloth', leatherColor: 'saddle' });

    const c = chair('highSeat', { upholstery: 'leather', leatherColor: 'oxblood' });
    expect(c).toMatchObject({ leather: true, cloth: LEATHERS['oxblood'].color });
    const cushion = chairParts(c).find((p) => p.material === 'cloth')!;
    expect(cushionOf(c, cushion, 0)).toMatchObject({
      leather: true,
      main: LEATHERS['oxblood'].color,
    });
    const cloth = chair('highSeat');
    expect(cloth.leather).toBe(false);
    expect(
      cushionOf(
        cloth,
        chairParts(cloth).find((p) => p.material === 'cloth')!,
        0,
      ).leather,
    ).toBe(false);
    // Leather only where there is a cushion to make of it.
    expect(chair('chair', { upholstery: 'leather', cushion: false }).leather).toBe(false);
  });

  it('shows the settings each kind has', () => {
    const shown = (kind: string, more: Settings = {}) =>
      FURNITURE.fields
        .filter(
          (f) => !f.showIf || f.showIf({ ...FURNITURE.defaults, ...furniturePiece(kind), ...more }),
        )
        .map((f) => f.key);
    expect(shown('chair')).toEqual(
      expect.arrayContaining(['material', 'paint', 'back', 'cushion', 'wear']),
    );
    expect(shown('chair')).not.toContain('color');
    expect(shown('chair', { cushion: true })).toEqual(expect.arrayContaining(['color', 'grain']));
    expect(shown('chair')).not.toContain('pattern');
    expect(shown('stool')).toEqual(expect.arrayContaining(['shape', 'cushion']));
    expect(shown('throne')).toEqual(expect.arrayContaining(['material', 'trim', 'color']));
    expect(shown('throne')).not.toContain('paint');
    expect(shown('carpet')).not.toContain('wear');
    expect(shown('chair', { back: 'spindles' })).toContain('bend');
    expect(shown('chair', { back: 'slats' })).not.toContain('bend');
    expect(shown('chair', { back: 'solid' })).toContain('ornaments');
    expect(shown('chair', { back: 'slats' })).not.toContain('ornaments');
    expect(shown('highSeat')).toEqual(expect.arrayContaining(['ornaments', 'cover']));
    expect(shown('throne')).toEqual(expect.arrayContaining(['cover', 'steps']));
    expect(shown('throne')).not.toContain('ornaments');
    for (const kind of ['highSeat', 'throne']) {
      expect(shown(kind)).toContain('decoration');
    }
    expect(shown('chair')).not.toContain('decoration');
    expect(shown('stool')).not.toContain('decoration');
    expect(shown('highSeat', { cover: 'none' })).not.toContain('color');
  });

  it('are painted half the time when neat, falling off exponentially to one in ten when broken', () => {
    expect(paintChance(0)).toBe(0.5);
    expect(paintChance(1)).toBeCloseTo(0.1, 9);
    const painted = (wear: number) =>
      SEEDS.filter((seed) => chair('chair', { wear }, seed).paint !== null).length / SEEDS.length;
    expect(painted(0)).toBeGreaterThan(0.38);
    expect(painted(0)).toBeLessThan(0.62);
    expect(painted(1)).toBeLessThan(0.18);
    const colors = new Set(Object.values(PAINTS).map((p) => p.color));
    expect(
      SEEDS.map((seed) => chair('chair', { wear: 0 }, seed).paint).every(
        (p) => p === null || colors.has(p),
      ),
    ).toBe(true);
    // Chosen, or none; a throne, an armchair, gilding and stone are never painted.
    expect(chair('chair', { paint: 'blue' }).paint).toBe(PAINTS['blue'].color);
    expect(chair('chair', { paint: 'none', wear: 0 }, 5).paint).toBeNull();
    expect(chair('throne', { paint: 'blue' }).paint).toBeNull();
    expect(chair('chair', { paint: 'blue', material: 'gilt' }).paint).toBeNull();
  });

  it('lose slats and spindles the more worn they are', () => {
    const slats = (wear: number) =>
      SEEDS.slice(0, 60).reduce(
        (sum, seed) =>
          sum +
          chairParts(chair('chair', { wear, back: 'spindles' }, seed)).filter(
            (p) => p.role === 'slat',
          ).length,
        0,
      );
    expect(slats(0)).toBe(60 * 6);
    expect(slats(0.7)).toBeLessThan(slats(0.2));
  });

  describe.each(['highSeat', 'throne'] as ChairKind[])('a broken %s', (kind) => {
    /** What became of the seat of a design: its back, its arms and its four knobs. */
    const damage = (seed: number, more: Settings = {}) => {
      const whole = chairParts(chair(kind, { wear: 0.2, ...more }, seed));
      const parts = chairParts(chair(kind, { wear: 0.9, ...more }, seed));
      const back = parts.find((p) => p.role === 'back')!;
      const arms = ['arm0', 'arm1'].map((group, i) => {
        const arm = parts.find((p) => p.role === 'arm' && p.group === group)!;
        const far = arm.move ? (i ? 1 : -1) * arm.move.dx : 0;
        const u = Math.min(chair(kind).width, chair(kind).height);
        return arm.splintered ? 'missing' : far > 0.05 * u ? 'off' : arm.move ? 'askew' : 'whole';
      });
      const corners = parts.filter((p) => p.corner);
      const least = Math.min(...whole.filter((p) => p.corner).map((p) => boxOf(p.shape).w));
      const pegs = corners.filter((p) => boxOf(p.shape).w < least * 0.6).length;
      const rolled = corners.filter((p) => p.level === 0.5).length;
      return { parts, whole, back, arms, pegs, rolled };
    };

    it('is broken each its own way: every fate of its back, arms and knobs comes up', () => {
      const seen = { back: new Set<string>(), arms: new Set<string>(), ways: new Set<string>() };
      let pegs = 0;
      let rolled = 0;
      for (const seed of SEEDS) {
        const d = damage(seed);
        const u = Math.min(chair(kind).width, chair(kind).height);
        const back = !d.back.move ? 'whole' : d.back.move.dy < -0.05 * u ? 'off' : 'askew';
        seen.back.add(back);
        d.arms.forEach((arm) => seen.arms.add(arm));
        seen.ways.add(`${back} ${d.arms.join(' ')} ${d.pegs} ${d.rolled}`);
        pegs += d.pegs > 0 ? 1 : 0;
        rolled += d.rolled > 0 ? 1 : 0;
        // Nearly broken: something wrong with its back or arms, what covers it pushed aside.
        expect(back !== 'whole' || d.arms.some((arm) => arm !== 'whole'), `${seed}`).toBe(true);
        expect(d.parts.find((p) => p.role === 'cushion')?.move).toBeDefined();
      }
      expect([...seen.back].sort()).toEqual(['askew', 'off', 'whole']);
      expect([...seen.arms].sort()).toEqual(['askew', 'missing', 'off', 'whole']);
      expect(seen.ways.size).toBeGreaterThan(40);
      expect(pegs).toBeGreaterThan(SEEDS.length * 0.3);
      expect(rolled).toBeGreaterThan(SEEDS.length * 0.2);
    });

    it('is whole until nearly broken, and the same for the same design', () => {
      for (const seed of SEEDS.slice(0, 30)) {
        const parts = chairParts(chair(kind, { wear: 0.79 }, seed));
        expect(parts.some((p) => p.move || p.splintered)).toBe(false);
        expect(chairParts(chair(kind, { wear: 0.9 }, seed))).toEqual(
          chairParts(chair(kind, { wear: 0.9 }, seed)),
        );
      }
    });

    it('takes what is on a part along with it, and away with it', () => {
      for (const seed of SEEDS.slice(0, 80)) {
        const d = damage(seed, { decoration: 1 });
        for (const group of ['arm0', 'arm1', 'back']) {
          const on = d.parts.filter((p) => p.group === group && p.level !== 0.5);
          expect(on.length).toBeGreaterThan(0);
          expect(new Set(on.map((p) => JSON.stringify(p.move))).size, `${seed} ${group}`).toBe(1);
        }
        d.arms.forEach((arm, i) => {
          const on = d.parts.filter((p) => p.group === `arm${i}` && p.role === 'ornament');
          const all = d.whole.filter((p) => p.group === `arm${i}` && p.role === 'ornament');
          if (arm === 'missing') {
            const stub = boxOf(d.parts.find((p) => p.group === `arm${i}`)!.shape);
            expect(on.length).toBeLessThan(all.length);
            for (const o of on) {
              expect(boxOf(o.shape).y + boxOf(o.shape).h).toBeLessThanOrEqual(stub.y + stub.h + 1);
            }
          } else {
            // All of it, but what was on a corner that is gone.
            expect(on.length).toBeGreaterThanOrEqual(all.length - 1);
          }
        });
      }
    });
  });

  it('keep a gilded line off the splinters of an arm broken off', () => {
    const seed = SEEDS.find((s) =>
      chairParts(chair('throne', { wear: 0.9 }, s)).some((p) => p.splintered),
    )!;
    const gold = (trim: boolean) => {
      const c = chair('throne', { wear: 0.9, trim }, seed);
      const { ctx, calls } = recordingContext(c.width, c.height);
      drawParts(
        ctx,
        c,
        chairParts(c).filter((p) => p.splintered),
      );
      return calls.length;
    };
    expect(gold(true)).toBe(gold(false));
  });

  it('break a stool', () => {
    // A broken stool has lost a leg.
    const legs = (wear: number) =>
      chairParts(chair('stool', { wear })).filter((p) => p.role === 'leg').length;
    expect(legs(0.9)).toBe(legs(0) - 1);
  });

  it.each(Object.keys(CHAIR_KINDS) as ChairKind[])(
    'draws a broken %s within its picture, grown for what lies past it, the chair in the middle',
    (kind) => {
      const whole = CHAIR_KINDS[kind];
      let grown = 0;
      for (const seed of SEEDS.slice(0, 40)) {
        for (const wear of [0.8, 1]) {
          for (const more of [{ steps: 'none' }, { steps: 'two' }] as Settings[]) {
            const settings = settingsOf(kind, {
              wear,
              cushion: true,
              ornaments: true,
              decoration: 1,
              ...more,
            });
            const spec = FURNITURE.spec(settings, seed);
            const w = spec.width * PX_PER_SQUARE;
            const h = spec.height * PX_PER_SQUARE;
            const pad = chairOf(settings, seed).pad!;
            // As much on every side, so its middle stays where it was.
            expect(w).toBeCloseTo(whole.width * PX_PER_SQUARE + 2 * pad, 6);
            expect(h).toBeCloseTo(whole.length * PX_PER_SQUARE + 2 * pad, 6);
            const { ctx, calls } = recordingContext(w, h);
            FURNITURE.draw(ctx, settings, seed);
            expect(calls.find((c) => c.name === 'translate')?.args).toEqual([pad, pad]);
            const off = placedPoints(calls).filter(
              (p) => p.x < -1 || p.x > w + 1 || p.y < -1 || p.y > h + 1,
            );
            expect(off, `${kind} ${seed} ${wear}`).toEqual([]);
            grown = Math.max(grown, pad);
          }
        }
      }
      // A stool has nothing to lie past it: it only loses a leg.
      expect(grown > 0).toBe(kind !== 'stool');
      // No more than it needs, and not before it breaks.
      expect(grown).toBeLessThan(0.4 * PX_PER_SQUARE);
      expect(FURNITURE.spec(settingsOf(kind, { wear: 0.79 }), 3)).toMatchObject({
        width: whole.width,
        height: whole.length,
      });
      // The size it has whole, where no design is asked for.
      expect(FURNITURE.spec(settingsOf(kind, { wear: 1 })).width).toBe(whole.width);
    },
  );

  it('draw cracks across a worn seat, and stuffing through torn cloth', () => {
    const strokes = (kind: ChairKind, wear: number) => {
      const c = chair(kind, { wear });
      const { ctx, calls } = recordingContext(c.width, c.height);
      drawChair(ctx, c);
      return calls;
    };
    const lines = (calls: { name: string }[]) => calls.filter((c) => c.name === 'lineTo').length;
    expect(lines(strokes('chair', 0.9))).toBeGreaterThan(lines(strokes('chair', 0.2)));
    const stuffing = (calls: { name: string; args: unknown[] }[]) =>
      calls.filter((c) => c.name === 'set fillStyle' && c.args[0] === '#e3d9c1').length;
    expect(stuffing(strokes('highSeat', 0.78))).toBeGreaterThan(0);
    expect(stuffing(strokes('highSeat', 0.3))).toBe(0);
  });

  it('draws a stain or a tear on a cloth just after the cloth, so a part lying over it covers it', () => {
    const look = { ...chair('chair', { wear: 0.95 }, 5), material: '#123456', paint: null };
    const cloth: Part = {
      shape: { type: 'rect', x: 10, y: 10, w: look.width - 20, h: look.height - 20, r: 0 },
      material: 'cloth',
      role: 'bedding',
      level: 1,
      along: 'x',
      puff: 0.3,
    };
    const board: Part = {
      shape: { type: 'rect', x: 0, y: 0, w: look.width, h: look.height, r: 0 },
      material: 'wood',
      role: 'frame',
      level: 2,
      along: 'x',
    };
    const { ctx, calls } = recordingContext(look.width, look.height);
    drawParts(ctx, look, [board, cloth]);
    const at = (test: (c: { name: string; args: unknown[] }) => boolean) =>
      calls.flatMap((c, i) => (test(c) ? [i] : []));
    const tears = at((c) => c.name === 'set fillStyle' && c.args[0] === '#e3d9c1');
    const stains = at((c) => c.name === 'set globalCompositeOperation' && c.args[0] === 'multiply');
    const wood = at((c) => c.name === 'set fillStyle' && c.args[0] === '#123456');
    expect(tears.length).toBeGreaterThan(0);
    expect(stains.length).toBeGreaterThan(0);
    expect(Math.max(...tears, ...stains)).toBeLessThan(Math.min(...wood));
  });

  it('bend a spindle back round the sitter, from straight to a quarter of a circle', () => {
    const straight = arcBack({ x: 0, y: 10 }, { x: 100, y: 10 }, 0, 6);
    // Straight within a hair (a bend of nothing would divide by nothing).
    for (const p of straight.rail) {
      expect(p.y).toBeCloseTo(10, 1);
    }
    for (const s of straight.spindles) {
      expect(s.inward.y).toBeCloseTo(1, 3);
    }
    const quarter = arcBack({ x: 0, y: 10 }, { x: 100, y: 10 }, 1, 6);
    // Its ends where the chord's are, its middle bowed back (up) by the sagitta of a quarter circle.
    expect(quarter.rail[0].x).toBeCloseTo(0, 6);
    expect(quarter.rail[0].y).toBeCloseTo(10, 6);
    expect(quarter.rail.at(-1)!.x).toBeCloseTo(100, 6);
    const radius = 100 / (2 * Math.sin(Math.PI / 4));
    expect(quarter.rail[8].y).toBeCloseTo(10 - radius * (1 - Math.cos(Math.PI / 4)), 6);
    // The spindles fan in towards the seat.
    expect(quarter.spindles[0].inward.x).toBeGreaterThan(0.2);
    expect(quarter.spindles.at(-1)!.inward.x).toBeLessThan(-0.2);
    // A chair's spindles follow the bend: the outer ones lean, so their boxes widen.
    const spindles = (bend: number) =>
      chairParts(chair('chair', { back: 'spindles', bend, wear: 0 })).filter(
        (p) => p.role === 'slat',
      );
    expect(spindles(0)).toHaveLength(6);
    expect(boxOf(spindles(1)[0].shape).w).toBeGreaterThan(boxOf(spindles(0)[0].shape).w);
  });

  it('carry ornaments when asked: the middle one never smaller than those at the sides', () => {
    for (const seed of SEEDS.slice(0, 40)) {
      for (const kind of ['chair', 'highSeat'] as const) {
        const c = chair(kind, { ornaments: true, back: 'solid', wear: 0 }, seed);
        const ornaments = chairParts(c).filter((p) => p.role === 'ornament');
        expect(ornaments.length, `${kind} ${seed}`).toBeGreaterThan(0);
        const atMiddle = (o: (typeof ornaments)[number]) =>
          Math.abs(boxOf(o.shape).x + boxOf(o.shape).w / 2 - c.width / 2) < 1;
        for (const middle of ornaments.filter(atMiddle)) {
          for (const side of ornaments.filter((o) => !atMiddle(o))) {
            expect(boxOf(middle.shape).w).toBeGreaterThanOrEqual(boxOf(side.shape).w);
          }
        }
      }
    }
    const high = chairParts(chair('highSeat', { ornaments: true }));
    expect(high.find((p) => p.role === 'ornament')?.ornament).toBe('rosette');
    // On the arms, where they meet the back.
    expect(high.filter((p) => p.role === 'ornament' && p.group?.startsWith('arm'))).toHaveLength(2);
    expect(
      chairParts(chair('chair', { ornaments: false, back: 'solid' })).some(
        (p) => p.role === 'ornament',
      ),
    ).toBe(false);
    expect(
      chairParts(chair('chair', { ornaments: true, back: 'slats' })).some(
        (p) => p.role === 'ornament',
      ),
    ).toBe(false);
  });

  it('cover a high seat or throne with a cushion, a cloth lying flat, or nothing', () => {
    for (const kind of ['highSeat', 'throne'] as const) {
      const covers = (cover: string) =>
        chairParts(chair(kind, { cover })).filter((p) => p.role === 'cushion');
      expect(covers('cushion')).toHaveLength(1);
      expect(covers('cushion')[0].puff).toBeGreaterThan(0.5);
      expect(covers('cloth')).toHaveLength(1);
      expect(covers('cloth')[0].puff).toBeLessThan(0.3);
      expect(covers('none')).toHaveLength(0);
    }
  });

  it('put a throne on steps, none to two, half the time on a platform reaching to its sides, within its picture', () => {
    for (const [steps, count] of [
      ['none', 0],
      ['one', 1],
      ['two', 2],
    ] as const) {
      const c = chair('throne', { steps });
      const parts = chairParts(c);
      expect(parts.filter((p) => p.role === 'step')).toHaveLength(count === 0 ? 0 : count + 1);
      for (const part of parts) {
        const box = boxOf(part.shape);
        expect(box.y + box.h).toBeLessThanOrEqual(c.height + 0.5);
        expect(box.x + box.w).toBeLessThanOrEqual(c.width + 0.5);
      }
    }
    // On a platform reaching to its sides, the throne itself is narrower than the picture.
    const platforms = SEEDS.filter((seed) => {
      const c = chair('throne', { steps: 'one' }, seed);
      const crest = chairParts(c).find((p) => p.role === 'back')!;
      return boxOf(crest.shape).w < c.width * 0.9;
    }).length;
    expect(platforms / SEEDS.length).toBeGreaterThan(0.35);
    expect(platforms / SEEDS.length).toBeLessThan(0.65);
  });

  it('break off a back with everything on it, turning together', () => {
    const seed = SEEDS.find((s) => {
      const all = chairParts(chair('highSeat', { ornaments: true, wear: 0.9 }, s));
      return all.find((p) => p.role === 'back')!.move && !all.some((p) => p.level === 0.5);
    })!;
    const parts = chairParts(chair('highSeat', { ornaments: true, wear: 0.9 }, seed));
    const back = parts.filter((p) => p.group === 'back');
    expect(back.length).toBeGreaterThan(3);
    expect(new Set(back.map((p) => JSON.stringify(p.move))).size).toBe(1);
  });
});

describe('wood seen from above', () => {
  const base = {
    material: MATERIALS['oak'].color,
    paint: null,
    wear: 0,
    stone: false,
    gilt: false,
    seed: 4,
  };
  const mean = (pixels: Uint8ClampedArray) => {
    let sum = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      sum += pixels[i] + pixels[i + 1] + pixels[i + 2];
    }
    return sum / (pixels.length / 4);
  };
  /** How much the pixels vary along a line across the grain and along it. */
  const variation = (pixels: Uint8ClampedArray, w: number, across: boolean) => {
    let sum = 0;
    for (let i = 1; i < 40; i++) {
      const [x0, y0, x1, y1] = across ? [10, i - 1, 10, i] : [i - 1, 10, i, 10];
      sum += Math.abs(pixels[(y1 * w + x1) * 4] - pixels[(y0 * w + x0) * 4]);
    }
    return sum;
  };

  it('has its grain running along the part', () => {
    const along = woodPixels(40, 40, base, 'x');
    expect(variation(along, 40, true)).toBeGreaterThan(variation(along, 40, false));
    expect(woodPixels(40, 40, base, 'x')).toEqual(along);
  });

  it('is covered by its paint, chipped to the wood the more worn', () => {
    const paint = PAINTS['blue'].color;
    const share = (wear: number) => {
      const pixels = woodPixels(60, 60, { ...base, paint, wear }, 'x');
      let blue = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        blue += pixels[i + 2] > pixels[i] ? 1 : 0;
      }
      return blue / (pixels.length / 4);
    };
    expect(share(0)).toBeGreaterThan(0.9);
    expect(share(1)).toBeLessThan(share(0) - 0.2);
  });

  it('is darkened by wear, never paler, painted or not, of stone or gilded', () => {
    for (const more of [{}, { paint: PAINTS['blue'].color }, { stone: true }, { gilt: true }]) {
      const worn = [0, 0.25, 0.5, 0.75, 1].map((wear) =>
        mean(woodPixels(60, 60, { ...base, ...more, wear }, 'x')),
      );
      for (let i = 1; i < worn.length; i++) {
        expect(worn[i], JSON.stringify(more)).toBeLessThan(worn[i - 1]);
      }
    }
    // As dark as it is grimy, when that is told apart from its wear.
    expect(mean(woodPixels(60, 60, { ...base, wear: 1, grime: 0 }, 'x'))).toBeGreaterThan(
      mean(woodPixels(60, 60, { ...base, wear: 1 }, 'x')) * 1.05,
    );
  });

  it('is darker worn than neat with any paint chipping off any wood', () => {
    for (const [name, { color }] of Object.entries(MATERIALS)) {
      for (const [paint, { color: painted }] of Object.entries(PAINTS)) {
        const worn = [0, 0.5, 1].map((wear) =>
          mean(
            woodPixels(
              60,
              60,
              {
                ...base,
                material: wornColor(color, wear),
                paint: wornColor(painted, wear),
                wear,
              },
              'x',
            ),
          ),
        );
        expect(worn[1], `${paint} on ${name}`).toBeLessThan(worn[0]);
        expect(worn[2], `${paint} on ${name}`).toBeLessThan(worn[0]);
      }
    }
  });

  it.each(Object.keys(CHAIR_KINDS) as ChairKind[])('is drawn darker in a worn %s', (kind) => {
    const fills = (wear: number) => {
      const c = chair(kind, { wear, material: 'oak', paint: 'none', steps: 'one' });
      const { ctx, calls } = recordingContext(c.width, c.height);
      drawChair(ctx, c);
      return calls.filter((call) => call.name === 'set fillStyle').map((call) => call.args[0]);
    };
    const oak = MATERIALS['oak'].color;
    expect(fills(0)).toContain(oak);
    expect(fills(0.5)).toContain(wornColor(oak, 0.5));
    expect(fills(0.5)).not.toContain(oak);
  });

  it('draws a chair of every kind in its picture', () => {
    for (const kind of Object.keys(CHAIR_KINDS) as ChairKind[]) {
      const settings = settingsOf(kind);
      const spec = FURNITURE.spec(settings);
      const { ctx, calls } = recordingContext(
        spec.width * PX_PER_SQUARE,
        spec.height * PX_PER_SQUARE,
      );
      FURNITURE.draw(ctx, settings, 2);
      expect(calls.length, kind).toBeGreaterThan(10);
    }
  });
});
