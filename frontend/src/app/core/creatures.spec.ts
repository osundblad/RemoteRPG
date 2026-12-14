import { describe, expect, it } from 'vitest';
import {
  copyOf,
  creatureChoices,
  creatureFrom,
  creatureMisfits,
  creatureNamed,
  creatureSummary,
  endsInNumber,
  failedSpread,
  formChoices,
  formLabel,
  formTitle,
  freshSheet,
  libraryName,
  npcForms,
  rangeText,
  sameForm,
  SpreadContext,
  spreadOf,
  typedCreatureName,
} from './creatures';
import { CampaignStat, CampaignTableProject, Creature, HitPoints, SheetInput } from './models';

const empty: SheetInput = { stats: {}, skills: {}, hp: { total: null, locations: {} } };

function creature(name: string, id: string | null = name, more: Partial<Creature> = {}): Creature {
  return {
    id,
    name,
    form: '',
    description: null,
    size: 1,
    color: '#123456',
    imageId: null,
    source: null,
    ...more,
  };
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
  it('read what the server leaves out as missing, and a missing size as one square', () => {
    const raw = {
      id: 'c1',
      name: 'Orc',
      form: null,
      description: '',
      size: null,
      color: '#000000',
      imageId: undefined,
    } as unknown as Creature;
    expect(creatureFrom(raw)).toEqual({
      id: 'c1',
      name: 'Orc',
      form: '',
      description: null,
      size: 1,
      color: '#000000',
      imageId: null,
      source: null,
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
    const names = (typed: string, recent?: string[]) =>
      creatureChoices(library, typed, recent).map((c) => c.item.name);
    expect(names('')).toEqual(['Cave troll', 'Orc', 'Troll', 'Wolf']);
    expect(names(' ', ['Wolf', 'Orc'])).toEqual(['Wolf', 'Orc', 'Cave troll', 'Troll']);
    expect(names('TROLL [1-3]')).toEqual(['Troll', 'Cave troll']);
    expect(names('dragon')).toEqual([]);
  });

  it('find creatures by the name their form gives, then by their form, saying which line of it', () => {
    const library = [
      creature('Grottroll', 'c1', {
        form: 'type: NPC\nname: Troll\ndescription: |\n  **Stenfolk** – s. 40\n',
      }),
      creature('Vätte', 'c2', { form: 'type: NPC\ndescription: |\n  **Svartfolk** – s. 54\n' }),
    ];
    expect(creatureChoices(library, 'troll')).toEqual([{ item: library[0], rank: 0, line: null }]);
    expect(creatureChoices(library, 'svartfolk')).toEqual([
      { item: library[1], rank: 2, line: 'Svartfolk – s. 54' },
    ]);
    expect(creatureChoices(library, 'folk').map((c) => c.item.name)).toEqual([
      'Grottroll',
      'Vätte',
    ]);
  });

  it("find creatures and forms by their form's labels, and with label: only those carrying one", () => {
    const library = [
      creature('Halvalv', 'c1', { form: 'type: NPC\nlabels: [Människor, Älvfolk]\n' }),
      creature('Vätte', 'c2', { form: 'type: NPC\nlabels: [Svartfolk]\n' }),
    ];
    expect(creatureChoices(library, 'människa')).toEqual([
      { item: library[0], rank: 1, line: 'Label: Människor' },
    ]);
    // Where the field is also a name, label: is a word like any.
    expect(creatureChoices(library, 'label:svartfolk')).toEqual([]);
    expect(
      creatureChoices(library, 'label:svartfolk', [], { operators: true }).map((c) => c.item.name),
    ).toEqual(['Vätte']);

    const forms = npcForms([
      {
        id: 'p1',
        name: 'Monsterbok',
        tables: [],
        forms: [
          { name: 'vätte.yaml', content: 'type: NPC\nname: Vätte\nlabels: [Svartfolk]\n' },
          { name: 'troll.yaml', content: 'type: NPC\nname: Troll\nlabels: [Stenfolk]\n' },
        ],
      },
    ]);
    expect(formChoices(forms, 'svartfolk').map((f) => [f.item.label, f.line])).toEqual([
      ['vätte', 'Label: Svartfolk'],
    ]);
    expect(
      formChoices(forms, 'label:stenfolk', { operators: true }).map((f) => f.item.label),
    ).toEqual(['troll']);
  });

  describe('spread', () => {
    const context: SpreadContext = { stats, hitPoints, fields: [] };

    it('give the range of HP and weapons the rolls gave, and what the campaign lacks', () => {
      const spread = spreadOf(
        [
          'name: Gorbag\nstats:\n  STR: 12\n  LUCK: 3\nhp:\n  total: 9\nskills:\n  Axe: 40\n',
          'hp:\n  total: 14\nweapons:\n  Axe: { damage: 1T8 }\n  Bow: { damage: 1T6 }\n',
          'hp:\n  total: 11\n',
        ],
        context,
      );
      expect(spread).toEqual({
        hp: [9, 14],
        weapons: [0, 2],
        skills: 1,
        name: 'Gorbag',
        misfits: ['LUCK'],
        problem: null,
      });
    });

    it('say why the rolls are no sheet', () => {
      expect(spreadOf(['stats: [\n'], context).problem).toMatch(/^It rolls no sheet: /);
      expect(spreadOf([], context).problem).toBe('It rolled nothing.');
      expect(failedSpread('Line 3: No table x').problem).toBe('Line 3: No table x');
    });

    it('show a range, or one number when both ends are the same', () => {
      expect(rangeText([9, 14])).toBe('9–14');
      expect(rangeText([3, 3])).toBe('3');
    });

    it('sum a creature up by its size when it is not one square, its HP, weapons and skills', () => {
      const fixed = spreadOf(
        ['hp:\n  total: 18\nskills:\n  Axe: 40\n  Dodge: 30\nweapons:\n  Axe: { damage: 1d8 }\n'],
        context,
      );
      expect(creatureSummary(creature('Ogre', 'o', { size: 2 }), fixed)).toBe(
        '2×2 · HP 18 · 1 weapon · 2 skills',
      );
      const rat = spreadOf(['skills:\n  Bite: 20\nweapons:\n  a: {}\n  b: {}\n'], context);
      expect(creatureSummary(creature('Rat', 'r', { size: 0.5 }), rat)).toBe(
        '½ square · 2 weapons · 1 skill',
      );
      expect(creatureSummary(creature('Ghost'), spreadOf([''], context))).toBe('No sheet values');
    });

    it('sum up a creature with dice by the ranges of its rolls, without its skills', () => {
      const orc = creature('Orc', 'o', { form: 'hp:\n  total: ${3T6}\n' });
      const spread = {
        ...failedSpread(''),
        problem: null,
        hp: [9, 14] as const,
        weapons: [1, 2] as const,
        skills: 4,
      };
      expect(creatureSummary(orc, spread)).toBe('HP 9–14 · 1–2 weapons');
      // Until its rolls are back, or when it can't be rolled.
      expect(creatureSummary(orc, undefined)).toBe('rolled each time');
      expect(creatureSummary({ ...orc, size: 2 }, failedSpread('broken'))).toBe(
        '2×2 · rolled each time',
      );
      expect(creatureSummary(creature('Plain', 'p', { size: 3 }), undefined)).toBe('3×3');
    });
  });

  it('give the NPCs added a sheet without experience, the rest as it is', () => {
    const sheet: SheetInput = {
      ...empty,
      skills: { Axe: 40 },
      experience: { Axe: 2 },
      heldExperience: { Axe: 1 },
      description: 'Grumpy',
    };
    expect(freshSheet(sheet)).toEqual({ ...empty, skills: { Axe: 40 }, description: 'Grumpy' });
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
        {
          form: orch,
          project: 'Drakar & Demoner',
          label: 'orch normal',
          rolledName: 'Orch',
          content: projects[0].forms[0].content,
        },
        {
          form: { projectId: 'p1', name: 'bandit.yaml' },
          project: 'Drakar & Demoner',
          label: 'bandit',
          rolledName: null,
          content: projects[0].forms[1].content,
        },
        {
          form: { projectId: 'p1', name: 'guard.yaml' },
          project: 'Drakar & Demoner',
          label: 'guard',
          rolledName: 'Vakt',
          content: projects[0].forms[4].content,
        },
        {
          form: { projectId: 'p3', name: 'troll.yml' },
          project: 'Husregler',
          label: 'troll',
          rolledName: null,
          content: projects[2].forms[0].content,
        },
      ]);
      expect(npcForms(projects).map(formTitle)).toEqual(['Orch', 'bandit', 'Vakt', 'troll']);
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

    it('offer the forms whose label or rolled name holds what is typed, then those whose text does', () => {
      const forms = npcForms(projects);
      const labels = (typed: string) => formChoices(forms, typed).map((f) => f.item.label);
      expect(labels('')).toEqual(['bandit', 'orch normal', 'troll', 'guard']);
      expect(labels('ORCH')).toEqual(['orch normal']);
      expect(labels('vak')).toEqual(['guard']);
      expect(labels('orch [2-4]')).toEqual(['orch normal']);
      expect(formChoices(forms, 'sty')).toEqual([{ item: forms[0], rank: 2, line: 'STY: ${3T6}' }]);
      expect(labels('a')).toEqual(['bandit', 'orch normal', 'guard', 'troll']);
    });

    it('find the creature copied from a form', () => {
      const [orchForm, bandit] = npcForms(projects);
      const library = [creature('Orch', 'c1', { source: orch }), creature('Troll')];
      expect(copyOf(orchForm, library)?.id).toBe('c1');
      expect(copyOf(bandit, library)).toBeUndefined();
    });
  });
});
