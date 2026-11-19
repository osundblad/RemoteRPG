import { describe, expect, it } from 'vitest';
import { sameJson } from './same-json';

describe('sameJson', () => {
  it('compares content, not identity', () => {
    expect(sameJson([{ id: 'a', name: 'STY' }], [{ id: 'a', name: 'STY' }])).toBe(true);
    expect(sameJson([{ id: 'a', name: 'STY' }], [{ id: 'a', name: 'STO' }])).toBe(false);
    expect(sameJson([], [])).toBe(true);
  });
});
