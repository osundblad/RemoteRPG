import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HitRollChoice } from '../../../core/hit-roll-choice';
import { HpRow, SheetHitPoints } from './sheet-hit-points';

function row(name: string, current: number, max: number, fields: Partial<HpRow> = {}): HpRow {
  return {
    key: name,
    name,
    locationId: name === 'Total HP' ? null : name,
    current,
    max,
    ap: null,
    apTitle: '',
    rolls: name === 'Total HP' ? [] : ['1-4'],
    rollsTitle: '',
    unsaved: false,
    ...fields,
  };
}

function create(rows: HpRow[], inputs: Record<string, unknown> = {}) {
  const fixture = TestBed.createComponent(SheetHitPoints);
  fixture.componentRef.setInput('rows', rows);
  fixture.componentRef.setInput('minHp', -999);
  for (const [name, value] of Object.entries(inputs)) {
    fixture.componentRef.setInput(name, value);
  }
  fixture.detectChanges();
  const events: unknown[] = [];
  const hp = fixture.componentInstance;
  hp.edited.subscribe((e) => events.push(['edited', e.row.name, e.text]));
  hp.healAll.subscribe(() => events.push(['heal']));
  hp.saveNow.subscribe(() => events.push(['save']));
  const root = fixture.nativeElement as HTMLElement;
  const lines = () => [...root.querySelectorAll('li:not(.hp-columns):not(.hp-rolls)')];
  return {
    fixture,
    root,
    events,
    lines,
    heal: () => root.querySelector<HTMLButtonElement>('button.heal'),
  };
}

