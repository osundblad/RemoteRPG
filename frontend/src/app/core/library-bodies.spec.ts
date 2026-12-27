import { describe, expect, it } from 'vitest';
import { formTableName } from './creature-form';
import { onlyRoll } from './hit-tables';
import {
  bodiesFor,
  bodyNamed,
  broughtText,
  campaignCopy,
  LibraryBody,
  libraryBodies,
} from './library-bodies';
import { CampaignTableProject, HitLocationTable, HitPoints } from './models';

const body = (name: string, from = 'Hästar'): string =>
  [
    'type: Hit locations',
    `${name}:`,
    '  die: 20',
    '  total hp box: 0,0,2,2',
    '  locations:',
    '    1:',
    `      name: ${from}`,
    '      rolls: 1-20',
    '',
  ].join('\n');

const projects: CampaignTableProject[] = [
  {
    id: 'p1',
    name: 'Drakar & Demoner',
    tables: ['skadebonus'],
    forms: [
      { name: 'kentaur.yaml', content: 'type: NPC\nhp:\n  table: Kentaurer\n' },
      { name: 'Kentaurer.yaml', content: body('Kentaurer') },
      { name: 'Trasig.yaml', content: body('Trasig').replace('rolls: 1-20', 'rolls: 1-30') },
      { name: 'notes.txt', content: body('Text') },
    ],
  },
  { id: 'p2', name: null, tables: [], forms: [] },
  {
    id: 'p3',
    name: 'Egna',
    tables: [],
    forms: [
      { name: 'kentaurer.yaml', content: body('KENTAURER', 'Annan') },
      { name: 'Serpent.yaml', content: body('Serpent') },
    ],
  },
];

const table = (name: string): HitLocationTable => ({
  id: `t-${name}`,
  name,
  rolls: onlyRoll(20),
  locations: [],
  totalBox: null,
  rollBox: null,
});

const campaign = (...names: string[]): HitPoints => ({
  enabled: true,
  totalHpUsed: false,
  hitLocationsUsed: true,
  tables: names.map(table),
  locationsReduceTotal: false,
});

describe('the hit location tables of linked table projects', () => {
  const bodies = libraryBodies(projects);

  it("reads a table that repeats its form's label", () => {
    const [type, ...table] = body('Hus', '*a').split('\n');
    const content = [type, 'labels: &a Tak', ...table].join('\n');
    const forms = [{ name: 'Hus.yaml', content }];
    const [read] = libraryBodies([{ id: 'p', name: 'P', tables: [], forms }]);
    expect(read.table.locations[0].name).toBe('Tak');
  });

  it('reads the other forms beside one that cannot be read or is very long', () => {
    const forms = [
      { name: 'odd.yaml', content: body('Odd', '{toString: 1}') },
      { name: 'long.yaml', content: `${body('Long')}#${' '.repeat(20_000)}` },
      { name: 'Kentaurer.yaml', content: body('Kentaurer') },
    ];
    const names = libraryBodies([{ id: 'p', name: 'P', tables: [], forms }]).map((b) => b.form);
    expect(names).toContain('Kentaurer.yaml');
    expect(names).not.toContain('long.yaml');
  });

  it('are the forms that hold one whole, in the projects order, a project gone left out', () => {
    expect(bodies.map((b) => `${b.project}: ${b.form} ${b.table.name}`)).toEqual([
      'Drakar & Demoner: Kentaurer.yaml Kentaurer',
      'Egna: kentaurer.yaml KENTAURER',
      'Egna: Serpent.yaml Serpent',
    ]);
  });

  it('are found by name, the first of a name used twice', () => {
    expect(bodyNamed(bodies, ' kentaurer ')?.project).toBe('Drakar & Demoner');
    expect(bodyNamed(bodies, 'Humanoid')).toBeNull();
    expect(bodyNamed(bodies, ' ')).toBeNull();
  });

  it('are brought along by creatures for the names the campaign has no table of, once each', () => {
    const brought = bodiesFor(
      ['Kentaurer', 'humanoid', 'Serpent', 'KENTAURER', '', 'Drake'],
      campaign('Humanoid'),
      bodies,
    );
    expect(brought.bring.map((b) => `${b.table.name} ${b.project}`)).toEqual([
      'Kentaurer Drakar & Demoner',
      'Serpent Egna',
    ]);
    expect(brought.none).toEqual(['Drake']);
    expect(brought.full).toEqual([]);
  });

  it('are left out, and told, past the tables a campaign may have', () => {
    const eleven = Array.from({ length: 11 }, (_, i) => `T${i}`);
    const brought = bodiesFor(['Kentaurer', 'Serpent'], campaign(...eleven), bodies);
    expect(brought.bring.map((b) => b.table.name)).toEqual(['Kentaurer']);
    expect(brought.full).toEqual(['Serpent']);
  });

  it('are copied without ids, with Total HP only where the campaign tracks it', () => {
    const kentaur = bodyNamed(bodies, 'Kentaurer')!.table;
    const withIds: HitLocationTable = {
      ...kentaur,
      id: 'x',
      name: ' Kentaurer ',
      locations: kentaur.locations.map((l) => ({ ...l, id: 'l' })),
    };
    expect(campaignCopy(withIds, campaign())).toEqual({
      ...kentaur,
      id: null,
      totalBox: null,
    });
    expect(campaignCopy(withIds, { ...campaign(), totalHpUsed: true }).totalBox).toEqual({
      x: 0,
      y: 0,
      w: 2,
      h: 2,
    });
  });

  it('are named in a notice with their projects', () => {
    const [kentaur, , serpent] = bodies;
    expect(broughtText([])).toBe('');
    expect(broughtText([kentaur])).toBe(
      'with the hit location table Kentaurer (from Drakar & Demoner)',
    );
    expect(broughtText([kentaur, serpent] as LibraryBody[])).toBe(
      'with the hit location tables Kentaurer and Serpent (from Drakar & Demoner, Egna)',
    );
  });
});

describe('the hit location table a creature form names', () => {
  it('is the plain name under hp, trimmed', () => {
    expect(formTableName('type: NPC\nhp:\n  total: ${3T6}\n  table:  Kentaurer \n')).toBe(
      'Kentaurer',
    );
  });

  it('is none for a form naming none, a name it rolls, or a form that cannot be read', () => {
    expect(formTableName('type: NPC\nname: Orch\n')).toBe('');
    expect(formTableName('type: NPC\nhp:\n  table: $[kroppar]\n')).toBe('');
    expect(formTableName('hp: [')).toBe('');
  });
});
