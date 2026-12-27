import { DEFAULT_TIME_LENGTHS } from './time-file';
import { describe, expect, it } from 'vitest';
import {
  campaignSettingsFromYaml,
  campaignSettingsToYaml,
  matchedToCampaign,
} from './campaign-settings-yaml';
import { hitLocationTableFromYaml, hitLocationTableToYaml } from './hit-location-yaml';
import { gearLibraryToYaml } from './gear-yaml';
import { readGearFiles } from './gear-files';
import {
  CampaignSkill,
  CampaignStat,
  CampaignState,
  DerivedValue,
  Gear,
  HitLocationTable,
  HitPoints,
  InitiativeRules,
  DEFAULT_DISTANCES,
  DEFAULT_TESTS,
  Distances,
  TestRules,
} from './models';
import { DEFAULT_INITIATIVE } from './initiative-presets';
import { TEST_PRESETS } from './test-presets';

const ICONS = ['stunned', 'prone', 'dead'];
const stats: CampaignStat[] = [
  { id: 't1', name: 'Strength', abbreviation: 'STR' },
  { id: 't2', name: 'Agility', abbreviation: 'AGI' },
];
const skills: CampaignSkill[] = [
  { id: 'k1', name: 'Uppfattning', group: true },
  { id: 'k2', name: 'Finna Ting', group: false },
  { id: 'k3', name: 'Lyssna', group: false },
  { id: 'k4', name: 'Tjuvfärdigheter', group: true },
  { id: 'k5', name: 'Smyga', group: false },
  { id: 'k6', name: 'Övrigt', group: true },
];
const states: CampaignState[] = [
  { id: 's1', name: 'Stunned', icon: 'stunned', hasDuration: true, mayAct: false },
  { id: 's2', name: 'Dead', icon: 'dead', hasDuration: false, mayAct: false },
];
const hitPoints: HitPoints = {
  enabled: true,
  totalHpUsed: true,
  hitLocationsUsed: true,
  tables: [
    {
      id: 'h',
      name: 'Humanoid',
      rolls: [{ name: 'Melee', die: 20 }],
      // Moved since they were numbered: the file keeps the campaign's order.
      locations: [
        { id: 'l1', number: 2, name: 'Legs', rolls: [{ from: 1, to: 9 }], box: null },
        { id: 'l2', number: 1, name: 'Head', rolls: [{ from: 20, to: 20 }], box: null },
      ],
      totalBox: null,
      rollBox: null,
    },
  ],
  locationsReduceTotal: false,
  armorEnabled: false,
  hitRollsInLog: true,
};
const beast: HitLocationTable = {
  id: 'b',
  name: 'Four-legged animal',
  rolls: [{ name: 'Melee', die: 10 }],
  locations: [
    { id: 'b1', number: 1, name: 'Hind legs', rolls: [{ from: 1, to: 4 }], box: null },
    {
      id: 'b2',
      number: 2,
      name: 'Head',
      rolls: [{ from: 5, to: 10 }],
      box: { x: 0, y: 0, w: 2, h: 2 },
    },
  ],
  totalBox: { x: 6, y: 0, w: 2, h: 2 },
  rollBox: null,
};

/** The hit points without ids, as read from a file. */
function withoutIds(hp: HitPoints): HitPoints {
  return {
    ...hp,
    tables: hp.tables.map((t) => ({
      ...t,
      id: null,
      locations: t.locations.map((l) => ({ ...l, id: null })),
    })),
  };
}

describe('the roll button and where hit locations are rolled', () => {
  const table: HitLocationTable = {
    id: null,
    name: 'Humanoid',
    rolls: [{ name: 'Melee', die: 20 }],
    locations: [
      {
        id: null,
        number: 1,
        name: 'Head',
        rolls: [{ from: 1, to: 20 }],
        box: { x: 3, y: 0, w: 2, h: 2 },
      },
    ],
    totalBox: { x: 0, y: 0, w: 2, h: 2 },
    rollBox: { x: 6, y: 0, w: 2, h: 2 },
  };

  it('keep the roll button of a table file, and leave out one on top of another box', () => {
    const text = hitLocationTableToYaml(table);
    expect(text).toContain('  roll box: 6,0,2,2\n');
    const read = hitLocationTableFromYaml(text);
    expect(read.ok && read.table.rollBox).toEqual({ x: 6, y: 0, w: 2, h: 2 });

    const onTotal = hitLocationTableFromYaml(
      text.replace('roll box: 6,0,2,2', 'roll box: 1,1,1,1'),
    );
    expect(onTotal.ok && onTotal.table.rollBox).toBeNull();
    expect(onTotal.ok && onTotal.ignored).toEqual(['Humanoid roll box 1,1,1,1']);
  });

  it('write rolling only in the figure into a settings file, and read rolling in the Dice log as the default', () => {
    const hitPoints = {
      enabled: true,
      totalHpUsed: true,
      hitLocationsUsed: true,
      tables: [table],
      locationsReduceTotal: false,
      armorEnabled: false,
    };
    const inLog = campaignSettingsToYaml([], [], [], { ...hitPoints, hitRollsInLog: true });
    expect(inLog).not.toContain('rolls in dice log');
    const read = campaignSettingsFromYaml(inLog, []);
    expect(read.ok && read.hitPoints.hitRollsInLog).toBe(true);

    const here = campaignSettingsToYaml([], [], [], { ...hitPoints, hitRollsInLog: false });
    expect(here).toContain('  rolls in dice log: false\n');
    const readHere = campaignSettingsFromYaml(here, []);
    expect(readHere.ok && readHere.hitPoints.hitRollsInLog).toBe(false);
  });
});

