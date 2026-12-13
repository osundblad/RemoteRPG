import { describe, expect, it } from 'vitest';
import { CampaignSkill, CampaignStat, HitPoints, SheetLayoutNode } from './models';
import {
  boxStyle,
  column,
  DEFAULT_LAYOUT,
  divider,
  duplicateNode,
  effectiveLayout,
  findNode,
  groupNodes,
  hpPartsOf,
  idsOf,
  insertNode,
  insertSibling,
  leftOut,
  looksOf,
  moveNode,
  moveSibling,
  moveStat,
  moveStep,
  nodeStyle,
  orderedStats,
  part,
  isNamedValue,
  partLabel,
  partsOf,
  placedItems,
  placedParts,
  removeNode,
  shareOf,
  row,
  sectionOf,
  setAttributes,
  SheetCatalog,
  skillGroups,
  spacer,
  statOrder,
  text,
  ungroupNode,
  withoutEmptyBoxes,
  withoutPartsOf,
} from './sheet-layout';

const skills: CampaignSkill[] = [
  { id: 'a', name: 'Dodge', group: false },
  { id: 'b', name: 'Combat', group: true },
  { id: 'c', name: 'Sword', group: false },
  { id: 'd', name: 'Lore', group: true },
  { id: 'e', name: 'History', group: false },
];
const stats: CampaignStat[] = ['STR', 'DEX', 'CON', 'INT'].map((abbreviation, i) => ({
  id: `s${i}`,
  name: abbreviation,
  abbreviation,
}));
const hitPoints: HitPoints = {
  enabled: true,
  totalHpUsed: true,
  hitLocationsUsed: true,
  locationsReduceTotal: false,
  tables: [
    {
      id: 't',
      name: 'Humanoid',
      rolls: [{ name: 'Melee', die: 20 }],
      totalBox: null,
      locations: [
        { id: 'l1', number: 1, name: 'Head', rolls: [{ from: 1, to: 1 }], box: null },
        { id: 'l2', number: 2, name: 'Chest', rolls: [{ from: 2, to: 20 }], box: null },
      ],
    },
  ],
};
const catalog: SheetCatalog = {
  stats,
  skills,
  derivedValues: [{ name: 'Bonus', section: 'weapons', formula: '1' }],
  hitPoints,
};

/** The layout without its ids, to compare with one built here. */
function shape(node: SheetLayoutNode): unknown {
  const { id: _id, ...rest } = node as SheetLayoutNode & { children?: SheetLayoutNode[] };
  return node.kind === 'box' ? { ...rest, children: node.children.map(shape) } : rest;
}

