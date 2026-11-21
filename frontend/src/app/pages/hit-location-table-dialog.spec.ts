import { describe, expect, it } from 'vitest';
import { HitLocationTable } from '../core/models';
import { tableProblem } from './hit-location-table-dialog';

const table = (fields: Partial<HitLocationTable> = {}): HitLocationTable => ({
  id: null,
  name: 'Humanoid',
  die: 20,
  locations: [
    { id: null, number: 1, name: 'Head', rollFrom: 1, rollTo: 20, box: { x: 3, y: 0, w: 2, h: 2 } },
  ],
  totalBox: { x: 0, y: 0, w: 2, h: 2 },
  rollBox: null,
  ...fields,
});

describe('tableProblem', () => {
  it('takes a roll button in the figure beside the locations and Total HP', () => {
    expect(tableProblem(table({ rollBox: { x: 6, y: 0, w: 2, h: 2 } }), true)).toBeNull();
  });

  it('refuses a roll button outside the figure, or on top of a location or Total HP', () => {
    expect(tableProblem(table({ rollBox: { x: 13, y: 0, w: 2, h: 2 } }), true)).toBe(
      'The box of the roll button is outside the figure.',
    );
    expect(tableProblem(table({ rollBox: { x: 4, y: 1, w: 2, h: 2 } }), true)).toBe(
      'The boxes of the roll button and Head overlap.',
    );
    expect(tableProblem(table({ rollBox: { x: 1, y: 1, w: 1, h: 1 } }), true)).toBe(
      'The boxes of Total HP and the roll button overlap.',
    );
    // Without Total HP its box does not count.
    expect(tableProblem(table({ rollBox: { x: 1, y: 1, w: 1, h: 1 } }), false)).toBeNull();
  });
});
