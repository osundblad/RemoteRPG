import { describe, expect, it } from 'vitest';
import { Roll } from './models';
import { MAX_ROLLS, mergeRolls } from './rolls';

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