describe('sheet layouts', () => {
  it("are today's sheet by default: the sections one below the other", () => {
    expect(placedParts(DEFAULT_LAYOUT)).toEqual([
      'fields',
      'description',
      'stats',
      'skills',
      'hp',
      'resources',
      'gear',
      'weapons',
    ]);
    expect(effectiveLayout(null, catalog)).toBe(DEFAULT_LAYOUT);
    expect(effectiveLayout(undefined, catalog)).toBe(DEFAULT_LAYOUT);
  });

  it('show the sections a layout leaves out below it, in the default order', () => {
    const layout = column([row([part('weapons'), part('skills:Combat'), text('Hi')])]);

    expect(placedParts(effectiveLayout(layout, catalog))).toEqual([
      'weapons',
      'skills:Combat',
      'fields',
      'description',
      'stats',
      'skills',
      'hp',
      'resources',
      'gear',
    ]);
  });

  it('leave out a part the campaign no longer has or placed twice, keeping the rest of its box', () => {
    const layout = column(
      [
        row([part('skills:Magic', { id: 'm' }), text('Hi', 'label', { id: 't' })], { id: 'r' }),
        part('stats', { id: 's' }),
        part('STAT:str', { id: 'one' }),
        part('stat:LCK', { id: 'luck' }),
        part('value:Bonus', { id: 'v' }),
        part('value:Gone', { id: 'g' }),
        part('hp:head', { id: 'h' }),
        part('stats', { id: 's2' }),
      ],
      { id: 'sheet' },
    );

    const drawn = effectiveLayout(layout, catalog);

    expect(drawn.children.slice(0, 5).map((n) => n.id)).toEqual(['r', 's', 'one', 'v', 'h']);
    expect(findNode(drawn, 'r')).toEqual(row([text('Hi', 'label', { id: 't' })], { id: 'r' }));
  });

  it("add nothing to a panel's own layout, which shows only what it places, and tell what it leaves out", () => {
    const panel = column([part('stats', { id: 's' }), part('stat:LCK', { id: 'x' })], { id: 'p' });
    expect(effectiveLayout(panel, catalog, { complete: false })).toEqual(
      column([part('stats', { id: 's' })], { id: 'p' }),
    );
    expect(leftOut(panel)).toEqual([
      'fields',
      'description',
      'skills',
      'hp',
      'resources',
      'gear',
      'weapons',
    ]);
    expect(leftOut(DEFAULT_LAYOUT)).toEqual([]);
  });

  it('know the resources: their section and each on its own, with their looks, name and icon', () => {
    const mp = {
      id: 'mp',
      name: 'Magic points',
      max: null,
      formula: '$POW',
      ownMax: false,
      pcsOnly: false,
      rest: null,
      restEmpties: false,
      everyone: false,
    };
    expect(partsOf({ ...catalog, resources: [mp] }).slice(-1)).toEqual(['resource:Magic points']);
    expect(sectionOf('resource:Magic points')).toBe('resource');
    expect(sectionOf('resources')).toBe('resources');
    expect(partLabel('resource:Magic points')).toBe('Magic points');
    expect(partLabel('resources')).toBe('Resources');
    expect(looksOf('resources')).toEqual(['rows', 'bars', 'compact']);
    expect(looksOf('resource:Magic points')).toEqual(['rows', 'bars', 'compact']);
    const layout = column([part('resource:Magic points', { id: 'r' }), part('resource:Gone')]);
    // kept while the catalog does not know the resources, left out once it does and has none of the name
    expect(effectiveLayout(layout, catalog).children.map((n) => n.id)).toContain('r');
    expect(
      effectiveLayout(layout, { ...catalog, resources: [mp] }).children.filter(
        (n) => n.kind === 'part' && n.part.startsWith('resource:'),
      ),
    ).toHaveLength(1);
  });

  it('keep the parts of values, HP rows and fields a catalog does not know', () => {
    const layout = column([
      part('value:Bonus', { id: 'v' }),
      part('hp:Head', { id: 'h' }),
      part('field:ras', { id: 'f' }),
    ]);
    expect(
      effectiveLayout(layout, { stats, skills })
        .children.slice(0, 3)
        .map((n) => n.id),
    ).toEqual(['v', 'h', 'f']);
    // one the campaign does not have is left out
    expect(
      effectiveLayout(layout, { stats, skills, fields: [{ key: 'yrke' }] })
        .children.map((n) => n.id)
        .includes('f'),
    ).toBe(false);
  });

  it('name every part a campaign has: the sections, skill groups, stats, values, HP rows and fields', () => {
    expect(partsOf({ ...catalog, fields: [{ key: 'ras', label: 'Ras' }] })).toEqual([
      'fields',
      'description',
      'stats',
      'skills',
      'hp',
      'resources',
      'gear',
      'weapons',
      'skills:Combat',
      'skills:Lore',
      'stat:STR',
      'stat:DEX',
      'stat:CON',
      'stat:INT',
      'value:Bonus',
      'hp:total',
      'hp:Head',
      'hp:Chest',
      'field:ras',
    ]);
    expect(hpPartsOf({ ...hitPoints, enabled: false })).toEqual([]);
    expect(hpPartsOf({ ...hitPoints, hitLocationsUsed: false })).toEqual(['hp:total']);
    expect(
      [
        'hp',
        'skills:Lore',
        'stat:STR',
        'value:Bonus',
        'hp:total',
        'hp:Head',
        'fields',
        'field:ras',
      ].map(partLabel),
    ).toEqual(['Hit points', 'Lore', 'STR', 'Bonus', 'Total HP', 'Head', 'Attributes', 'ras']);
    expect(
      ['skills:Lore', 'stat:STR', 'value:B', 'hp:Head', 'gear', 'field:ras', 'fields'].map(
        sectionOf,
      ),
    ).toEqual(['skills', 'stat', 'value', 'hp-row', 'gear', 'field', 'fields']);
    expect(
      ['value:Move', 'field:ras', 'fields', 'stat:STR', 'hp:Head', 'stats'].filter(isNamedValue),
    ).toEqual(['value:Move', 'field:ras']);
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

  it('tell what is placed on its own, for the sections to leave out', () => {
    const placed = placedItems(
      column([
        part('skills:Combat'),
        part('stat:STR'),
        part('value:Bonus'),
        part('hp:total'),
        part('hp:Head'),
        part('field:Ras'),
        part('resource:Magic points'),
      ]),
    );
    expect(placed).toEqual({
      groups: new Set(['Combat']),
      stats: new Set(['str']),
      values: new Set(['bonus']),
      hp: new Set(['total', 'head']),
      fields: new Set(['ras']),
      resources: new Set(['magic points']),
    });
  });

  describe('drawn', () => {
    it('give a box its direction, wrapping, gap and alignment', () => {
      expect(boxStyle(row([], { gap: 'large', align: 'stretch' }))).toEqual({
        'flex-direction': 'row',
        'flex-wrap': 'wrap',
        gap: 'var(--space-lg)',
        'align-items': 'stretch',
      });
      expect(boxStyle(row([], { wrap: false }))['flex-wrap']).toBe('nowrap');
      expect(boxStyle(column([]))).toEqual({
        'flex-direction': 'column',
        'flex-wrap': 'nowrap',
        gap: 'var(--space-sm)',
        'align-items': 'flex-start',
      });
    });

    it('give a component in a row its weight, wrapping point, fixed or content width, and height', () => {
      expect(nodeStyle(part('stats'), 'row')).toEqual({
        flex: '1 1 0',
        'min-width': 'min(220px, 100%)',
      });
      expect(nodeStyle(part('stats', { weight: 3, minWidth: 100 }), 'row')).toEqual({
        flex: '3 1 calc(var(--space-sm) * 2)',
        'min-width': 'min(100px, 100%)',
      });
      expect(nodeStyle(part('hp', { width: { mode: 'fixed', value: 240 } }), 'row')).toEqual({
        flex: '0 0 240px',
        'max-width': '100%',
      });
      expect(nodeStyle(part('hp', { width: { mode: 'content' }, minWidth: 90 }), 'row')).toEqual({
        flex: '0 1 auto',
        'max-width': '100%',
        'min-width': 'min(90px, 100%)',
      });
      expect(nodeStyle(part('hp', { height: { mode: 'fill' } }), 'row')['align-self']).toBe(
        'stretch',
      );
      expect(nodeStyle(spacer(), 'row')['min-width']).toBe('min(0px, 100%)');
      expect(nodeStyle(divider(), 'row')['align-self']).toBe('stretch');
      // A divider across a row is a line, taking no share of the row.
      expect(nodeStyle(divider(), 'row')['flex']).toBe('0 0 auto');
      expect(nodeStyle(divider(), 'row')['min-width']).toBeUndefined();
    });

    it('give no wrapping point in a row that does not wrap, so its parts share its width', () => {
      const oneLine = { wraps: false };
      expect(nodeStyle(part('stats'), 'row', oneLine)).toEqual({ flex: '1 1 0', 'min-width': '0' });
      expect(nodeStyle(part('stats', { minWidth: 100 }), 'row', oneLine)['min-width']).toBe('0');
      expect(
        nodeStyle(part('hp', { width: { mode: 'content' }, minWidth: 90 }), 'row', oneLine),
      ).toEqual({ flex: '0 1 auto', 'max-width': '100%' });
      expect(nodeStyle(part('stats'), 'row', { wraps: true })['min-width']).toBe(
        'min(220px, 100%)',
      );
    });

    it('give a weight the gaps it spans, so 2 + 1 lines up with 1 + 1 + 1 at any gap', () => {
      const flex = (weight: number, gap?: 'none' | 'small' | 'normal' | 'large') =>
        nodeStyle(part('stats', { weight }), 'row', { gap })['flex'];
      expect(flex(1)).toBe('1 1 0');
      expect(flex(2)).toBe('2 1 calc(var(--space-sm) * 1)');
      expect(flex(2, 'small')).toBe('2 1 calc(var(--space-xs) * 1)');
      expect(flex(3, 'large')).toBe('3 1 calc(var(--space-lg) * 2)');
      expect(flex(2, 'none')).toBe('2 1 0');

      // Worked out as flexbox does it: a row of width W and gap g, the basis taken first, the rest by the weights.
      const widths = (weights: number[], W: number, g: number) => {
        const basis = weights.map((w) => (w - 1) * g);
        const free = W - (weights.length - 1) * g - basis.reduce((a, b) => a + b, 0);
        const total = weights.reduce((a, b) => a + b, 0);
        return weights.map((w, i) => basis[i] + (free * w) / total);
      };
      for (const g of [0, 4, 8, 24]) {
        const [wide] = widths([2, 1], 900, g);
        const [a, b] = widths([1, 1, 1], 900, g);
        expect(wide).toBeCloseTo(a + g + b);
      }
    });

    it("tell a component's share of its row, when it fills one", () => {
      const layout = column(
        [
          row([
            part('stats', { id: 'a', weight: 2 }),
            part('hp', { id: 'b' }),
            part('gear', { id: 'c', width: { mode: 'fixed', value: 200 } }),
            divider({ id: 'd' }),
          ]),
          part('weapons', { id: 'e' }),
        ],
        { id: 'sheet' },
      );
      expect(shareOf(layout, 'a')).toEqual({ weight: 2, total: 3 });
      expect(shareOf(layout, 'b')).toEqual({ weight: 1, total: 3 });
      expect(shareOf(layout, 'c')).toBeNull(); // fixed
      expect(shareOf(layout, 'd')).toBeNull(); // a divider takes no share
      expect(shareOf(layout, 'e')).toBeNull(); // in a column
      expect(shareOf(layout, 'sheet')).toBeNull();
    });

    it('make a component in a column as wide as it, unless it is fixed or as its content', () => {
      expect(nodeStyle(part('stats'), 'column')).toEqual({ 'align-self': 'stretch' });
      expect(nodeStyle(part('stats', { width: { mode: 'content' } }), 'column')).toEqual({});
      expect(nodeStyle(part('stats', { width: { mode: 'fixed', value: 300 } }), 'column')).toEqual({
        width: '300px',
        'max-width': '100%',
      });
      expect(nodeStyle(part('stats', { height: { mode: 'fill' } }), 'column')).toEqual({
        'align-self': 'stretch',
        flex: '1 1 auto',
      });
    });

    it('let a fixed height scroll, and give the stats, skills and gear their columns', () => {
      expect(nodeStyle(part('weapons', { height: { mode: 'fixed', value: 200 } }), null)).toEqual({
        height: '200px',
        overflow: 'auto',
        'flex-shrink': '0',
      });
      expect(nodeStyle(part('stats', { columns: 2 }), null)).toEqual({
        '--block-columns': 'repeat(2, minmax(0, 1fr))',
      });
      expect(nodeStyle(part('weapons', { columns: 3 }), null)).toEqual({});
    });

    it('leave a fixed height out for a form, keeping the width', () => {
      const fixed = part('skills', {
        height: { mode: 'fixed', value: 40 },
        width: { mode: 'fixed', value: 300 },
      });
      expect(nodeStyle(fixed, 'column', { fixedHeight: false })).toEqual({
        width: '300px',
        'max-width': '100%',
      });
    });
  });

  describe('edited', () => {
    const sheet = () =>
      column(
        [
          part('description', { id: 'd' }),
          part('stats', { id: 's' }),
          part('skills', { id: 'k' }),
          part('hp', { id: 'h' }),
        ],
        { id: 'sheet' },
      );

    it('put a component beside another in a new box going that way, which takes its size', () => {
      const sized = setAttributes(sheet(), 's', { weight: 2, width: null });
      const placed = insertNode(sized, part('gear', { id: 'g' }), 's', 'right');
      const made = placed.children[1];
      expect(made).toMatchObject({ kind: 'box', orientation: 'row', weight: 2 });
      expect((made as { children: SheetLayoutNode[] }).children).toEqual([
        part('stats', { id: 's' }),
        part('gear', { id: 'g' }),
      ]);
      expect(idsOf(placed).size).toBe(7); // the sheet, its four parts, the gear and the new row
    });

    it('put a component into a box going the same way, or inside a box at its end', () => {
      const withRow = column(
        [row([part('stats', { id: 's' }), part('hp', { id: 'h' })], { id: 'r' })],
        { id: 'sheet' },
      );
      expect(shape(insertNode(withRow, part('gear', { id: 'g' }), 's', 'left'))).toEqual(
        shape(column([row([part('gear'), part('stats'), part('hp')])])),
      );
      expect(shape(insertNode(withRow, text('Hi'), 'r', 'inside'))).toEqual(
        shape(column([row([part('stats'), part('hp'), text('Hi')])])),
      );
      // Beside the sheet itself, and inside a part, it goes inside the sheet, or below the part.
      expect(shape(insertNode(withRow, spacer(), 'sheet', 'left'))).toEqual(
        shape(column([row([part('stats'), part('hp')]), spacer()])),
      );
      expect(shape(insertNode(withRow, spacer(), 'h', 'inside'))).toEqual(
        shape(column([row([part('stats'), column([part('hp'), spacer()])])])),
      );
    });

    it('move a component, but never into itself, leaving its box behind', () => {
      const withRow = column(
        [
          row([part('stats', { id: 's' }), part('hp', { id: 'h' })], { id: 'r' }),
          part('gear', { id: 'g' }),
        ],
        { id: 'sheet' },
      );
      expect(shape(moveNode(withRow, 's', 'g', 'bottom'))).toEqual(
        shape(column([row([part('hp')]), part('gear'), part('stats')])),
      );
      expect(moveNode(withRow, 'r', 's', 'left')).toBe(withRow);
      expect(moveNode(withRow, 'sheet', 'g', 'top')).toBe(withRow);
    });

    it('move a component with the keys in its box, and out of the box at its ends', () => {
      const withRow = column(
        [
          part('stats', { id: 's' }),
          row([part('hp', { id: 'h' }), part('gear', { id: 'g' })], { id: 'r' }),
          part('weapons', { id: 'w' }),
        ],
        { id: 'sheet' },
      );
      expect(moveStep(withRow, 'w', -1).children.map((n) => n.id)).toEqual(['s', 'w', 'r']);
      expect(
        (findNode(moveStep(withRow, 'h', 1), 'r') as { children: SheetLayoutNode[] }).children.map(
          (n) => n.id,
        ),
      ).toEqual(['g', 'h']);
      expect(moveStep(withRow, 'g', 1).children.map((n) => n.id)).toEqual(['s', 'r', 'g', 'w']);
      expect(moveStep(withRow, 's', -1)).toEqual(withRow);
    });

    it('put and move a component just before or after another, in its box whichever way it goes', () => {
      const withRow = column(
        [
          row([part('stats', { id: 's' }), part('hp', { id: 'h' })], { id: 'r' }),
          part('gear', { id: 'g' }),
        ],
        { id: 'sheet' },
      );
      expect(shape(insertSibling(withRow, text('Hi'), 's', true))).toEqual(
        shape(column([row([part('stats'), text('Hi'), part('hp')]), part('gear')])),
      );
      expect(shape(moveSibling(withRow, 'g', 's', false))).toEqual(
        shape(column([row([part('gear'), part('stats'), part('hp')])])),
      );
      expect(shape(moveSibling(withRow, 'h', 'sheet', false))).toEqual(
        shape(column([part('hp'), row([part('stats')]), part('gear')])),
      );
      expect(moveSibling(withRow, 'r', 's', true)).toBe(withRow);
      expect(moveSibling(withRow, 'sheet', 'g', true)).toBe(withRow);
    });

    it('take the parts a new component shows off where they are, so they move into it', () => {
      const preset = row([part('stats', { id: 'new-s' }), part('weapons', { id: 'new-w' })], {
        id: 'p',
      });
      const placed = withoutPartsOf(
        column(
          [part('stats', { id: 's' }), part('hp', { id: 'h' }), part('weapons', { id: 'w' })],
          {
            id: 'sheet',
          },
        ),
        preset,
      );
      expect(placed.children.map((n) => n.id)).toEqual(['h']);
    });

    it('group components of one box in a new box going the same way, and ungroup it again', () => {
      const grouped = groupNodes(sheet(), ['k', 's'])!;
      expect(grouped.layout.children.map((n) => n.id)).toEqual(['d', grouped.id, 'h']);
      expect(findNode(grouped.layout, grouped.id)).toEqual(
        column([part('stats', { id: 's' }), part('skills', { id: 'k' })], { id: grouped.id }),
      );
      expect(ungroupNode(grouped.layout, grouped.id)).toEqual(sheet());
      expect(ungroupNode(sheet(), 'sheet')).toEqual(sheet());

      const nested = insertNode(sheet(), part('gear', { id: 'g' }), 's', 'right');
      expect(groupNodes(nested, ['g', 'k'])).toBeNull(); // not in one box
      expect(groupNodes(nested, [])).toBeNull();
    });

    it('duplicate texts, spacers and boxes of them with new ids, but no part of the sheet', () => {
      const layout = column(
        [
          text('Hi', 'heading', { id: 't' }),
          row([spacer({ id: 'p' })], { id: 'r' }),
          part('stats', { id: 's' }),
        ],
        { id: 'sheet' },
      );
      const copied = duplicateNode(layout, 'r')!;
      expect(copied.layout.children.map((n) => n.id)).toEqual(['t', 'r', copied.id, 's']);
      const copy = findNode(copied.layout, copied.id) as { children: SheetLayoutNode[] };
      expect(copy.children[0].id).not.toBe('p');
      expect(duplicateNode(layout, 't')!.layout.children).toHaveLength(4);
      expect(duplicateNode(layout, 's')).toBeNull();
      expect(duplicateNode(layout, 'sheet')).toBeNull();
    });

    it('set and take away attributes, remove components, and leave empty boxes out for saving', () => {
      const layout = setAttributes(sheet(), 's', { columns: 2, weight: 3 });
      expect(findNode(layout, 's')).toEqual(part('stats', { id: 's', columns: 2, weight: 3 }));
      expect(findNode(setAttributes(layout, 's', { weight: null }), 's')).toEqual(
        part('stats', { id: 's', columns: 2 }),
      );
      expect(removeNode(sheet(), 'k').children.map((n) => n.id)).toEqual(['d', 's', 'h']);
      expect(removeNode(sheet(), 'sheet')).toEqual(sheet());

      const empty = column([row([], { id: 'r' }), row([column([])]), part('stats', { id: 's' })], {
        id: 'sheet',
      });
      expect(withoutEmptyBoxes(empty)).toEqual(
        column([part('stats', { id: 's' })], { id: 'sheet' }),
      );
    });
  });

  describe('stats order', () => {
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
      const sheet = column([part('stats', { id: 's', columns: 2 }), part('hp', { id: 'h' })]);
      const moved = moveStat(sheet, campaign, campaign, 'INT', 'DEX', false);
      expect(statOrder(moved)).toEqual(['STR', 'INT', 'DEX', 'CON']);
      expect(moved.children[0]).toEqual(
        part('stats', { id: 's', columns: 2, order: ['STR', 'INT', 'DEX', 'CON'] }),
      );

      const back = moveStat(moved, statOrder(moved)!, campaign, 'INT', 'CON', true);
      expect(back).toEqual(sheet);
      expect(statOrder(sheet)).toBeNull();
    });
  });
});
