import { describe, expect, it } from 'vitest';
import { placedPoints, recordingContext } from '../../testing/recording-context';
import { chestOf, MISC, MISC_KINDS } from './misc';
import { PX_PER_SQUARE, randomized, Settings } from './object-generator';
import { random } from './noise';

const of = (more: Settings): Settings => ({ ...MISC.defaults, ...more });
const shown = (settings: Settings, fixed: boolean) =>
  MISC.fields
    .filter((f) => !!f.fixed === fixed && (!f.showIf || f.showIf(settings)))
    .map((f) => f.key);

function draw(settings: Settings, seed: number) {
  const spec = MISC.spec(settings, seed);
  const recording = recordingContext(spec.width * PX_PER_SQUARE, spec.height * PX_PER_SQUARE);
  MISC.draw(recording.ctx, settings, seed);
  return { spec, calls: recording.calls };
}

describe('the Misc generator', () => {
  it('starts as one standing oak barrel with iron hoops', () => {
    expect(MISC.spec(MISC.defaults)).toMatchObject({ name: 'Barrel', round: true, image: true });
    expect(MISC.defaults).toMatchObject({ wood: 'oak', hoops: 'iron', barrels: 1 });
  });

  it.each([
    [{}, ['barrelState', 'barrels', 'barrelSize'], ['wood', 'hoops', 'wear']],
    [
      { kind: 'chest' },
      ['chestState', 'chestWidth', 'chestDepth'],
      ['wood', 'paint', 'lid', 'fittings', 'lock', 'wear'],
    ],
    [
      { kind: 'chest', chestState: 'open' },
      ['chestState', 'chestWidth', 'chestDepth'],
      ['wood', 'paint', 'lid', 'fittings', 'contents', 'lock', 'wear'],
    ],
    [
      { kind: 'firewood' },
      ['form', 'stackLength', 'rows'],
      ['firewood', 'logs', 'messiness', 'wear'],
    ],
    [{ kind: 'firewood', form: 'pile' }, ['form', 'pileSize'], ['firewood', 'logs', 'wear']],
    [{ kind: 'sack' }, ['sackState', 'sacks'], ['sackColor', 'messiness']],
    [{ kind: 'sack', sackState: 'open' }, ['sackState', 'sacks'], ['sackColor', 'messiness']],
  ] as [Settings, string[], string[]][])(
    'shows what is made above the line and the rest below it: %o',
    (settings, above, below) => {
      expect(shown(of(settings), true)).toEqual(['kind', ...above]);
      expect(shown(of(settings), false)).toEqual(below);
    },
  );

  it('keeps what is made, and its size, at Randomize', () => {
    const settings = of({ kind: 'chest', chestState: 'open', chestWidth: 1.5 });
    const next = randomized(MISC, settings, new Set(['wood']), random(3));
    for (const field of MISC.fields.filter((f) => f.fixed)) {
      expect(next[field.key]).toBe(settings[field.key]);
    }
    expect(next['wood']).toBe('oak');
    expect(next).not.toEqual(settings);
  });

  it.each([
    [{}, 'Barrel'],
    [{ barrels: 3 }, 'Barrels'],
    [{ barrels: 3, barrelState: 'broken' }, 'Broken barrels'],
    [{ kind: 'chest' }, 'Chest'],
    [{ kind: 'chest', chestState: 'open' }, 'Open chest'],
    [{ kind: 'chest', chestState: 'broken' }, 'Broken chest'],
    [{ kind: 'firewood' }, 'Stack of firewood'],
    [{ kind: 'firewood', form: 'pile' }, 'Pile of firewood'],
    [{ kind: 'sack', sacks: 1 }, 'Sack'],
    [{ kind: 'sack' }, 'Sacks'],
    [{ kind: 'sack', sackState: 'standing', sacks: 1 }, 'Sack'],
    [{ kind: 'sack', sackState: 'mixed' }, 'Sacks'],
    [{ kind: 'sack', sackState: 'open', sacks: 1 }, 'Open sack'],
    [{ kind: 'sack', sackState: 'open' }, 'Open sacks'],
  ] as [Settings, string][])('names %o', (settings, name) => {
    expect(MISC.spec(of(settings)).name).toBe(name);
  });

  it('has a size that follows from its settings, whatever the design', () => {
    for (const settings of [
      of({ barrels: 5, barrelState: 'mixed' }),
      of({ kind: 'chest', chestState: 'broken' }),
      of({ kind: 'sack', sacks: 9, messiness: 1 }),
      of({ kind: 'sack', sackState: 'mixed', sacks: 9, messiness: 1 }),
    ]) {
      expect(MISC.spec(settings, 1)).toEqual(MISC.spec(settings, 2));
    }
    const pile = MISC.spec(of({ kind: 'firewood', form: 'pile', pileSize: 2.5 }));
    expect(pile).toMatchObject({ width: 2.5, height: 2.5, round: true });
    expect(MISC.spec(of({ kind: 'firewood', rows: 3 })).height).toBeGreaterThan(
      MISC.spec(of({ kind: 'firewood' })).height * 2,
    );
  });

  it('stays within its picture, of any size and design', () => {
    const sizes: Settings[] = [
      { barrelSize: 0.4, barrels: 6, barrelState: 'mixed' },
      { barrelSize: 1.5, barrels: 5, barrelState: 'broken' },
      { barrelSize: 1, barrels: 4, barrelState: 'side' },
      { barrelSize: 1, barrels: 1, barrelState: 'mixed' },
      { kind: 'firewood', rows: 3, messiness: 1, logs: 'round' },
      { kind: 'firewood', stackLength: 0.5, messiness: 1 },
      { kind: 'firewood', form: 'pile', pileSize: 0.8 },
      { kind: 'sack', sacks: 12, messiness: 1 },
      { kind: 'sack', sacks: 2, messiness: 1 },
      { kind: 'sack', sackState: 'mixed', sacks: 11, messiness: 1 },
      { kind: 'sack', sackState: 'open', sacks: 1, messiness: 1 },
    ];
    for (const settings of sizes.map(of)) {
      for (let seed = 0; seed < 25; seed++) {
        const { spec, calls } = draw(settings, seed * 7919);
        const off = placedPoints(calls).filter(
          (p) =>
            p.x < -1 ||
            p.y < -1 ||
            p.x > spec.width * PX_PER_SQUARE + 1 ||
            p.y > spec.height * PX_PER_SQUARE + 1,
        );
        expect(off).toEqual([]);
      }
    }
  });

  it.each(Object.keys(MISC_KINDS))('draws another %s for another design', (kind) => {
    const settings = of({ kind });
    expect(draw(settings, 1).calls).toEqual(draw(settings, 1).calls);
    expect(draw(settings, 1).calls).not.toEqual(draw(settings, 2).calls);
  });

  it.each(['constructor', 'toString', 'cupboard'])('draws something for a stored %s', (name) => {
    const stored: Settings[] = [
      { kind: name },
      { barrelState: name, hoops: name, wood: name },
      { kind: 'chest', chestState: name, wood: name, paint: name, fittings: name, contents: name },
      { kind: 'firewood', form: name, firewood: name, logs: name },
      { kind: 'sack', sackColor: name, sackState: name },
    ];
    for (const settings of stored.map(of)) {
      expect(MISC.spec(settings).color).toMatch(/^#[0-9a-f]{6}$/);
      expect(draw(settings, 1).calls.length).toBeGreaterThan(0);
    }
  });

  it('stacks the sacks of a set saved before they could stand, as it did', () => {
    const { sackState, ...saved } = of({ kind: 'sack', sacks: 4 });
    expect(sackState).toBe('stacked');
    expect(MISC.spec(saved)).toEqual(MISC.spec(of({ kind: 'sack', sacks: 4 })));
    expect(draw(saved, 3).calls).toEqual(draw(of({ kind: 'sack', sacks: 4 }), 3).calls);
    const standing = of({ kind: 'sack', sacks: 4, sackState: 'standing' });
    expect(draw(standing, 3).calls).not.toEqual(draw(saved, 3).calls);
  });

  it('paints a chest as chosen, or as comes with the design', () => {
    const paint = (choice: string, seed: number) =>
      chestOf(of({ kind: 'chest', paint: choice }), seed).wood.paint;
    expect(paint('none', 1)).toBeNull();
    expect(paint('red', 1)).toBe('#8d3a32');
    const byChance = Array.from({ length: 40 }, (_, seed) => paint('chance', seed * 7919));
    expect(byChance).toContain(null);
    expect(new Set(byChance).size).toBeGreaterThan(4);
  });
});
