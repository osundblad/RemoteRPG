import { describe, expect, it } from 'vitest';
import { nextTab } from './tab-keys';

describe('nextTab', () => {
  it.each([
    ['ArrowRight', 0, 1],
    ['ArrowRight', 2, 0],
    ['ArrowLeft', 1, 0],
    ['ArrowLeft', 0, 2],
    ['Home', 2, 0],
    ['End', 0, 2],
  ])('moves %s from tab %i of three to tab %i', (key, index, expected) => {
    expect(nextTab(key, index, 3)).toBe(expected);
  });

  it.each(['Enter', ' ', 'ArrowDown', 'a'])('leaves %j alone', (key) => {
    expect(nextTab(key, 1, 3)).toBeNull();
  });
});