describe('SheetHitPoints', () => {
  describe('with several hit rolls', () => {
    const table = {
      id: 't1',
      rolls: [
        { name: 'Melee', die: 20 },
        { name: 'Ranged', die: 6 },
      ],
    };
    const rows = () => [
      row('Total HP', 9, 12),
      row('Legs', 5, 5, { rolls: ['1-10', '1-4'], rollsTitle: 'Melee 1-10, Ranged 1-4' }),
      row('Head', 4, 4, { rolls: ['11-20', ''], rollsTitle: 'Melee 11-20, Ranged –' }),
    ];
    const shownRolls = (lines: () => Element[]) =>
      lines().map((li) => li.querySelector('.rolls')?.textContent?.replace('hit on', '').trim());

    afterEach(() => vi.restoreAllMocks());

    it('shows the rolls of the first when the switch does not fit, and those of every roll on hover', async () => {
      const { root, lines, fixture } = create(rows(), { table });
      await fixture.whenStable();

      expect(root.querySelector('[role="radiogroup"]')).toBeNull();
      expect(shownRolls(lines)).toEqual(['', '1-10', '11-20']);
      expect(lines()[1].querySelector('.rolls')?.getAttribute('title')).toBe(
        'Hit on Melee 1-10, Ranged 1-4',
      );
      expect(lines()[2].querySelector('.name')?.getAttribute('title')).toBe(
        'Head: hit on Melee 11-20, Ranged –',
      );
      // The column is as wide as the longest rolls of any roll, so it keeps its width whichever shows.
      expect(
        (root.querySelector('.hp') as HTMLElement).style.getPropertyValue('--rolls-chars'),
      ).toBe('5');
    });

    it('has the rolls to pick from above the first location when they fit, shared with every figure', async () => {
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400);
      const choice = TestBed.inject(HitRollChoice);
      choice.pick({ ...table, id: 't1' }, 1);
      const { root, lines, fixture } = create(rows(), { table });
      await fixture.whenStable();
      fixture.detectChanges();

      const group = root.querySelector('[role="radiogroup"]')!;
      expect(group.getAttribute('aria-label')).toBe('Hit roll');
      expect(group.closest('li')?.nextElementSibling?.className).toBe('caps-label hp-columns');
      expect(group.closest('li')?.previousElementSibling?.querySelector('.name')?.textContent).toBe(
        'Total HP',
      );
      expect(shownRolls(lines)).toEqual(['', '1-4', '']);

      group.querySelector<HTMLInputElement>('[aria-label="Melee"]')!.click();
      fixture.detectChanges();

      expect(shownRolls(lines)).toEqual(['', '1-10', '11-20']);
      expect(choice.indexOf(table)).toBe(0);
    });

    it('has no switch for a table with one roll, however wide', async () => {
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400);
      const { root, fixture } = create(rows(), { table: { id: 't1', rolls: [table.rolls[0]] } });
      await fixture.whenStable();
      fixture.detectChanges();

      expect(root.querySelector('[role="radiogroup"]')).toBeNull();
    });
  });

  it('shows Total HP and the hit locations with their rolls, max and armor points, hurt and down ones marked', () => {
    const { root, lines } = create([
      row('Total HP', 9, 12),
      row('Head', 0, 4, { rolls: ['19-20'], ap: 2, apTitle: 'Helmet' }),
      row('Chest', 5, 5, { rolls: ['12'] }),
    ]);

    expect(lines().map((li) => li.querySelector('.name')?.textContent)).toEqual([
      'Total HP',
      'Head',
      'Chest',
    ]);
    expect(lines().map((li) => li.querySelector('.max')?.textContent)).toEqual([
      '/ 12',
      '/ 4',
      '/ 5',
    ]);
    expect(lines().map((li) => li.className.trim())).toEqual(['hurt', 'hurt down', '']);
    expect(lines()[1].querySelector('.rolls')?.getAttribute('title')).toBe('Hit on 19-20');
    expect(lines()[1].querySelector('.ap')?.getAttribute('aria-label')).toBe(
      '2 armor points at Head',
    );
    // The column headers go above the first location, with AP since a location has armor.
    expect(
      root.querySelector('.hp-columns')?.nextElementSibling?.querySelector('.name')?.textContent,
    ).toBe('Head');
    expect(root.querySelector('.hp-columns .ap-col')?.textContent).toBe('AP');
    expect((root.querySelector('.hp') as HTMLElement).style.getPropertyValue('--rolls-chars')).toBe(
      '5',
    );
  });

  it('reports the current HP typed in, as typed', () => {
    const { root, events } = create([row('Total HP', 9, 12)]);
    const field = root.querySelector<HTMLInputElement>('[aria-label="Current HP of Total HP"]')!;

    field.value = '7.5';
    field.dispatchEvent(new Event('input'));

    expect(field.max).toBe('12');
    expect(field.min).toBe('-999');
    expect(events).toEqual([['edited', 'Total HP', '7.5']]);
  });

  it('heals everything with the button on the Total HP line, greyed out when nothing is hurt', () => {
    const hurt = create([row('Total HP', 9, 12), row('Head', 4, 4)]);
    expect(hurt.lines()[0].querySelector('button.heal')).not.toBeNull();
    hurt.heal()!.click();
    expect(hurt.events).toEqual([['heal']]);

    expect(create([row('Total HP', 12, 12), row('Head', 4, 4)]).heal()!.disabled).toBe(true);
  });

  it('puts the heal button by the column headers without Total HP', () => {
    const { root } = create([row('Head', 3, 4, { ap: 1 })]);

    expect(root.querySelector('.hp-columns .spacer-col button.heal')).not.toBeNull();
    expect(root.querySelectorAll('button.heal')).toHaveLength(1);
  });

  it('shows no rolls column for Total HP alone', () => {
    const { root } = create([row('Total HP', 9, 12)]);

    expect(root.querySelector('.rolls')).toBeNull();
    expect(root.querySelector('.hp-columns')).toBeNull();
  });

  it('marks what is not saved yet, to save at once', () => {
    const { root, events, lines } = create([row('Total HP', 9, 12, { unsaved: true })], {
      unsaved: true,
    });

    expect(lines()[0].classList).toContain('unsaved');
    expect(root.querySelector('[role=status]')?.textContent).toContain(
      'saved 10 s after the last change',
    );
    root.querySelector<HTMLButtonElement>('[role=status] button')!.click();

    expect(events).toEqual([['save']]);
  });

  it('only shows the hit points when read only', () => {
    const { root } = create([row('Total HP', 9, 12), row('Head', 1, 4)], { readOnly: true });

    expect(root.querySelector('input, button')).toBeNull();
    expect(root.querySelector('[aria-label="Current HP of Head"]')?.textContent).toBe('1');
  });

  describe('looks', () => {
    const rows = () => [
      row('Total HP', 6, 12),
      row('Head', 0, 4, { ap: 2 }),
      row('Legs', 5, 5, { ap: 1 }),
    ];

    it('as a table, with the columns, the rolls and the armor points', () => {
      const { root } = create(rows());

      expect(root.querySelector('ul')?.className).toBe('plain-list hp');
      expect(root.querySelector('.hp-columns')).not.toBeNull();
      expect(root.querySelectorAll('.rolls')).toHaveLength(3);
      expect(root.querySelectorAll('.ap')).toHaveLength(2);
      expect(root.querySelector('.bar')).toBeNull();
    });

    it('as bars, each as full as its current HP is of its max', () => {
      const { root, lines } = create(rows(), { look: 'bars' });

      expect(root.querySelector('ul')?.classList.contains('bars')).toBe(true);
      expect(lines().map((li) => (li.querySelector('.fill') as HTMLElement).style.width)).toEqual([
        '50%',
        '0%',
        '100%',
      ]);
      // The table's columns stay.
      expect(root.querySelector('.hp-columns')).not.toBeNull();
      expect(root.querySelectorAll('.ap')).toHaveLength(2);
    });

    it('compact or in boxes: without the columns and the rolls; compact also without the armor points', () => {
      const compact = create(rows(), { look: 'compact' });
      expect(compact.root.querySelector('ul')?.classList.contains('compact')).toBe(true);
      expect(compact.root.querySelector('.hp-columns')).toBeNull();
      expect(compact.root.querySelector('.rolls')).toBeNull();
      expect(compact.root.querySelector('.ap')).toBeNull();
      expect(compact.root.querySelector('.ap-gap')).toBeNull();

      const boxes = create(rows(), { look: 'boxes' });
      expect(boxes.root.querySelector('ul')?.classList.contains('boxes')).toBe(true);
      expect(boxes.root.querySelector('.hp-columns')).toBeNull();
      expect(boxes.root.querySelector('.rolls')).toBeNull();
      expect([...boxes.root.querySelectorAll('.ap')].map((ap) => ap.textContent?.trim())).toEqual([
        '2',
        '1',
      ]);
    });

    it('can be typed in and healed in every look', () => {
      for (const look of ['bars', 'compact', 'boxes']) {
        const { root, events, heal } = create(rows(), { look });
        const head = root.querySelector<HTMLInputElement>(
          'input[aria-label="Current HP of Head"]',
        )!;
        head.value = '3';
        head.dispatchEvent(new Event('input'));
        heal()!.click();
        expect(events).toEqual([['edited', 'Head', '3'], ['heal']]);
      }
    });
  });
});
