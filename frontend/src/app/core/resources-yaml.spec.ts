import { describe, expect, it } from 'vitest';
import { campaignSettingsFromYaml, campaignSettingsToYaml } from './campaign-settings-yaml';
import { DEFAULT_TESTS, Resource, Rest } from './models';
import { DEFAULT_DISTANCES } from './models/distances';
import { matchedResources, readResources, readRests, resourcesEntry } from './resources-yaml';

const HIT_POINTS = {
  enabled: false,
  totalHpUsed: false,
  hitLocationsUsed: false,
  tables: [],
  locationsReduceTotal: false,
};

function resource(name: string, change: Partial<Resource> = {}): Resource {
  return {
    id: null,
    name,
    max: null,
    formula: null,
    ownMax: false,
    pcsOnly: false,
    rest: null,
    restEmpties: false,
    everyone: false,
    ...change,
  };
}

const RESTS: Rest[] = [
  { name: 'Short rest', heals: false },
  { name: 'Long rest', heals: true },
];

const RESOURCES: Resource[] = [
  resource('Magic points', { formula: '$POW', rest: 'Short rest' }),
  resource('Spell slots 1st', { ownMax: true, rest: 'Long rest' }),
  resource('Death saves failed', {
    max: 3,
    pcsOnly: true,
    rest: 'Long rest',
    restEmpties: true,
  }),
  resource('Inspiration', { max: 1, pcsOnly: true, everyone: true }),
  resource('Arrows'),
];

function toYaml(resources: readonly Resource[], rests: readonly Rest[]): string {
  return campaignSettingsToYaml(
    [],
    [],
    [],
    HIT_POINTS,
    false,
    'CHEVRON',
    [],
    [],
    null,
    null,
    [],
    null,
    DEFAULT_TESTS,
    DEFAULT_DISTANCES,
    resources,
    rests,
  );
}

describe('resources in a settings file', () => {
  it('writes each resource and rest on a line of its own, keyed by name', () => {
    const text = toYaml(RESOURCES, RESTS);

    expect(text).toContain(
      [
        'resources:',
        '  Magic points: { max: $POW, rest: Short rest }',
        '  Spell slots 1st: { max: own, rest: Long rest }',
        '  Death saves failed: { max: 3, for: pcs, rest: Long rest, counts up: true }',
        '  Inspiration: { max: 1, for: pcs, everyone sees it: true }',
        '  Arrows:',
        'rests:',
        '  Short rest:',
        '  Long rest: { heals: true }',
      ].join('\n'),
    );
  });

  it('reads back what it wrote', () => {
    const read = campaignSettingsFromYaml(toYaml(RESOURCES, RESTS), []);
    expect(read.ok && read.resources).toEqual(RESOURCES);
    expect(read.ok && read.rests).toEqual(RESTS);
    expect(read.ok && read.ignored).toEqual([]);
  });

  it('leaves both out of a campaign without resources and with the one plain Rest', () => {
    const text = toYaml([], [{ name: 'Rest', heals: false }]);
    expect(text).not.toContain('resources');
    expect(text).not.toContain('rests');
    const read = campaignSettingsFromYaml(text, []);
    expect(read.ok && read.resources).toEqual([]);
    expect(read.ok && read.rests).toEqual([{ name: 'Rest', heals: false }]);
  });

  it('writes the rests of a campaign that renamed its one', () => {
    expect(resourcesEntry([], [{ name: 'New session', heals: false }]).rests).toEqual(
      new Map([['New session', null]]),
    );
  });
});

describe('readRests', () => {
  it('leaves out what it cannot use, and has the plain Rest without any', () => {
    const ignored: string[] = [];
    expect(
      readRests(
        {
          Nap: null,
          nap: null,
          [`${'x'.repeat(31)}`]: null,
          Night: { heals: 'yes', snack: true },
          Week: 3,
        },
        ignored,
      ),
    ).toEqual([
      { name: 'Nap', heals: false },
      { name: 'Night', heals: false },
    ]);
    expect(ignored).toEqual([
      'rest nap',
      `rest ${'x'.repeat(31)}`,
      'rest Night snack',
      'rest Night heals yes',
      'rest Week 3',
    ]);
    expect(readRests('Long rest', ignored)).toEqual([{ name: 'Rest', heals: false }]);
    expect(ignored.at(-1)).toBe('rests');
    expect(readRests({}, [])).toEqual([{ name: 'Rest', heals: false }]);
  });

  it('keeps no more rests than the server allows', () => {
    const ignored: string[] = [];
    const rests = readRests(
      Object.fromEntries(['A', 'B', 'C', 'D', 'E', 'F'].map((n) => [n, null])),
      ignored,
    );
    expect(rests.map((r) => r.name)).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(ignored).toEqual(['rest F']);
  });
});

describe('readResources', () => {
  it('leaves out a resource it cannot use, and what it cannot use of one it can', () => {
    const ignored: string[] = [];
    const resources = readResources(
      {
        Luck: { max: 1000 },
        Ki: { max: '  ', rest: 'Nap' },
        Mana: { max: 'OWN', for: 'monsters', rest: 'long REST', colour: 'blue' },
        mana: { max: 3 },
        Arrows: 'plenty',
      },
      RESTS,
      ignored,
    );

    expect(resources).toEqual([resource('Mana', { ownMax: true, rest: 'Long rest' })]);
    expect(ignored).toEqual([
      'resource Luck max 1000',
      'resource Ki max   ',
      'resource Mana colour',
      'resource Mana for monsters',
      'resource mana',
      'resource Arrows plenty',
    ]);
  });

  it('names an unknown rest and keeps the resource, coming back on nothing', () => {
    const ignored: string[] = [];
    expect(readResources({ Ki: { max: 2, rest: 'Nap' } }, RESTS, ignored)).toEqual([
      resource('Ki', { max: 2 }),
    ]);
    expect(ignored).toEqual(['resource Ki rest Nap']);
  });

  it('keeps no more resources than the server allows', () => {
    const ignored: string[] = [];
    const file = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`R${i}`, null]));
    expect(readResources(file, RESTS, ignored)).toHaveLength(20);
    expect(ignored).toEqual(['resource R20']);
    expect(readResources([1, 2], RESTS, ignored)).toEqual([]);
    expect(ignored.at(-1)).toBe('resources');
  });
});

describe('matchedResources', () => {
  it("gives a read resource the campaign's id of the same name, so sheets keep what they have", () => {
    const current = [{ ...resource('Magic points'), id: 'mp' }];
    expect(
      matchedResources([resource('MAGIC POINTS'), resource('Luck')], current).map((r) => r.id),
    ).toEqual(['mp', null]);
  });
});
