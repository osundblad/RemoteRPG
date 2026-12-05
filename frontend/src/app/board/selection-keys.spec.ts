import { describe, expect, it } from 'vitest';
import { addsToSelection } from './selection-keys';

describe('addsToSelection', () => {
  const keys = (held: Partial<Record<'ctrlKey' | 'metaKey' | 'shiftKey', boolean>>) => ({
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    ...held,
  });

  it('is Ctrl, or Cmd on a Mac', () => {
    expect(addsToSelection(keys({ ctrlKey: true }))).toBe(true);
    expect(addsToSelection(keys({ metaKey: true }))).toBe(true);
  });

  it('is not Shift, which draws the box or selects a range, nor a click with no key', () => {
    expect(addsToSelection(keys({ shiftKey: true }))).toBe(false);
    expect(addsToSelection(keys({}))).toBe(false);
  });
});