describe('hit location table files', () => {
  const withoutTableIds = (t: HitLocationTable): HitLocationTable => ({
    ...t,
    id: null,
    locations: t.locations.map((l) => ({ ...l, id: null })),
  });

  it('are the type, then the table keyed by its name, as among the tables of a settings file, and read back without the ids', () => {
    const text = hitLocationTableToYaml(beast);
    expect(text).toBe(
      [
        'type: Hit locations',
        'Four-legged animal:',
        '  die: 10',
        '  total hp box: 6,0,2,2',
        '  locations:',
        '    1:',
        '      name: Hind legs',
        '      rolls: 1-4',
        '    2:',
        '      name: Head',
        '      rolls: 5-10',
        '      box: 0,0,2,2',
        '',
      ].join('\n'),
    );
    expect(campaignSettingsToYaml([], [], [], { ...hitPoints, tables: [beast] })).toContain(
      text.replace('type: Hit locations\n', '').replace(/^/gm, '    ').replace(/ +$/, ''),
    );
    expect(hitLocationTableFromYaml(text)).toEqual({
      ok: true,
      table: withoutTableIds(beast),
      ignored: [],
    });
  });

  it('read the table of the given name from a file of several, or a settings file, else the first', () => {
    const settings = campaignSettingsToYaml([], [], [], {
      ...hitPoints,
      tables: [hitPoints.tables[0], beast],
    });
    const read = hitLocationTableFromYaml(settings, ' four-legged ANIMAL ');
    expect(read.ok && read.table).toEqual(withoutTableIds(beast));
    expect(read.ok && read.ignored).toEqual(['table Humanoid']);

    const both =
      hitLocationTableToYaml(beast) +
      hitLocationTableToYaml(hitPoints.tables[0]).replace('type: Hit locations\n', '');
    const first = hitLocationTableFromYaml(both, 'Bird');
    expect(first.ok && first.table.name).toBe('Four-legged animal');
    expect(first.ok && first.ignored).toEqual(['table Humanoid']);
  });

  it('leave out what a table cannot use, and refuse a file without a table', () => {
    const read = hitLocationTableFromYaml(
      'Bird:\n  die: 6\n  wings: 2\n  locations:\n    1: { name: Wing, rolls: 1-3 }\n    2: { name: Tail, rolls: 9 }\n',
    );
    expect(read.ok && read.table.locations.map((l) => l.name)).toEqual(['Wing']);
    expect(read.ok && read.ignored).toEqual(['Bird wings', 'location 2 Tail 9']);
    expect(hitLocationTableFromYaml('- a list')).toEqual({
      ok: false,
      problems: ['The file must give a hit location table.'],
    });
    expect(hitLocationTableFromYaml('hit points:\n  track: true\n').ok).toBe(false);
    expect(hitLocationTableFromYaml('a: [').ok).toBe(false);
  });

  describe('of a table rolled for in several ways', () => {
    const rolled: HitLocationTable = {
      ...beast,
      rolls: [
        { name: 'Melee', die: 10 },
        { name: 'Ranged', die: 6 },
      ],
      locations: [
        {
          ...beast.locations[0],
          rolls: [
            { from: 1, to: 4 },
            { from: 1, to: 1 },
          ],
        },
        { ...beast.locations[1], rolls: [{ from: 5, to: 10 }, null] },
      ],
    };

    it('give the die of each roll and the rolls of each location by name, leaving out a roll that never hits it', () => {
      const text = hitLocationTableToYaml(rolled);
      expect(text).toBe(
        [
          'type: Hit locations',
          'Four-legged animal:',
          '  die:',
          '    Melee: 10',
          '    Ranged: 6',
          '  total hp box: 6,0,2,2',
          '  locations:',
          '    1:',
          '      name: Hind legs',
          '      rolls:',
          '        Melee: 1-4',
          '        Ranged: 1',
          '    2:',
          '      name: Head',
          '      rolls:',
          '        Melee: 5-10',
          '      box: 0,0,2,2',
          '',
        ].join('\n'),
      );
      expect(hitLocationTableFromYaml(text)).toEqual({
        ok: true,
        table: withoutTableIds(rolled),
        ignored: [],
      });
    });

    it('give the die by name when the one roll is not called Melee, and a location no roll hits without rolls', () => {
      const ranged: HitLocationTable = {
        ...beast,
        rolls: [{ name: 'Ranged', die: 10 }],
        locations: [beast.locations[0], { ...beast.locations[1], rolls: [null] }],
      };
      const text = hitLocationTableToYaml(ranged);
      expect(text).toContain('  die:\n    Ranged: 10\n');
      expect(text).toContain('    2:\n      name: Head\n      box: 0,0,2,2\n');
      expect(hitLocationTableFromYaml(text)).toEqual({
        ok: true,
        table: withoutTableIds(ranged),
        ignored: [],
      });
    });

    it('leave out rolls without a die or past six, unknown rolls of a location, and locations off a die', () => {
      const read = hitLocationTableFromYaml(
        [
          'Bird:',
          '  die: { Melee: 8, Ranged: 101, melee: 6, A: 2, B: 2, C: 2, D: 2, E: 2, F: 2 }',
          '  locations:',
          '    1: { name: Wing, rolls: { Melee: 1-4, Thrown: 2, b: 1 } }',
          '    2: { name: Tail, rolls: { A: 2, Melee: 9 } }',
          '    3: { name: Beak, rolls: 5-8 }',
          '    4: { name: Claw, rolls: { Melee: up } }',
        ].join('\n'),
      );
      if (!read.ok) {
        throw new Error('not read');
      }
      expect(read.table.rolls.map((r) => `${r.name} ${r.die}`)).toEqual([
        'Melee 8',
        'A 2',
        'B 2',
        'C 2',
        'D 2',
        'E 2',
      ]);
      expect(read.table.locations.map((l) => [l.name, l.rolls])).toEqual([
        ['Wing', [{ from: 1, to: 4 }, null, { from: 1, to: 1 }, null, null, null]],
        // A range without a name is of the first roll.
        ['Beak', [{ from: 5, to: 8 }, null, null, null, null, null]],
      ]);
      expect(read.ignored).toEqual([
        'Bird die Ranged 101',
        'Bird die melee 6',
        'Bird die F 2',
        'location 1 Wing rolls Thrown',
        'location 2 Tail {"A":2,"Melee":9}',
        'location 4 Claw {"Melee":"up"}',
      ]);
    });

    it('read a die that is not one as a D20 with one roll', () => {
      const read = hitLocationTableFromYaml('Bird:\n  die: { Melee: 1 }\n');
      expect(read.ok && read.table.rolls).toEqual([{ name: 'Melee', die: 20 }]);
      expect(read.ok && read.ignored).toEqual(['Bird die Melee 1']);
    });
  });
});

