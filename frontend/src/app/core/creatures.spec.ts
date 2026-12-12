import { describe, expect, it } from 'vitest';
import {
  creatureChoices,
  creatureFrom,
  creatureMisfits,
  creatureNamed,
  creatureSheet,
  creatureSummary,
  endsInNumber,
  formChoices,
  formLabel,
  libraryName,
  npcForms,
  sameForm,
  typedCreatureName,
} from './creatures';
import { CampaignStat, CampaignTableProject, Creature, HitPoints, SheetInput } from './models';

const empty: SheetInput = { stats: {}, skills: {}, hp: { total: null, locations: {} } };

function creature(name: string, id: string | null = name, more: Partial<Creature> = {}): Creature {
  return { id, name, sheet: empty, size: 1, color: '#123456', imageId: null, form: null, ...more };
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
      form: null,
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

  describe('rolled from forms', () => {
    const orch = { projectId: 'p1', name: 'orch normal.yaml' };
    const projects: CampaignTableProject[] = [
      {
        id: 'p1',
        name: 'Drakar & Demoner',
        tables: ['skadebonus'],
        forms: [
          { name: 'orch normal.yaml', content: 'type: NPC\nname: Orch\nstats:\n  STY: ${3T6}\n' },
          { name: 'bandit.yaml', content: '# A bandit\ntype: NPC\nname: "${$[namn]}"\n' },
          { name: 'hero.yaml', content: 'type: PC\nname: Hero\n' },
          { name: 'loot.txt', content: 'Gold: ${2T6}\n' },
          { name: 'guard.yaml', content: "type: NPC\nname: 'Vakt'\n" },
        ],
      },
      { id: 'p2', name: null, tables: [], forms: [] },
      {
        id: 'p3',
        name: 'Husregler',
        tables: [],
        forms: [{ name: 'troll.yml', content: 'type: NPC\nstats: {}\n' }],
      },
    ];

    it("offer the NPC forms of the campaign's projects, with the name they give as plain text", () => {
      expect(npcForms(projects)).toEqual([
        { form: orch, project: 'Drakar & Demoner', label: 'orch normal', rolledName: 'Orch' },
        {
          form: { projectId: 'p1', name: 'bandit.yaml' },
          project: 'Drakar & Demoner',
          label: 'bandit',
          rolledName: null,
        },
        {
          form: { projectId: 'p1', name: 'guard.yaml' },
          project: 'Drakar & Demoner',
          label: 'guard',
          rolledName: 'Vakt',
        },
        {
          form: { projectId: 'p3', name: 'troll.yml' },
          project: 'Husregler',
          label: 'troll',
          rolledName: null,
        },
      ]);
      expect(formLabel('orch normal.yaml')).toBe('orch normal');
      expect(formLabel('guard')).toBe('guard');
    });

    it('tell the same form by project and name', () => {
      expect(sameForm(orch, { ...orch })).toBe(true);
      expect(sameForm(orch, { ...orch, projectId: 'p3' })).toBe(false);
      expect(sameForm(orch, { ...orch, name: 'orch ledare.yaml' })).toBe(false);
      expect(sameForm(orch, null)).toBe(false);
      expect(sameForm(null, null)).toBe(false);
    });

    it('offer the forms no creature rolls, whose label or rolled name holds what is typed', () => {
      const forms = npcForms(projects);
      const labels = (typed: string, creatures: Creature[] = []) =>
        formChoices(forms, creatures, typed).map((f) => f.label);
      expect(labels('')).toEqual(['orch normal', 'bandit', 'guard', 'troll']);
      expect(labels('ORCH')).toEqual(['orch normal']);
      expect(labels('vak')).toEqual(['guard']);
      expect(labels('orch [2-4]')).toEqual(['orch normal']);
      expect(labels('', [creature('Orch', 'c1', { form: orch })])).toEqual([
        'bandit',
        'guard',
        'troll',
      ]);
    });

    it('sum up a creature that rolls a form by its size and form', () => {
      expect(creatureSummary(creature('Orch', 'c1', { form: orch }))).toBe('rolls orch normal');
      expect(creatureSummary(creature('Orch', 'c1', { form: orch, size: 2 }))).toBe(
        '2×2 · rolls orch normal',
      );
      expect(creatureFrom({ ...creature('Orch'), form: orch }).form).toEqual(orch);
    });
  });
});
