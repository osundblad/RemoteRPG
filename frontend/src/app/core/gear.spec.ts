import { describe, expect, it } from 'vitest';
import {
  armorPoints,
  cleanGear,
  copyGear,
  describeGear,
  effectiveSkill,
  effectiveStat,
  gearFromInput,
  gearProblem,
  gearToInput,
  signed,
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

  it('writes a change with its sign, 0 without one', () => {
    expect(signed(2)).toBe('+2');
    expect(signed(-3)).toBe('-3');
    expect(signed(0)).toBe('0');
  });

  it('copies a piece so that changing the copy leaves the original as it was', () => {
    const original = piece({
      armor: [{ location: null, ap: 2 }],
      stats: [{ statId: 's1', change: 1 }],
      skills: [{ name: 'Dodge', change: -5 }],
    });
    const copy = copyGear(original);

    expect(copy).toEqual(original);
    copy.armor[0].ap = 9;
    copy.stats[0].change = 9;
    copy.skills[0].change = 9;
    expect(original.armor[0].ap).toBe(2);
    expect(original.stats[0].change).toBe(1);
    expect(original.skills[0].change).toBe(-5);
  });

  describe('a list that cannot be saved', () => {
    it('has no problem when every piece is named once and fine', () => {
      expect(gearProblem([piece({ name: 'Rope' }), piece({ name: 'Sword' })])).toBeNull();
      expect(gearProblem([])).toBeNull();
    });

    it('needs a name on every piece', () => {
      expect(gearProblem([piece({ name: '  ' })])).toBe('Every piece of gear needs a name.');
    });

    it('has no name twice, ignoring case and spaces', () => {
      expect(gearProblem([piece({ name: 'Rope' }), piece({ name: ' rope ' })])).toBe(
        'There are two pieces of gear called rope.',
      );
    });

    it("needs the skill's name of every skill modifier", () => {
      expect(gearProblem([piece({ name: 'Boots ', skills: [{ name: ' ', change: 2 }] })])).toBe(
        "A skill modifier of Boots needs the skill's name.",
      );
    });

    it('has no armor points at the same place twice', () => {
      expect(
        gearProblem([
          piece({
            name: 'Mail',
            armor: [
              { location: 3, ap: 1 },
              { location: 3, ap: 2 },
            ],
          }),
        ]),
      ).toBe('Mail has armor points at the same place twice.');
    });
  });

  describe('cleaned for saving', () => {
    it('leaves out modifiers of 0 from before', () => {
      const [cleaned] = cleanGear(
        [
          piece({
            stats: [
              { statId: 's1', change: 0 },
              { statId: 's1', change: 2 },
            ],
            skills: [
              { name: 'Dodge', change: 0 },
              { name: 'Sneak', change: -3 },
            ],
          }),
        ],
        stats,
      );

      expect(cleaned.stats).toEqual([{ statId: 's1', change: 2 }]);
      expect(cleaned.skills).toEqual([{ name: 'Sneak', change: -3 }]);
    });

    it('trims names, keeps the first change of a stat or skill and drops stats the campaign lost', () => {
      const [cleaned] = cleanGear(
        [
          piece({
            name: ' Ring ',
            armor: [
              { location: null, ap: 0 },
              { location: 3, ap: 1 },
            ],
            stats: [
              { statId: 's1', change: 1 },
              { statId: 's1', change: 4 },
              { statId: 'gone', change: 2 },
            ],
            skills: [
              { name: ' Dodge ', change: 1 },
              { name: 'dodge', change: 7 },
            ],
          }),
        ],
        stats,
      );

      expect(cleaned.name).toBe('Ring');
      expect(cleaned.armor).toEqual([{ location: 3, ap: 1 }]);
      expect(cleaned.stats).toEqual([{ statId: 's1', change: 1 }]);
      expect(cleaned.skills).toEqual([{ name: 'Dodge', change: 1 }]);
    });

    it("trims a weapon's damage and skill, empty ones becoming none", () => {
      const [cleaned] = cleanGear([piece({ weapon: true, damage: ' 1D8 ', skill: '  ' })], stats);

      expect(cleaned.damage).toBe('1D8');
      expect(cleaned.skill).toBeNull();
    });
  });
});
