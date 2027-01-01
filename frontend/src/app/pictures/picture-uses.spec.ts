import { describe, expect, it } from 'vitest';
import { PICTURE_TYPES } from '../pages/pictures/pictures';
import { nextName, PICTURE_USES } from './picture-uses';

describe('picture uses', () => {
  it('has every kind a campaign has pictures of', () => {
    expect(PICTURE_USES.map((u) => u.type).sort()).toEqual(PICTURE_TYPES.map((t) => t.type).sort());
  });

  it.each([
    ['cave', 'cave 2'],
    ['cave 2', 'cave 3'],
    ['cave 9', 'cave 10'],
    ['12', '12 2'],
    ['map3', 'map3 2'],
  ])('suggests after %s the name %s', (name, next) => expect(nextName(name)).toBe(next));
});
