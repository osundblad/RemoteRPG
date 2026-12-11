import { describe, expect, it } from 'vitest';
import { tokenSizeChoices } from './token-size-choices';

describe('tokenSizeChoices', () => {
  it('offers ½ to 4, each telling how many squares it covers and how wide that is', () => {
    const choices = tokenSizeChoices({ size: 1.5, unit: 'm' });

    expect(choices.map((c) => c.text)).toEqual(['½', '1', '2', '3', '4']);
    expect(choices.map((c) => c.value)).toEqual([0.5, 1, 2, 3, 4]);
    expect(choices[0]).toEqual(
      expect.objectContaining({ label: '½ square', title: '½ square · 0.8 m across' }),
    );
    expect(choices[1].title).toBe('1 square · 1.5 m across');
    expect(choices[2]).toEqual(
      expect.objectContaining({ label: '2 × 2 squares', title: '2 × 2 squares · 3 m across' }),
    );
  });

  it('says only the squares when the squares have no unit', () => {
    expect(tokenSizeChoices({ size: 1, unit: '' })[3].title).toBe('3 × 3 squares');
  });
});