describe('campaign settings files', () => {
  it('are written as YAML and read back without the ids', () => {
    const text = campaignSettingsToYaml(stats, skills, states, hitPoints);
    expect(text).toBe(
      [
        'version: 1',
        'stats:',
        '  STR: Strength',
        '  AGI: Agility',
        'skills:',
        '  # Uppfattning',
        '  - Finna Ting',
        '  - Lyssna',
        '  # Tjuvfärdigheter',
        '  - Smyga',
        '  # Övrigt',
        'states:',
        '  Stunned:',
        '    icon: stunned',
        '    turns: true',
        '    may act: false',
        '  Dead:',
        '    icon: dead',
        '    turns: false',
        '    may act: false',
        'hit points:',
        '  track: true',
        '  total hp: true',
        '  hit locations: true',
        '  locations reduce total: false',
        '  tables:',
        '    Humanoid:',
        '      die: 20',
        '      locations:',
        '        2:',
        '          name: Legs',
        '          rolls: 1-9',
        '        1:',
        '          name: Head',
        '          rolls: 20',
        '',
      ].join('\n'),
    );
    expect(campaignSettingsFromYaml(text, ICONS)).toEqual({
      ok: true,
      trackExperience: false,
      statModifierStyle: 'CHEVRON',
      stats: stats.map((s) => ({ ...s, id: null })),
      skills: skills.map((s) => ({ ...s, id: null })),
      states: states.map((s) => ({ ...s, id: null })),
      hitPoints: withoutIds(hitPoints),
      gear: [],
      weapons: [],
      derivedValues: [],
      fields: [],
      resources: [],
      rests: [{ name: 'Rest', heals: false }],
      initiative: null,
      tests: DEFAULT_TESTS,
      distances: DEFAULT_DISTANCES,
      time: DEFAULT_TIME_LENGTHS,
      sheetLayout: null,
      sheetPanelLayout: null,
      ignored: [],
    });
  });

  it('write empty lists as nothing, not {}', () => {
    const text = campaignSettingsToYaml([], [], [], {
      ...hitPoints,
      tables: [{ ...hitPoints.tables[0], locations: [] }],
    });
    expect(text).not.toContain('{}');
    expect(text).toContain('stats:\n');
    expect(text).toContain('skills:\n');
    expect(text).toContain('states:\n');
    expect(text).toContain('      locations:\n');
    expect(campaignSettingsToYaml([], [], [], { ...hitPoints, tables: [] })).toContain(
      '  tables:\n',
    );
  });

  it('write and read back several tables in their order, each with its die, locations and Total HP box', () => {
    const both: HitPoints = { ...hitPoints, tables: [beast, hitPoints.tables[0]] };
    const text = campaignSettingsToYaml([], [], [], both);
    expect(text).toContain(
      '  tables:\n    Four-legged animal:\n      die: 10\n      total hp box: 6,0,2,2\n      locations:\n' +
        '        1:\n          name: Hind legs\n          rolls: 1-4\n        2:\n          name: Head\n' +
        '          rolls: 5-10\n          box: 0,0,2,2\n    Humanoid:\n      die: 20\n',
    );
    const read = campaignSettingsFromYaml(text, ICONS);
    expect(read.ok && read.hitPoints).toEqual(withoutIds(both));
    expect(read.ok && read.ignored).toEqual([]);
  });

  it('leave out tables named twice or without a name, and what a table cannot use', () => {
    const read = campaignSettingsFromYaml(
      [
        'hit points:',
        '  total hp: true',
        '  die: 12',
        '  tables:',
        '    Beast:',
        '      die: 6',
        '      color: red',
        '      locations:',
        '        1: { name: Legs, rolls: 1-3 }',
        '        2: { name: Head, rolls: 5-9 }',
        '    beast:',
        '      die: 8',
        '    Bird: wings',
        '    Fish:',
      ].join('\n'),
      ICONS,
    );
    if (!read.ok) {
      throw new Error('not read');
    }
    expect(read.hitPoints.tables).toEqual([
      {
        id: null,
        name: 'Beast',
        rolls: [{ name: 'Melee', die: 6 }],
        locations: [{ id: null, number: 1, name: 'Legs', rolls: [{ from: 1, to: 3 }], box: null }],
        totalBox: null,
        rollBox: null,
      },
      {
        id: null,
        name: 'Fish',
        rolls: [{ name: 'Melee', die: 20 }],
        locations: [],
        totalBox: null,
        rollBox: null,
      },
    ]);
    expect(read.ignored).toEqual([
      'hit points die',
      'Beast color',
      'location 2 Head 5-9',
      'table beast',
      'table Bird',
    ]);
  });

  it('empty what the file leaves out', () => {
    expect(campaignSettingsFromYaml('states:\n', ICONS)).toEqual({
      ok: true,
      trackExperience: false,
      statModifierStyle: 'CHEVRON',
      stats: [],
      skills: [],
      states: [],
      hitPoints: {
        enabled: false,
        totalHpUsed: false,
        hitLocationsUsed: false,
        tables: [],
        locationsReduceTotal: false,
        armorEnabled: false,
        hitRollsInLog: true,
      },
      gear: [],
      weapons: [],
      derivedValues: [],
      fields: [],
      resources: [],
      rests: [{ name: 'Rest', heals: false }],
      initiative: null,
      tests: DEFAULT_TESTS,
      distances: DEFAULT_DISTANCES,
      time: DEFAULT_TIME_LENGTHS,
      sheetLayout: null,
      sheetPanelLayout: null,
      ignored: [],
    });
  });

  it('leave out what cannot be used and say what it was', () => {
    const read = campaignSettingsFromYaml(
      [
        'stats:',
        '  STR: Strength',
        '  str: Stamina',
        '  AGI:',
        '  POW: Strength',
        '  TOOLONGABBR: Wisdom',
        '  CON: 12',
        'states:',
        '  Prone:',
        '  Burning:',
        '    icon: fire',
        '    turns: maybe',
        '    color: red',
        '  prone:',
        '    icon: dead',
        'hit points:',
        '  track: true',
        '  die: 6',
        '  locations:',
        '    Legs: 1-3',
        '    Arms: 3-4',
        '    Head: 6-9',
        '    Tail: x',
        '    Body: 5',
        'extra: 1',
      ].join('\n'),
      ICONS,
    );
    expect(read).toEqual({
      ok: true,
      trackExperience: false,
      statModifierStyle: 'CHEVRON',
      stats: [{ id: null, name: 'Strength', abbreviation: 'STR' }],
      skills: [],
      states: [
        { id: null, name: 'Prone', icon: 'stunned', hasDuration: true, mayAct: true },
        { id: null, name: 'Burning', icon: 'stunned', hasDuration: true, mayAct: true },
      ],
      hitPoints: {
        enabled: false,
        totalHpUsed: false,
        hitLocationsUsed: false,
        // A file from before there were several tables has a single one, called Humanoid.
        tables: [
          {
            id: null,
            name: 'Humanoid',
            rolls: [{ name: 'Melee', die: 6 }],
            locations: [
              { id: null, number: null, name: 'Legs', rolls: [{ from: 1, to: 3 }], box: null },
              { id: null, number: null, name: 'Body', rolls: [{ from: 5, to: 5 }], box: null },
            ],
            totalBox: null,
            rollBox: null,
          },
        ],
        locationsReduceTotal: false,
        armorEnabled: false,
        hitRollsInLog: true,
      },
      gear: [],
      weapons: [],
      derivedValues: [],
      fields: [],
      resources: [],
      rests: [{ name: 'Rest', heals: false }],
      initiative: null,
      tests: DEFAULT_TESTS,
      distances: DEFAULT_DISTANCES,
      time: DEFAULT_TIME_LENGTHS,
      sheetLayout: null,
      sheetPanelLayout: null,
      ignored: expect.any(Array),
    });
    if (read.ok) {
      expect(read.ignored).toEqual([
        'extra',
        'stat str Stamina',
        'stat AGI',
        'stat POW Strength',
        'stat TOOLONGABBR Wisdom',
        'stat CON 12',
        'Burning color',
        'Burning icon fire',
        'Burning turns maybe',
        'state prone',
        'Arms 3-4',
        'Head 6-9',
        'Tail x',
        'hit points track (needs Total HP or a hit location)',
      ]);
    }
  });

  it('keep where the locations are in the figure, and whether their damage comes off Total HP', () => {
    const placed: HitPoints = {
      ...hitPoints,
      locationsReduceTotal: true,
      tables: [
        {
          id: null,
          name: 'Humanoid',
          rolls: [{ name: 'Melee', die: 20 }],
          locations: [
            {
              id: null,
              number: 1,
              name: 'Legs',
              rolls: [{ from: 1, to: 9 }],
              box: { x: 2, y: 6, w: 4, h: 3 },
            },
            { id: null, number: 2, name: 'Head', rolls: [{ from: 20, to: 20 }], box: null },
          ],
          totalBox: null,
          rollBox: null,
        },
      ],
    };
    const text = campaignSettingsToYaml([], [], [], placed);
    expect(text).toContain(
      '  locations reduce total: true\n  tables:\n    Humanoid:\n      die: 20\n      locations:\n' +
        '        1:\n          name: Legs\n          rolls: 1-9\n          box: 2,6,4,3\n' +
        '        2:\n          name: Head\n          rolls: 20\n',
    );
    const read = campaignSettingsFromYaml(text, ICONS);
    expect(read.ok && read.hitPoints).toEqual(placed);
  });

  it('keep a location whose box is outside the figure or on another box, without the box', () => {
    const read = campaignSettingsFromYaml(
      [
        'hit points:',
        '  total hp: true',
        '  locations:',
        '    Legs:',
        '      rolls: 1-9',
        '      box: 0,0,2,2',
        '    Arms:',
        '      rolls: 10-12',
        '      box: 1,1,1,1',
        '    Head:',
        '      rolls: 20',
        '      box: 13,9,2,1',
        '      color: red',
        '    Tail:',
        '      rolls: 13',
        '      box: left',
      ].join('\n'),
      ICONS,
    );
    if (!read.ok) {
      throw new Error('not read');
    }
    expect(read.hitPoints.tables[0].locations.map((l) => [l.name, l.box])).toEqual([
      ['Legs', { x: 0, y: 0, w: 2, h: 2 }],
      ['Arms', null],
      ['Head', null],
      ['Tail', null],
    ]);
    expect(read.ignored).toEqual([
      'Arms box 1,1,1,1',
      'Head color',
      'Head box 13,9,2,1',
      'Tail box left',
    ]);
  });

  it('refuse a file that is not a list of entries', () => {
    expect(campaignSettingsFromYaml('- a\n- b', ICONS)).toEqual({
      ok: false,
      problems: ['The file must list stats, states and hit points.'],
    });
    expect(campaignSettingsFromYaml('a: [', ICONS).ok).toBe(false);
  });

  it('refuse a file that uses its aliases too often, instead of throwing', () => {
    // More than the yaml library's 100 alias uses: it parses without errors, then throws when made into values.
    const bomb = `stats: &s { STR: Strength }\nstates: [${Array(101).fill('*s').join(', ')}]\n`;
    const refused = {
      ok: false,
      problems: ['The file uses its aliases (*name) too often to be read.'],
    };
    expect(campaignSettingsFromYaml(bomb, ICONS)).toEqual(refused);
    expect(hitLocationTableFromYaml(bomb)).toEqual(refused);
  });

  it('leave out numbered locations without a name, numbered twice or off 1 to 999', () => {
    const read = campaignSettingsFromYaml(
      [
        'hit points:',
        '  total hp: true',
        '  locations:',
        '    3:',
        '      name: Legs',
        '      rolls: 1-9',
        '    4:',
        '      rolls: 10',
        '    3:',
        '      name: Arms',
        '      rolls: 11',
        '    0:',
        '      name: Tail',
        '      rolls: 12',
        '    5: 13',
      ].join('\n'),
      ICONS,
    );
    if (!read.ok) {
      throw new Error('not read');
    }
    expect(read.hitPoints.tables[0].locations.map((l) => [l.number, l.name])).toEqual([
      [3, 'Legs'],
    ]);
    expect(read.ignored).toEqual([
      'location 4 10',
      'location 3 Arms 11',
      'location 0 Tail 12',
      'location 5',
    ]);
  });

  it('keep the ids of the locations of the same numbers, whatever they are called now', () => {
    const read = campaignSettingsFromYaml(
      'hit points:\n  locations:\n    1:\n      name: Skull\n      rolls: 20\n    9:\n      name: Tail\n      rolls: 1-5\n',
      ICONS,
    );
    if (!read.ok) {
      throw new Error('not read');
    }
    const matched = matchedToCampaign(read.stats, read.skills, read.states, read.hitPoints, {
      stats,
      skills,
      states,
      hitPoints,
    });
    expect(matched.hitPoints.tables[0].id).toBe('h');
    expect(matched.hitPoints.tables[0].locations.map((l) => [l.id, l.number, l.name])).toEqual([
      ['l2', 1, 'Skull'],
      [null, 9, 'Tail'],
    ]);
  });

  it('keep the ids of the tables of the same names, and of the locations of the same numbers in them', () => {
    const read = campaignSettingsFromYaml(
      [
        'hit points:',
        '  tables:',
        '    four-legged animal:',
        '      die: 10',
        '      locations:',
        '        1: { name: Hind legs, rolls: 1-4 }',
        '    Bird:',
        '      die: 6',
        '      locations:',
        '        1: { name: Wings, rolls: 1-6 }',
        '    Humanoid:',
        '      locations:',
        '        2: { name: Legs, rolls: 1-9 }',
      ].join('\n'),
      ICONS,
    );
    if (!read.ok) {
      throw new Error('not read');
    }
    const matched = matchedToCampaign(read.stats, read.skills, read.states, read.hitPoints, {
      stats,
      skills,
      states,
      hitPoints: { ...hitPoints, tables: [hitPoints.tables[0], beast] },
    });
    expect(
      matched.hitPoints.tables.map((t) => [t.id, t.name, t.locations.map((l) => l.id)]),
    ).toEqual([
      ['b', 'four-legged animal', ['b1']],
      [null, 'Bird', [null]],
      ['h', 'Humanoid', ['l1']],
    ]);
  });

  it('keep the ids of the stats, states and locations that stay, matched by abbreviation and name', () => {
    const read = campaignSettingsFromYaml(
      'stats:\n  agi: Agility\n  INT: Intelligence\nstates:\n  stunned:\n  Hidden:\nhit points:\n  die: 20\n  locations:\n    head: 20\n    Arm: 1-5\n',
      ICONS,
    );
    if (!read.ok) {
      throw new Error('not read');
    }
    const matched = matchedToCampaign(read.stats, read.skills, read.states, read.hitPoints, {
      stats,
      skills,
      states,
      hitPoints,
    });
    expect(matched.stats.map((s) => s.id)).toEqual(['t2', null]);
    expect(matched.states.map((s) => s.id)).toEqual(['s1', null]);
    expect(matched.hitPoints.tables[0].locations.map((l) => l.id)).toEqual(['l2', null]);
  });

  it('read skill groups from the comments among the skills, however far they are indented', () => {
    const read = campaignSettingsFromYaml(
      [
        'stats:',
        '  STR: Strength',
        'skills:',
        '    # Uppfattning',
        '  - Finna Ting',
        '  - Lyssna # not a group',
        '',
        '# Tjuvfärdigheter',
        '  - Smyga',
        '  - "Gömma: Sig"',
        '  #',
        '  # Sist',
        '# Not about skills',
        'states:',
      ].join('\n'),
      ICONS,
    );
    expect(read.ok && read.skills).toEqual([
      { id: null, name: 'Uppfattning', group: true },
      { id: null, name: 'Finna Ting', group: false },
      { id: null, name: 'Lyssna', group: false },
      { id: null, name: 'Tjuvfärdigheter', group: true },
      { id: null, name: 'Smyga', group: false },
      { id: null, name: 'Gömma: Sig', group: false },
      { id: null, name: 'Sist', group: true },
    ]);
  });

  it('leave out skills used twice or that are not names, and keep groups of the same name', () => {
    const read = campaignSettingsFromYaml(
      'skills:\n  # Same\n  - Climb\n  - climb\n  - a: b\n  -\n  - 12\n  # Same\n  - ' +
        'x'.repeat(41) +
        '\n',
      ICONS,
    );
    if (!read.ok) {
      throw new Error('not read');
    }
    expect(read.skills.map((s) => [s.name, s.group])).toEqual([
      ['Same', true],
      ['Climb', false],
      ['12', false],
      ['Same', true],
    ]);
    expect(read.ignored).toEqual([
      'skill climb',
      'skill {"a":"b"}',
      'skill null',
      `skill ${'x'.repeat(41)}`,
    ]);
    expect(campaignSettingsFromYaml('skills: Climb\n', ICONS)).toMatchObject({
      skills: [],
      ignored: ['skills'],
    });
  });

  it('write and read back derived values in their order', () => {
    const derived: DerivedValue[] = [
      { name: 'Skadebonus', section: 'weapons', formula: "$STY + $STO > 25 ? '+T6' : ''" },
      { name: 'Movement', section: 'stats', formula: '$SMI / 2' },
      { name: 'Hidden', section: 'none', formula: '$STO' },
    ];
    const text = campaignSettingsToYaml([], [], [], hitPoints, false, 'CHEVRON', [], derived);
    expect(text).toContain('derived values:\n  Skadebonus:\n    section: weapons\n');
    expect(campaignSettingsFromYaml(text, ICONS)).toMatchObject({
      ok: true,
      derivedValues: derived,
      ignored: [],
    });
    expect(campaignSettingsToYaml([], [], [], hitPoints)).not.toContain('derived values');
  });

  describe('distances', () => {
    const write = (distances: Distances) =>
      campaignSettingsToYaml(
        [],
        [],
        [],
        hitPoints,
        false,
        'CHEVRON',
        [],
        [],
        null,
        null,
        [],
        null,
        DEFAULT_TESTS,
        distances,
      );
    const read = (text: string) => {
      const file = campaignSettingsFromYaml(text, ICONS);
      if (!file.ok) {
        throw new Error(file.problems.join(' '));
      }
      return file;
    };

    it('are left out when they are the defaults, and read as the defaults when missing', () => {
      const text = write(DEFAULT_DISTANCES);

      expect(text).not.toContain('distances:');
      expect(read(text).distances).toEqual(DEFAULT_DISTANCES);
    });

    it.each([
      [
        { square: { size: 5, unit: 'ft' }, diagonals: 'EACH_COUNTS_ONE', cones: 'DEGREES_53' },
        '5 ft',
        'each counts 1',
      ],
      [
        { square: { size: 1, unit: 'm' }, diagonals: 'TRUE_DISTANCE', cones: 'DEGREES_53' },
        '1 m',
        'true distance',
      ],
      [
        { square: { size: 1.5, unit: 'm' }, diagonals: 'ALTERNATE', cones: 'DEGREES_53' },
        '1.5 m',
        'alternate',
      ],
      [
        { square: { size: 2, unit: '' }, diagonals: 'EACH_COUNTS_ONE', cones: 'DEGREES_53' },
        '2',
        'each counts 1',
      ],
    ] satisfies [Distances, string, string][])(
      'write %o as a square and a word for the diagonals, and read it back',
      (distances, square, diagonals) => {
        const text = write(distances);

        expect(text).toContain(`distances:\n  square: ${square}\n  diagonals: ${diagonals}\n`);
        expect(text).not.toContain('cones');
        expect(read(text)).toMatchObject({ distances, ignored: [] });
      },
    );

    it('write cones that are not 53° in degrees, and read them back, with or without the degree sign', () => {
      const quarter: Distances = {
        square: { size: 5, unit: 'ft' },
        diagonals: 'ALTERNATE',
        cones: 'DEGREES_90',
      };
      const text = write(quarter);

      expect(text).toContain('distances:\n  square: 5 ft\n  diagonals: alternate\n  cones: 90\n');
      expect(read(text)).toMatchObject({ distances: quarter, ignored: [] });
      expect(read('distances:\n  cones: 90°\n').distances.cones).toBe('DEGREES_90');
      expect(read('distances:\n  cones: 53\n').distances).toEqual(DEFAULT_DISTANCES);
      // Only the cones differ from the defaults: still written.
      expect(write({ ...DEFAULT_DISTANCES, cones: 'DEGREES_90' })).toContain('cones: 90');
    });

    it.each([
      ['DEGREES_15', 15],
      ['DEGREES_30', 30],
      ['DEGREES_45', 45],
      ['DEGREES_60', 60],
    ] as const)('write cones of %s as %i, and read them back', (cones, degrees) => {
      const text = write({ ...DEFAULT_DISTANCES, cones });

      expect(text).toContain(`  cones: ${degrees}\n`);
      expect(read(text)).toMatchObject({ distances: { ...DEFAULT_DISTANCES, cones }, ignored: [] });
      expect(read(`distances:\n  cones: ${degrees}°\n`).distances.cones).toBe(cones);
    });

    it('read a comma as a decimal point and a bare number as squares only, in any case', () => {
      const file = read(['distances:', '  square: 1,5 m', '  diagonals: True Distance'].join('\n'));
      expect(file.distances).toEqual({
        square: { size: 1.5, unit: 'm' },
        diagonals: 'TRUE_DISTANCE',
        cones: 'DEGREES_53',
      });
      expect(read('distances:\n  square: 3\n').distances.square).toEqual({ size: 3, unit: '' });
    });

    it('fill in the defaults for what is left out or cannot be used, and say what that was', () => {
      const file = read(
        [
          'distances:',
          '  square: far',
          '  diagonals: sideways',
          '  cones: 50',
          '  hexes: true',
        ].join('\n'),
      );
      expect(file.distances).toEqual(DEFAULT_DISTANCES);
      expect(file.ignored).toEqual([
        'distances hexes',
        'distances square far',
        'distances diagonals sideways',
        'distances cones 50',
      ]);
      expect(read('distances:\n  square: 0 m\n').ignored).toEqual(['distances square 0 m']);
      expect(read('distances:\n  square: 1 kilometers away\n').ignored).toEqual([
        'distances square 1 kilometers away',
      ]);
      expect(read('distances: 5 ft\n')).toMatchObject({
        distances: DEFAULT_DISTANCES,
        time: DEFAULT_TIME_LENGTHS,
        ignored: ['distances 5 ft'],
      });
      expect(read('distances:\n  diagonals: alternate\n').distances).toEqual({
        square: DEFAULT_DISTANCES.square,
        diagonals: 'ALTERNATE',
        cones: 'DEGREES_53',
      });
    });
  });

  describe('tests', () => {
    const write = (tests: TestRules) =>
      campaignSettingsToYaml(
        [],
        [],
        [],
        hitPoints,
        false,
        'CHEVRON',
        [],
        [],
        null,
        null,
        [],
        null,
        tests,
      );
    const read = (text: string) => {
      const file = campaignSettingsFromYaml(text, ICONS);
      if (!file.ok) {
        throw new Error(file.problems.join(' '));
      }
      return file;
    };

    it('are left out when they are the defaults, and read as the defaults when missing', () => {
      const text = write(DEFAULT_TESTS);

      expect(text).not.toContain('tests:');
      expect(read(text).tests).toEqual(DEFAULT_TESTS);
    });

    it('are written with every setting, then the difficulties and the levels as lists, and read back', () => {
      const rules = TEST_PRESETS.find((p) => p.id === 'dnd5e')!.rules;
      const text = write(rules);

      expect(text).toContain(
        [
          'tests:',
          '  skill roll: d20 + $value + $mod',
          '  skill target: ""',
          '  stat roll: d20 + floor(($value - 10) / 2) + $mod',
          '  stat target: ""',
          '  compare: at least',
          '  difficulties:',
          '    - { name: No DC }',
          '    - { name: DC 5, target: "5" }',
        ].join('\n'),
      );
      expect(text).toContain(
        [
          '    - { name: DC 30, target: "30" }',
          '  levels:',
          '    - { name: Natural 20, when: $dice == 20 }',
          '    - { name: Natural 1, when: $dice == 1 }',
        ].join('\n'),
      );
      expect(read(text)).toMatchObject({ tests: rules, ignored: [] });
    });

    it("write a level's confirmation, a difficulty's first roll, and a level without a name", () => {
      const text = write(TEST_PRESETS.find((p) => p.id === 'dod1985')!.rules);

      expect(text).toContain('    - { name: Kritisk, first: { roll: 1T20, target: "1" } }');
      expect(text).toContain('confirm: { roll: 1T20, target: $value, confirmed by: failure }');
      expect(text).toContain('    - { when: $value >= 1 && $roll == 1, success: true }');
    });

    it('read a list of levels with names used twice, and confirmations', () => {
      const file = read(
        [
          'tests:',
          '  levels:',
          '    - { name: Perfekt, when: $roll == 1, success: true, confirm: { roll: 1T20, target: $value } }',
          '    - { name: Perfekt, when: $roll == 2, success: true }',
          '    - { when: $roll == 20, success: false, confirm: { roll: 1T20, target: "19", confirmed by: failure } }',
          '    - { when: $roll == 19 }',
          '    - { name: Odd, when: $roll == 13, confirm: { roll: 1T20 } }',
          '    - { name: Odder, when: $roll == 14, confirm: { roll: d6, target: "3", confirmed by: maybe } }',
          '  difficulties:',
          '    - { name: Normal }',
          '    - { name: Svår, target: floor($value / 2), first: { roll: 1T20, target: "1" }, color: red }',
          '    - { name: svår }',
          '    - { target: "5" }',
          '    - Hard',
          '    - { name: Sudden, first: { target: "1" } }',
        ].join('\n'),
      );

      expect(file.tests.levels).toEqual([
        {
          name: 'Perfekt',
          when: '$roll == 1',
          success: true,
          confirm: { roll: '1T20', target: '$value' },
          confirmedBy: 'SUCCESS',
        },
        { name: 'Perfekt', when: '$roll == 2', success: true },
        {
          name: '',
          when: '$roll == 20',
          success: false,
          confirm: { roll: '1T20', target: '19' },
          confirmedBy: 'FAILURE',
        },
        { name: 'Odd', when: '$roll == 13', success: null },
        {
          name: 'Odder',
          when: '$roll == 14',
          success: null,
          confirm: { roll: 'd6', target: '3' },
          confirmedBy: 'SUCCESS',
        },
      ]);
      expect(file.tests.difficulties).toEqual([
        { name: 'Normal', target: '' },
        { name: 'Svår', target: 'floor($value / 2)', first: { roll: '1T20', target: '1' } },
        { name: 'Sudden', target: '' },
      ]);
      expect(file.ignored).toEqual([
        'tests level 4',
        'tests level Odd confirm',
        'tests level Odder confirm confirmed by maybe',
        'tests difficulty Svår color',
        'tests difficulty svår',
        'tests difficulty 4',
        'tests difficulty 5 Hard',
        'tests difficulty Sudden first',
      ]);
    });

    it.each(TEST_PRESETS.map((p) => [p.name, p.rules] as const))(
      'reads back the preset %s as it was',
      (_name, rules) => {
        expect(read(write(rules))).toMatchObject({ tests: rules, ignored: [] });
      },
    );

    it('fills in what is left out, and leaves out what cannot be used, from levels by name as files had them', () => {
      const file = read(
        [
          'tests:',
          '  skill roll: 1T20',
          '  stat target:',
          '  compare: sideways',
          '  luck: true',
          '  levels:',
          '    Fummel: { when: $roll == 20, success: false, color: red }',
          '    Nothing: { success: true }',
          '    Odd: { when: $roll == 13, success: maybe }',
          '    fummel: { when: $roll == 19 }',
          '    Plain: 5',
        ].join('\n'),
      );

      expect(file.tests).toEqual({
        ...DEFAULT_TESTS,
        skillRoll: '1T20',
        statTarget: '',
        levels: [
          { name: 'Fummel', when: '$roll == 20', success: false },
          { name: 'Odd', when: '$roll == 13', success: null },
          { name: 'fummel', when: '$roll == 19', success: null },
        ],
      });
      expect(file.ignored).toEqual([
        'tests luck',
        'tests compare sideways',
        'tests level Fummel color',
        'tests level Nothing when undefined',
        'tests level Odd success maybe',
        'tests level Plain 5',
      ]);
    });

    it('are the defaults when they are not a map', () => {
      const file = read('tests: d100\n');

      expect(file.tests).toEqual(DEFAULT_TESTS);
      expect(file.ignored).toEqual(['tests d100']);
    });
  });

  describe('initiative', () => {
    const write = (initiative: InitiativeRules | null) =>
      campaignSettingsToYaml(
        [],
        [],
        [],
        hitPoints,
        false,
        'CHEVRON',
        [],
        [],
        null,
        null,
        [],
        initiative,
      );
    const read = (text: string) => {
      const file = campaignSettingsFromYaml(text, ICONS);
      if (!file.ok) {
        throw new Error(file.problems.join(' '));
      }
      return file;
    };

    it('is written with every setting in words, and read back as it was', () => {
      const rules: InitiativeRules = {
        ...DEFAULT_INITIATIVE,
        formula: 'd20 + floor(($DEX - 10) / 2)',
        ties: ['$DEX', '$INT'],
        lastTie: 'NPCS_FIRST',
        npcsAlike: 'EACH',
        playersRoll: false,
        surprise: 'OTHER_FORMULA',
        surprisedFormula: 'ndl(1, 2, 20)',
      };
      const text = write(rules);

      expect(text).toContain(
        [
          'initiative:',
          '  value: roll',
          '  formula: d20 + floor(($DEX - 10) / 2)',
          '  without sheet: d20',
          '  when: once',
          '  order: highest first',
          '  ties:',
          '    - $DEX',
          '    - $INT',
          '  last tie: npcs first',
          '  npcs alike: one each',
          '  players roll: false',
          '  npc values gm only: true',
          '  surprise: other formula',
          '  surprised formula: ndl(1, 2, 20)',
          '  round starts itself: false',
        ].join('\n'),
      );
      expect(read(text)).toMatchObject({ initiative: rules, ignored: [] });
    });

    it('writes values typed without a sheet as empty, the surprised formula only when there is one', () => {
      const rules: InitiativeRules = {
        ...DEFAULT_INITIATIVE,
        value: 'TYPED',
        withoutSheet: '',
        when: 'EVERY_ROUND',
        order: 'LOWEST_FIRST',
        lastTie: 'ROLL_AGAIN',
        surprise: 'SKIP_FIRST_TURN',
        roundStartsItself: true,
      };
      const text = write(rules);
      expect(text).toContain('  value: typed\n');
      expect(text).toContain('  without sheet: ""\n');
      expect(text).toContain('  surprise: skip first turn\n');
      expect(text).not.toContain('surprised formula');
      expect(text).not.toContain('ties');
      expect(read(text).initiative).toEqual(rules);
    });

    it('writes the cards only when the values are drawn, the counts only when not 1', () => {
      const rules: InitiativeRules = {
        ...DEFAULT_INITIATIVE,
        value: 'CARDS',
        deck: 'PLAYING_CARDS',
        shuffle: 'AFTER_JOKER',
        cardsDrawn: '$level_headed + 1',
        turns: '$ferocity',
        when: 'EVERY_ROUND',
        swap: true,
        keepCard: true,
      };
      const text = write(rules);

      expect(text).toContain(
        [
          '  value: cards',
          '  deck: 54 cards',
          '  shuffle: after a joker',
          '  cards drawn: $level_headed + 1',
          '  formula: d20',
        ].join('\n'),
      );
      expect(text).toContain(
        '  npcs alike: one per name\n  turns: $ferocity\n  players roll: true\n',
      );
      expect(text).toContain('  round starts itself: false\n  swap: true\n  keep card: true\n');
      expect(read(text)).toMatchObject({ initiative: rules, ignored: [] });

      const dealt = write({ ...rules, deck: 'ONE_TO_TEN', shuffle: 'WHEN_OUT', cardsDrawn: '1' });
      expect(dealt).toContain('  deck: 1-10\n  shuffle: when out\n  formula: d20\n');
      expect(dealt).not.toContain('cards drawn');

      const rolled = write({ ...rules, value: 'ROLL', turns: ' 1 ' });
      for (const key of ['deck', 'shuffle', 'cards drawn', 'keep card', 'turns']) {
        expect(rolled, key).not.toContain(`  ${key}:`);
      }
      expect(rolled).toContain('  swap: true\n');
      expect(read(rolled).initiative).toEqual({
        ...DEFAULT_INITIATIVE,
        when: 'EVERY_ROUND',
        swap: true,
      });
    });

    it('reads the cards by their words or by the names in the rules, a count missing or empty as 1', () => {
      expect(
        read(
          [
            'initiative:',
            '  value: Cards',
            '  deck: PLAYING_CARDS',
            '  shuffle: After a Joker',
            '  cards drawn:',
            '  turns: 2',
            '  keep card: true',
          ].join('\n'),
        ).initiative,
      ).toEqual({
        ...DEFAULT_INITIATIVE,
        value: 'CARDS',
        deck: 'PLAYING_CARDS',
        shuffle: 'AFTER_JOKER',
        turns: '2',
        keepCard: true,
      });
      const file = read('initiative:\n  deck: 52\n  shuffle: never\n  swap: sometimes\n');
      expect(file.initiative).toEqual(DEFAULT_INITIATIVE);
      expect(file.ignored).toEqual([
        'initiative deck 52',
        'initiative shuffle never',
        'initiative swap sometimes',
      ]);
    });

    it('is left out of the file of a campaign that does not use it, and read as not used', () => {
      expect(write(null)).not.toContain('initiative');
      expect(read(write(null)).initiative).toBeNull();
      expect(read('initiative:\n').initiative).toBeNull();
      expect(read('initiative: false\n').initiative).toBeNull();
      expect(read('initiative: true\n').initiative).toEqual(DEFAULT_INITIATIVE);
    });

    it('fills in the defaults for what it leaves out, as the server does', () => {
      expect(read('initiative:\n  formula: 1T10 + $SMI\n  when: Every Round\n').initiative).toEqual(
        {
          ...DEFAULT_INITIATIVE,
          formula: '1T10 + $SMI',
          when: 'EVERY_ROUND',
        },
      );
      // an empty formula without a sheet is a value typed; the rules' own names are read too
      expect(
        read('initiative:\n  without sheet:\n  order: LOWEST_FIRST\n  ties: $AGI\n').initiative,
      ).toEqual({ ...DEFAULT_INITIATIVE, withoutSheet: '', order: 'LOWEST_FIRST', ties: ['$AGI'] });
    });

    it('leaves out what it cannot use, and says what it was', () => {
      const file = read(
        [
          'initiative:',
          '  when: sometimes',
          '  order: 3',
          '  players roll: yes please',
          `  formula: ${'1+'.repeat(250)}1`,
          '  ties: [$A, $B, $C, $D, ""]',
          '  color: red',
        ].join('\n'),
      );
      expect(file.initiative).toEqual({ ...DEFAULT_INITIATIVE, ties: ['$A', '$B', '$C'] });
      expect(file.ignored).toEqual([
        'initiative color',
        'initiative when sometimes',
        'initiative order 3',
        'initiative players roll yes please',
        expect.stringMatching(/^initiative formula (1\+){80,}1?\.\.\.$/),
        'initiative tie $D',
        'initiative tie ',
      ]);
      expect(read('initiative: [d20]\n')).toMatchObject({
        initiative: null,
        ignored: ['initiative ["d20"]'],
      });
    });
  });

  it('write and read the attributes, one without label, type or choices as its key alone', () => {
    const fields = [
      { key: 'ras', label: 'Ras', choices: ['Alv', 'Dvärg'] },
      { key: 'syn', choices: [], type: 'NUMBER' as const },
      { key: 'lukt', choices: ['-1', '+1', '+2.50'], type: 'NUMBER' as const },
      { key: 'titel', choices: [] },
    ];
    const text = campaignSettingsToYaml(
      [],
      [],
      [],
      hitPoints,
      false,
      'CHEVRON',
      [],
      [],
      null,
      null,
      fields,
    );
    expect(text).toContain(
      'attributes:\n  ras:\n    label: Ras\n    choices:\n      - Alv\n      - Dvärg\n  syn:\n    type: number\n' +
        '  lukt:\n    type: number\n    choices:\n      - -1\n      - +1\n      - +2.50\n  titel:\n',
    );
    expect(campaignSettingsFromYaml(text, ICONS)).toMatchObject({ ok: true, fields, ignored: [] });
    expect(campaignSettingsToYaml([], [], [], hitPoints)).not.toContain('attributes');
    // a file from before they were called attributes
    expect(campaignSettingsFromYaml(text.replace('attributes:', 'fields:'), ICONS)).toMatchObject({
      ok: true,
      fields,
      ignored: [],
    });
    // of both, the older is left out
    expect(campaignSettingsFromYaml('fields:\n  ras:\nattributes:\n  syn:\n', ICONS)).toMatchObject(
      { fields: [{ key: 'syn' }], ignored: ['fields'] },
    );
  });

  it('leave out attributes that cannot be used', () => {
    const read = campaignSettingsFromYaml(
      [
        'attributes:',
        '  ras:',
        '    label: Ras',
        '    choices: [Alv, alv, Dvärg]',
        '    color: red',
        '  1st:',
        '  my field:',
        '  RAS:',
        '  yrke: 3',
        '  syn:',
        '    type: number',
        '    choices: [+1, 1, bra]',
        '  lukt:',
        '    type: date',
        '    choices: 3',
        '',
      ].join('\n'),
      ICONS,
    );
    expect(read).toMatchObject({
      ok: true,
      fields: [
        { key: 'ras', label: 'Ras', choices: ['Alv', 'Dvärg'] },
        { key: 'syn', type: 'NUMBER', choices: ['+1'] },
        { key: 'lukt', choices: [] },
      ],
    });
    expect(campaignSettingsFromYaml('attributes: 3\n', ICONS)).toMatchObject({
      ignored: ['attributes'],
    });
    if (read.ok) {
      expect(read.ignored).toEqual([
        'attribute ras color',
        'attribute ras choice alv',
        'attribute 1st',
        'attribute my field',
        'attribute RAS',
        'attribute yrke 3',
        'attribute syn choice 1',
        'attribute syn choice bra',
        'attribute lukt type date',
        'attribute lukt choices',
      ]);
    }
  });

  it('leave out derived values that cannot be used', () => {
    const read = campaignSettingsFromYaml(
      [
        'derived values:',
        '  Plain:',
        '    formula: $STY',
        '  Bad section:',
        '    section: armor',
        '    formula: $STY',
        '  No formula:',
        '    section: weapons',
        '  plain:',
        '    formula: $STO',
        '  Odd: 3',
        '  Number:',
        '    formula: 7',
        '    color: red',
        '',
      ].join('\n'),
      ICONS,
    );
    expect(read).toMatchObject({
      ok: true,
      derivedValues: [
        { name: 'Plain', section: 'stats', formula: '$STY' },
        { name: 'Number', section: 'stats', formula: '7' },
      ],
    });
    if (read.ok) {
      expect(read.ignored).toEqual([
        'derived value Bad section section armor',
        'derived value No formula formula undefined',
        'derived value plain',
        'derived value Odd 3',
        'derived value Number color',
      ]);
    }
    expect(campaignSettingsFromYaml('derived values: 3\n', ICONS)).toMatchObject({
      derivedValues: [],
      ignored: ['derived values'],
    });
  });

  it('write and read back a list of only groups', () => {
    const only: CampaignSkill[] = [{ id: null, name: 'Later', group: true }];
    const text = campaignSettingsToYaml([], only, [], { ...hitPoints, tables: [] });
    expect(campaignSettingsFromYaml(text, ICONS)).toMatchObject({ ok: true, skills: only });
  });

  it('keep the ids of the skills and groups of the same names', () => {
    const read = campaignSettingsFromYaml(
      'skills:\n  # uppfattning\n  - lyssna\n  - Simma\n',
      ICONS,
    );
    if (!read.ok) {
      throw new Error('not read');
    }
    const matched = matchedToCampaign(read.stats, read.skills, read.states, read.hitPoints, {
      stats,
      skills,
      states,
      hitPoints,
    });
    expect(matched.skills.map((s) => s.id)).toEqual(['k1', 'k3', null]);
  });

  it('write and read back the sheet layout, with the skill groups and stats of the file', () => {
    const layout = {
      id: 'sheet',
      kind: 'box' as const,
      orientation: 'column' as const,
      children: [
        {
          id: 'r',
          kind: 'box' as const,
          orientation: 'row' as const,
          children: [
            { id: 's', kind: 'part' as const, part: 'stats', columns: 2 },
            { id: 'c', kind: 'part' as const, part: 'skills:Combat' },
            { id: 'one', kind: 'part' as const, part: 'stat:STR' },
          ],
        },
      ],
    };
    const skills = [
      { id: null, name: 'Combat', group: true },
      { id: null, name: 'Sword', group: false },
    ];
    const stats = [{ id: null, name: 'Strength', abbreviation: 'STR' }];
    const text = campaignSettingsToYaml(
      stats,
      skills,
      [],
      hitPoints,
      false,
      'CHEVRON',
      [],
      [],
      layout,
    );

    expect(text).toContain(
      'sheet layout:\n  - row:\n      - stats:\n          columns: 2\n      - Combat\n      - stat:STR\n',
    );
    const read = campaignSettingsFromYaml(text, ICONS);
    expect(read.ok && read.ignored).toEqual([]);
    expect(read.ok && read.sheetLayout).toMatchObject({
      kind: 'box',
      orientation: 'column',
      children: [
        {
          kind: 'box',
          orientation: 'row',
          children: [
            { kind: 'part', part: 'stats', columns: 2 },
            { kind: 'part', part: 'skills:Combat' },
            { kind: 'part', part: 'stat:STR' },
          ],
        },
      ],
    });
    expect(campaignSettingsToYaml([], skills, [], hitPoints)).not.toContain('sheet layout');
    const panel = {
      id: 'p',
      kind: 'box' as const,
      orientation: 'column' as const,
      children: [{ id: 'h', kind: 'part' as const, part: 'hp' }],
    };
    const both = campaignSettingsToYaml(
      stats,
      skills,
      [],
      hitPoints,
      false,
      'CHEVRON',
      [],
      [],
      layout,
      panel,
    );
    expect(both).toContain('sheet panel layout:\n  - hit points\n');
    expect(campaignSettingsFromYaml(both, ICONS)).toMatchObject({
      sheetPanelLayout: { kind: 'box', children: [{ kind: 'part', part: 'hp' }] },
    });
  });

  it('start with their version, and refuse one from a newer version of the app', () => {
    expect(campaignSettingsToYaml([], [], [], hitPoints).startsWith('version: 1\n')).toBe(true);
    expect(campaignSettingsFromYaml('version: 1\nstats:\n  STR: Strength\n', ICONS)).toMatchObject({
      ok: true,
      ignored: [],
    });
    expect(campaignSettingsFromYaml('version: 2\nstats:\n  STR: Strength\n', ICONS)).toEqual({
      ok: false,
      problems: ['It was made by a newer version of RemoteRPG (rules file version 2).'],
    });
    expect(campaignSettingsFromYaml('version: one\n', ICONS)).toMatchObject({ ok: false });
  });

  it('write and read when the turns of a state count down, the new round being left out', () => {
    const timed: CampaignState[] = [
      {
        id: 's1',
        name: 'Stunned',
        icon: 'stunned',
        hasDuration: true,
        mayAct: false,
        countsAt: 'TURN_END',
      },
      {
        id: 's2',
        name: 'Blessed',
        icon: 'prone',
        hasDuration: true,
        mayAct: true,
        countsAt: 'TURN_START',
      },
      {
        id: 's3',
        name: 'Prone',
        icon: 'prone',
        hasDuration: true,
        mayAct: true,
        countsAt: 'NEW_ROUND',
      },
      // without turns it has no count
      {
        id: 's4',
        name: 'Dead',
        icon: 'dead',
        hasDuration: false,
        mayAct: false,
        countsAt: 'TURN_END',
      },
    ];
    const text = campaignSettingsToYaml(stats, skills, timed, hitPoints);
    expect(text).toContain(
      [
        'states:',
        '  Stunned:',
        '    icon: stunned',
        '    turns: true',
        '    may act: false',
        '    counts down: turn end',
        '  Blessed:',
        '    icon: prone',
        '    turns: true',
        '    may act: true',
        '    counts down: turn start',
        '  Prone:',
        '    icon: prone',
        '    turns: true',
        '    may act: true',
        '  Dead:',
        '    icon: dead',
        '    turns: false',
        '    may act: false',
        'hit points:',
      ].join('\n'),
    );
    const read = campaignSettingsFromYaml(text, ICONS);
    expect(read.ok && read.states.map((s) => [s.name, s.countsAt])).toEqual([
      ['Stunned', 'TURN_END'],
      ['Blessed', 'TURN_START'],
      ['Prone', undefined],
      ['Dead', undefined],
    ]);
  });

  it('read counts down by the names the campaign gives it too, and leave out a word it does not know', () => {
    const read = campaignSettingsFromYaml(
      [
        'states:',
        '  Stunned:',
        '    counts down: TURN_START',
        '  Prone:',
        '    counts down: Turn End',
        '  Burning:',
        '    counts down: sometimes',
        '  Dead:',
        '    turns: false',
        '    counts down: turn end',
      ].join('\n'),
      ICONS,
    );
    expect(read.ok && read.states.map((s) => [s.name, s.countsAt])).toEqual([
      ['Stunned', 'TURN_START'],
      ['Prone', 'TURN_END'],
      ['Burning', undefined],
      ['Dead', undefined],
    ]);
    expect(read.ok && read.ignored).toEqual(['Burning counts down sometimes']);
  });

  it('write and read whether experience is tracked', () => {
    const text = campaignSettingsToYaml(stats, skills, states, hitPoints, true);
    expect(text).toContain('  # Övrigt\ntrack experience: true\nstates:');
    expect(campaignSettingsFromYaml(text, ICONS)).toMatchObject({
      ok: true,
      trackExperience: true,
    });
    expect(campaignSettingsFromYaml('track experience: often\n', ICONS)).toMatchObject({
      trackExperience: false,
      ignored: ['track experience often'],
    });
  });

  it('write and read how modified stats are shown, chevron being left out', () => {
    expect(campaignSettingsToYaml(stats, skills, states, hitPoints)).not.toContain('stat modifier');
    const text = campaignSettingsToYaml(stats, skills, states, hitPoints, false, 'DELTA');
    expect(text).toContain('stat modifier style: delta\nskills:');
    expect(campaignSettingsFromYaml(text, ICONS)).toMatchObject({ statModifierStyle: 'DELTA' });
    expect(campaignSettingsFromYaml('stat modifier style: Struck\n', ICONS)).toMatchObject({
      statModifierStyle: 'STRUCK',
      ignored: [],
    });
    expect(campaignSettingsFromYaml('stat modifier style: arrows\n', ICONS)).toMatchObject({
      statModifierStyle: 'CHEVRON',
      ignored: ['stat modifier style arrows'],
    });
  });

  it('write and read armor and the library of gear, with stats by abbreviation', () => {
    const gear: Gear[] = [
      {
        id: 'g1',
        name: 'Leather',
        active: null,
        armor: [
          { location: null, ap: 2 },
          { location: 7, ap: 1 },
        ],
        stats: [],
        skills: [],
      },
      {
        id: 'g2',
        name: 'Strength stone',
        active: null,
        armor: [],
        stats: [{ statId: 't1', change: 2 }],
        skills: [],
      },
    ];
    expect(campaignSettingsToYaml(stats, skills, states, hitPoints)).not.toContain('armor');
    const text = campaignSettingsToYaml(
      stats,
      skills,
      states,
      { ...hitPoints, armorEnabled: true },
      false,
      'CHEVRON',
      gear,
    );
    expect(text).toContain('  locations reduce total: false\n  armor: true\n  tables:\n');
    expect(text).toContain(
      'gear:\n  Leather: { ap: { all: 2, 7: 1 } }\n  Strength stone: { stats: { STR: 2 } }\n',
    );
    expect(campaignSettingsFromYaml(text, ICONS)).toMatchObject({
      hitPoints: { armorEnabled: true },
      gear: [
        { name: 'Leather', ap: 2, locationAp: { 7: 1 } },
        { name: 'Strength stone', stats: { STR: 2 } },
      ],
      ignored: [],
    });
  });

  it('write and read the library of weapons, whose names the gear may not share', () => {
    const axe: Gear = {
      id: 'w1',
      name: 'Axe',
      active: null,
      armor: [],
      stats: [{ statId: 't1', change: 1 }],
      skills: [],
      weapon: true,
      damage: '2D6',
      durability: null,
      durabilityMax: 20,
    };
    const text = campaignSettingsToYaml(stats, skills, states, hitPoints, false, 'CHEVRON', [axe]);
    expect(text).toContain('weapons:\n  Axe: { stats: { STR: 1 }, damage: 2D6, durability: 20 }\n');
    expect(text).not.toContain('gear:');
    expect(campaignSettingsFromYaml(text, ICONS)).toMatchObject({
      gear: [],
      weapons: [{ name: 'Axe', stats: { STR: 1 }, damage: '2D6', durability: 20 }],
      ignored: [],
    });
    const read = campaignSettingsFromYaml(
      'gear:\n  Axe: { ap: 1 }\nweapons:\n  axe: { damage: 1D6 }\n',
      ICONS,
    );
    expect(read).toMatchObject({ gear: [{ name: 'Axe' }], weapons: [], ignored: ['gear axe'] });
  });

  it('leave out armor without hit points, and gear on or used twice', () => {
    const read = campaignSettingsFromYaml(
      [
        'hit points:',
        '  armor: true',
        'gear:',
        '  Leather: { ap: 2, on: true }',
        '  leather: { ap: 3 }',
      ].join('\n'),
      ICONS,
    );
    expect(read).toMatchObject({
      hitPoints: { armorEnabled: false },
      gear: [{ name: 'Leather', ap: 2 }],
      ignored: ['hit points armor (needs hit points tracked)', 'Leather on', 'gear leather'],
    });
  });
});

