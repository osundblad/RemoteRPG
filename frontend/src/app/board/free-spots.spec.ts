import { describe, expect, it } from 'vitest';
import { freeSpots } from './free-spots';

describe('freeSpots', () => {
  const center = { x: 700, y: 700 };

  it('puts a token on the centre of an empty board', () => {
    expect(freeSpots(center, 1, [], 70)).toEqual([center]);
  });

  it('puts the next token beside one already in the middle, not on top of it', () => {
    expect(freeSpots(center, 1, [center], 70)).toEqual([{ x: 770, y: 700 }]);
  });

  it('fills the middle row first, then the row below, so no token hides the name under another', () => {
    const spots = freeSpots(center, 5, [{ x: 770, y: 700 }], 70);
    expect(spots).toEqual([
      { x: 700, y: 700 },
      { x: 630, y: 700 },
      { x: 700, y: 770 },
      { x: 770, y: 770 },
      { x: 630, y: 770 },
    ]);
  });

  it('treats a token close to a place, not only on it, as taking it', () => {
    expect(freeSpots(center, 1, [{ x: 720, y: 690 }], 70)).toEqual([{ x: 770, y: 700 }]);
  });

  it('never puts two new tokens in one place', () => {
    const spots = freeSpots(center, 25, [], 70);
    const keys = new Set(spots.map((s) => `${s.x},${s.y}`));
    expect(keys.size).toBe(25);
    expect(spots.every((s) => Math.abs(s.x - 700) <= 140 && Math.abs(s.y - 700) <= 140)).toBe(true);
  });
});
