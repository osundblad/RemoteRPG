import { describe, expect, it } from 'vitest';
import {
  Resource,
  CampaignSkill,
  CampaignStat,
  CharacterSheet,
  HitLocation,
  HitLocationTable,
  HitPoints,
  SheetField,
} from './models';
import { sheetFromYaml, sheetTable, sheetToYaml, withoutUnknownNames } from './sheet-yaml';
import { gearFromYaml } from './gear-yaml';

const stats: CampaignStat[] = [
  { id: 's1', name: 'Strength', abbreviation: 'STR' },
  { id: 's2', name: 'Constitution', abbreviation: 'CON' },
];
const skills: CampaignSkill[] = [
  { id: 'k1', name: 'Combat', group: true },
  { id: 'k2', name: 'Dodge', group: false },
  { id: 'k3', name: 'broadsword', group: false },
  { id: 'k4', name: 'Stealth', group: true },
  { id: 'k5', name: 'Hide', group: false },
];
const locations: HitLocation[] = [
  { id: 'l1', number: 1, name: 'Right leg', rolls: [{ from: 1, to: 10 }], box: null },
  { id: 'l2', number: 7, name: 'Head', rolls: [{ from: 11, to: 20 }], box: null },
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
      locations,
      totalBox: null,
    },
  ],
  locationsReduceTotal: false,
};

