import { describe, expect, it } from 'vitest';
import { MIN_TOKEN_NAME_SCREEN_SIZE, TOKEN_NAME_FONT_SIZE, tokenNameScale } from './token-name';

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
