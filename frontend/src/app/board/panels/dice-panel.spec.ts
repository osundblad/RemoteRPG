import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { Roll } from '../../core/models';
import { describeRoll, DicePanel, RollRequest } from './dice-panel';

const alice = 'p-alice';

function roll(overrides: Partial<Roll> = {}): Roll {
  return {
    id: 'r1',
    participantId: 'p-bob',
    name: 'Bob',
    notation: '2d6+1',
    parts: [
      {
        label: null,
        terms: [
          { sign: 1, count: 2, sides: 6, dice: [2, 5], value: 7 },
          { sign: 1, count: 0, sides: 0, dice: [], value: 1 },
        ],
        total: 8,
      },
    ],
    total: 8,
    hidden: false,
    at: '2026-01-01T10:00:00Z',
    ...overrides,
  };
}

function setup(rolls: Roll[], isGm = false) {
  const fixture = TestBed.createComponent(DicePanel);
  fixture.componentRef.setInput('rolls', rolls);
  fixture.componentRef.setInput('selfId', alice);
  fixture.componentRef.setInput('isGm', isGm);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const requests: RollRequest[] = [];
  fixture.componentInstance.rolled.subscribe((r) => requests.push(r));
  const field = el.querySelector('input[aria-label="Dice"]') as HTMLInputElement;
  const hidden = el.querySelector('input[type=checkbox]') as HTMLInputElement;
  const button = (text: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
  return { fixture, el, requests, field, hidden, button };
}

describe('DicePanel', () => {
  it('lists the rolls with who rolled, what, every die and the total', () => {
    const { el } = setup([
      roll(),
      roll({ id: 'r2', participantId: alice, name: 'Alice', notation: 'd20', hidden: true }),
    ]);
    const items = [...el.querySelectorAll('li.roll')];
    expect(items).toHaveLength(2);
    expect(items[0].querySelector('.name')?.textContent).toBe('Bob');
    expect(items[0].querySelector('.notation')?.textContent).toBe('2d6+1');
    expect(items[0].querySelector('.dice')?.textContent).toBe('[2, 5] + 1');
    expect(items[0].querySelector('.total')?.textContent?.trim()).toBe('8');
    expect(items[0].querySelector('.hidden-mark')).toBeNull();
    // The viewer's own rolls read "You"; a hidden roll is marked.
    expect(items[1].querySelector('.name')?.textContent).toBe('You');
    expect(items[1].querySelector('.hidden-mark')?.getAttribute('aria-label')).toBe(
      'Seen only by the GM and the roller',
    );
  });

  it('says when there are no rolls yet', () => {
    expect(setup([]).el.querySelector('li.empty')?.textContent).toContain('No rolls yet');
  });

  it('rolls what is typed, and keeps it for rolling again', () => {
    const { fixture, requests, field, button } = setup([]);
    expect(button('Roll').disabled).toBe(true);
    field.value = ' 3T6-2 ';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(button('Roll').disabled).toBe(false);
    field.form!.dispatchEvent(new Event('submit'));
    expect(requests).toEqual([{ notation: '3T6-2', hidden: false }]);
    expect(field.value).toBe(' 3T6-2 ');
  });

  it('rolls one die with a click, hidden when asked to', () => {
    const { fixture, requests, hidden, button } = setup([]);
    button('d20').click();
    hidden.checked = true;
    hidden.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    button('d100').click();
    expect(requests).toEqual([
      { notation: 'd20', hidden: false },
      { notation: 'd100', hidden: true },
    ]);
  });

  it('names the hidden choice for the GM and for players', () => {
    const label = (isGm: boolean) => setup([], isGm).hidden.closest('label')?.textContent?.trim();
    expect(label(true)).toBe('Hidden from players');
    expect(label(false)).toBe('Only to the GM');
  });
});

describe('describeRoll', () => {
  it('shows subtracted terms and named parts', () => {
    expect(
      describeRoll(
        roll({
          parts: [
            {
              label: null,
              terms: [
                { sign: 1, count: 1, sides: 6, dice: [4], value: 4 },
                { sign: -1, count: 0, sides: 0, dice: [], value: -2 },
              ],
              total: 2,
            },
            {
              label: 'sb',
              terms: [{ sign: 1, count: 1, sides: 4, dice: [3], value: 3 }],
              total: 3,
            },
          ],
        }),
      ),
    ).toBe('[4] - 2 sb: [3]');
  });
});