describe('sheet files', () => {
  it('write max HP and the values by abbreviation, name and location number, in the campaign order', () => {
    const sheet: CharacterSheet = {
      characterId: 'c',
      tokenIds: ['t'],
      stats: [
        { statId: 's2', value: 14 },
        { statId: 's1', value: 13 },
      ],
      skills: [
        { name: 'Swim', value: 20 },
        { name: 'Broadsword', value: 75 },
      ],
      total: { max: 15, current: 3 },
      locations: [
        { locationId: 'l2', max: 5, current: -1 },
        { locationId: 'l1', max: 4, current: 4 },
      ],
      description: 'Guards the **gate**\n\n- smelly',
    };
    const text = sheetToYaml('NPC', 'Orc', sheet, stats, skills, hitPoints);
    expect(text).toBe(
      [
        'type: NPC',
        'name: Orc',
        'description: |-',
        '  Guards the **gate**',
        '',
        '  - smelly',
        'stats:',
        '  STR: 13',
        '  CON: 14',
        'skills:',
        '  # Combat',
        '  Dodge:',
        '  broadsword: 75',
        '  # Stealth',
        '  Hide:',
        '  Swim: 20',
        'hp:',
        '  total: 15',
        '  locations:',
        '    1:',
        '      name: Right leg',
        '      hp: 4',
        '    7:',
        '      name: Head',
        '      hp: 5',
        '',
      ].join('\n'),
    );
    expect(sheetFromYaml(text)).toEqual({
      ok: true,
      type: 'NPC',
      name: 'Orc',
      sheet: {
        stats: { STR: 13, CON: 14 },
        skills: { broadsword: 75, Swim: 20 },
        hp: { total: 15, locations: { '1': 4, '7': 5 } },
        description: 'Guards the **gate**\n\n- smelly',
      },
      look: {},
      ignored: [],
    });
  });

  it("read a creature form's labels as no part of its sheet, nor as left out", () => {
    expect(sheetFromYaml('name: Pip\nlabels: [Djurfolk]\nstats:\n  STR: 13\n')).toMatchObject({
      ok: true,
      name: 'Pip',
      ignored: [],
    });
    const read = sheetFromYaml('name: Pip\nlabels: [Djurfolk]\n');
    expect(read.ok && 'labels' in read.sheet).toBe(false);
  });

  it('read an empty description as none, and a file without one as keeping it', () => {
    expect(sheetFromYaml('description:\n')).toMatchObject({ ok: true, sheet: { description: '' } });
    expect(sheetFromYaml('description: "  Old  "\n')).toMatchObject({
      ok: true,
      sheet: { description: 'Old' },
    });
    const without = sheetFromYaml('name: Pip\n');
    expect(without.ok && 'description' in without.sheet).toBe(false);
    expect(sheetFromYaml('description: [a]\n')).toMatchObject({
      ok: true,
      ignored: ['description'],
    });
  });

  it('write and read the table of a sheet not on the first, with the locations of that table', () => {
    const beast: HitLocationTable = {
      id: 'beast',
      name: 'Beast',
      rolls: [{ name: 'Melee', die: 6 }],
      locations: [
        { id: 'b1', number: 1, name: 'Hind legs', rolls: [{ from: 1, to: 6 }], box: null },
      ],
      totalBox: null,
    };
    const both: HitPoints = { ...hitPoints, tables: [...hitPoints.tables, beast] };
    const sheet: CharacterSheet = {
      characterId: 'c',
      tokenIds: ['t'],
      stats: [],
      skills: [],
      total: { max: 15, current: 15 },
      locations: [{ locationId: 'b1', max: 6, current: 6 }],
      tableId: 'beast',
    };
    const text = sheetToYaml('NPC', 'Wolf', sheet, [], [], both);
    expect(text).toContain('  table: Beast\n');
    expect(text).toContain('  locations:\n    1:\n      name: Hind legs\n      hp: 6\n');
    expect(text).not.toContain('Head');
    const read = sheetFromYaml(text);
    expect(read.ok && read.sheet.hp).toEqual({ total: 15, table: 'Beast', locations: { '1': 6 } });

    expect(sheetToYaml('NPC', 'Orc', { ...sheet, tableId: undefined }, [], [], both)).not.toContain(
      'table',
    );
  });

  it('use the table a sheet file names, or the first, dropping a name the campaign does not have', () => {
    const beast: HitLocationTable = {
      id: 'beast',
      name: 'Beast',
      rolls: [{ name: 'Melee', die: 6 }],
      locations: [],
      totalBox: null,
    };
    const both: HitPoints = { ...hitPoints, tables: [...hitPoints.tables, beast] };
    const input = (table?: string) => ({
      stats: {},
      skills: {},
      hp: { total: 10, locations: {}, ...(table ? { table } : {}) },
    });
    expect(sheetTable(input(' beast '), both)).toEqual({
      sheet: input(' beast '),
      table: beast,
      ignored: [],
    });
    expect(sheetTable(input(), both)).toEqual({
      sheet: input(),
      table: both.tables[0],
      ignored: [],
    });
    expect(sheetTable(input('Bird'), both)).toEqual({
      sheet: input(),
      table: both.tables[0],
      ignored: ['table Bird'],
    });
  });

  it('read hit locations by number, ignoring their names, and by name from older files', () => {
    const read = sheetFromYaml(
      [
        'hp:',
        '  locations:',
        '    1:',
        '      name: Whatever it is called',
        '      hp: 4',
        '    02: 3',
        '    7:',
        '      hp: lots',
        '      armor: 2',
        '    Head: 5',
      ].join('\n'),
    );
    expect(read).toMatchObject({
      ok: true,
      sheet: { hp: { locations: { '1': 4, '2': 3, Head: 5 } } },
      ignored: ['location 7 armor', 'location 7 lots'],
    });
  });

  it('write an empty sheet as a template, with the stats and hit points the campaign uses left empty', () => {
    const empty: CharacterSheet = {
      characterId: 'c',
      tokenIds: ['t'],
      stats: [{ statId: 's2', value: 0 }],
      skills: [],
      total: null,
      locations: [],
    };
    const text = sheetToYaml('PC', 'Me', empty, stats, [], hitPoints);
    expect(text).not.toContain('{');
    expect(text).toBe(
      [
        'type: PC',
        'name: Me',
        'description:',
        'stats:',
        '  STR:',
        '  CON: 0',
        'skills:',
        'hp:',
        '  total:',
        '  locations:',
        '    1:',
        '      name: Right leg',
        '      hp:',
        '    7:',
        '      name: Head',
        '      hp:',
        '',
      ].join('\n'),
    );
    expect(sheetFromYaml(text)).toEqual({
      ok: true,
      type: 'PC',
      name: 'Me',
      sheet: {
        stats: { CON: 0 },
        skills: {},
        hp: { total: null, locations: {} },
        description: '',
      },
      look: {},
      ignored: [],
    });
    const noHp = sheetToYaml('PC', 'Me', empty, [], [], { ...hitPoints, enabled: false });
    expect(noHp).toBe('type: PC\nname: Me\ndescription:\nstats:\nskills:\nhp:\n');
  });

  it('read files with parts missing', () => {
    expect(sheetFromYaml('name: Pip\nstats:\n  str: 9\n')).toEqual({
      ok: true,
      type: null,
      name: 'Pip',
      sheet: { stats: { str: 9 }, skills: {}, hp: { total: null, locations: {} } },
      look: {},
      ignored: [],
    });
  });

  it('leave out what cannot be used, and refuse only what is not a sheet file', () => {
    const read = sheetFromYaml(
      'type: Dragon\nstats:\n  CON: 2.5\n  POW: 12\nspells: []\nhp:\n  total: -1\n  arms: 2\n',
    );
    expect(read).toEqual({
      ok: true,
      type: null,
      name: null,
      sheet: { stats: { POW: 12 }, skills: {}, hp: { total: null, locations: {} } },
      look: {},
      ignored: ['spells', 'type DRAGON', 'CON 2.5', 'hp arms', 'total -1'],
    });
    expect(sheetFromYaml('stats: lots\n')).toMatchObject({ ok: true, ignored: ['stats'] });
    expect(sheetFromYaml('stats:\n  STR: 1\n  STR: 2\n')).toMatchObject({
      ok: true,
      sheet: { stats: { STR: 2 } },
    });
    expect(sheetFromYaml('- a list')).toEqual({
      ok: false,
      problems: ['The file must list type, name, stats, skills and hp.'],
    });
    expect(sheetFromYaml('stats: [unclosed').ok).toBe(false);
  });

  it('read the look of new tokens, leaving out a size there is not and a color that is no color', () => {
    const read = sheetFromYaml(
      'name: Troll\nsize: 2\ncolor: "#556B2F"\npicture: trolls/Troll.png\nstats:\n',
    );
    expect(read).toMatchObject({
      ok: true,
      look: { size: 2, color: '#556b2f', picture: 'trolls/Troll.png' },
      ignored: [],
    });
    expect(sheetFromYaml('size: 0.5\ncolor: "#11223344"\n')).toMatchObject({
      look: { size: 0.5, color: '#11223344' },
    });
    expect(sheetFromYaml('size: 5\ncolor: green\npicture: [a]\n')).toMatchObject({
      look: {},
      ignored: ['size 5', 'color green', 'picture ["a"]'],
    });
    expect(sheetFromYaml('size:\ncolor:\npicture:\n')).toMatchObject({ look: {}, ignored: [] });
  });

  it('write the look after the name: a size other than 1, the color, and a picture only when given', () => {
    const sheet: CharacterSheet = {
      characterId: 'c',
      tokenIds: ['t'],
      stats: [],
      skills: [],
      total: null,
      locations: [],
    };
    const off = { ...hitPoints, enabled: false };
    expect(sheetToYaml('NPC', 'Troll', sheet, [], [], off, [], { size: 2, color: '#556b2f' })).toBe(
      'type: NPC\nname: Troll\nsize: 2\ncolor: "#556b2f"\ndescription:\nstats:\nskills:\nhp:\n',
    );
    const text = sheetToYaml('NPC', 'Rat', sheet, [], [], off, [], {
      size: 1,
      color: '#000000',
      picture: 'Rat.png',
    });
    expect(text).toBe(
      'type: NPC\nname: Rat\ncolor: "#000000"\npicture: Rat.png\ndescription:\nstats:\nskills:\nhp:\n',
    );
    expect(sheetFromYaml(text)).toMatchObject({ look: { color: '#000000', picture: 'Rat.png' } });
  });

  it('take no name longer than 100 characters', () => {
    const [fits, long] = ['f'.repeat(100), 'n'.repeat(101)];
    const file = (name: string) =>
      sheetFromYaml(`name: ${name}\nskills:\n  ${name}: 40\nhp:\n  table: ${name}\n`);
    expect(file(fits)).toMatchObject({
      name: fits,
      sheet: { skills: { [fits]: 40 }, hp: { table: fits } },
      ignored: [],
    });
    const cut = `${'n'.repeat(97)}... (a name has at most 100 characters)`;
    const read = file(long);
    expect(read).toMatchObject({ name: null, ignored: [cut, `name ${cut}`, `table ${cut}`] });
    expect(read.ok && read.sheet.skills).toEqual({});
    expect(read.ok && read.sheet.hp.table).toBeFalsy();
  });

  it('hold no more of the names left out than a message shows, however many and long they are', () => {
    const long = 'n'.repeat(100);
    const keys = Array.from({ length: 2000 }, (_, i) => `x${i}${'y'.repeat(94)}`).join(',');
    for (const text of [`skills: {? ${long} : {${keys}}}`, `gear: {? ${long} : {${keys}}}`]) {
      const read = sheetFromYaml(text);
      const ignored = read.ok ? read.ignored : [];
      expect(ignored).toHaveLength(1001);
      expect(Math.max(...ignored.map((name) => name.length))).toBeLessThanOrEqual(200);
    }
  });

  it('refuse a file that uses its aliases too often, instead of throwing', () => {
    // More than the yaml library's 100 alias uses: it parses without errors, then throws when made into values.
    const bomb = `stats: &s { STR: 1 }\nskills: [${Array(101).fill('*s').join(', ')}]\n`;
    const refused = {
      ok: false,
      problems: ['The file uses its aliases (*name) too often to be read.'],
    };
    expect(sheetFromYaml(bomb)).toEqual(refused);
    expect(gearFromYaml(bomb, [])).toEqual(refused);
  });

  it("write every attribute of the campaign, empty when the sheet has none, and read them back by the campaign's keys", () => {
    const fields = [
      { key: 'ras', label: 'Ras', choices: ['Alv', 'Dvärg'] },
      { key: 'titel', choices: [] },
    ];
    const pc: CharacterSheet = {
      characterId: 'c',
      tokenIds: ['t'],
      stats: [],
      skills: [],
      total: null,
      locations: [],
      fields: { ras: 'Alv' },
    };
    const text = sheetToYaml('PC', 'Elf', pc, [], [], hitPoints, fields);
    expect(text).toContain('attributes:\n  ras: Alv\n  titel:\n');
    const read = sheetFromYaml(text);
    expect(read.ok && read.sheet.fields).toEqual({ ras: 'Alv' });
    expect(sheetToYaml('PC', 'Elf', pc, [], [], hitPoints)).not.toContain('attributes');

    const odd = sheetFromYaml('fields:\n  RAS: dvärg\n  titel: [a]\n  yrke: Smed\n  ras2: Troll\n');
    expect(odd.ok && odd.ignored).toEqual(['titel ["a"]']);
    const known = withoutUnknownNames(
      odd.ok ? odd.sheet : ({} as never),
      [],
      [],
      [...fields, { key: 'ras2', choices: ['Alv'] }],
    );
    // the campaign's key and choice, as it writes them; an unknown field or choice is left out
    expect(known.sheet.fields).toEqual({ ras: 'Dvärg' });
    expect(known.ignored).toEqual(['yrke', 'ras2 Troll']);
    expect(sheetFromYaml('fields: 3\n').ok && sheetFromYaml('fields: 3\n')).toMatchObject({
      ignored: ['fields'],
    });
  });

  it('keep a number attribute as it is written, and leave out what is no number or no choice', () => {
    const fields: SheetField[] = [
      { key: 'svärdshand', choices: ['höger', 'vänster', 'dubbelhänt', 'ambidextriös'] },
      { key: 'syn', type: 'NUMBER' },
      { key: 'hörsel', type: 'NUMBER' },
      { key: 'lukt', type: 'NUMBER', choices: ['-1', '+1'] },
      { key: 'titel' },
    ];
    const lina = 'attributes:\n  svärdshand: höger\n  syn: +2\n  hörsel: +3\n';
    const read = sheetFromYaml('type: PC\nname: Lina\n' + lina);
    expect(read).toMatchObject({
      ok: true,
      ignored: [],
      sheet: { fields: { svärdshand: 'höger', syn: '+2', hörsel: '+3' } },
    });
    const values = { svärdshand: 'höger', syn: '+2', hörsel: '0', lukt: '-1', titel: '+2' };
    const pc = {
      characterId: 'c',
      tokenIds: ['t'],
      stats: [],
      skills: [],
      total: null,
      locations: [],
      fields: values,
    };
    const text = sheetToYaml('PC', 'Lina', pc, [], [], hitPoints, fields);
    expect(text).toContain(
      'attributes:\n  svärdshand: höger\n  syn: +2\n  hörsel: 0\n  lukt: -1\n  titel: "+2"\n',
    );
    const again = sheetFromYaml(text);
    expect(again.ok && again.sheet.fields).toEqual(values);

    const odd = sheetFromYaml(
      'attributes:\n  svärdshand: fot\n  syn: bra\n  hörsel: 1.50\n  lukt: 1\n  titel: 007\nfields:\n  syn: 1\n',
    );
    expect(odd.ok && odd.ignored).toEqual(['fields']);
    const known = withoutUnknownNames(odd.ok ? odd.sheet : ({} as never), [], [], fields);
    expect(known.sheet.fields).toEqual({ hörsel: '1.50', lukt: '+1', titel: '007' });
    expect(known.ignored).toEqual(['svärdshand fot', 'syn bra']);
  });

  it('leave out the stats and hit locations the campaign does not have', () => {
    expect(
      withoutUnknownNames(
        {
          stats: { str: 1, LUCK: 2 },
          skills: { Dodge: 3 },
          hp: { total: 4, locations: { '7': 5, '9': 1, head: 2, Tail: 6 } },
        },
        stats,
        [{ name: 'Head', number: 7 }],
      ),
    ).toEqual({
      sheet: {
        stats: { str: 1 },
        skills: { Dodge: 3 },
        hp: { total: 4, locations: { '7': 5, head: 2 } },
      },
      ignored: ['LUCK', 'location 9', 'Tail'],
    });
  });

  it('write and read the armor points and the gear', () => {
    const sheet: CharacterSheet = {
      characterId: 'c',
      tokenIds: ['t'],
      stats: [],
      skills: [],
      total: { max: 15, current: 15 },
      locations: [{ locationId: 'l2', max: 5, current: 5, ap: 2 }],
      gear: [
        {
          id: 'g1',
          name: 'Chain byrnie',
          active: true,
          armor: [
            { location: 7, ap: 5 },
            { location: 1, ap: 4 },
          ],
          stats: [],
          skills: [],
        },
        {
          id: 'g2',
          name: 'Dragonskin',
          active: false,
          armor: [{ location: null, ap: 6 }],
          stats: [
            { statId: 's2', change: -4 },
            { statId: 'gone', change: 1 },
          ],
          skills: [{ name: 'Dodge', change: 5 }],
        },
      ],
    };
    const text = sheetToYaml('PC', 'Lina', sheet, stats, [], {
      ...hitPoints,
      armorEnabled: true,
    });
    expect(text).toContain(
      [
        'hp:',
        '  total: 15',
        '  locations:',
        '    1:',
        '      name: Right leg',
        '      hp:',
        '      ap:',
        '    7:',
        '      name: Head',
        '      hp: 5',
        '      ap: 2',
        'gear:',
        '  Chain byrnie: { ap: { 1: 4, 7: 5 } }',
        '  Dragonskin: { on: false, ap: 6, stats: { CON: -4 }, skills: { Dodge: 5 } }',
        '',
      ].join('\n'),
    );
    const read = sheetFromYaml(text);
    expect(read.ok && read.sheet).toEqual({
      stats: {},
      skills: {},
      hp: { total: 15, locations: { '7': 5 }, locationAp: { '7': 2 } },
      gear: [
        { name: 'Chain byrnie', locationAp: { 1: 4, 7: 5 } },
        { name: 'Dragonskin', on: false, ap: 6, stats: { CON: -4 }, skills: { Dodge: 5 } },
      ],
      description: '',
    });
  });

  it('write and read the weapons below the gear, with their damage and max durability', () => {
    const weapon = (name: string, active: boolean, durability: number | null) => ({
      id: name,
      name,
      active,
      armor: [],
      stats: [],
      skills: [],
      weapon: true,
      damage: '1D8',
      durability,
      durabilityMax: durability === null ? null : 12,
    });
    const sheet: CharacterSheet = {
      characterId: 'c',
      tokenIds: ['t'],
      stats: [],
      skills: [],
      total: null,
      locations: [],
      gear: [
        weapon('Sword', true, 7),
        { id: 'g', name: 'Ring', active: true, armor: [], stats: [], skills: [] },
        weapon('Club', false, null),
      ],
    };
    const text = sheetToYaml('PC', 'Lina', sheet, stats, [], hitPoints);
    expect(text).toContain(
      [
        'gear:',
        '  Ring: {}',
        'weapons:',
        '  Sword: { damage: 1D8, durability: 12 }',
        '  Club: { on: false, damage: 1D8 }',
        '',
      ].join('\n'),
    );
    const read = sheetFromYaml(text + '  Bow: { damage: [1], durability: 1000, range: 50 }\n');
    expect(read.ok && read.sheet.weapons).toEqual([
      { name: 'Sword', damage: '1D8', durability: 12 },
      { name: 'Club', on: false, damage: '1D8' },
      { name: 'Bow' },
    ]);
    expect(read.ok && read.ignored).toEqual(['Bow range', 'Bow damage [1]', 'Bow durability 1000']);
  });

  it("read a weapon's type ignoring case, a type it does not know named as left out", () => {
    const ignored: string[] = [];
    expect(
      gearFromYaml(
        'weapons:\n  Spear: { damage: 1T10, type: Thrown }\n  Rock: { type: missile }\ngear:\n  Shield: { type: melee }\n',
        ignored,
      ),
    ).toEqual({
      ok: true,
      gear: [{ name: 'Shield' }],
      weapons: [{ name: 'Spear', damage: '1T10', type: 'thrown' }, { name: 'Rock' }],
    });
    expect(ignored).toEqual(['Shield type', 'Rock type missile']);
  });

  it('write and read the skill a weapon is used with, after its damage', () => {
    const sheet: CharacterSheet = {
      characterId: 'c',
      tokenIds: ['t'],
      stats: [],
      skills: [],
      total: null,
      locations: [],
      gear: [
        {
          id: 'w',
          name: 'Kortsvärd',
          active: true,
          armor: [],
          stats: [],
          skills: [],
          weapon: true,
          damage: '1T8',
          skill: 'Svärd',
          durability: 12,
          durabilityMax: 12,
        },
      ],
    };
    const text = sheetToYaml('PC', 'Lina', sheet, stats, [], hitPoints);
    expect(text).toContain('  Kortsvärd: { damage: 1T8, skill: Svärd, durability: 12 }\n');
    const read = sheetFromYaml(
      text + `  Kniv: { skill: 3 }\n  Spjut: { skill: ${'x'.repeat(41)} }\n`,
    );
    expect(read.ok && read.sheet.weapons).toEqual([
      { name: 'Kortsvärd', damage: '1T8', skill: 'Svärd', durability: 12 },
      { name: 'Kniv' },
      { name: 'Spjut' },
    ]);
    expect(read.ok && read.ignored).toEqual(['Kniv skill 3', `Spjut skill ${'x'.repeat(41)}`]);
  });

  it('give Total HP the armor points when the campaign uses no hit locations', () => {
    const sheet: CharacterSheet = {
      characterId: 'c',
      tokenIds: ['t'],
      stats: [],
      skills: [],
      total: { max: 15, current: 15 },
      locations: [],
      totalAp: 3,
    };
    const campaign = { ...hitPoints, hitLocationsUsed: false, armorEnabled: true };
    const text = sheetToYaml('PC', 'Lina', sheet, stats, [], campaign);
    expect(text).toContain('hp:\n  total: 15\n  ap: 3\n');
    expect(text).not.toContain('gear');
    const read = sheetFromYaml(text);
    expect(read.ok && read.sheet.hp).toEqual({ total: 15, locations: {}, ap: 3 });
    expect(read.ok && 'gear' in read.sheet).toBe(false);
  });

  it('leave out gear changes that cannot be used, and the stats and locations the campaign does not have', () => {
    const read = sheetFromYaml(
      [
        'gear:',
        '  Cursed: { ap: -2, on: maybe, stats: { STR: 1000, LUCK: 1, con: -1 }, color: red }',
        '  Boots: { ap: { all: 1, 9: 2, 7: x, head: 3 } }',
        '  Old: { ap: 3, locations: [7, 9] }',
        '  Nothing:',
      ].join('\n'),
    );
    expect(read.ok && read.ignored).toEqual([
      'Cursed color',
      'Cursed on maybe',
      'Cursed STR 1000',
      'Boots ap 7 x',
      'Boots ap head',
    ]);
    const known = withoutUnknownNames(read.ok ? read.sheet : ({} as never), stats, locations);
    expect(known.sheet.gear).toEqual([
      { name: 'Cursed', ap: -2, locationAp: null, stats: { con: -1 } },
      { name: 'Boots', ap: 1, locationAp: {}, stats: null },
      { name: 'Old', locationAp: { 7: 3 }, stats: null },
      { name: 'Nothing', locationAp: null, stats: null },
    ]);
    expect(known.ignored).toEqual(['Cursed LUCK', 'Boots location 9', 'Old location 9']);
  });

  it('write and read the experience in skills, as a value and experience only where there is some', () => {
    const sheet: CharacterSheet = {
      characterId: 'c',
      tokenIds: ['t'],
      stats: [],
      skills: [
        { name: 'Dodge', value: 40, experience: 3 },
        { name: 'Swim', value: 20, experience: 0 },
      ],
      total: null,
      locations: [],
    };
    const text = sheetToYaml('PC', 'Jöns', sheet, [], [], { ...hitPoints, enabled: false });
    expect(text).toContain('  Dodge: { value: 40, experience: 3 }\n  Swim: 20\n');
    const read = sheetFromYaml(
      text.replace('  Swim: 20\n', '  Swim: 20\n  Hide: { value: 5, experience: -1, bonus: 2 }\n'),
    );
    expect(read).toMatchObject({
      ok: true,
      sheet: { skills: { Dodge: 40, Swim: 20, Hide: 5 }, experience: { Dodge: 3 } },
      ignored: ['Hide bonus', 'Hide experience -1'],
    });
  });

  it('write and read the experience the GM holds back', () => {
    const sheet: CharacterSheet = {
      characterId: 'c',
      tokenIds: ['t'],
      stats: [],
      skills: [
        { name: 'Dodge', value: 40, experience: 3, heldExperience: 2 },
        { name: 'Swim', value: 20, heldExperience: 1 },
        { name: 'Hide', value: 5, experience: 0, heldExperience: null },
      ],
      total: null,
      locations: [],
    };
    const text = sheetToYaml('PC', 'Jöns', sheet, [], [], { ...hitPoints, enabled: false });
    expect(text).toContain(
      '  Dodge: { value: 40, experience: 3, held: 2 }\n  Swim: { value: 20, held: 1 }\n  Hide: 5\n',
    );
    expect(sheetFromYaml(text.replace('held: 1', 'held: x'))).toMatchObject({
      ok: true,
      sheet: { experience: { Dodge: 3 }, heldExperience: { Dodge: 2 } },
      ignored: ['Swim held x'],
    });
  });

  it('reads the gear of a sheet or settings file, or a file of nothing but gear', () => {
    const ignored: string[] = [];
    expect(
      gearFromYaml('type: PC\nname: Jöns\ngear:\n  Ring: { on: false, ap: { 3: 2 } }\n', ignored),
    ).toEqual({ ok: true, gear: [{ name: 'Ring', on: false, locationAp: { 3: 2 } }], weapons: [] });
    expect(gearFromYaml('Shield: { ap: 1, glow: 2 }\nCloak:\n', ignored)).toEqual({
      ok: true,
      gear: [{ name: 'Shield', ap: 1 }, { name: 'Cloak' }],
      weapons: [],
    });
    expect(ignored).toEqual(['Shield glow']);
    expect(gearFromYaml('weapons:\n  Axe: { damage: 2D6, durability: 20 }\n', [])).toEqual({
      ok: true,
      gear: [],
      weapons: [{ name: 'Axe', damage: '2D6', durability: 20 }],
    });
    expect(gearFromYaml('Axe: { damage: 2D6 }\n', [], 'weapons')).toEqual({
      ok: true,
      gear: [],
      weapons: [{ name: 'Axe', damage: '2D6' }],
    });
    expect(gearFromYaml('gear:\n', [])).toEqual({ ok: false, problems: ['The file has no gear.'] });
    expect(gearFromYaml('- Ring', [])).toMatchObject({ ok: false });
  });
});

