import { describe, expect, it } from 'vitest';
import { pathOf } from './path-of';

describe('pathOf', () => {
  it.each([
    ['/help', '/help'],
    ['/help#maps', '/help'],
    ['/settings?from=home', '/settings'],
    ['/generator/a;x=1?open=b#c', '/generator/a'],
    ['/', '/'],
  ])('of %s is %s', (url, path) => {
    expect(pathOf(url)).toBe(path);
  });
});
