import { describe, expect, it } from 'vitest';
import { experienceStepNames } from './experience';

describe('experienceStepNames', () => {
  it('names the experience in a skill and its buttons', () => {
    expect(experienceStepNames('Dodge', false)).toEqual({
      label: 'Experience in Dodge',
      less: 'Less experience in Dodge',
      more: 'More experience in Dodge',
    });
  });

  it('names held experience as such, and whose skill it is when given', () => {
    expect(experienceStepNames('Dodge', true, 'Pip')).toEqual({
      label: 'Held experience in Dodge for Pip',
      less: 'Less held experience in Dodge for Pip',
      more: 'More held experience in Dodge for Pip',
    });
  });
});