describe('resources in sheet files', () => {
  const resource = (name: string, ownMax = false): Resource => ({
    id: name.toLowerCase(),
    name,
    max: ownMax ? null : 10,
    formula: null,
    ownMax,
    pcsOnly: false,
    rest: null,
    restEmpties: false,
    everyone: false,
  });
  const sheet: CharacterSheet = {
    characterId: 'c1',
    tokenIds: ['t1'],
    stats: [],
    skills: [],
    total: null,
    locations: [],
    resources: [
      { id: 'mana', name: 'Mana', current: 7, max: 10 },
      { id: 'slots', name: 'Slots', current: 2, max: 4 },
    ],
  };

  it('lists how much the character has, with its own maximum where each has one, and reads it back', () => {
    const text = sheetToYaml('PC', 'Vasana', sheet, stats, skills, hitPoints, [], {}, [
      resource('Mana'),
      resource('Slots', true),
    ]);
    expect(text).toContain('resources:\n  Mana: 7\n  Slots: { max: 4, current: 2 }\n');

    const read = sheetFromYaml(text);
    expect(read.ok && read.sheet.resources).toEqual({ Mana: 7, Slots: 2 });
    expect(read.ok && read.sheet.resourceMax).toEqual({ Slots: 4 });
    expect(read.ok && read.ignored).toEqual([]);
  });

  it('writes none for a sheet without any', () => {
    expect(
      sheetToYaml('PC', 'Vasana', { ...sheet, resources: [] }, stats, skills, hitPoints),
    ).not.toContain('resources');
  });

  it('takes an own maximum away when it is left empty, and leaves out what it cannot use', () => {
    const read = sheetFromYaml(
      'resources:\n  Slots: { max: , current: 1000, color: blue }\n  Luck: lots\n  Ki: { max: -1 }\n  Arrows:\n',
    );
    expect(read.ok && read.sheet.resources).toBeUndefined();
    expect(read.ok && read.sheet.resourceMax).toEqual({ Slots: null });
    expect(read.ok && read.ignored).toEqual([
      'Slots color',
      'Slots current 1000',
      'Luck lots',
      'Ki max -1',
    ]);
    const list = sheetFromYaml('resources: [1, 2]\n');
    expect(list.ok && list.ignored).toEqual(['resources']);
  });
});
