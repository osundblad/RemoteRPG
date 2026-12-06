import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { HitRollChoice } from './hit-roll-choice';

const table = {
  id: 't1',
  rolls: [
    { name: 'Melee', die: 20 },
    { name: 'Ranged', die: 6 },
  ],
};

describe('HitRollChoice', () => {
  it("starts on a table's first roll, and keeps the one picked for every tab of the browser", () => {
    const choice = TestBed.inject(HitRollChoice);
    expect(choice.indexOf(table)).toBe(0);

    choice.pick(table, 1);

    expect(choice.indexOf(table)).toBe(1);
    expect(choice.indexOf({ ...table, id: 't2' })).toBe(0);
    expect(JSON.parse(localStorage.getItem('rrpg.hitRolls')!)).toEqual({ t1: 'Ranged' });
  });

  it('finds the roll picked by its name, wherever it is now, and falls back to the first when it is gone', () => {
    localStorage.setItem('rrpg.hitRolls', JSON.stringify({ t1: 'ranged', t2: 7 }));
    const choice = TestBed.inject(HitRollChoice);

    expect(choice.indexOf({ ...table, rolls: [table.rolls[1], table.rolls[0]] })).toBe(0);
    expect(choice.indexOf({ ...table, rolls: [table.rolls[0], { name: 'Thrown', die: 6 }] })).toBe(
      0,
    );
    expect(choice.indexOf(table)).toBe(1);
    // What is not a roll's name (edited by hand) is not a pick.
    expect(choice.indexOf({ ...table, id: 't2' })).toBe(0);
  });

  it('keeps no pick for a table not saved yet, or for a roll it does not have', () => {
    const choice = TestBed.inject(HitRollChoice);
    choice.pick({ ...table, id: null }, 1);
    choice.pick(table, 5);

    expect(localStorage.getItem('rrpg.hitRolls')).toBeNull();
    expect(choice.indexOf(null)).toBe(0);
  });
});
