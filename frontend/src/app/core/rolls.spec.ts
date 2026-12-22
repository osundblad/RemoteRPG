import { describe, expect, it } from 'vitest';
import { Roll, RollResult } from './models';
import { cardDrawn, MAX_ROLLS, mergeRolls, outcomeOf } from './rolls';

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
