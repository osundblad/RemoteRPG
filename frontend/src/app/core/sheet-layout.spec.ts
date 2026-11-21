import { describe, expect, it } from 'vitest';
import { CampaignSkill } from './models';
import {
  block,
  cellStyle,
  column,
  columnsOf,
  DEFAULT_LAYOUT,
  effectiveLayout,
  inRow,
  kindOf,
  movePart,
  moveStat,
  orderedStats,
  partLabel,
  partsOf,
  pathOf,
  placedParts,
  placeLast,
  placePart,
  removePart,
  row,
  sizeAt,
  skillGroups,
  statOrder,
  tidied,
  withKind,
} from './sheet-layout';

const skills: CampaignSkill[] = [
  { id: 'a', name: 'Dodge', group: false },
  { id: 'b', name: 'Combat', group: true },
  { id: 'c', name: 'Sword', group: false },
  { id: 'd', name: 'Lore', group: true },
  { id: 'e', name: 'History', group: false },
];

describe('sheet layouts', () => {
  it("are today's sheet by default: the sections one below the other", () => {
    expect(placedParts(DEFAULT_LAYOUT)).toEqual([
      'description',
      'stats',
      'skills',
      'hp',
      'gear',
      'weapons',
    ]);
    expect(effectiveLayout(null, skills)).toBe(DEFAULT_LAYOUT);
    expect(effectiveLayout(undefined, skills)).toBe(DEFAULT_LAYOUT);
  });

  it('show the sections a layout leaves out below it, in the default order', () => {
    const layout = column([row([block('weapons'), block('skills:Combat', 2)])]);

    expect(placedParts(effectiveLayout(layout, skills))).toEqual([
      'weapons',
      'skills:Combat',
      'description',
      'stats',
      'skills',
      'hp',
      'gear',
    ]);
  });

  it('leave out a group the campaign no longer has, a part placed twice, and rows left empty', () => {
    const layout = column([
      row([block('skills:Magic')]),
      block('stats'),
      row([block('stats'), block('hp')]),
    ]);

    expect(effectiveLayout(layout, skills).children.slice(0, 2)).toEqual([
      block('stats'),
      row([block('hp')]),
    ]);
  });

  it('name the parts a campaign has: the sections, then its skill groups', () => {
    expect(partsOf(skills)).toEqual([
      'description',
      'stats',
      'skills',
      'hp',
      'gear',
      'weapons',
      'skills:Combat',
      'skills:Lore',
    ]);
    expect(partLabel('hp')).toBe('Hit points');
    expect(partLabel('skills:Lore')).toBe('Lore');
  });

  it("know each skill's group, by name ignoring case; those before the first group have none", () => {
    expect(skillGroups(skills)).toEqual(
      new Map([
        ['dodge', null],
        ['sword', 'Combat'],
        ['history', 'Lore'],
      ]),
    );
  });

  it('give a part in a row its width, and a block its columns', () => {
    expect(cellStyle(block('stats', 2), false)).toEqual({
      '--block-columns': 'repeat(2, minmax(0, 1fr))',
    });
    expect(cellStyle(block('stats'), true)).toEqual({
      flex: '1 1 0',
      'min-width': 'min(220px, 100%)',
    });
    expect(cellStyle(block('hp', null, { mode: 'share', value: 3 }), true)['flex']).toBe('3 1 0');
    expect(cellStyle(block('hp', null, { mode: 'fixed', value: 240 }), true)).toEqual({
      flex: '0 0 240px',
      'max-width': '100%',
    });
    expect(cellStyle(block('hp', null, { mode: 'auto' }), true)['flex']).toBe('0 1 auto');
    // Hit points and weapons have no items in columns.
    expect(cellStyle(block('weapons', 3), false)).toEqual({});
  });

  describe('when edited', () => {
    const sheet = column([block('description'), block('stats'), block('skills'), block('hp')]);

    it('put a part beside another in a new row, which takes its width', () => {
      const sized = sizeAt(
        column([row([block('stats', null, { mode: 'fixed', value: 300 })])]),
        [0, 0],
        null,
      );
      expect(sized).toEqual(column([row([block('stats')])]));

      expect(placePart(sheet, 'hp', 'stats', 'right')).toEqual(
        column([block('description'), row([block('stats'), block('hp')]), block('skills')]),
      );
      const wide = column([
        row([block('stats', null, { mode: 'share', value: 2 }), block('gear')]),
      ]);
      expect(placePart(wide, 'hp', 'stats', 'top')).toEqual(
        column([
          row([column([block('hp'), block('stats')], { mode: 'share', value: 2 }), block('gear')]),
        ]),
      );
    });

    it('put a part into a row that goes the same way, and above or below in the sheet', () => {
      const withRow = column([row([block('stats'), block('hp')]), block('gear')]);
      expect(placePart(withRow, 'gear', 'stats', 'left')).toEqual(
        column([row([block('gear'), block('stats'), block('hp')])]),
      );
      expect(placePart(withRow, 'gear', 'hp', 'right').children).toEqual([
        row([block('stats'), block('hp'), block('gear')]),
      ]);
      expect(placePart(sheet, 'description', 'hp', 'bottom')).toEqual(
        column([block('stats'), block('skills'), block('hp'), block('description')]),
      );
    });

    it('leave nothing behind a part moved out of a row: the row of one goes', () => {
      const withRow = column([
        row([block('stats'), block('hp', null, { mode: 'auto' })]),
        block('gear'),
      ]);
      expect(placePart(withRow, 'stats', 'gear', 'bottom')).toEqual(
        column([block('hp'), block('gear'), block('stats')]),
      );
      expect(placePart(sheet, 'stats', 'stats', 'left')).toBe(sheet);
    });

    it('place a skill group from outside, and take it off again', () => {
      const placed = placePart(sheet, 'skills:Combat', 'skills', 'right');
      expect(placed.children[2]).toEqual(row([block('skills'), block('skills:Combat')]));
      expect(removePart(placed, 'skills:Combat')).toEqual(sheet);
      expect(placeLast(sheet, 'skills:Lore').children.at(-1)).toEqual(block('skills:Lore'));
    });

    it('move a part with the keys among its row or column, and out of a row at its ends', () => {
      const withRow = column([block('stats'), row([block('hp'), block('gear')]), block('weapons')]);
      expect(movePart(withRow, 'weapons', -1)).toEqual(
        column([block('stats'), block('weapons'), row([block('hp'), block('gear')])]),
      );
      expect(movePart(withRow, 'hp', 1).children[1]).toEqual(row([block('gear'), block('hp')]));
      expect(movePart(withRow, 'gear', 1)).toEqual(
        column([block('stats'), block('hp'), block('gear'), block('weapons')]),
      );
      expect(movePart(withRow, 'stats', -1)).toEqual(withRow);
    });

    it('tidy rows in rows and single parts away, keeping a width', () => {
      expect(
        tidied(
          column([
            row([row([block('stats'), block('hp')]), block('gear')]),
            row([block('weapons')], { mode: 'fixed', value: 300 }),
            row([]),
          ]),
        ),
      ).toEqual(
        column([
          row([block('stats'), block('hp'), block('gear')]),
          block('weapons', null, { mode: 'fixed', value: 300 }),
        ]),
      );
    });

    it("set a block's columns, find where a part is, and tell whether its width counts", () => {
      const withRow = column([row([block('stats'), block('hp')])]);
      expect(columnsOf(withRow, 'stats', 2)).toEqual(
        column([row([block('stats', 2), block('hp')])]),
      );
      expect(columnsOf(column([block('stats', 2)]), 'stats', 0)).toEqual(column([block('stats')]));
      expect(pathOf(withRow, 'hp')).toEqual([0, 1]);
      expect(pathOf(withRow, 'gear')).toBeNull();
      expect(inRow(withRow, [0, 1])).toBe(true);
      expect(inRow(withRow, [0])).toBe(false);
    });
  });

  describe('stats order', () => {
    const stats = ['STR', 'DEX', 'CON', 'INT'].map((abbreviation) => ({ abbreviation }));
    const campaign = stats.map((s) => s.abbreviation);

    it('shows the stats it names first, ignoring case, then the rest in the campaign order', () => {
      expect(orderedStats(stats, ['int', 'STR', 'LCK']).map((s) => s.abbreviation)).toEqual([
        'INT',
        'STR',
        'DEX',
        'CON',
      ]);
      expect(orderedStats(stats, null)).toEqual(stats);
    });

    it("moves a stat before or after another, and forgets an order that is the campaign's own", () => {
      const sheet = column([block('stats', 2), block('hp')]);
      const moved = moveStat(sheet, campaign, campaign, 'INT', 'DEX', false);
      expect(statOrder(moved)).toEqual(['STR', 'INT', 'DEX', 'CON']);
      expect(moved.children[0]).toEqual({
        ...block('stats', 2),
        order: ['STR', 'INT', 'DEX', 'CON'],
      });

      const back = moveStat(moved, statOrder(moved)!, campaign, 'INT', 'CON', true);
      expect(back).toEqual(sheet);
      expect(statOrder(sheet)).toBeNull();
    });
  });

  describe('rows and columns', () => {
    it('turn a row into a column and back', () => {
      const sheet = column([row([block('stats'), block('hp')]), block('gear')]);
      const turned = withKind(sheet, [0], 'column');
      expect(turned.children[0]).toEqual(column([block('stats'), block('hp')]));
      expect(kindOf(turned, [0])).toBe('column');
      expect(withKind(turned, [0], 'row')).toEqual(sheet);
    });

    it("put all of the sheet's parts in one row, and take them out of it again", () => {
      const sheet = column([block('stats'), row([block('hp'), block('gear')])]);
      expect(kindOf(sheet, [])).toBe('column');

      const rows = withKind(sheet, [], 'row');
      expect(rows).toEqual(column([row([block('stats'), row([block('hp'), block('gear')])])]));
      expect(kindOf(rows, [])).toBe('row');
      expect(withKind(rows, [], 'row')).toEqual(rows);
      expect(withKind(rows, [], 'column')).toEqual(sheet);
    });
  });
});
