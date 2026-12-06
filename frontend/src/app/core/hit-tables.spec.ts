import { describe, expect, it } from 'vitest';
import {
  everyRoll,
  locationHit,
  locationsByNumber,
  locationsOf,
  onlyRoll,
  rollsOf,
  tableNamed,
  tableOf,
} from './hit-tables';
import { HitLocationTable, HitPoints } from './models';

const humanoid: HitLocationTable = {
  id: 'h',
  name: 'Humanoid',
  rolls: [{ name: 'Melee', die: 20 }],
  locations: [
    { id: 'h1', number: 1, name: 'Legs', rolls: [{ from: 1, to: 9 }], box: null },
    { id: 'h2', number: 2, name: 'Chest', rolls: [{ from: 10, to: 18 }], box: null },
    { id: 'h3', number: 3, name: 'Head', rolls: [{ from: 19, to: 20 }], box: null },
  ],
  totalBox: null,
};
const beast: HitLocationTable = {
  id: 'b',
  name: 'Beast',
  rolls: [{ name: 'Melee', die: 10 }],
  locations: [
    { id: 'b2', number: 2, name: 'Forequarters', rolls: [{ from: 1, to: 5 }], box: null },
    { id: 'b4', number: 4, name: 'Tail', rolls: [{ from: 6, to: 9 }], box: null },
    { id: 'b3', number: 3, name: 'Head', rolls: [{ from: 10, to: 10 }], box: null },
    { id: null, number: null, name: 'Not saved', rolls: [{ from: 1, to: 1 }], box: null },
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

describe('hit rolls', () => {
  const meleeAndRanged = {
    rolls: [
      { name: 'Melee', die: 20 },
      { name: 'Ranged', die: 6 },
    ],
    locations: [
      {
        ...humanoid.locations[0],
        rolls: [
          { from: 1, to: 9 },
          { from: 1, to: 2 },
        ],
      },
      {
        ...humanoid.locations[1],
        rolls: [
          { from: 10, to: 18 },
          { from: 3, to: 6 },
        ],
      },
      { ...humanoid.locations[2], rolls: [{ from: 19, to: 20 }, null] },
    ],
  };

  it('give a range of rolls, or the one roll, of the first or another hit roll; none where it never hits', () => {
    expect(rollsOf({ rolls: [{ from: 1, to: 3 }] })).toBe('1-3');
    expect(rollsOf({ rolls: [{ from: 20, to: 20 }] })).toBe('20');
    expect(rollsOf(meleeAndRanged.locations[0], 1)).toBe('1-2');
    expect(rollsOf(meleeAndRanged.locations[2], 1)).toBe('');
  });

  it('give the rolls of every hit roll by name', () => {
    expect(everyRoll(meleeAndRanged, meleeAndRanged.locations[0])).toBe('Melee 1-9, Ranged 1-2');
    expect(everyRoll(meleeAndRanged, meleeAndRanged.locations[2])).toBe('Melee 19-20, Ranged –');
  });

  it('find the location a roll of a hit roll hits', () => {
    expect(locationHit(meleeAndRanged, 0, 19)?.name).toBe('Head');
    expect(locationHit(meleeAndRanged, 1, 2)?.name).toBe('Legs');
    expect(locationHit(meleeAndRanged, 1, 6)?.name).toBe('Chest');
    expect(locationHit(meleeAndRanged, 1, 7)).toBeNull();
  });

  it('make one roll of a table rolled for in one way, called Melee', () => {
    expect(onlyRoll(12)).toEqual([{ name: 'Melee', die: 12 }]);
  });
});
