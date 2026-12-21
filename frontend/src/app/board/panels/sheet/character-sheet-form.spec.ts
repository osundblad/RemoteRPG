import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CampaignStat, Gear, HitPoints, SheetLayout } from '../../../core/models';
import { column, part, row } from '../../../core/sheet-layout';
import { CharacterSheetForm } from './character-sheet-form';
import { SheetDraft } from './sheet-draft';

const stats: CampaignStat[] = [{ id: 's1', name: 'Strength', abbreviation: 'STR' }];

const hitPoints: HitPoints = {
  enabled: true,
  totalHpUsed: true,
  hitLocationsUsed: false,
  tables: [],
  locationsReduceTotal: false,
};

const draft: SheetDraft = {
  stats: { s1: '14' },
  skills: [{ name: 'Broadsword', value: '55', experience: '', held: '' }],
  total: '12',
  locations: {},
  totalAp: '',
  locationAp: {},
  gear: [],
  weapons: [],
  tableId: null,
  description: '',
  fields: {},
};

const ring: Gear = { id: 'lib1', name: 'Ring', active: null, armor: [], stats: [], skills: [] };

describe('CharacterSheetForm', () => {
  afterEach(() => vi.restoreAllMocks());

  function setup() {
    const fixture = TestBed.createComponent(CharacterSheetForm);
    fixture.componentRef.setInput('draft', draft);
    fixture.componentRef.setInput('stats', stats);
    fixture.componentRef.setInput('hitPoints', hitPoints);
    fixture.componentRef.setInput('library', [ring]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const drafts: SheetDraft[] = [];
    const notices: string[] = [];
    fixture.componentInstance.draft.subscribe((d) => drafts.push(d));
    fixture.componentInstance.notice.subscribe((text) => notices.push(text));
    const type = (label: string, value: string) => {
      const input = el.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    return { fixture, el, drafts, notices, type };
  }

  it('reports each change as a new draft, leaving the one it was given as it was', () => {
    const { el, drafts, type, fixture } = setup();
    type('Strength', '15');
    type('Max HP of Total HP', '20');
    (
      [...el.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === 'Add skill',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    expect(drafts.at(-1)).toEqual({
      ...draft,
      stats: { s1: '15' },
      total: '20',
      skills: [...draft.skills, { name: '', value: '', experience: '', held: '' }],
    });
    expect(draft.stats).toEqual({ s1: '14' });
  });

  it('edits the gear and the weapons alike, each with the library pieces of its kind', () => {
    const { el } = setup();
    const sections = [...el.querySelectorAll('app-sheet-section.gear-edit')];
    expect(sections.map((s) => s.getAttribute('aria-label'))).toEqual([
      'Edit gear',
      'Edit weapons',
    ]);
    expect(sections.map((s) => s.querySelector('.upload')?.getAttribute('aria-label'))).toEqual([
      'Upload gear',
      'Upload weapons',
    ]);
    expect(sections.map((s) => !!s.querySelector('app-gear-picker'))).toEqual([true, false]);
  });

  it('drops gear files still being read when the form closes', async () => {
    const warn = vi.spyOn(console, 'warn');
    const { fixture, el, drafts, notices } = setup();
    const input = el.querySelector('[aria-label="Edit gear"] input[type=file]') as HTMLInputElement;
    Object.defineProperty(input, 'files', {
      value: [new File(['gear:\n  Ring: {}\n'], 'loot.yaml')],
      configurable: true,
    });
    input.dispatchEvent(new Event('change'));
    fixture.destroy();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(drafts).toEqual([]);
    expect(notices).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  describe("following the full sheet's layout", () => {
    const twoStats: CampaignStat[] = [
      { id: 's1', name: 'Strength', abbreviation: 'STR' },
      { id: 's2', name: 'Power', abbreviation: 'POW' },
    ];
    const location = (id: string, name: string, at: number) => ({
      id,
      number: at,
      name,
      rolls: [{ from: at, to: at }],
      box: null,
    });
    const withLocations: HitPoints = {
      ...hitPoints,
      hitLocationsUsed: true,
      tables: [
        {
          id: 'h1',
          name: 'Humanoid',
          rolls: [{ name: 'Melee', die: 2 }],
          locations: [location('l1', 'Head', 1), location('l2', 'Chest', 2)],
          totalBox: null,
        },
      ],
    };

    function laidOut(layout: SheetLayout, more: Record<string, unknown> = {}) {
      const fixture = TestBed.createComponent(CharacterSheetForm);
      fixture.componentRef.setInput('draft', { ...draft, stats: { s1: '14', s2: '11' } });
      fixture.componentRef.setInput('stats', twoStats);
      fixture.componentRef.setInput('hitPoints', hitPoints);
      fixture.componentRef.setInput('layout', layout);
      for (const [name, value] of Object.entries(more)) {
        fixture.componentRef.setInput(name, value);
      }
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      const node = (id: string) => el.querySelector<HTMLElement>(`[data-node-id="${id}"]`)!;
      const labels = (within: Element) =>
        [...within.querySelectorAll('input[type=number]')].map((i) => i.getAttribute('aria-label'));
      return { fixture, el, node, labels };
    }

    it('puts the sections where the layout does, in its rows, titled and framed as on the sheet', () => {
      const { node, el } = laidOut(
        column(
          [
            row([part('stats', { id: 'st', columns: 2 }), part('skills', { id: 'sk' })], {
              id: 'body',
              title: 'Body',
              frame: 'line',
            }),
            part('description', { id: 'de' }),
          ],
          { id: 'sheet' },
        ),
      );

      const body = node('body');
      expect(body.querySelector('.box-title')?.textContent?.trim()).toBe('Body');
      expect(body.querySelector('.frame-line')).not.toBeNull();
      expect(node('st').querySelector('input[aria-label="Strength"]')).not.toBeNull();
      expect(node('st').style.getPropertyValue('--block-columns')).toBe(
        'repeat(2, minmax(0, 1fr))',
      );
      expect(node('sk').querySelector('input[aria-label="Skill name"]')).not.toBeNull();
      expect(node('de').querySelector('textarea')).not.toBeNull();
      // The row comes before the description, as the layout has them.
      const sections = [...el.querySelectorAll('[data-node-id="st"], [data-node-id="de"]')];
      expect(sections.map((s) => s.getAttribute('data-node-id'))).toEqual(['st', 'de']);
    });

    it('shows the parts with nothing in them yet, to be filled in', () => {
      const { node } = laidOut(
        column([part('description', { id: 'de' }), part('weapons', { id: 'we' })], { id: 'sheet' }),
      );
      expect(node('de').querySelector('textarea')).not.toBeNull();
      expect(node('we').querySelector('[aria-label="Edit weapons"]')).not.toBeNull();
    });

    it("edits a stat placed on its own there, out of Stats, which shows the stats in the layout's order", () => {
      const { node, labels, fixture, el } = laidOut(
        column([part('stats', { id: 'st', order: ['POW'] }), part('stat:STR', { id: 'one' })], {
          id: 'sheet',
        }),
      );
      expect(labels(node('one'))).toEqual(['Strength']);
      expect(labels(node('st'))).toEqual(['Power']);

      fixture.componentRef.setInput(
        'layout',
        column([part('stats', { id: 'st', order: ['POW'] })], { id: 'sheet' }),
      );
      fixture.detectChanges();
      expect(labels(node('st'))).toEqual(['Power', 'Strength']);

      // With every stat on its own, there is no Stats section left.
      fixture.componentRef.setInput(
        'layout',
        column(
          [
            part('stats', { id: 'st' }),
            part('stat:STR', { id: 'a' }),
            part('stat:POW', { id: 'b' }),
          ],
          { id: 'sheet' },
        ),
      );
      fixture.detectChanges();
      expect(el.querySelector('[data-node-id="st"]')).toBeNull();
    });

    it('edits Total HP and a hit location placed on their own there, out of Hit points', () => {
      const { node, labels } = laidOut(
        column(
          [
            part('hp', { id: 'hp' }),
            part('hp:total', { id: 'tot' }),
            part('hp:Head', { id: 'head' }),
          ],
          { id: 'sheet' },
        ),
        { hitPoints: withLocations },
      );
      expect(labels(node('tot'))).toEqual(['Max HP of Total HP']);
      expect(labels(node('head'))).toEqual(['Max HP of Head']);
      expect(labels(node('hp'))).toEqual(['Max HP of Chest']);
    });

    it('shows a derived value placed on its own, grayed and not edited', () => {
      const { node } = laidOut(column([part('value:Move', { id: 'mv' })], { id: 'sheet' }), {
        sheet: {
          characterId: 'c1',
          tokenIds: ['t1'],
          stats: [],
          skills: [],
          total: null,
          locations: [],
          values: [{ name: 'Move', section: 'stats', value: '8' }],
        },
      });
      const value = node('mv');
      expect(value.querySelector('.derived dt')?.textContent?.trim()).toBe('Move');
      expect(value.querySelector('.derived dd')?.textContent?.trim()).toBe('8');
      expect(value.querySelector('input')).toBeNull();
    });

    it("calls a derived value and an attribute's input by their display names", () => {
      const { node } = laidOut(
        column(
          [
            part('value:Move', { id: 'mv', label: 'Speed', valueAlign: 'left' }),
            part('field:ras', { id: 'one', label: 'Race' }),
            part('field:titel', { id: 'two', label: 'Title' }),
            part('fields', { id: 'fs' }),
          ],
          { id: 'sheet' },
        ),
        {
          fields: [
            { key: 'ras', label: 'Ras', choices: ['Alv'] },
            { key: 'titel' },
            { key: 'syn' },
          ],
          sheet: {
            characterId: 'c',
            tokenIds: [],
            stats: [],
            skills: [],
            total: null,
            locations: [],
            values: [{ name: 'Move', section: 'stats', value: '8' }],
          },
        },
      );
      expect(node('mv').querySelector('dt')?.textContent).toBe('Speed');
      expect(node('mv').querySelector('dl')?.classList).toContain('align-left');
      expect(node('one').querySelector('label span')?.textContent).toBe('Race');
      expect(node('one').querySelector('select')?.getAttribute('aria-label')).toBe('Race');
      expect(node('two').querySelector('input')?.getAttribute('aria-label')).toBe('Title');
      expect(node('fs').querySelector('input')?.getAttribute('aria-label')).toBe('syn');
    });

    it('edits the attributes: a list of choices or text, together or where the layout places one', () => {
      const fields = [
        { key: 'ras', label: 'Ras', choices: ['Alv', 'Dvärg'] },
        { key: 'titel', choices: [] },
      ];
      const { fixture, el, node } = laidOut(
        column([part('fields', { id: 'fs' }), part('field:ras', { id: 'one' })], { id: 'sheet' }),
        { fields },
      );
      const drafts: SheetDraft[] = [];
      fixture.componentInstance.draft.subscribe((d) => drafts.push(d));

      const race = node('one').querySelector<HTMLSelectElement>('select[aria-label="Ras"]')!;
      expect([...race.options].map((o) => o.textContent?.trim())).toEqual([
        'Not set',
        'Alv',
        'Dvärg',
      ]);
      // the Attributes section leaves out the one placed on its own
      expect(node('fs').querySelector('select')).toBeNull();
      const title = node('fs').querySelector<HTMLInputElement>('input[aria-label="titel"]')!;

      race.value = 'Dvärg';
      race.dispatchEvent(new Event('change'));
      title.value = 'Hövding';
      title.dispatchEvent(new Event('input'));
      fixture.detectChanges();

      expect(drafts.at(-1)?.fields).toEqual({ ras: 'Dvärg', titel: 'Hövding' });
      expect(el.querySelector('[data-node-id="fs"]')).not.toBeNull();
    });

    it('lets an attribute placed on its own fill its place, its name above the field when its value is below', () => {
      const { node } = laidOut(
        column(
          [
            part('fields', { id: 'fs' }),
            part('field:ac', { id: 'ac', valueAlign: 'below' }),
            part('field:speed', { id: 'speed' }),
          ],
          { id: 'sheet' },
        ),
        { fields: [{ key: 'ac' }, { key: 'speed' }, { key: 'titel' }] },
      );
      const fields = (id: string) => node(id).querySelector('.fields')!.classList;

      expect(fields('ac')).toContain('placed');
      expect(fields('ac')).toContain('below');
      expect(fields('speed')).toContain('placed');
      expect(fields('speed')).not.toContain('below');
      // the Attributes section lays its fields out as before
      expect(fields('fs')).not.toContain('placed');
      expect(fields('fs')).not.toContain('below');
    });

    it('edits a number attribute as text, marking what is no number', () => {
      const { fixture, el } = laidOut(column([part('fields', { id: 'fs' })], { id: 'sheet' }), {
        fields: [{ key: 'syn', type: 'NUMBER' }, { key: 'titel' }],
      });
      const input = (label: string) =>
        el.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
      const type = (label: string, value: string) => {
        input(label).value = value;
        input(label).dispatchEvent(new Event('input'));
        fixture.detectChanges();
      };

      type('syn', '+2');
      expect(input('syn').type).toBe('text'); // a number field would drop the +
      expect(input('syn').getAttribute('aria-invalid')).toBeNull();
      type('syn', 'bra');
      expect(input('syn').getAttribute('aria-invalid')).toBe('true');
      expect(input('syn').title).toContain('A number');
      type('titel', 'bra');
      expect(input('titel').getAttribute('aria-invalid')).toBeNull();
    });

    it('edits every skill in Skills, a placed skill group pointing there', () => {
      const { node } = laidOut(
        column([part('skills:Combat', { id: 'combat' }), part('skills', { id: 'sk' })], {
          id: 'sheet',
        }),
      );
      expect(node('combat').textContent?.trim()).toBe('Combat: edited in Skills');
      expect(node('combat').querySelector('input')).toBeNull();
      expect(
        node('sk').querySelector<HTMLInputElement>('input[aria-label="Skill name"]')?.value,
      ).toBe('Broadsword');
    });

    it('lets a part of a fixed height grow to what it holds, keeping its width', () => {
      const { node } = laidOut(
        row(
          [
            part('skills', {
              id: 'sk',
              height: { mode: 'fixed', value: 40 },
              width: { mode: 'fixed', value: 300 },
            }),
          ],
          { id: 'sheet' },
        ),
      );
      expect(node('sk').style.height).toBe('');
      expect(node('sk').style.flex).toBe('0 0 300px');
    });
  });

  describe('with dice, for a creature', () => {
    const lock = 'A formula: change it in the text';
    function dice() {
      const fixture = TestBed.createComponent(CharacterSheetForm);
      fixture.componentRef.setInput('draft', {
        ...draft,
        stats: { s1: '3T6' },
        total: '${ceil(fys/2)}',
        skills: [
          {
            name: '$[weapon]',
            value: '${$str*3}',
            experience: '',
            held: '',
            origin: '$[weapon]',
            nameLock: 'Rolled from a table: change it in the text',
            valueLock: lock,
          },
        ],
        description: 'Smelly',
      });
      fixture.componentRef.setInput('stats', stats);
      fixture.componentRef.setInput('hitPoints', hitPoints);
      fixture.componentRef.setInput('dice', true);
      fixture.componentRef.setInput('locks', new Map([['total', lock]]));
      fixture.componentRef.setInput('rolledWeapons', ['$[weapon.gear]']);
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      const drafts: SheetDraft[] = [];
      const problems: string[][] = [];
      fixture.componentInstance.draft.subscribe((d) => drafts.push(d));
      fixture.componentInstance.problems.subscribe((p) => problems.push(p));
      return { fixture, el, drafts, problems };
    }

    it('takes dice in the number cells, graying those its text sets with a formula or a table', () => {
      const { el, drafts, fixture } = dice();
      const strength = el.querySelector('input[aria-label="Strength"]') as HTMLInputElement;
      expect(strength.type).toBe('text');
      expect(strength.title).toBe('A number, or dice such as 3T6 or 2T6+3');
      strength.value = '2T6+3';
      strength.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(drafts.at(-1)!.stats).toEqual({ s1: '2T6+3' });

      const total = el.querySelector('input[aria-label="Max HP of Total HP"]') as HTMLInputElement;
      expect(total.readOnly).toBe(true);
      expect(total.title).toBe(`\${ceil(fys/2)}\n${lock}`);
      const name = el.querySelector('input.name-field') as HTMLInputElement;
      const value = el.querySelector('input.value-field') as HTMLInputElement;
      expect([name.readOnly, value.readOnly]).toEqual([true, true]);
      expect(name.title).toBe('Rolled from a table: change it in the text');
    });

    it('lists what is rolled into the gear, and leaves the description to the creature', () => {
      const { el } = dice();
      const rolled = el.querySelector('ul.rolled[aria-label="Rolled weapons"]');
      expect(rolled?.querySelector('code')?.textContent).toBe('$[weapon.gear]');
      expect(el.querySelector('ul.rolled[aria-label="Rolled gear"]')).toBeNull();
      expect(el.querySelector('textarea')).toBeNull();
    });
  });
});
