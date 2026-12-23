import { describe, expect, it } from 'vitest';
import { holdsEmoji } from './emoji';

describe('holdsEmoji', () => {
  it.each([
    ['a pictograph', 'd20 \u{1F409}'],
    ['a shield with its emoji selector', "'\u{1F6E1}\u{FE0F}' d20"],
    ['a skin tone', '\u{1F44D}\u{1F3FD}'],
    ['half a flag', '\u{1F1F8}'],
    ['a keycap', '1\u{FE0F}\u{20E3}'],
    ['a check mark drawn as text', "'\u{2714}' d6"],
    ['a square root, drawn like a check mark', '\u{221A}d6'],
  ])('finds %s', (_, text) => {
    expect(holdsEmoji(text)).toBe(true);
  });

  it.each([
    ['dice', '2d6+1'],
    ['a test', 'd20+5 >= 15'],
    ['named parts', "'Fire' 2d6 + 'Cold' d4"],
    ['letters of other scripts', 'Bj\u{F6}rn \u{410}\u{43B}\u{451}\u{43D}\u{430}'],
    ['nothing', ''],
  ])('finds none in %s', (_, text) => {
    expect(holdsEmoji(text)).toBe(false);
  });
});
