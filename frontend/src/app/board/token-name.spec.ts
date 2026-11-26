import { describe, expect, it } from 'vitest';
import {
  MIN_TOKEN_NAME_SCREEN_SIZE,
  NameBox,
  arrangeNames,
  FADED_NAME_ALPHA,
  MAX_FADED_COVER,
  TOKEN_NAME_FONT_SIZE,
  tokenNameScale,
} from './token-name';

describe('tokenNameScale', () => {
  it('leaves the names as they are while they are large enough on screen', () => {
    expect(tokenNameScale(1)).toBe(1);
    expect(tokenNameScale(2.5)).toBe(1);
  });

  it('enlarges them when zoomed out, so they keep the smallest readable size on screen', () => {
    const zoom = 0.5;
    expect(TOKEN_NAME_FONT_SIZE * zoom * tokenNameScale(zoom)).toBeCloseTo(
      MIN_TOKEN_NAME_SCREEN_SIZE,
    );
  });

  it('stops growing them when zoomed far out', () => {
    expect(tokenNameScale(0.1)).toBe(2);
  });

  it.each([0, -1, Number.NaN])('ignores a zoom that is not one: %s', (zoom) => {
    expect(tokenNameScale(zoom)).toBe(1);
  });
});

describe('arrangeNames', () => {
  const namesShown = (boxes: readonly NameBox[]) => arrangeNames(boxes).shown;
  /** A name 60 wide and 16 high, centred under a token at {@code x}, {@code y}. */
  const name = (id: string, x: number, y = 0): NameBox => ({
    id,
    left: x - 30,
    top: y,
    right: x + 30,
    bottom: y + 16,
  });

  it('shows every name when none runs into another', () => {
    expect([...namesShown([name('a', 0), name('b', 70), name('c', 0, 70)])]).toEqual([
      'a',
      'b',
      'c',
    ]);
  });

  it('leaves out the names that would run into one shown already, the first given winning', () => {
    // Three goblins side by side, half a square apart: the first and third clear each other.
    const shown = namesShown([name('g1', 0), name('g2', 35), name('g3', 70)]);
    expect([...shown]).toEqual(['g1', 'g3']);

    expect([...namesShown([name('g2', 35), name('g1', 0), name('g3', 70)])]).toEqual(['g2']);
  });

  it('counts names that nearly touch as running into each other', () => {
    expect([...namesShown([name('a', 0), name('b', 61)])]).toEqual(['a']);
    expect([...namesShown([name('a', 0), name('b', 63)])]).toEqual(['a', 'b']);
  });

  it('finds the overlaps among many names spread over the board', () => {
    const boxes = Array.from({ length: 400 }, (_, i) =>
      name(`t${i}`, (i % 20) * 45, Math.floor(i / 20) * 70),
    );
    const shown = namesShown(boxes);
    // In each row every other name, 90 apart, clears its neighbours.
    expect(shown.size).toBe(200);
    expect(shown.has('t0') && shown.has('t2') && !shown.has('t1')).toBe(true);
  });

  it('shows nothing for no names', () => {
    expect(arrangeNames([])).toEqual({ shown: new Set(), faded: new Set() });
  });

  it('fades a name left out that is covered less than half, and leaves out one covered more', () => {
    // b is covered a quarter by a, c more than half by a; d, half a square from e, is covered by e and f on both sides.
    const looks = arrangeNames([
      name('a', 0),
      name('b', 45),
      name('c', -25),
      name('e', 200),
      name('f', 262),
      name('d', 231),
    ]);
    expect([...looks.shown]).toEqual(['a', 'e', 'f']);
    expect([...looks.faded]).toEqual(['b']);
    expect(MAX_FADED_COVER).toBe(0.5);
    expect(FADED_NAME_ALPHA).toBeLessThan(0.5);
  });
});