describe('gearLibraryToYaml', () => {
  const library: Gear[] = [
    {
      id: 'g1',
      name: 'Helmet',
      active: null,
      armor: [{ location: null, ap: 1 }],
      stats: [{ statId: stats[0].id!, change: -1 }],
      skills: [{ name: 'Listen', change: -5 }],
    },
    {
      id: 'w1',
      name: 'Stridsyxa',
      active: null,
      armor: [],
      stats: [],
      skills: [],
      weapon: true,
      damage: '1T8+2{skadebonus}',
      skill: 'Yxa',
      durabilityMax: 11,
      durability: null,
      weaponType: 'melee',
    },
  ];

  it('writes the gear and the weapons a line each, and reads back as the same pieces', async () => {
    const text = gearLibraryToYaml(library, stats);
    expect(text.split('\n')[0]).toBe('gear:');
    expect(text).toContain(
      'weapons:\n  Stridsyxa: { damage: "1T8+2{skadebonus}", skill: Yxa, durability: 11, type: melee }',
    );
    const read = await readGearFiles(
      [{ name: 'gear.yaml', bytes: new TextEncoder().encode(text) }],
      {
        weapons: false,
        stats,
        locations: [],
        onSheet: false,
      },
    );
    expect(read.problems).toEqual([]);
    expect([...read.gear, ...read.weapons]).toEqual(library.map((g) => ({ ...g, id: null })));
  });

  it('writes nothing for an empty library', () => {
    expect(gearLibraryToYaml([], stats)).toBe('{}\n');
  });
});
