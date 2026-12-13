import { describe, expect, it } from 'vitest';
import {
  CampaignStat,
  CharacterSheet,
  Gear,
  HitLocationTable,
  HitPoints,
  Resource,
} from '../../../core/models';
import {
  DraftContext,
  draftOfInput,
  draftOfSheet,
  editedLocations,
  editsTotal,
  emptySheet,
  inputOf,
  SheetDraft,
  sheetOfDraft,
  sheetOfInput,
} from './sheet-draft';

const stats: CampaignStat[] = [
  { id: 's1', name: 'Strength', abbreviation: 'STR' },
  { id: 's2', name: 'Power', abbreviation: 'POW' },
];

const humanoid: HitLocationTable = {
  id: 'humanoid',
  name: 'Humanoid',
  rolls: [{ name: 'Melee', die: 20 }],
  locations: [
    { id: 'l1', number: 1, name: 'Head', rolls: [{ from: 20, to: 20 }], box: null },
    { id: 'l2', number: 2, name: 'Chest', rolls: [{ from: 10, to: 12 }], box: null },
  ],
  totalBox: null,
};

const beast: HitLocationTable = {
  id: 'beast',
  name: 'Beast',
  rolls: [{ name: 'Melee', die: 6 }],
  locations: [{ id: 'b1', number: 1, name: 'Legs', rolls: [{ from: 1, to: 6 }], box: null }],
  totalBox: null,
};

const hitPoints: HitPoints = {
  enabled: true,
  totalHpUsed: true,
  hitLocationsUsed: true,
  tables: [humanoid, beast],
  locationsReduceTotal: false,
};

const context: DraftContext = { stats, hitPoints, isGm: false };

const dragonskin: Gear = {
  id: 'g1',
  name: 'Dragonskin',
  active: true,
  armor: [{ location: null, ap: 6 }],
  stats: [{ statId: 's1', change: -4 }],
  skills: [],
};

const sword: Gear = {
  id: 'w1',
  name: 'Sword',
  active: true,
  armor: [],
  stats: [],
  skills: [],
  weapon: true,
  damage: '1D8',
  durability: 3,
  durabilityMax: 12,
};

function sheet(extra: Partial<CharacterSheet> = {}): CharacterSheet {
  return {
    characterId: 'c1',
    tokenIds: ['t1'],
    stats: [
      { statId: 's2', value: 9 },
      { statId: 's1', value: 14 },
    ],
    skills: [{ name: 'Broadsword', value: 55, experience: 4, heldExperience: 2 }],
    total: { max: 12, current: 7 },
    locations: [
      { locationId: 'l2', max: 5, current: 0 },
      { locationId: 'l1', max: 4, current: 3, ap: 1 },
    ],
    ...extra,
  };
}

describe('draftOfSheet', () => {
  it("opens the form with the sheet's values as text, and copies of its gear and weapons", () => {
    const saved = sheet({ gear: [sword, dragonskin], description: 'Brave' });
    const d = draftOfSheet(saved);
    expect(d).toEqual({
      stats: { s1: '14', s2: '9' },
      skills: [{ name: 'Broadsword', value: '55', experience: '4', held: '2' }],
      total: '12',
      locations: { l1: '4', l2: '5' },
      totalAp: '',
      locationAp: { l1: '1' },
      gear: [dragonskin],
      weapons: [sword],
      tableId: null,
      description: 'Brave',
      fields: {},
      resources: {},
    });
    expect(d.gear[0]).not.toBe(dragonskin);
    expect(d.gear[0].armor[0]).not.toBe(dragonskin.armor[0]);
  });
});

describe('editsTotal and editedLocations', () => {
  it('edit what the campaign uses, and else what the sheet has', () => {
    const unused = { ...hitPoints, totalHpUsed: false, hitLocationsUsed: false };
    expect(editsTotal(hitPoints, null)).toBe(true);
    expect(editsTotal(unused, sheet({ total: null }))).toBe(false);
    expect(editsTotal(unused, sheet())).toBe(true);

    expect(editedLocations(hitPoints, humanoid, null).map((l) => l.name)).toEqual([
      'Head',
      'Chest',
    ]);
    const onlyChest = sheet({ locations: [{ locationId: 'l2', max: 5, current: 5 }] });
    expect(editedLocations(unused, humanoid, onlyChest).map((l) => l.name)).toEqual(['Chest']);
    expect(editedLocations(hitPoints, null, onlyChest)).toEqual([]);
  });
});

