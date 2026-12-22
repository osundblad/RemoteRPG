import { describe, expect, it } from 'vitest';
import { batches } from './batches';

describe('batches', () => {
  it('cuts the items into batches of the size, in order, the last one shorter', () => {
    expect(batches(['a', 'b', 'c', 'd', 'e'], 2)).toEqual([['a', 'b'], ['c', 'd'], ['e']]);
    expect(batches(['a', 'b'], 2)).toEqual([['a', 'b']]);
  });

  it('has no batch for no items', () => {
    expect(batches([], 128)).toEqual([]);
  });
});
