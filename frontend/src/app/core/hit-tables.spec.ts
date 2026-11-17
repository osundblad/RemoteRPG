import { describe, expect, it } from 'vitest';
import { locationsByNumber, locationsOf, rollsOf, tableNamed, tableOf } from './hit-tables';
import { HitLocationTable, HitPoints } from './models';

const humanoid: HitLocationTable = {
  id: 'h',
  name: 'Humanoid',
  die: 20,
  locations: [
    { id: 'h1', number: 1, name: 'Legs', rollFrom: 1, rollTo: 9, box: null },
    { id: 'h2', number: 2, name: 'Chest', rollFrom: 10, rollTo: 18, box: null },
    { id: 'h3', number: 3, name: 'Head', rollFrom: 19, rollTo: 20, box: null },
  ],
  totalBox: null,
};
const beast: HitLocationTable = {
  id: 'b',
  name: 'Beast',
  die: 10,
  locations: [
    { id: 'b2', number: 2, name: 'Forequarters', rollFrom: 1, rollTo: 5, box: null },
    { id: 'b4', number: 4, name: 'Tail', rollFrom: 6, rollTo: 9, box: null },
    { id: 'b3', number: 3, name: 'Head', rollFrom: 10, rollTo: 10, box: null },
    { id: null, number: null, name: 'Not saved', rollFrom: 1, rollTo: 1, box: null },
  ],
  totalBox: null,
};
const hitPoints: HitPoints = {
  enabled: true,
  totalHpUsed: true,
  hitLocationsUsed: true,
  tables: [humanoid, beast],
  locationsReduceTotal: false,
};

describe('hit location tables', () => {
  it('give a sheet the table it names, else the first', () => {
    expect(tableOf(hitPoints, { tableId: 'b' })).toBe(beast);
    expect(tableOf(hitPoints, { tableId: null })).toBe(humanoid);
    expect(tableOf(hitPoints, { tableId: 'gone' })).toBe(humanoid);
    expect(tableOf(hitPoints, null)).toBe(humanoid);
    expect(tableOf({ ...hitPoints, tables: [] }, { tableId: 'b' })).toBeNull();
    expect(locationsOf(hitPoints, { tableId: 'b' })).toBe(beast.locations);
    expect(locationsOf(undefined, null)).toEqual([]);
  });

  it('find a table by name, ignoring case and spaces', () => {
    expect(tableNamed(hitPoints, ' beast ')).toBe(beast);
    expect(tableNamed(hitPoints, 'Bird')).toBeNull();
    expect(tableNamed(hitPoints, '')).toBeNull();
  });

  it('give gear one saved location per number, named after the location of each table', () => {
    expect(locationsByNumber([humanoid, beast]).map((l) => [l.id, l.number, l.name])).toEqual([
      ['h1', 1, 'Legs'],
      ['h2', 2, 'Chest / Forequarters'],
      ['h3', 3, 'Head'],
      ['b4', 4, 'Tail'],
    ]);
  });
});

describe('rollsOf', () => {
  it('gives a range of rolls, or the one roll', () => {
    expect(rollsOf({ rollFrom: 1, rollTo: 3 })).toBe('1-3');
    expect(rollsOf({ rollFrom: 20, rollTo: 20 })).toBe('20');
  });
});
