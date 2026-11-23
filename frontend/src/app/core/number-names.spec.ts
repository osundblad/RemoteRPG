import { describe, expect, it } from 'vitest';
import { numberNames } from './number-names';

/** The names numbered, none of them to be kept as given. */
function named(names: string[], taken: string[] = [], max = 50): string[] {
  return numberNames(
    names.map((name) => ({ name })),
    taken,
    max,
  );
}

describe('numberNames', () => {
  it.each([
    [['Orc', 'Orc', 'Orc'], [], ['Orc 1', 'Orc 2', 'Orc 3']],
    [['Orc', 'Orc', 'Orc'], ['Orc 4'], ['Orc 5', 'Orc 6', 'Orc 7']],
    [['Orc'], ['Orc'], ['Orc 2']],
    [['Orc', 'Orc'], ['Orc'], ['Orc 2', 'Orc 3']],
    [['Grak'], [], ['Grak']],
    [['Grak', 'Orc', 'Grak'], ['Wolf'], ['Grak 1', 'Orc', 'Grak 2']],
    [['Guard 7'], ['Guard 7'], ['Guard 7']],
    [['Guard', 'Guard 7'], [], ['Guard 8', 'Guard 7']],
    [['Orc'], ['Orc leader', 'Orc 12b', 'Big Orc 3'], ['Orc']],
    [['Orc leader', 'Orc leader'], ['Orc 4'], ['Orc leader 1', 'Orc leader 2']],
    [[' Orc ', 'Orc'], [' Orc 2 '], ['Orc 3', 'Orc 4']],
    [[], ['Orc'], []],
  ])('names %j with %j on the map %j', (names, taken, expected) => {
    expect(named(names, taken)).toEqual(expected);
  });

  it('keeps the names that are to stay as given, going on from them', () => {
    expect(numberNames([{ name: 'Orc', asGiven: true }, { name: 'Orc' }], ['Orc'], 50)).toEqual([
      'Orc',
      'Orc 2',
    ]);
  });

  it('cuts long names, so that a number fits, and goes on from those cut before', () => {
    const long = 'x'.repeat(60);
    expect(named([long])).toEqual(['x'.repeat(50)]);
    const first = named([long, long]);
    expect(first).toEqual([`${'x'.repeat(45)} 1`, `${'x'.repeat(45)} 2`]);
    expect(named([long], first)).toEqual([`${'x'.repeat(45)} 3`]);
    expect(named([long], ['x'.repeat(50)])).toEqual([`${'x'.repeat(45)} 2`]);
    expect(named(Array(1200).fill(long)).every((name) => name.length <= 50)).toBe(true);
  });
});
