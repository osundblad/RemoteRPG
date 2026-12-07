import { describe, expect, it } from 'vitest';
import {
  armorPoints,
  describeGear,
  effectiveSkill,
  effectiveStat,
  gearFromInput,
  gearToInput,
  statGear,
  weaponTypeOf,
} from './gear';
import { CampaignStat, CharacterSheet, Gear, HitLocation } from './models';

const stats: CampaignStat[] = [
  { id: 's1', name: 'Strength', abbreviation: 'STR' },
  { id: 's2', name: 'Charisma', abbreviation: 'CHA' },
];
const locations: HitLocation[] = [
  { id: 'l1', number: 3, name: 'Left arm', rolls: [{ from: 1, to: 2 }], box: null },
  { id: 'l2', number: 5, name: 'Chest', rolls: [{ from: 3, to: 4 }], box: null },
  { id: 'l3', number: 7, name: 'Head', rolls: [{ from: 5, to: 6 }], box: null },
];

const piece = (extra: Partial<Gear>): Gear => ({
  id: 'g',
  name: 'Gear',
  active: true,
  armor: [],
  stats: [],
  skills: [],
  ...extra,
});

function sheet(gear: Gear[]): CharacterSheet {
  return {
    characterId: 'c',
    tokenIds: [],
    stats: [{ statId: 's2', value: 16, modifier: -1 }],
    skills: [{ name: 'Dodge', value: 3 }],
    total: null,
    locations: [],
    gear,
  };
}

describe('gear', () => {
  const dragonskin = piece({
    name: 'Dragonskin',
    armor: [{ location: null, ap: 6 }],
    stats: [{ statId: 's2', change: -4 }],
  });
  const byrnie = piece({
    name: 'Chain byrnie',
    armor: [
      { location: 3, ap: 5 },
      { location: 5, ap: 4 },
    ],
  });
  const off = piece({
    name: 'Cloak',
    active: false,
    armor: [{ location: null, ap: 1 }],
    skills: [{ name: 'dodge', change: 9 }],
  });

  it('adds up the armor points of the gear that is on where it has them, never below 0', () => {
    const s = sheet([dragonskin, byrnie, off]);
    expect(armorPoints(s, 1, 3)).toEqual({
      change: 12,
      sources: ['Dragonskin +6', 'Chain byrnie +5'],
    });
    expect(armorPoints(s, 0, 5).change).toBe(10);
    expect(armorPoints(s, 0, 7).change).toBe(6);
    expect(armorPoints(s, 0, null).change).toBe(6);
    const cursed = piece({
      armor: [
        { location: null, ap: 2 },
        { location: 3, ap: -5 },
      ],
    });
    expect(armorPoints(sheet([cursed]), 2, 3).change).toBe(0);
  });

  it('changes stats and skills only while the gear is on, never below 0', () => {
    const s = sheet([
      dragonskin,
      off,
      piece({ name: 'Curse', skills: [{ name: 'DODGE', change: -5 }] }),
    ]);
    expect(statGear(s, 's2')).toEqual({ change: -4, sources: ['Dragonskin -4'] });
    expect(effectiveStat(s, s.stats[0])).toBe(11);
    expect(effectiveSkill(s, s.skills[0])).toBe(0);
  });

  it('describes what a piece does, with locations of the same armor together', () => {
    const g = piece({
      armor: [
        { location: null, ap: 1 },
        { location: 3, ap: 5 },
        { location: 7, ap: 3 },
        { location: 5, ap: 5 },
        { location: 9, ap: 2 },
      ],
      stats: [
        { statId: 's2', change: -4 },
        { statId: 'gone', change: 1 },
      ],
      skills: [{ name: 'Dodge', change: 2 }],
    });
    expect(describeGear(g, stats, locations, true)).toBe(
      '1 AP · 5 AP Left arm, Chest · 3 AP Head · CHA -4 · Dodge +2',
    );
    expect(describeGear(g, stats, locations, false)).toBe('CHA -4 · Dodge +2');
    expect(describeGear(dragonskin, stats, [], true)).toBe('6 AP · CHA -4');
  });

  it("reads a weapon's type ignoring case and spaces, and nothing else as one", () => {
    expect(['melee', ' Thrown ', 'RANGED'].map(weaponTypeOf)).toEqual([
      'melee',
      'thrown',
      'ranged',
    ]);
    expect(['missile', '', null, 3].map(weaponTypeOf)).toEqual([null, null, null, null]);
  });

  it("takes a weapon's type to and from the file form, and none for gear", () => {
    const bow: Gear = {
      id: 'b',
      name: 'Bow',
      active: true,
      armor: [],
      stats: [],
      skills: [],
      weapon: true,
      damage: '1D6',
      weaponType: 'ranged',
    };
    expect(gearToInput(bow, stats, false)).toEqual({ name: 'Bow', damage: '1D6', type: 'ranged' });
    expect(gearToInput({ ...bow, weapon: false }, stats, false)).toEqual({ name: 'Bow' });
    expect(gearFromInput({ name: 'Bow', type: 'ranged' }, stats, false, true).weaponType).toBe(
      'ranged',
    );
    expect(gearFromInput({ name: 'Club' }, stats, false, true).weaponType).toBeNull();
    expect(gearFromInput({ name: 'Ring', type: 'melee' }, stats, false)).not.toHaveProperty(
      'weaponType',
    );
  });

  it('goes to and from the file form with stats by abbreviation', () => {
    const input = gearToInput({ ...dragonskin, active: false, armor: byrnie.armor }, stats, true);
    expect(input).toEqual({
      name: 'Dragonskin',
      on: false,
      locationAp: { 3: 5, 5: 4 },
      stats: { CHA: -4 },
    });
    expect(gearToInput(dragonskin, stats, false)).toEqual({
      name: 'Dragonskin',
      ap: 6,
      stats: { CHA: -4 },
    });
    expect(
      gearFromInput(
        { name: 'Dragonskin', on: false, ap: 6, locationAp: { 7: 2 }, stats: { cha: -4, LUCK: 1 } },
        stats,
        true,
      ),
    ).toEqual({
      ...dragonskin,
      id: null,
      active: false,
      armor: [
        { location: null, ap: 6 },
        { location: 7, ap: 2 },
      ],
    });
    expect(gearFromInput({ name: 'Stone' }, stats, false)).toEqual(
      piece({ id: null, name: 'Stone', active: null }),
    );
  });
});
