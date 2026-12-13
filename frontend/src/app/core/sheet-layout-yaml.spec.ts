import { describe, expect, it } from 'vitest';
import { parse, stringify } from 'yaml';
import { SheetLayoutNode } from './models';
import { column, divider, part, row, spacer, text } from './sheet-layout';
import { sheetLayoutFromFile, sheetLayoutToFile } from './sheet-layout-yaml';

const names = { groups: ['Combat', 'Stats'], stats: ['STR', 'CON'] };

/** The layout without its ids, which a file does not keep. */
function shape(node: SheetLayoutNode | null): unknown {
  if (!node) {
    return null;
  }
  const { id: _id, ...rest } = node as SheetLayoutNode & { children?: SheetLayoutNode[] };
  return node.kind === 'box' ? { ...rest, children: node.children.map(shape) } : rest;
}

describe('sheet layouts in settings files', () => {
  const layout = column([
    row(
      [
        part('stats', { columns: 2, weight: 2, order: ['CON', 'STR'] }),
        part('skills:Combat', { width: { mode: 'fixed', value: 240 } }),
      ],
      { name: 'Top', title: 'Body', frame: 'line', gap: 'small', align: 'stretch', wrap: false },
    ),
    text('Arms', 'heading'),
    part('weapons', { height: { mode: 'fixed', value: 200 }, hideTitle: true }),
    divider(),
    row([
      part('stat:STR'),
      part('value:Damage bonus'),
      part('hp:Head', { minWidth: 120 }),
      spacer(),
    ]),
    part('hp', { width: { mode: 'content' }, height: { mode: 'fill' } }),
    part('skills:Stats'),
    text('Mind the rules', 'note'),
  ]);

  it('are their components by name, with options only when they have some, and read back', () => {
    const file = sheetLayoutToFile(layout);

    expect(file).toEqual([
      {
        row: [
          { stats: { columns: 2, order: ['CON', 'STR'], weight: 2 } },
          { Combat: { width: '240px' } },
        ],
        name: 'Top',
        title: 'Body',
        frame: 'line',
        gap: 'small',
        align: 'stretch',
        wrap: false,
      },
      { heading: 'Arms' },
      { weapons: { 'hide title': true, height: '200px' } },
      'divider',
      {
        row: ['stat:STR', 'value:Damage bonus', { 'hp:Head': { 'min width': '120px' } }, 'spacer'],
      },
      { 'hit points': { width: 'content', height: 'fill' } },
      'skills:Stats', // a group called like a section
      { note: 'Mind the rules' },
    ]);
    const ignored: string[] = [];
    const back = sheetLayoutFromFile(parse(stringify(file)), names, ignored);
    expect(shape(back)).toEqual(shape(layout));
    expect(ignored).toEqual([]);
  });

  it('write a sheet that is no plain column as its box', () => {
    const sideways = row([part('stats')], { gap: 'large' });
    expect(sheetLayoutToFile(sideways)).toEqual({ row: ['stats'], gap: 'large' });
    expect(shape(sheetLayoutFromFile({ row: ['stats'], gap: 'large' }, names, []))).toEqual(
      shape(sideways),
    );
  });

  it('read section, group and stat names ignoring case, and hp for hit points', () => {
    expect(
      shape(sheetLayoutFromFile(['HP', 'combat', 'Skills: combat', 'Stat:con'], names, [])),
    ).toEqual(shape(column([part('hp'), part('skills:Combat'), part('stat:CON')])));
  });

  it('call the fields attributes, and read what older files call them', () => {
    const placed = column([part('fields'), part('field:ras')]);
    expect(sheetLayoutToFile(placed)).toEqual(['attributes', 'attribute:ras']);

    for (const file of [
      ['attributes', 'attribute:ras'],
      ['Attributes', 'Attribute: ras'],
      ['fields', 'field:ras'],
    ]) {
      const ignored: string[] = [];
      expect(shape(sheetLayoutFromFile(file, names, ignored))).toEqual(shape(placed));
      expect(ignored).toEqual([]);
    }
    // the same part under both names is placed once
    const ignored: string[] = [];
    sheetLayoutFromFile(
      ['attribute:ras', 'field:ras', 'fields', 'attributes', 'attribute:'],
      names,
      ignored,
    );
    expect(ignored).toEqual([
      'sheet layout field:ras',
      'sheet layout attributes',
      'sheet layout attribute:',
    ]);
  });

  it('have the resources, all together or one by its name, with their look', () => {
    const placed = column([
      part('resources', { look: 'compact' }),
      part('resource:Spell slots', { look: 'bars' }),
    ]);
    const file = sheetLayoutToFile(placed);
    expect(file).toEqual([
      { resources: { look: 'compact' } },
      { 'resource:Spell slots': { look: 'bars' } },
    ]);
    const ignored: string[] = [];
    expect(shape(sheetLayoutFromFile(parse(stringify(file)), names, ignored))).toEqual(
      shape(placed),
    );
    expect(ignored).toEqual([]);
  });

  it('have the display name and alignment of derived values and attributes, and of nothing else', () => {
    const placed = column([
      part('field:ras', { label: 'Race', valueAlign: 'left' }),
      part('value:Move', { label: 'Speed', valueAlign: 'below' }),
      part('value:Luck'),
    ]);
    const file = sheetLayoutToFile(placed);
    expect(file).toEqual([
      { 'attribute:ras': { label: 'Race', 'value align': 'left' } },
      { 'value:Move': { label: 'Speed', 'value align': 'below' } },
      'value:Luck',
    ]);
    const ignored: string[] = [];
    expect(shape(sheetLayoutFromFile(parse(stringify(file)), names, ignored))).toEqual(
      shape(placed),
    );
    expect(ignored).toEqual([]);

    // the usual alignment is left out
    expect(sheetLayoutToFile(column([part('value:Luck', { valueAlign: 'right' })]))).toEqual([
      'value:Luck',
    ]);
    expect(
      shape(sheetLayoutFromFile([{ 'value:Luck': { 'value align': 'right' } }], names, ignored)),
    ).toEqual(shape(column([part('value:Luck')])));
    expect(ignored).toEqual([]);

    const bad = sheetLayoutFromFile(
      [
        { stats: { label: 'Abilities', 'value align': 'left' } },
        { 'attribute:ras': { label: 'x'.repeat(41), 'value align': 'up' } },
      ],
      names,
      ignored,
    );
    expect(shape(bad)).toEqual(shape(column([part('stats'), part('field:ras')])));
    expect(ignored).toEqual([
      'stats label Abilities',
      'stats value align left',
      `attribute:ras label ${'x'.repeat(41)}`,
      'attribute:ras value align up',
    ]);
  });

  it("have the stats' look and how stats, skills and weapons show changed values, and nothing else's", () => {
    const placed = column([
      part('stats', { look: 'rows', modifierStyle: 'STRUCK' }),
      part('stat:STR', { look: 'compact' }),
      part('skills:Combat', { modifierStyle: 'DELTA' }),
      part('weapons', { modifierStyle: 'CHEVRON' }),
    ]);
    const file = sheetLayoutToFile(placed);
    expect(file).toEqual([
      { stats: { look: 'rows', 'changed values': 'struck' } },
      { 'stat:STR': { look: 'compact' } },
      { Combat: { 'changed values': 'delta' } },
      { weapons: { 'changed values': 'chevron' } },
    ]);
    const ignored: string[] = [];
    expect(shape(sheetLayoutFromFile(parse(stringify(file)), names, ignored))).toEqual(
      shape(placed),
    );
    expect(ignored).toEqual([]);

    // boxes, the usual look, is left out
    expect(shape(sheetLayoutFromFile([{ stats: { look: 'boxes' } }], names, ignored))).toEqual(
      shape(column([part('stats')])),
    );
    expect(ignored).toEqual([]);

    const bad = sheetLayoutFromFile(
      [
        { stats: { look: 'grid', 'changed values': 'arrow' } },
        { gear: { look: 'grid', 'changed values': 'delta' } },
        { skills: { look: 'compact' } },
      ],
      names,
      ignored,
    );
    expect(shape(bad)).toEqual(shape(column([part('stats'), part('gear'), part('skills')])));
    expect(ignored).toEqual([
      'stats look grid',
      'stats changed values arrow',
      'gear look grid',
      'gear changed values delta',
      'skills look compact',
    ]);
  });

  it('have the looks of the hit points, an HP row, the attributes and the gear, the usual ones left out', () => {
    const placed = column([
      part('hp', { look: 'bars' }),
      part('hp:total', { look: 'boxes' }),
      part('fields', { look: 'list' }),
      part('gear', { look: 'chips' }),
    ]);
    const file = sheetLayoutToFile(placed);
    expect(file).toEqual([
      { 'hit points': { look: 'bars' } },
      { 'hp:total': { look: 'boxes' } },
      { attributes: { look: 'list' } },
      { gear: { look: 'chips' } },
    ]);
    const ignored: string[] = [];
    expect(shape(sheetLayoutFromFile(parse(stringify(file)), names, ignored))).toEqual(
      shape(placed),
    );
    const usual = sheetLayoutFromFile(
      [
        { 'hit points': { look: 'table' } },
        { attributes: { look: 'flow' } },
        { gear: { look: 'list' } },
      ],
      names,
      ignored,
    );
    expect(shape(usual)).toEqual(shape(column([part('hp'), part('fields'), part('gear')])));
    expect(ignored).toEqual([]);

    // A look of the stats is none of the hit points'.
    sheetLayoutFromFile([{ 'hit points': { look: 'rows' } }], names, ignored);
    expect(ignored).toEqual(['hit points look rows']);
  });

  it('write a skill group called Attributes with skills: before it', () => {
    expect(sheetLayoutToFile(column([part('skills:Attributes')]))).toEqual(['skills:Attributes']);
  });

  it('read the first layouts: a width as a share, auto as the content', () => {
    expect(
      shape(
        sheetLayoutFromFile(
          [{ row: [{ stats: { width: 2 } }, { hp: { width: 'auto' } }], width: 3 }],
          names,
          [],
        ),
      ),
    ).toEqual(
      shape(
        column([
          row([part('stats', { weight: 2 }), part('hp', { width: { mode: 'content' } })], {
            weight: 3,
          }),
        ]),
      ),
    );
  });

  it('leave out what cannot be used and say what it was', () => {
    const ignored: string[] = [];
    const read = sheetLayoutFromFile(
      [
        'portrait',
        'stats',
        'stats',
        'stat:LCK',
        { hp: { columns: 2, width: '10px', color: 'red', order: ['STR'] } },
        { row: [] },
        { row: [{ row: [{ row: [{ row: [{ row: [{ row: ['gear'] }] }] }] }] }] },
        { gear: 1, weapons: 2 },
        { heading: '' },
        { row: ['weapons'], frame: 'glow' },
        7,
      ],
      names,
      ignored,
    );

    expect(shape(read)).toEqual(shape(column([part('stats'), part('hp'), row([part('weapons')])])));
    expect(ignored).toEqual([
      'sheet layout portrait',
      'sheet layout stats',
      'sheet layout stat:LCK',
      'hp color',
      'hp columns 2',
      'hp order',
      'hp width 10px',
      'sheet layout row', // empty
      'sheet layout row', // too deep
      'sheet layout gear and weapons',
      'sheet layout heading',
      'row frame glow',
      'sheet layout 7',
    ]);
  });

  it('are missing, or empty, for the default layout', () => {
    expect(sheetLayoutFromFile(undefined, names, [])).toBeNull();
    expect(sheetLayoutFromFile([], names, [])).toBeNull();
    const ignored: string[] = [];
    expect(sheetLayoutFromFile({ stats: 1 }, names, ignored)).toBeNull();
    expect(ignored).toEqual(['sheet layout']);
  });
});