describe('inputOf', () => {
  it('gives the values as a sheet file does, and the held experience only for the GM', () => {
    const saved = sheet();
    expect(inputOf(draftOfSheet(saved), saved, context)).toEqual({
      stats: { STR: 14, POW: 9 },
      skills: { Broadsword: 55 },
      hp: { total: 12, locations: { Head: 4, Chest: 5 }, locationAp: { Head: 1 } },
      experience: { Broadsword: 4 },
      description: '',
    });
    expect(inputOf(draftOfSheet(saved), saved, { ...context, isGm: true }).heldExperience).toEqual({
      Broadsword: 2,
    });
  });

  it('leaves out empty and invalid values, and a skill named twice', () => {
    const saved = sheet();
    const d: SheetDraft = {
      ...draftOfSheet(saved),
      stats: { s1: '', s2: '1000' },
      skills: [
        { name: ' Dodge ', value: '40', experience: 'x', held: '' },
        { name: 'Dodge', value: '50', experience: '3', held: '' },
        { name: '', value: '3', experience: '', held: '' },
        { name: 'Jump', value: '1.5', experience: '', held: '' },
      ],
      total: '-1',
      locations: { l1: '', l2: 'x' },
      description: '  Scarred  ',
    };
    expect(inputOf(d, saved, context)).toEqual({
      stats: {},
      skills: { Dodge: 40 },
      hp: { total: null, locations: {} },
      description: 'Scarred',
    });
  });

  it("names the table only when it is not the campaign's first", () => {
    const saved = sheet();
    const d = { ...draftOfSheet(saved), tableId: 'beast', locations: { b1: '7' } };
    expect(inputOf(d, saved, context).hp).toEqual({
      total: 12,
      locations: { Legs: 7 },
      table: 'Beast',
    });
  });

  it('replaces the gear and the weapons only when the form or the sheet has some', () => {
    expect(inputOf(draftOfSheet(sheet()), sheet(), context)).not.toHaveProperty('gear');
    const armed = sheet({ gear: [dragonskin, sword] });
    const input = inputOf({ ...draftOfSheet(armed), gear: [], weapons: [] }, armed, context);
    expect(input.gear).toEqual([]);
    expect(input.weapons).toEqual([]);
  });
});

describe('resources', () => {
  const resource = (name: string, extra: Partial<Resource> = {}): Resource => ({
    id: name.toLowerCase(),
    name,
    max: null,
    formula: null,
    ownMax: false,
    pcsOnly: false,
    rest: null,
    restEmpties: false,
    everyone: false,
    ...extra,
  });
  const resources = [resource('Mana', { max: 10 }), resource('Slots', { ownMax: true })];
  const withResources: DraftContext = { ...context, resources };
  const saved = sheet({ resources: [{ id: 'mana', name: 'Mana', current: 7, max: 10 }] });

  it('open with what the sheet has, and save nothing that was not changed in the form', () => {
    const d = draftOfSheet(saved);
    expect(d.resources).toEqual({
      mana: { current: '7', max: '10', startCurrent: '7', startMax: '10' },
    });
    const input = inputOf(d, saved, withResources);
    expect(input.resources).toBeUndefined();
    expect(input.resourceMax).toBeUndefined();
  });

  it('save how much was typed, and an own maximum given or taken away', () => {
    const d = draftOfSheet(saved);
    const edited: SheetDraft = {
      ...d,
      resources: {
        ...d.resources,
        mana: { ...d.resources!['mana'], current: ' 3 ', max: '99' },
        slots: { current: '', max: '4', startCurrent: '', startMax: '' },
      },
    };
    const input = inputOf(edited, saved, withResources);
    // Mana's max is the campaign's, not the character's own: only how much it has is saved.
    expect(input.resources).toEqual({ Mana: 3 });
    expect(input.resourceMax).toEqual({ Slots: 4 });

    const taken = inputOf(
      { ...d, resources: { slots: { current: '2', max: '', startCurrent: '2', startMax: '4' } } },
      saved,
      withResources,
    );
    expect(taken.resourceMax).toEqual({ Slots: null });
    expect(taken.resources).toBeUndefined();
  });

  it('leave out an amount that is no number from 0 to 999', () => {
    const d = draftOfSheet(saved);
    const input = inputOf(
      { ...d, resources: { mana: { ...d.resources!['mana'], current: '1000' } } },
      saved,
      withResources,
    );
    expect(input.resources).toBeUndefined();
  });

  it("take a file's amounts and own maximums into the form, as changes", () => {
    const d = draftOfInput(
      {
        stats: {},
        skills: {},
        hp: { total: null, locations: {} },
        resources: { mana: 2 },
        resourceMax: { SLOTS: 3 },
      },
      draftOfSheet(saved),
      withResources,
    );
    expect(d.resources).toEqual({
      mana: { current: '2', max: '10', startCurrent: '7', startMax: '10' },
      slots: { current: '', max: '3', startCurrent: '', startMax: '' },
    });
    expect(
      draftOfInput({ stats: {}, skills: {}, hp: { total: null, locations: {} } }, d, withResources)
        .resources,
    ).toBe(d.resources);
  });
});

