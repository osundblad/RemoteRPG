import { beforeAll, describe, expect, it } from 'vitest';
import { recordingContext } from '../../testing/recording-context';
import { useStatuePartImages } from '../../testing/statue-part-images';
import { STATUE_PARTS } from './statue-parts';
import { composeStatue } from './statue-templates';
import { fountainFigureOf, STONE_POOLS } from './stone-pools';
import { drawStatue, FIGURES, STATUES } from './statues';
import { STATUE_TEMPLATES } from './statue-templates';

/** A stand-in picture per part, so the drawing calls show which part was drawn. */
const STAND_INS = new Map(STATUE_PARTS.map((p) => [p.id, { part: p.id } as never]));

beforeAll(() => useStatuePartImages(STAND_INS));

function draw(condition: string, figure = 'warrior', seed = 4) {
  const { ctx, calls } = recordingContext(300, 300);
  drawStatue(ctx, {
    x: 150,
    y: 150,
    u: 240,
    figure,
    color: '#a9a397',
    weathered: '#5f7a3a',
    condition,
    seed,
  });
  return calls;
}

const drawnParts = (calls: { name: string; args: unknown[] }[]) =>
  calls.filter((c) => c.name === 'drawImage').map((c) => (c.args[0] as { part: string }).part);

describe('drawStatue', () => {
  it('draws the composed parts in their order, each with its transform', () => {
    const calls = draw('kept');
    const composition = composeStatue(
      'warrior',
      { settings: { weapon: 'any' }, condition: 'kept' },
      4,
    );
    expect(drawnParts(calls)).toEqual(composition.parts.map((p) => p.part));
    expect(calls.filter((c) => c.name === 'setTransform')).toHaveLength(composition.parts.length);
  });

  it('draws the pieces of a broken statue last, clips what snapped, and cracks it', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const calls = draw('ruined', 'warrior', seed);
      const composition = composeStatue(
        'warrior',
        { settings: { weapon: 'any' }, condition: 'ruined', bound: (240 * 0.6) / 1.2 },
        seed,
      );
      expect(drawnParts(calls)).toEqual(
        [...composition.parts, ...composition.fallen].map((p) => p.part),
      );
      const cut = [...composition.fallen, ...composition.parts].filter((p) => p.cut).length;
      expect(calls.filter((c) => c.name === 'clip')).toHaveLength(cut);
      expect(calls.some((c) => c.name === 'stroke')).toBe(true);
    }
  });

  it('leaves out parts whose pictures have not loaded', () => {
    useStatuePartImages(new Map([['body-armour', { part: 'body-armour' } as never]]));
    try {
      expect(drawnParts(draw('kept'))).toEqual(['body-armour']);
    } finally {
      useStatuePartImages(STAND_INS);
    }
  });
});

describe('the Statues generator', () => {
  it('loads the parts before drawing', async () => {
    await expect(STATUES.prepare!()).resolves.toBeUndefined();
    await expect(STONE_POOLS.prepare!()).resolves.toBeUndefined();
  });

  it('offers every kind of statue there is a template for, named for the object it makes', () => {
    expect(Object.keys(FIGURES).sort()).toEqual(STATUE_TEMPLATES.map((t) => t.id).sort());
    const name = (figure: string, condition = 'kept') =>
      STATUES.spec({ ...STATUES.defaults, figure, condition }).name;
    expect(name('warrior')).toBe('Statue of a warrior');
    expect(name('bust', 'ruined')).toBe('Broken bust');
    expect(name('dragon', 'weathered')).toBe('Weathered statue of a dragon');
  });

  describe('the plaque on the plinth', () => {
    const plaqueDrawn = (settings: Record<string, unknown>) => {
      const { ctx, calls } = recordingContext(300, 300);
      STATUES.draw(ctx, { ...STATUES.defaults, ...settings } as never, 4);
      return calls.some((c) => c.name === 'set fillStyle' && c.args[0] === '#7a5a2e');
    };
    const field = STATUES.fields.find((f) => f.key === 'plaque')!;

    it('is there by default, and left off when unticked', () => {
      expect(plaqueDrawn({})).toBe(true);
      expect(plaqueDrawn({ plaque: false })).toBe(false);
      expect(plaqueDrawn({ plinth: 'round', plaque: false })).toBe(false);
    });

    it('is offered only with a plinth', () => {
      expect(field.type).toBe('checkbox');
      expect(field.showIf!({ ...STATUES.defaults, plinth: 'round' })).toBe(true);
      expect(field.showIf!({ ...STATUES.defaults, plinth: 'none' })).toBe(false);
    });
  });

  it('offers only figures standing up for a fountain, or any of them at random by default', () => {
    const field = STONE_POOLS.fields.find((f) => f.key === 'figure');
    const offered = field && field.type === 'select' ? field.options.map((o) => o.value) : [];
    expect(offered).toEqual(['any', 'warrior', 'knight', 'mage', 'priest', 'king', 'angel']);
    expect(STONE_POOLS.defaults['figure']).toBe('any');
  });

  it("puts a fountain's statue of any standing figure, as the design picks, unless one is chosen", () => {
    const seeds = Array.from({ length: 60 }, (_, i) => i * 7919 + 1);
    const settings = { ...STONE_POOLS.defaults, fountain: 'statue' };
    const picked = seeds.map((seed) => fountainFigureOf(settings, seed));
    expect(new Set(picked)).toEqual(
      new Set(['warrior', 'knight', 'mage', 'priest', 'king', 'angel']),
    );
    expect(seeds.map((seed) => fountainFigureOf(settings, seed))).toEqual(picked);
    expect(fountainFigureOf({ ...settings, figure: 'mage' }, 3)).toBe('mage');
    // A figure that makes no fountain, or one no longer known, is any at random too.
    expect(fountainFigureOf({ ...settings, figure: 'bust' }, 3)).toBe(
      fountainFigureOf(settings, 3),
    );
    expect(fountainFigureOf({ ...settings, figure: 'gone' }, 3)).toBe(
      fountainFigureOf(settings, 3),
    );
  });
});
