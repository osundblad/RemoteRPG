import { describe, expect, it } from 'vitest';
import { recordingContext } from '../../testing/recording-context';
import {
  boxOf,
  Chair,
  CHAIR_KINDS,
  ChairKind,
  chairParts,
  drawChair,
  MATERIALS,
  paintChance,
  PAINTS,
  woodPixels,
} from './chairs';
import { chairOf, FURNITURE } from './furniture';
import { PX_PER_SQUARE, Settings } from './object-generator';

const SEEDS = Array.from({ length: 200 }, (_, i) => i * 7919 + 1);

/** The settings of a chair of the kind, sized as picking the kind sizes it. */
const settingsOf = (kind: ChairKind, more: Settings = {}): Settings => ({
  ...FURNITURE.adjust!('kind', { ...FURNITURE.defaults, kind }),
  ...more,
});
const chair = (kind: ChairKind, more: Settings = {}, seed = 3): Chair =>
  chairOf(settingsOf(kind, more), seed);

describe('chairs', () => {
  it('come in five kinds, each sized to fit when picked', () => {
    expect(Object.keys(CHAIR_KINDS)).toEqual(['chair', 'stool', 'armchair', 'highSeat', 'throne']);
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

  it('shows the settings each kind has', () => {
    const shown = (kind: string, more: Settings = {}) =>
      FURNITURE.fields
        .filter((f) => !f.showIf || f.showIf({ ...FURNITURE.defaults, kind, ...more }))
        .map((f) => f.key);
    expect(shown('chair')).toEqual(
      expect.arrayContaining(['material', 'paint', 'back', 'cushion', 'wear']),
    );
    expect(shown('chair')).not.toContain('color');
    expect(shown('chair', { cushion: true })).toEqual(expect.arrayContaining(['color', 'grain']));
    expect(shown('chair')).not.toContain('pattern');
    expect(shown('stool')).toEqual(expect.arrayContaining(['shape', 'cushion']));
    expect(shown('armchair')).toEqual(expect.arrayContaining(['color', 'tufted', 'wear']));
    expect(shown('armchair')).not.toContain('material');
    expect(shown('throne')).toEqual(expect.arrayContaining(['material', 'trim', 'color']));
    expect(shown('throne')).not.toContain('paint');
    expect(shown('carpet')).not.toContain('wear');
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

  it('break when nearly broken: the back off and aside, an arm snapped, a cushion pushed off', () => {
    const parts = chairParts(chair('highSeat', { wear: 0.9 }));
    expect(parts.find((p) => p.role === 'back')?.move?.turn).not.toBe(0);
    expect(parts.filter((p) => p.role === 'arm' && p.move)).toHaveLength(1);
    expect(parts.find((p) => p.role === 'cushion')?.move).toBeDefined();
    expect(chairParts(chair('highSeat', { wear: 0.7 })).some((p) => p.move)).toBe(false);
    // A broken stool has lost a leg.
    const legs = (wear: number) =>
      chairParts(chair('stool', { wear })).filter((p) => p.role === 'leg').length;
    expect(legs(0.9)).toBe(legs(0) - 1);
  });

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
    expect(stuffing(strokes('armchair', 0.95))).toBeGreaterThan(0);
    expect(stuffing(strokes('armchair', 0.3))).toBe(0);
  });

  it('draw a buttoned back on an armchair when asked', () => {
    const count = (tufted: boolean) => {
      const c = chair('armchair', { tufted });
      const { ctx, calls } = recordingContext(c.width, c.height);
      drawChair(ctx, c);
      return calls.filter((call) => call.name === 'ellipse').length;
    };
    expect(count(true)).toBe(count(false) + 10);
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

  it('is rubbed paler where worn', () => {
    expect(mean(woodPixels(60, 60, { ...base, wear: 1 }, 'x'))).toBeGreaterThan(
      mean(woodPixels(60, 60, base, 'x')),
    );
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