describe('attributes', () => {
  const fields = [
    { key: 'ras', label: 'Ras', choices: ['Alv', 'Dvärg'] },
    { key: 'titel', choices: [] },
  ];
  const withFields: DraftContext = { ...context, fields };

  it("open with the sheet's values, and are saved as every field the campaign has, empty ones left out", () => {
    const saved = sheet({ fields: { ras: 'Alv' } });
    const d = draftOfSheet(saved);
    expect(d.fields).toEqual({ ras: 'Alv' });

    expect(
      inputOf({ ...d, fields: { ras: 'Dvärg', titel: '  Hövding ' } }, saved, withFields).fields,
    ).toEqual({
      ras: 'Dvärg',
      titel: 'Hövding',
    });
    // emptied in the form, so taken away: the input still says what the fields are
    expect(inputOf({ ...d, fields: { ras: '' } }, saved, withFields).fields).toEqual({});
    // a campaign without fields leaves the sheet's as they are
    expect(inputOf(d, saved, context).fields).toBeUndefined();
  });

  it('leave out what is no number where the values are numbers, and keep a number as typed', () => {
    const saved = sheet({ fields: { syn: '+2' } });
    const numbers: DraftContext = { ...context, fields: [{ key: 'syn', type: 'NUMBER' }] };
    const typed = (syn: string) =>
      inputOf({ ...draftOfSheet(saved), fields: { syn } }, saved, numbers).fields;

    expect(typed(' +3 ')).toEqual({ syn: '+3' });
    expect(typed('0')).toEqual({ syn: '0' });
    expect(typed('bra')).toEqual({});
  });

  it("are taken from a file by the campaign's keys, ignoring case, or kept when the file has none", () => {
    const before = { ...draftOfSheet(sheet()), fields: { ras: 'Alv' } };
    const file = { stats: {}, skills: {}, hp: { total: null, locations: {} } };
    expect(
      draftOfInput({ ...file, fields: { RAS: 'Dvärg', yrke: 'Smed' } }, before, withFields).fields,
    ).toEqual({
      ras: 'Dvärg',
    });
    expect(draftOfInput(file, before, withFields).fields).toEqual({ ras: 'Alv' });
  });
});

describe('sheetOfDraft', () => {
  it('gives the form as a sheet, with the current HP at max', () => {
    const saved = sheet({ gear: [dragonskin] });
    const d = { ...draftOfSheet(saved), total: '15' };
    expect(sheetOfDraft(d, saved, context)).toEqual({
      ...saved,
      stats: [
        { statId: 's1', value: 14 },
        { statId: 's2', value: 9 },
      ],
      skills: [{ name: 'Broadsword', value: 55, experience: 4, heldExperience: null }],
      total: { max: 15, current: 15 },
      locations: [
        { locationId: 'l1', max: 4, current: 4, ap: 1 },
        { locationId: 'l2', max: 5, current: 5, ap: 0 },
      ],
      totalAp: 0,
      gear: [dragonskin],
      tableId: null,
      description: '',
    });
  });
});

