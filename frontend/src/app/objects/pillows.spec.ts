import { describe, expect, it } from 'vitest';
import { placedPoints, recordingContext } from '../../testing/recording-context';
import { bagScene } from './bag-picture';
import { drawStuffed, Stuffed, stuffedBag } from './pillows';

const pillow = (more: Partial<Stuffed> = {}): Stuffed => ({
  kind: 'pillow',
  x: 10,
  y: 20,
  w: 100,
  h: 50,
  turn: 0,
  round: false,
  corner: 2,
  color: '#f0e9d6',
  leather: false,
  grain: 0,
  sacking: false,
  wear: 0,
  messiness: 0,
  trim: null,
  seed: 1,
  ...more,
});
const cushion = (more: Partial<Stuffed> = {}) =>
  pillow({ kind: 'cushion', w: 60, h: 60, corner: 10, color: '#a03030', ...more });

describe('pillows and cushions', () => {
  it('fill their box, a cord along the edge too', () => {
    for (const s of [pillow(), cushion(), cushion({ trim: '#c9a545' }), cushion({ round: true })]) {
      const bag = { ...stuffedBag(s), x: s.w / 2 + 10, y: s.h / 2 + 10 };
      const w = s.w + 20;
      const h = s.h + 20;
      const scene = bagScene([bag], w, h, 1);
      const xs: number[] = [];
      const ys: number[] = [];
      scene.bag.forEach((b, at) => {
        if (b === 0) {
          xs.push(at % w);
          ys.push(Math.floor(at / w));
        }
      });
      for (const [values, size] of [
        [xs, s.w],
        [ys, s.h],
      ] as const) {
        expect(Math.min(...values)).toBeGreaterThanOrEqual(8);
        expect(Math.min(...values)).toBeLessThanOrEqual(13);
        expect(Math.max(...values)).toBeLessThanOrEqual(size + 11);
        expect(Math.max(...values)).toBeGreaterThanOrEqual(size + 6);
      }
    }
  });

  it('have the proportions of their box, a few shapes for each, seen in a mirror or not', () => {
    const cuts = new Set<string>();
    const mirrored = new Set<boolean | undefined>();
    for (let seed = 0; seed < 60; seed++) {
      const bag = stuffedBag(pillow({ seed }));
      expect(bag.cut).toMatchObject({ width: 2, height: 1 });
      cuts.add(JSON.stringify(bag.cut));
      mirrored.add(bag.mirrored);
    }
    expect(cuts.size).toBe(5);
    expect(mirrored.size).toBe(2);
    expect(stuffedBag(pillow({ w: 60, h: 59 })).cut.width).toBe(1);
  });

  it('keep their shape while a slider is moved a little', () => {
    expect(stuffedBag(pillow({ messiness: 0.5 })).cut).toEqual(
      stuffedBag(pillow({ messiness: 0.56 })).cut,
    );
    expect(stuffedBag(cushion({ wear: 0.3 })).cut).toEqual(stuffedBag(cushion({ wear: 0.22 })).cut);
  });

  it('are flatter and looser the more worn, and a pillow has the hollow of a head in a messy bed', () => {
    for (const make of [pillow, cushion]) {
      const neat = stuffedBag(make()).cut;
      const worn = stuffedBag(make({ wear: 1 })).cut;
      expect(worn.fill).toBeLessThan(neat.fill);
    }
    expect(stuffedBag(cushion({ wear: 1 })).cut.loose).toBeGreaterThan(
      stuffedBag(cushion()).cut.loose!,
    );
    expect(stuffedBag(pillow()).cut.dent).toBeUndefined();
    expect(stuffedBag(pillow({ messiness: 0.2 })).cut.dent).toBeUndefined();
    const half = stuffedBag(pillow({ messiness: 0.5 })).cut;
    const full = stuffedBag(pillow({ messiness: 1 })).cut;
    expect(full.dent!.depth).toBeGreaterThan(half.dent!.depth);
    expect(full.loose).toBeGreaterThan(half.loose!);
    expect(stuffedBag(cushion({ messiness: 1 })).cut.dent).toBeUndefined();
  });

  it('are of linen with a hem, of sacking sewn shut, or of leather', () => {
    expect(stuffedBag(pillow()).look).toMatchObject({ cloth: 'smooth', hem: 0.1 });
    const sacking = stuffedBag(pillow({ sacking: true, grain: 0.6 })).look;
    expect(sacking).toMatchObject({ cloth: 'sacking', grain: 0.6 });
    expect(sacking.hem).toBeUndefined();
    expect(stuffedBag(cushion({ leather: true })).look.cloth).toBe('leather');
    expect(stuffedBag(cushion({ leather: true })).cut.stiff).toBeGreaterThan(
      stuffedBag(cushion()).cut.stiff!,
    );
  });

  it('have a button in the middle, or on a trimmed chair a gilded cord round them', () => {
    expect(stuffedBag(cushion()).cut.button).toBe(true);
    expect(stuffedBag(cushion()).look.piping).toBeUndefined();
    const trimmed = stuffedBag(cushion({ trim: '#c9a545' }));
    expect(trimmed.cut.button).toBe(false);
    expect(trimmed.look.piping!.color).toBe('#c9a545');
    expect(trimmed.width + trimmed.look.piping!.width).toBeCloseTo(60);
    expect(stuffedBag(cushion({ round: true })).cut.round).toBe(true);
    expect(stuffedBag(cushion({ corner: 0 })).cut.corner).toBe(0);
    expect(stuffedBag(cushion({ corner: 20 })).cut.corner).toBeGreaterThan(0.3);
  });

  it('are rolled up with straps round them, for a bedroll', () => {
    const straps = { at: [0.3, 0.7], color: '#503020', width: 6 };
    const roll = stuffedBag(pillow({ kind: 'roll', w: 120, h: 30, straps }));
    expect(roll.cut.rolled).toEqual({ straps: [0.3, 0.7] });
    expect(roll.look.straps).toEqual(straps);
  });

  it('are drawn about their middle with the turn taken back, so the light stays at the top left', () => {
    const { ctx, calls } = recordingContext(200, 200);
    drawStuffed(ctx, pillow({ turn: 0.5 }));
    expect(calls.find((c) => c.name === 'translate')!.args).toEqual([60, 45]);
    const turns = calls.filter((c) => c.name === 'rotate').map((c) => c.args[0]);
    // Turned back for the picture; the plain shape drawn without a canvas is turned as the pillow lies.
    expect(turns).toEqual([-0.5, 0.5]);
    expect(placedPoints(calls).length).toBeGreaterThanOrEqual(0);
  });
});
