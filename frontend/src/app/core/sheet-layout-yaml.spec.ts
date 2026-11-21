import { describe, expect, it } from 'vitest';
import { parse, stringify } from 'yaml';
import { block, column, row } from './sheet-layout';
import { sheetLayoutFromFile, sheetLayoutToFile } from './sheet-layout-yaml';

describe('sheet layouts in settings files', () => {
  const layout = column([
    row([
      block('stats', 2, { mode: 'share', value: 2 }),
      block('skills:Combat', null, { mode: 'fixed', value: 240 }),
    ]),
    block('weapons'),
    row([block('hp', null, { mode: 'auto' }), block('gear')], { mode: 'share', value: 3 }),
    block('skills:Stats'),
  ]);

  it('are their rows and blocks by name, with options only when they have some, and read back', () => {
    const file = sheetLayoutToFile(layout);

    expect(file).toEqual([
      { row: [{ stats: { columns: 2, width: 2 } }, { Combat: { width: '240px' } }] },
      'weapons',
      { row: [{ 'hit points': { width: 'auto' } }, 'gear'], width: 3 },
      'skills:Stats', // a group called as a section
    ]);
    const ignored: string[] = [];
    const back = sheetLayoutFromFile(parse(stringify(file)), ['Combat', 'Stats'], ignored);
    expect(back).toEqual(layout);
    expect(ignored).toEqual([]);
  });

  it("write and read the stats' order, each once, only for the stats", () => {
    const ordered = column([{ ...block('stats', 2), order: ['CON', 'STR'] }]);
    expect(sheetLayoutToFile(ordered)).toEqual([{ stats: { columns: 2, order: ['CON', 'STR'] } }]);

    const ignored: string[] = [];
    expect(
      sheetLayoutFromFile(
        [{ stats: { order: ['CON', 'con', 'STR'] } }, { hp: { order: ['STR'] } }],
        [],
        ignored,
      ),
    ).toEqual(column([{ ...block('stats'), order: ['CON', 'STR'] }, block('hp')]));
    expect(ignored).toEqual(['hp order']);
  });

  it('read section and group names ignoring case, and hp for hit points', () => {
    expect(sheetLayoutFromFile(['HP', 'combat', 'Skills: combat'], ['Combat'], [])).toEqual(
      column([block('hp'), block('skills:Combat')]),
    );
  });

  it('leave out what cannot be used and say what it was', () => {
    const ignored: string[] = [];
    const read = sheetLayoutFromFile(
      [
        'portrait',
        'stats',
        'stats',
        { hp: { columns: 2, width: '10px', color: 'red' } },
        { row: [] },
        { row: [{ row: [{ row: [{ row: ['gear'] }] }] }] },
        { gear: 1, weapons: 2 },
        7,
      ],
      [],
      ignored,
    );

    expect(read).toEqual(column([block('stats'), block('hp')]));
    expect(ignored).toEqual([
      'sheet layout portrait',
      'sheet layout stats',
      'hp color',
      'hp columns 2',
      'hp width 10px',
      'sheet layout row', // empty
      'sheet layout row', // too deep
      'sheet layout gear and weapons',
      'sheet layout 7',
    ]);
  });

  it('are missing, or empty, for the default layout', () => {
    expect(sheetLayoutFromFile(undefined, [], [])).toBeNull();
    expect(sheetLayoutFromFile([], [], [])).toBeNull();
    const ignored: string[] = [];
    expect(sheetLayoutFromFile({ stats: 1 }, [], ignored)).toBeNull();
    expect(ignored).toEqual(['sheet layout']);
  });
});
