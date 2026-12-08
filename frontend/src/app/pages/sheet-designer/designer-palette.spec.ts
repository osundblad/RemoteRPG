import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { SheetCatalog } from '../../core/sheet-layout';
import { DesignerPalette, PaletteItem, paletteOf } from './designer-palette';

const catalog: SheetCatalog = {
  stats: [{ id: 's', name: 'Strength', abbreviation: 'STR' }],
  skills: [{ id: 'g', name: 'Combat', group: true }],
  derivedValues: [{ name: 'Bonus', section: 'stats', formula: '1' }],
  hitPoints: {
    enabled: true,
    totalHpUsed: true,
    hitLocationsUsed: false,
    locationsReduceTotal: false,
    tables: [],
  },
};

describe('DesignerPalette', () => {
  function create(placed: string[] = []) {
    const fixture = TestBed.createComponent(DesignerPalette);
    fixture.componentRef.setInput('catalog', catalog);
    fixture.componentRef.setInput('placed', new Set(placed));
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const item = (label: string) =>
      [...root.querySelectorAll<HTMLButtonElement>('button.item')].find((b) =>
        b.textContent?.replace('✓', '').trim().startsWith(label),
      )!;
    const added: PaletteItem[] = [];
    const picked: string[] = [];
    fixture.componentInstance.add.subscribe((i) => added.push(i));
    fixture.componentInstance.pick.subscribe((p) => picked.push(p));
    return { root, item, added, picked };
  }

  it("offers the campaign's sections, skill groups, stats, values and HP rows, then texts and layout", () => {
    expect(paletteOf(catalog).map((g) => [g.heading, g.items.map((i) => i.label)])).toEqual([
      [
        'Sections',
        ['Attributes', 'Description', 'Stats', 'Skills', 'Hit points', 'Gear/Effects', 'Weapons'],
      ],
      ['Skill groups', ['Combat']],
      ['Stats', ['STR']],
      ['Derived values', ['Bonus']],
      ['Hit points', ['Total HP']],
      ['Text', ['Heading', 'Label', 'Note']],
      [
        'Presets',
        [
          'Two columns',
          'Three columns',
          'Wide and narrow',
          'Narrow and wide',
          'Framed box',
          'Stats beside weapons',
          'Hit points beside gear',
        ],
      ],
      ['Layout', ['Row box', 'Column box', 'Spacer', 'Divider']],
    ]);
    const made = paletteOf(catalog)[7].items.map((i) => i.make());
    expect(made.map((n) => n.kind)).toEqual(['box', 'box', 'spacer', 'divider']);
    expect(new Set(made.map((n) => n.id)).size).toBe(4);
  });

  it("offers the campaign's attributes one by one, with their labels", () => {
    const groups = paletteOf({
      ...catalog,
      fields: [{ key: 'ras', label: 'Ras' }, { key: 'titel' }],
    });
    const fields = groups.find((g) => g.heading === 'Attributes')!;
    expect(fields.items.map((i) => [i.label, i.part, i.hint])).toEqual([
      ['ras', 'field:ras', 'Ras'],
      ['titel', 'field:titel', undefined],
    ]);
  });

  it('adds a component on a click (Enter clicks a button), once for a double-click, and chooses a part already on the sheet', () => {
    const { item, added, picked } = create(['stat:str']);
    item('Heading').click();
    // A double-click's second click is let be, so a box is added once.
    item('Combat').dispatchEvent(new MouseEvent('click', { detail: 1 }));
    item('Combat').dispatchEvent(new MouseEvent('click', { detail: 2 }));
    expect(added.map((i) => i.key)).toEqual(['heading', 'skills:Combat']);

    const str = item('STR');
    expect(str.classList).toContain('placed');
    expect(str.querySelector('.tick')?.textContent).toBe('✓');
    expect(item('Heading').querySelector('.tick')).toBeNull();
    expect(str.getAttribute('draggable')).toBeNull();
    expect(str.title).toBe('STR is on the sheet: click to choose it there');
    str.click();
    expect(added).toHaveLength(2);
    expect(picked).toEqual(['stat:STR']);
  });

  it('has presets of a wide and a narrow column, 2 + 1 and 1 + 2', () => {
    const presets = paletteOf(catalog).find((g) => g.heading === 'Presets')!.items;
    const weights = (key: string) => {
      const made = presets.find((i) => i.key === key)!.make();
      return made.kind === 'box'
        ? made.children.map((c) => [c.kind, made.orientation, c.weight ?? 1])
        : [];
    };
    expect(weights('wide-narrow')).toEqual([
      ['box', 'row', 2],
      ['box', 'row', 1],
    ]);
    expect(weights('narrow-wide')).toEqual([
      ['box', 'row', 1],
      ['box', 'row', 2],
    ]);
  });
});
