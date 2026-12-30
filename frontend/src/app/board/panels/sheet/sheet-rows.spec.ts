import { describe, expect, it } from 'vitest';
import { CampaignStat, CharacterSheet, Gear, HitPoints } from '../../../core/models';
import {
  changeTitle,
  hpRowsOf,
  skillRowsOf,
  statRowsOf,
  TOTAL_HP_KEY,
  weaponRowsOf,
} from './sheet-rows';

const stats: CampaignStat[] = [
  { id: 's1', name: 'Strength', abbreviation: 'STR' },
  { id: 's2', name: 'Power', abbreviation: 'POW' },
  { id: 's3', name: 'Luck', abbreviation: 'LUCK' },
];

const hitPoints: HitPoints = {
  enabled: true,
  totalHpUsed: true,
  hitLocationsUsed: true,
  tables: [
    {
      id: 'humanoid',
      name: 'Humanoid',
      rolls: [{ name: 'Melee', die: 20 }],
      locations: [
        { id: 'l1', number: 1, name: 'Head', rolls: [{ from: 20, to: 20 }], box: null },
        { id: 'l2', number: 2, name: 'Chest', rolls: [{ from: 10, to: 12 }], box: null },
      ],
      totalBox: null,
    },
  ],
  locationsReduceTotal: false,
};

const dragonskin: Gear = {
  id: 'g1',
  name: 'Dragonskin',
  active: true,
  armor: [{ location: null, ap: 6 }],
  stats: [{ statId: 's1', change: -4 }],
  skills: [{ name: 'broadsword', change: 5 }],
};

function sheet(extra: Partial<CharacterSheet> = {}): CharacterSheet {
  return {
    characterId: 'c1',
    tokenIds: ['t1'],
    stats: [
      { statId: 's2', value: 9, modifier: 2 },
      { statId: 's1', value: 14 },
    ],
    skills: [{ name: 'Broadsword', value: 55 }],
    total: { max: 12, current: 12 },
    locations: [
      { locationId: 'l2', max: 5, current: 0 },
      { locationId: 'l1', max: 4, current: 3, ap: 1 },
    ],
    ...extra,
  };
}

describe('changeTitle', () => {
  it('says what lowers or raises a value, and is just the name when nothing does', () => {
    expect(changeTitle('Charisma', 16, 16, 0, [])).toBe('Charisma');
    expect(changeTitle('Charisma', 16, 12, 0, ['Dragonskin -4'])).toBe(
      'Charisma: 16 lowered to 12 (Dragonskin -4)',
    );
    expect(changeTitle('Charisma', 16, 18, 2, [])).toBe('Charisma: 16 raised to 18');
    expect(changeTitle('Charisma', 16, 16, 4, ['Dragonskin -4'])).toBe(
      'Charisma: 16 kept to 16 (temporary +4, Dragonskin -4)',
    );
  });
});

describe('statRowsOf', () => {
  it('gives the stats the sheet has in campaign order, with the temporary modifiers and the gear on', () => {
    const rows = statRowsOf(sheet({ gear: [dragonskin] }), stats, new Map([['s1', -12]]));
    expect(rows).toEqual([
      {
        statId: 's1',
        name: 'Strength',
        abbreviation: 'STR',
        base: 14,
        modifier: -12,
        temporary: 2,
        value: 0,
        change: -14,
        title: 'Strength: 14 lowered to 0 (temporary -12, Dragonskin -4)',
      },
      {
        statId: 's2',
        name: 'Power',
        abbreviation: 'POW',
        base: 9,
        modifier: 2,
        temporary: 11,
        value: 11,
        change: 2,
        title: 'Power: 9 raised to 11',
      },
    ]);
  });
});

describe('skillRowsOf', () => {
  it('gives the skills with the gear on, and their names with derived values filled in', () => {
    const rows = skillRowsOf(
      sheet({
        skills: [
          { name: 'Broadsword', value: 55, experience: 2 },
          { name: 'Dodge {bonus}', value: 3 },
        ],
        gear: [dragonskin, { ...dragonskin, id: 'g2', name: 'Cursed', active: false }],
        values: [{ name: 'bonus', section: 'skills', value: '+1' }],
      }),
    );
    expect(rows).toEqual([
      {
        name: 'Broadsword',
        value: 60,
        experience: 2,
        shown: 'Broadsword',
        base: 55,
        change: 5,
        title: 'Broadsword: 55 raised to 60 (Dragonskin +5)',
      },
      { name: 'Dodge {bonus}', value: 3, shown: 'Dodge +1', base: 3, change: 0, title: '' },
    ]);
    expect(skillRowsOf(null)).toEqual([]);
  });

  it('leaves a long derived value out of a name, as a sheet may have hundreds of skills', () => {
    const [row] = skillRowsOf(
      sheet({
        skills: [{ name: 'Dodge {long}', value: 3 }],
        values: [{ name: 'long', section: 'none', value: 'x'.repeat(201) }],
      }),
    );
    expect(row.shown).toBe('Dodge {long}');
  });
});

