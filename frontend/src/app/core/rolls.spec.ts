import { describe, expect, it } from 'vitest';
import { Roll, RollResult } from './models';
import {
  cardDrawn,
  continuedRolls,
  hitLocationLabel,
  MAX_ROLLS,
  mergeRolls,
  outcomeOf,
} from './rolls';

/** One die of the given sides that came up {@code face}. */
function die(sides: number, face: number): RollResult {
  return {
    parts: [
      {
        label: null,
        terms: [{ sign: 1, count: 1, sides, dice: [face], value: face }],
        total: face,
      },
    ],
    total: face,
  };
}

function roll(id: string, at: string, hidden = false): Roll {
  return {
    id,
    participantId: 'p1',
    name: 'Alice',
    notation: 'd6',
    results: [
      {
        parts: [
          { label: null, terms: [{ sign: 1, count: 1, sides: 6, dice: [4], value: 4 }], total: 4 },
        ],
        total: 4,
      },
    ],
    hidden,
    at,
  };
}

describe('hitLocationLabel', () => {
  it('names whom the roll is for, and which roll it is', () => {
    expect(hitLocationLabel('Orc', '')).toBe('Hit location of Orc');
    expect(hitLocationLabel('Orc', ' (Ranged)')).toBe('Hit location of Orc (Ranged)');
  });

  it('keeps a name that just fits, and shortens a longer one in its middle, not the roll', () => {
    const note = ` (${'r'.repeat(40)})`; // the longest a hit roll's name may be

    expect(hitLocationLabel('n'.repeat(21), note)).toBe(`Hit location of ${'n'.repeat(21)}${note}`);
    expect(hitLocationLabel('s'.repeat(11) + 'e'.repeat(11), note)).toBe(
      `Hit location of ${'s'.repeat(10)}…${'e'.repeat(10)}${note}`,
    );
    expect(hitLocationLabel('n'.repeat(50), note)).toHaveLength(80);
    // An odd number of characters left: the start gets the one more
    expect(hitLocationLabel('s'.repeat(25) + 'e'.repeat(25), note.slice(1))).toBe(
      `Hit location of ${'s'.repeat(11)}…${'e'.repeat(10)}${note.slice(1)}`,
    );
  });

  it('tells two long names apart by the number at their end', () => {
    const note = ` (${'r'.repeat(40)})`;

    expect(hitLocationLabel('Goblin of the Deep Caves 1', note)).toBe(
      `Hit location of Goblin of …ep Caves 1${note}`,
    );
    expect(hitLocationLabel('Goblin of the Deep Caves 2', note)).toBe(
      `Hit location of Goblin of …ep Caves 2${note}`,
    );
  });

  it('cuts no character in two', () => {
    const note = ` (${'r'.repeat(40)})`;
    const dragon = String.fromCodePoint(0x1f409); // two units long

    // Ten units at each side: the dragon at the ninth and tenth fits, one at the tenth and eleventh does not
    expect(hitLocationLabel('s'.repeat(9) + dragon.repeat(3) + 'e'.repeat(8), note)).toBe(
      `Hit location of ${'s'.repeat(9)}…${dragon}${'e'.repeat(8)}${note}`,
    );
    expect(hitLocationLabel('s'.repeat(8) + dragon.repeat(3) + 'e'.repeat(9), note)).toBe(
      `Hit location of ${'s'.repeat(8)}${dragon}…${'e'.repeat(9)}${note}`,
    );
  });
});

