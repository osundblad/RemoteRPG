import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { ResourceAmount } from '../../../core/models';
import { ResourceChange, SheetResources } from './sheet-resources';

const slots: ResourceAmount = { id: 's', name: 'Spell slots', current: 2, max: 4 };
const mana: ResourceAmount = { id: 'm', name: 'Mana', current: 12, max: 9 };
const arrows: ResourceAmount = { id: 'a', name: 'Arrows', current: 20, max: null };

function create(rows: ResourceAmount[], inputs: Record<string, unknown> = {}) {
  const fixture = TestBed.createComponent(SheetResources);
  fixture.componentRef.setInput('rows', rows);
  for (const [name, value] of Object.entries(inputs)) {
    fixture.componentRef.setInput(name, value);
  }
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const changes: ResourceChange[] = [];
  fixture.componentInstance.changed.subscribe((c) => changes.push(c));
  const named = (label: string) =>
    root.querySelector(`[aria-label="${label}"]`) as HTMLButtonElement & HTMLInputElement;
  return { fixture, root, changes, named };
}

describe('SheetResources', () => {
  it('shows pips up to a maximum of 10, filled for what is left; a click fills up to it or takes the last back', () => {
    const { root, changes, named } = create([slots]);
    const pips = [...root.querySelectorAll<HTMLButtonElement>('button.pip')];
    expect(pips.map((p) => p.classList.contains('full'))).toEqual([true, true, false, false]);
    expect(pips.map((p) => p.getAttribute('aria-label'))).toEqual([
      'Spell slots: 1 of 4',
      'Spell slots: 1 of 4',
      'Spell slots: 3 of 4',
      'Spell slots: 4 of 4',
    ]);
    pips[3].click();
    pips[1].click();
    expect(changes).toEqual([
      { amount: slots, value: 4 },
      { amount: slots, value: 1 },
    ]);
    expect(named('Spell slots: 2 of 4')).not.toBeNull();
  });

  it('shows more than its maximum, or none, as how much, marked when over it, with − and + and a field to type in', () => {
    const { root, changes, named } = create([mana, arrows]);
    expect(root.querySelector('.pip')).toBeNull();
    const [first, second] = [...root.querySelectorAll('li')];
    expect(first.classList).toContain('over');
    expect(first.querySelector('.of')?.textContent).toBe('/9');
    expect(second.classList).not.toContain('over');
    expect(second.querySelector('.of')).toBeNull();

    named('Less Mana').click();
    named('More Arrows').click();
    const field = named('Arrows: type 7, -2 or +3');
    for (const typed of ['−5', '20', 'lots', '7']) {
      field.value = typed;
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      // what was typed goes once read: the field shows what the sheet has
      expect(field.value).toBe('20');
    }
    expect(changes).toEqual([
      { amount: mana, add: -1 },
      { amount: arrows, add: 1 },
      { amount: arrows, add: -5 },
      { amount: arrows, value: 7 },
    ]);
  });

  it("stops a player's + at the maximum, and lets the GM's go past it", () => {
    const full = { ...mana, current: 9, max: 12 } as ResourceAmount;
    const atMax = { ...full, current: 12 };
    expect(create([atMax]).named('More Mana').disabled).toBe(true);
    expect(create([atMax], { isGm: true }).named('More Mana').disabled).toBe(false);
  });

  it('only shows how much when read only, and draws bars or a line of them as its look says', () => {
    const read = create([slots, mana], { readOnly: true });
    expect(read.root.querySelectorAll('button')).toHaveLength(0);
    expect(read.root.querySelectorAll('span.pip.full')).toHaveLength(2);
    expect(read.root.querySelector('.amount')?.textContent).toBe('12/9');

    const bars = create([slots, arrows], { look: 'bars' });
    expect(bars.root.querySelector('.pip')).toBeNull();
    expect(bars.root.querySelectorAll('.bar')).toHaveLength(1);
    expect(bars.root.querySelector<HTMLElement>('.fill')?.style.width).toBe('50%');

    expect(create([slots], { look: 'compact' }).root.querySelector('ul.compact')).not.toBeNull();
  });

  it('says when its maximum failed', () => {
    const { root } = create([{ ...arrows, error: 'Unknown $POW' }]);
    expect(root.querySelector('.problem')?.getAttribute('title')).toBe('Unknown $POW');
  });
});
