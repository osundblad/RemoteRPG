import { describe, expect, it } from 'vitest';
import {
  afterPip,
  amountText,
  highestFor,
  isOverMax,
  resourceOf,
  showsPips,
  typedChange,
} from './resource-amounts';

const amount = (current: number, max: number | null) => ({ id: 'r', name: 'R', current, max });

describe('resource amounts', () => {
  it('show pips up to a maximum of 10, while it holds no more than that', () => {
    expect(showsPips(amount(3, 10))).toBe(true);
    expect(showsPips(amount(3, 11))).toBe(false);
    expect(showsPips(amount(3, null))).toBe(false);
    expect(showsPips(amount(4, 3))).toBe(false);
  });

  it('are written as 3/5, or 12 without a maximum, and marked when over it', () => {
    expect(amountText(amount(3, 5))).toBe('3/5');
    expect(amountText(amount(12, null))).toBe('12');
    expect(isOverMax(amount(12, 9))).toBe(true);
    expect(isOverMax(amount(9, 9))).toBe(false);
    expect(isOverMax(amount(99, null))).toBe(false);
  });

  it('fill up to the pip clicked, and a click on the last filled one takes it back', () => {
    expect(afterPip(1, 3)).toBe(4);
    expect(afterPip(4, 1)).toBe(2);
    expect(afterPip(4, 3)).toBe(3);
  });

  it("stop a player's change at the maximum, or at what the GM gave beyond it, and the GM's at 999", () => {
    expect(highestFor(amount(2, 5), false)).toBe(5);
    expect(highestFor(amount(7, 5), false)).toBe(7);
    expect(highestFor(amount(2, null), false)).toBe(999);
    expect(highestFor(amount(2, 5), true)).toBe(999);
  });

  it('read what is typed: a number to set, a signed one to add, with a true minus too', () => {
    expect(typedChange(' 7 ')).toEqual({ value: 7 });
    expect(typedChange('-2')).toEqual({ add: -2 });
    expect(typedChange('−2')).toEqual({ add: -2 });
    expect(typedChange('+ 3')).toEqual({ add: 3 });
    expect(typedChange('')).toBeNull();
    expect(typedChange('lots')).toBeNull();
    expect(typedChange('12345')).toBeNull();
  });

  it("find the campaign's resource an amount is of", () => {
    const resources = [{ id: 'r' }, { id: 's' }] as never[];
    expect(resourceOf(resources, { id: 's' })).toBe(resources[1]);
    expect(resourceOf(undefined, { id: 's' })).toBeUndefined();
  });
});
