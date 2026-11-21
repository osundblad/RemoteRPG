import { describe, expect, it } from 'vitest';
import { dropSideAt } from './drop-side';

describe('dropSideAt', () => {
  const rect = { left: 0, top: 0, width: 200, height: 100 };

  it('drops beside a component on the edge nearest the pointer', () => {
    expect(dropSideAt(10, 50, rect, false, false)).toBe('left');
    expect(dropSideAt(190, 50, rect, false, false)).toBe('right');
    expect(dropSideAt(100, 5, rect, false, false)).toBe('top');
    expect(dropSideAt(100, 95, rect, false, false)).toBe('bottom');
    expect(dropSideAt(100, 50, rect, false, false)).toBe('left');
  });

  it('drops into a box away from its edges, and always into the sheet', () => {
    expect(dropSideAt(100, 50, rect, true, false)).toBe('inside');
    expect(dropSideAt(5, 50, rect, true, false)).toBe('left');
    expect(dropSideAt(5, 50, rect, true, true)).toBe('inside');
  });
});