describe('continuedRolls', () => {
  /** A public d6 of Alice's, so many seconds after ten, with what is different about it. */
  const at = (id: string, seconds: number, other: Partial<Roll> = {}): Roll => ({
    ...roll(id, new Date(Date.UTC(2026, 0, 1, 10, 0, seconds)).toISOString()),
    ...other,
  });
  const continued = (...rolls: Roll[]) => [...continuedRolls(rolls)];

  it('are the same rolls made within five seconds of the one before', () => {
    expect(continued(at('a', 0), at('b', 5), at('c', 10), at('d', 16))).toEqual(['b', 'c']);
  });

  it('are at most four after the first, so that the sixth has a heading of its own', () => {
    const rolls = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id, i) => at(id, i));

    expect(continued(...rolls)).toEqual(['b', 'c', 'd', 'e', 'g']);
  });

  it('are none when two people take turns', () => {
    const bob = { participantId: 'p2', name: 'Bob' };

    expect(continued(at('a', 0), at('b', 1, bob), at('c', 2), at('d', 3, bob))).toEqual([]);
  });

  it.each<[string, Partial<Roll>]>([
    ['other dice', { notation: 'd8' }],
    ['another name', { name: 'Hero' }],
    ['another sheet', { tokenId: 't2' }],
    ['another label', { label: 'Dodge 30, Hard' }],
    ['the shield of an admin', { admin: true }],
    ['a hidden roll', { hidden: true }],
    ['two results', { results: [die(6, 1), die(6, 2)] }],
    [
      'a roll for all PCs',
      { results: [], pcs: [{ tokenId: 't', name: 'A', results: [die(6, 1)] }] },
    ],
    ['a line that is no roll', { note: 'Hero · Bennies 3 → 2', results: [] }],
  ])('do not go on from, nor into, one with %s', (_, other) => {
    expect(continued(at('a', 0), at('b', 1, other), at('c', 2))).toEqual([]);
  });

  it('are not hidden rolls, nor several with two results each', () => {
    const two = { notation: 'd6 d6', results: [die(6, 1), die(6, 2)] };

    expect(continued(at('a', 0, { hidden: true }), at('b', 1, { hidden: true }))).toEqual([]);
    expect(continued(at('a', 0, two), at('b', 1, two))).toEqual([]);
  });

  it('are the equal tests from one sheet too', () => {
    const test = { tokenId: 't1', name: 'Hero', label: 'Dodge 30' };

    expect(continued(at('a', 0, test), at('b', 1, test))).toEqual(['b']);
  });

  it('start anew from the next roll when a full log drops the first', () => {
    const rolls = [at('a', 0), at('b', 1), at('c', 2)];

    expect(continued(...rolls)).toEqual(['b', 'c']);
    expect(continued(...rolls.slice(1))).toEqual(['c']);
  });
});

describe('mergeRolls', () => {
  it('keeps each roll once, oldest first', () => {
    const first = roll('a', '2026-01-01T10:00:00Z');
    const second = roll('b', '2026-01-01T10:00:05Z');
    expect(mergeRolls([second], [first, second], false)).toEqual([first, second]);
  });

  it('leaves out hidden rolls when asked to', () => {
    const open = roll('a', '2026-01-01T10:00:00Z');
    const secret = roll('b', '2026-01-01T10:00:05Z', true);
    expect(mergeRolls([], [open, secret], true)).toEqual([open]);
    expect(mergeRolls([], [open, secret], false)).toEqual([open, secret]);
  });

  it('keeps the rolls made in the player view, which only GMs see, also when leaving out hidden ones', () => {
    const tried = { ...roll('a', '2026-01-01T10:00:00Z', true), preview: true };
    expect(mergeRolls([], [tried], true)).toEqual([tried]);
  });

  it('keeps only the latest rolls', () => {
    const many = Array.from({ length: MAX_ROLLS + 5 }, (_, i) =>
      roll(`r${i}`, new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString()),
    );
    const merged = mergeRolls([], many, false);
    expect(merged).toHaveLength(MAX_ROLLS);
    expect(merged[0].id).toBe('r5');
  });
});

describe('cardDrawn', () => {
  it('is the name of a part without terms, alone in its result', () => {
    expect(cardDrawn({ parts: [{ label: '10♥', terms: [], total: 36 }], total: 36 })).toBe('10♥');
    expect(
      cardDrawn({
        parts: [
          { label: 'sb', terms: [{ sign: 1, count: 1, sides: 4, dice: [3], value: 3 }], total: 3 },
        ],
        total: 3,
      }),
    ).toBeNull();
    expect(cardDrawn({ parts: [{ label: null, terms: [], total: 0 }], total: 0 })).toBeNull();
  });

  it('is not a formula that rolled no dice', () => {
    expect(
      cardDrawn({ parts: [{ label: 'Bonus', terms: [], total: 3, formula: true }], total: 3 }),
    ).toBeNull();
  });
});

describe('outcomeOf', () => {
  it('is the total, Success or Failure for a test, or the text of a formula', () => {
    expect(outcomeOf(die(20, 12))).toBe('12');
    expect(outcomeOf({ ...die(100, 30), total: 1, success: true })).toBe('Success');
    expect(outcomeOf({ ...die(100, 60), total: 0, success: false })).toBe('Failure');
    expect(outcomeOf({ ...die(20, 15), text: 'hit' })).toBe('hit');
    expect(outcomeOf({ parts: [{ label: 'K♠', terms: [], total: 52 }], total: 52 })).toBe('K♠');
  });

  it('names the level a test from a sheet reached, with its success or its total', () => {
    expect(outcomeOf({ ...die(100, 9), success: true, level: 'Special' })).toBe('Special, Success');
    expect(outcomeOf({ ...die(100, 99), success: false, level: 'Fumble' })).toBe('Fumble, Failure');
    expect(outcomeOf({ ...die(20, 20), total: 23, level: 'Natural 20' })).toBe('Natural 20 (23)');
  });
});
