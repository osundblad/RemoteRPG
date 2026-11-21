import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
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
    rolls: name === 'Total HP' ? '' : '1-4',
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
  const lines = () => [...root.querySelectorAll('li:not(.hp-columns)')];
  return { root, events, lines, heal: () => root.querySelector<HTMLButtonElement>('button.heal') };
}

describe('SheetHitPoints', () => {
  it('shows Total HP and the hit locations with their rolls, max and armor points, hurt and down ones marked', () => {
    const { root, lines } = create([
      row('Total HP', 9, 12),
      row('Head', 0, 4, { rolls: '19-20', ap: 2, apTitle: 'Helmet' }),
      row('Chest', 5, 5, { rolls: '12' }),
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
});