describe('draftOfInput', () => {
  it('matches stats by abbreviation and locations by number or name, ignoring case', () => {
    const before = draftOfSheet(sheet());
    expect(
      draftOfInput(
        {
          stats: { str: 16 },
          skills: { Dodge: 40 },
          experience: { dodge: 3 },
          hp: { total: 15, locations: { '2': 7, head: 3 } },
        },
        before,
        context,
      ),
    ).toEqual({
      ...before,
      stats: { s1: '16', s2: '' },
      skills: [{ name: 'Dodge', value: '40', experience: '3', held: '' }],
      total: '15',
      locations: { l1: '3', l2: '7' },
      locationAp: { l1: '', l2: '' },
      tableId: 'humanoid',
    });
  });

  it("keeps what the form held back unless the file says, and what is left of a weapon's durability", () => {
    const before = draftOfSheet(sheet({ gear: [sword] }));
    const read = (heldExperience?: Record<string, number>) =>
      draftOfInput(
        {
          stats: {},
          skills: { broadsword: 60 },
          ...(heldExperience ? { heldExperience } : {}),
          hp: { total: null, locations: {} },
          weapons: [{ name: 'Sword', damage: '1D10', durability: 20 }],
        },
        before,
        context,
      );
    expect(read().skills[0].held).toBe('2');
    expect(read({ Broadsword: 5 }).skills[0].held).toBe('5');
    expect(read().weapons).toEqual([
      expect.objectContaining({ name: 'Sword', damage: '1D10', durability: 3, durabilityMax: 20 }),
    ]);
  });
});

describe('a sheet file as a sheet', () => {
  it('starts a character without values', () => {
    expect(emptySheet('x')).toEqual({
      characterId: 'x',
      tokenIds: ['x'],
      stats: [],
      skills: [],
      total: null,
      locations: [],
    });
  });

  it("is the campaign's sheet at full health, leaving out what the campaign has not", () => {
    const sheet = sheetOfInput(
      {
        stats: { str: 12, LUCK: 3 },
        skills: { Axe: 40 },
        hp: { total: 11, table: 'Beast', locations: { '1': 4, Tail: 2 }, locationAp: { Legs: 1 } },
        description: 'Grumpy',
      },
      'creature-1',
      context,
    );
    expect(sheet).toMatchObject({
      characterId: 'creature-1',
      tokenIds: ['creature-1'],
      stats: [{ statId: 's1', value: 12 }],
      skills: [{ name: 'Axe', value: 40, experience: 0, heldExperience: null }],
      total: { max: 11, current: 11 },
      locations: [{ locationId: 'b1', max: 4, current: 4, ap: 1 }],
      tableId: 'beast',
      description: 'Grumpy',
    });
    expect(sheet.values).toBeUndefined(); // the server works them out
  });

  it("keeps the hit points the input has where the campaign doesn't track them", () => {
    const untracked = { ...hitPoints, enabled: false, totalHpUsed: false, hitLocationsUsed: false };
    const sheet = sheetOfInput(
      { stats: {}, skills: {}, hp: { total: 11, locations: { Head: 3 } } },
      'creature-1',
      { ...context, hitPoints: untracked },
    );
    expect(sheet.total).toEqual({ max: 11, current: 11 });
    expect(sheet.locations).toEqual([{ locationId: 'l1', max: 3, current: 3, ap: 0 }]);
  });

  it('numbers the gear, which a file gives without ids, so the lists of the sheet tell the items apart', () => {
    const sheet = sheetOfInput(
      {
        stats: {},
        skills: {},
        hp: { total: null, locations: {} },
        weapons: [
          { name: 'Kortsvärd', damage: '1T6+1' },
          { name: 'Slunga', damage: '1T6' },
        ],
        gear: [{ name: 'Rope' }],
      },
      'sample-1',
      context,
    );
    expect(sheet.gear?.map((g) => [g.name, g.id])).toEqual([
      ['Rope', 'sample-1-gear-0'],
      ['Kortsvärd', 'sample-1-gear-1'],
      ['Slunga', 'sample-1-gear-2'],
    ]);
  });
});
