import { describe, expect, it } from 'vitest';
import { sameJson } from './same-json';

describe('sameJson', () => {
  it('compares content, not identity', () => {
    expect(sameJson([{ id: 'a', name: 'STY' }], [{ id: 'a', name: 'STY' }])).toBe(true);
    expect(sameJson([{ id: 'a', name: 'STY' }], [{ id: 'a', name: 'STO' }])).toBe(false);
    expect(sameJson([], [])).toBe(true);
  });

  it('does not count the order of the fields of an object, at any depth, but does count the order of a list', () => {
    // A sheet layout's part as the client builds it and as the server sends it back
    expect(
      sameJson(
        { id: 'f1', kind: 'part', part: 'stat:STR', minWidth: 100 },
        { id: 'f1', kind: 'part', minWidth: 100, part: 'stat:STR' },
      ),
    ).toBe(true);
    expect(
      sameJson(
        { children: [{ part: 'hp', width: { mode: 'fixed', value: 240 } }] },
        { children: [{ width: { value: 240, mode: 'fixed' }, part: 'hp' }] },
      ),
    ).toBe(true);
    expect(sameJson({ list: ['a', 'b'] }, { list: ['b', 'a'] })).toBe(false);
    expect(sameJson({ a: 1, b: 2 }, { b: 2, a: 3 })).toBe(false);
    expect(sameJson(null, null)).toBe(true);
    expect(sameJson<unknown>(null, {})).toBe(false);
  });
});
