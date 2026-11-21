import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { SheetStats, StatRow } from './sheet-stats';

function stat(
  statId: string,
  abbreviation: string,
  base: number,
  modifier: number,
  gear = 0,
): StatRow {
  const temporary = base + modifier;
  return {
    statId,
    name: abbreviation === 'STR' ? 'Strength' : 'Dexterity',
    abbreviation,
    base,
    modifier,
    temporary,
    value: temporary + gear,
    change: modifier + gear,
    title: `${abbreviation} title`,
  };
}

function create(rows: StatRow[], readOnly = false) {
  const fixture = TestBed.createComponent(SheetStats);
  fixture.componentRef.setInput('rows', rows);
  fixture.componentRef.setInput('readOnly', readOnly);
  fixture.componentRef.setInput('maxValue', 21);
  fixture.componentRef.setInput('modifierStyle', 'DELTA');
  fixture.detectChanges();
  const events: unknown[] = [];
  fixture.componentInstance.stepped.subscribe((s) => events.push(['stepped', s]));
  fixture.componentInstance.modifierReset.subscribe((id) => events.push(['reset', id]));
  const root = fixture.nativeElement as HTMLElement;
  const button = (label: string) =>
    root.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);
  const values = () =>
    [...root.querySelectorAll('dd')].map((d) => {
      const modified = d.querySelector('.modified');
      return modified
        ? [...modified.children].map((part) => part.textContent!.trim()).join(' ')
        : d.textContent!.trim();
    });
  return { root, events, button, values };
}

describe('SheetStats', () => {
  it('shows each stat by its abbreviation, a changed one with its change, lowered or raised', () => {
    const { root, values } = create([
      stat('s1', 'STR', 14, 0),
      stat('s2', 'DEX', 12, -2),
      stat('s3', 'CON', 10, 0, 3),
    ]);

    expect([...root.querySelectorAll('.abbreviation')].map((a) => a.textContent)).toEqual([
      'STR',
      'DEX',
      'CON',
    ]);
    expect(values()).toEqual(['14', '10 (-2)', '13 (+3)']);
    expect([...root.querySelectorAll('dl > div')].map((d) => d.className)).toEqual([
      '',
      'lowered',
      'raised',
    ]);
  });

  it('lowers and raises a stat temporarily by one, up to the highest value', () => {
    const { button, events } = create([stat('s1', 'STR', 14, 0), stat('s2', 'DEX', 21, 0)]);

    button('Lower Strength temporarily')!.click();
    button('Raise Strength temporarily')!.click();

    expect(events).toEqual([
      ['stepped', { statId: 's1', step: -1 }],
      ['stepped', { statId: 's1', step: 1 }],
    ]);
    expect(button('Raise Dexterity temporarily')!.disabled).toBe(true);
  });

  it('takes a temporary change away when its value is clicked, but not a change by gear', () => {
    const { root, events } = create([stat('s1', 'STR', 14, -2), stat('s2', 'DEX', 12, 0, 1)]);

    const buttons = [...root.querySelectorAll<HTMLButtonElement>('button.modified')];
    expect(buttons).toHaveLength(1);
    expect(buttons[0].title).toBe('STR title, click to reset');
    buttons[0].click();

    expect(events).toEqual([['reset', 's1']]);
  });

  it('only shows the stats when read only', () => {
    const { root, values } = create([stat('s1', 'STR', 14, -2)], true);

    expect(root.querySelector('button')).toBeNull();
    expect(values()).toEqual(['12 (-2)']);
  });
});
