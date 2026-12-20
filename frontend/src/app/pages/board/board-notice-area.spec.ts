import { describe, expect, it } from 'vitest';
import { cardTopBelowRow, NOTICE_GAP } from './board-notice-area';

describe('cardTopBelowRow', () => {
  // The card at the board's top left, 352 pixels wide; the board 40 pixels down the window.
  const card = new DOMRect(200, 56, 352, 600);
  const board = new DOMRect(0, 40, 1280, 700);

  it('puts the card just below the row when the two would overlap side by side', () => {
    expect(cardTopBelowRow(new DOMRect(400, 52, 300, 50), card, board)).toBe(102 - 40 + NOTICE_GAP);
    expect(cardTopBelowRow(new DOMRect(100, 52, 120, 50), card, board)).toBe(102 - 40 + NOTICE_GAP);
  });

  it('leaves the card in its place when the row is beside it, empty or absent', () => {
    expect(cardTopBelowRow(new DOMRect(552, 52, 300, 50), card, board)).toBeNull(); // touching is not covering
    expect(cardTopBelowRow(new DOMRect(400, 52, 300, 0), card, board)).toBeNull();
    expect(cardTopBelowRow(null, card, board)).toBeNull();
    expect(cardTopBelowRow(new DOMRect(400, 52, 300, 50), null, board)).toBeNull();
  });
});
