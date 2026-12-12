import { describe, expect, it } from 'vitest';
import {
  creatureChoices,
  creatureFrom,
  creatureMisfits,
  creatureNamed,
  creatureSheet,
  creatureSummary,
  endsInNumber,
  libraryName,
  typedCreatureName,
} from './creatures';
import { CampaignStat, Creature, HitPoints, SheetInput } from './models';

const empty: SheetInput = { stats: {}, skills: {}, hp: { total: null, locations: {} } };

function creature(name: string, id: string | null = name, more: Partial<Creature> = {}): Creature {
  return { id, name, sheet: empty, size: 1, color: '#123456', imageId: null, ...more };
}

const stats: CampaignStat[] = [{ id: 's1', name: 'Strength', abbreviation: 'STR' }];
const hitPoints: HitPoints = {
  enabled: true,
  totalHpUsed: true,
  hitLocationsUsed: true,
  tables: [
    {
      id: 'humanoid',
      name: 'Humanoid',
      rolls: [{ name: 'Melee', die: 20 }],
      locations: [{ id: 'l1', number: 1, name: 'Leg', rolls: [{ from: 1, to: 20 }], box: null }],
      totalBox: null,
    },
  ],
  locationsReduceTotal: false,
};

describe('creatures', () => {
  it('read what the server leaves out of a sheet as missing, and a missing size as one square', () => {
    const raw = {
      id: 'c1',
      name: 'Orc',
      sheet: {
        stats: null,
        skills: { Axe: 40 },
        hp: { total: 12, locations: null, table: null },
        description: null,
        gear: null,
      },
      size: null,
      color: '#000000',
      imageId: undefined,
    } as unknown as Creature;
    expect(creatureFrom(raw)).toEqual({
      id: 'c1',
      name: 'Orc',
      sheet: { stats: {}, skills: { Axe: 40 }, hp: { total: 12, locations: {} } },
      size: 1,
      color: '#000000',
      imageId: null,
    });
  });

  it('tell a numbered name, whose NPCs could not be numbered after it, from one with digits in it', () => {
    expect(['Orc 2', 'Orc  12', 'Guard 0', ' Orc 3 '].map(endsInNumber)).toEqual([
      true,
      true,
      true,
      true,
    ]);
    expect(['R2D2', 'Orc2', '2 Orcs', '7', 'Orc'].map(endsInNumber)).toEqual([
      false,
      false,
      false,
      false,
      false,
    ]);
  });

  it('name a creature after a token without its number, and what is typed without its range', () => {
    expect(libraryName(' Orc 3 ')).toBe('Orc');
    expect(libraryName('Cave troll')).toBe('Cave troll');
    expect(libraryName('7')).toBe('7');
    expect(typedCreatureName('Orc [2-5]')).toBe('Orc');
    expect(typedCreatureName('Orc [!2-5] guard')).toBe('Orc guard');
    expect(typedCreatureName('  Orc ')).toBe('Orc');
  });

  it('find a creature by name, ignoring case and spaces around it', () => {
    const library = [creature('Orc'), creature('Cave troll')];
    expect(creatureNamed(library, ' cave TROLL ')?.id).toBe('Cave troll');
    expect(creatureNamed(library, 'Troll')).toBeUndefined();
    expect(creatureNamed(library, '  ')).toBeUndefined();
  });

  it('offer those used lately first with nothing typed, else the names holding the text, those starting with it first', () => {
    const library = [creature('Wolf'), creature('Cave troll'), creature('Orc'), creature('Troll')];
    expect(creatureChoices(library, '').map((c) => c.name)).toEqual([
      'Cave troll',
      'Orc',
      'Troll',
      'Wolf',
    ]);
    expect(creatureChoices(library, ' ', ['Wolf', 'Orc']).map((c) => c.name)).toEqual([
      'Wolf',
      'Orc',
      'Cave troll',
      'Troll',
    ]);
    expect(creatureChoices(library, 'TROLL [1-3]').map((c) => c.name)).toEqual([
      'Troll',
      'Cave troll',
    ]);
    expect(creatureChoices(library, 'dragon')).toEqual([]);
  });

  it('sum a creature up by its size when it is not one square, its HP, weapons and skills', () => {
    const armed: SheetInput = {
      ...empty,
      skills: { Axe: 40, Dodge: 30 },
      hp: { total: 18, locations: {} },
      weapons: [{ name: 'Axe', damage: '1d8' }],
    };
    expect(creatureSummary(creature('Ogre', 'o', { size: 2, sheet: armed }))).toBe(
      '2×2 · HP 18 · 1 weapon · 2 skills',
    );
    expect(
      creatureSummary(
        creature('Rat', 'r', {
          size: 0.5,
          sheet: { ...empty, skills: { Bite: 20 }, weapons: [{ name: 'a' }, { name: 'b' }] },
        }),
      ),
    ).toBe('½ square · 2 weapons · 1 skill');
    expect(creatureSummary(creature('Ghost'))).toBe('No sheet values');
  });

  it('keep a sheet without its experience, the rest as it is', () => {
    const sheet: SheetInput = {
      ...empty,
      skills: { Axe: 40 },
      experience: { Axe: 2 },
      heldExperience: { Axe: 1 },
      description: 'Grumpy',
    };
    expect(creatureSheet(sheet)).toEqual({ ...empty, skills: { Axe: 40 }, description: 'Grumpy' });
    expect(sheet.experience).toEqual({ Axe: 2 }); // the sheet given is left as it was
  });

  it("name what of a creature's sheet the campaign does not have", () => {
    const sheet: SheetInput = {
      stats: { STR: 12, LUCK: 3 },
      skills: { Axe: 40 },
      hp: { total: 10, locations: { '1': 4, Tail: 2 } },
    };
    expect(creatureMisfits(sheet, stats, hitPoints, [])).toEqual(['LUCK', 'Tail']);
    expect(
      creatureMisfits({ ...sheet, hp: { ...sheet.hp, table: 'Bird' } }, stats, hitPoints, []),
    ).toEqual(['table Bird', 'LUCK', 'Tail']);
    expect(creatureMisfits({ ...empty, stats: { str: 1 } }, stats, hitPoints, [])).toEqual([]);
  });
});