describe('weaponRowsOf', () => {
  it("finds a weapon's skill by its name or else the weapon's, ignoring case", () => {
    const skills = skillRowsOf(sheet({ skills: [{ name: 'Broadsword', value: 55 }] }));
    const weapon = (name: string, skill: string | null): Gear => ({
      id: name,
      name,
      active: true,
      armor: [],
      stats: [],
      skills: [],
      weapon: true,
      skill,
    });
    const rows = weaponRowsOf(
      [weapon('Sword', ' broadsword '), weapon('BROADSWORD', null), weapon('Bow', 'Bows')],
      skills,
    );
    expect(rows.map((r) => [r.gear.name, r.skill?.name ?? null])).toEqual([
      ['Sword', 'Broadsword'],
      ['BROADSWORD', 'Broadsword'],
      ['Bow', null],
    ]);
  });
});

describe('hpRowsOf', () => {
  it('gives Total HP and then the locations in table order, marking HP not saved yet', () => {
    const rows = hpRowsOf(sheet(), hitPoints, new Map([['l1', { value: 1 }]]));
    expect(rows).toEqual([
      {
        key: TOTAL_HP_KEY,
        name: 'Total HP',
        locationId: null,
        current: 12,
        max: 12,
        rolls: [],
        rollsTitle: '',
        ap: null,
        apTitle: '',
        unsaved: false,
      },
      {
        key: 'l1',
        name: 'Head',
        locationId: 'l1',
        current: 1,
        max: 4,
        rolls: ['20'],
        rollsTitle: '',
        ap: null,
        apTitle: '',
        unsaved: true,
      },
      {
        key: 'l2',
        name: 'Chest',
        locationId: 'l2',
        current: 0,
        max: 5,
        rolls: ['10-12'],
        rollsTitle: '',
        ap: null,
        apTitle: '',
        unsaved: false,
      },
    ]);
  });

  it('gives the armor points at the locations, or of Total HP without them', () => {
    const armored = { ...hitPoints, armorEnabled: true };
    const armoredSheet = sheet({ gear: [dragonskin], totalAp: 2 });
    expect(hpRowsOf(armoredSheet, armored, new Map()).map((r) => [r.name, r.ap])).toEqual([
      ['Total HP', null],
      ['Head', 7],
      ['Chest', 6],
    ]);
    const noLocations = { ...armored, hitLocationsUsed: false };
    expect(hpRowsOf(armoredSheet, noLocations, new Map())).toEqual([
      expect.objectContaining({
        name: 'Total HP',
        ap: 8,
        apTitle: 'Armor points: 2 base, Dragonskin +6',
      }),
    ]);
  });

  it("gives each location's rolls of each hit roll, and all of them by name for its title", () => {
    const table = hitPoints.tables[0];
    const twoRolls: HitPoints = {
      ...hitPoints,
      tables: [
        {
          ...table,
          rolls: [...table.rolls, { name: 'Ranged', die: 6 }],
          locations: [
            {
              ...table.locations[0],
              rolls: [
                { from: 20, to: 20 },
                { from: 5, to: 6 },
              ],
            },
            { ...table.locations[1], rolls: [{ from: 10, to: 12 }, null] },
          ],
        },
      ],
    };
    expect(
      hpRowsOf(sheet(), twoRolls, new Map()).map((r) => [r.name, r.rolls, r.rollsTitle]),
    ).toEqual([
      ['Total HP', [], ''],
      ['Head', ['20', '5-6'], 'Melee 20, Ranged 5-6'],
      ['Chest', ['10-12', ''], 'Melee 10-12, Ranged –'],
    ]);
  });

  it('gives nothing without a sheet or with hit points off', () => {
    expect(hpRowsOf(null, hitPoints, new Map())).toEqual([]);
    expect(hpRowsOf(sheet(), { ...hitPoints, enabled: false }, new Map())).toEqual([]);
  });
});
