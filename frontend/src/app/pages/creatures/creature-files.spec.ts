import { describe, expect, it } from 'vitest';
import { readZipBytes } from '../../core/gear-files';
import { Creature, HitPoints } from '../../core/models';
import { zip } from '../../objects/zip-writer';
import {
  creatureArchive,
  CreatureContext,
  creatureYaml,
  readCreatureFiles,
} from './creature-files';

const utf8 = new TextEncoder();

const hitPoints: HitPoints = {
  enabled: true,
  totalHpUsed: true,
  hitLocationsUsed: false,
  tables: [],
  locationsReduceTotal: false,
};

const context: CreatureContext = {
  stats: [{ id: 's1', name: 'Strength', abbreviation: 'STR' }],
  skills: [],
  hitPoints,
  fields: [],
  isGm: true,
};

const orc: Creature = {
  id: 'c1',
  name: 'Orc',
  sheet: { stats: { STR: 12 }, skills: { Axe: 40 }, hp: { total: 11, locations: {} } },
  size: 2,
  color: '#556b2f',
  imageId: 'img-orc',
  form: null,
};

const file = (name: string, text: string) => ({ name, bytes: utf8.encode(text) });

describe('creature files', () => {
  it('read a sheet file as a creature named without its number, with its look', async () => {
    const read = await readCreatureFiles([
      file(
        'orc.yaml',
        'type: NPC\nname: Orc 3\nsize: 2\ncolor: "#556B2F"\nstats:\n  STR: 12\n' +
          'skills:\n  Axe: { value: 40, experience: 2, held: 1 }\n',
      ),
      file('Cave troll.yml', 'type: PC\nstats:\n  STR: 20\n'),
    ]);
    expect(read).toEqual({
      creatures: [
        {
          name: 'Orc',
          // Without the experience: the NPCs added from a creature start without any.
          sheet: { stats: { STR: 12 }, skills: { Axe: 40 }, hp: { total: null, locations: {} } },
          size: 2,
          color: '#556b2f',
          picture: null,
          form: null,
        },
        {
          name: 'Cave troll',
          sheet: { stats: { STR: 20 }, skills: {}, hp: { total: null, locations: {} } },
          size: null,
          color: null,
          picture: null,
          form: null,
        },
      ],
      ignored: [],
      problems: [],
    });
  });

  it('name what they leave out after the creature, and the files they cannot read', async () => {
    const read = await readCreatureFiles([
      file('rat.yaml', 'name: Rat\nsize: 7\npicture: Rat.png\nspells: []\n'),
      file('notes.txt', 'hello'),
      file('broken.yaml', '- a list'),
      file('bad.zip', 'not a zip'),
    ]);
    expect(read.creatures.map((c) => c.name)).toEqual(['Rat']);
    expect(read.ignored).toEqual([
      'Rat: picture Rat.png (not beside it)',
      'Rat: spells',
      'Rat: size 7',
    ]);
    expect(read.problems).toEqual([
      'notes.txt: not a sheet file (YAML) or a ZIP archive of them',
      'broken.yaml: The file must list type, name, stats, skills and hp.',
      'bad.zip: Not a ZIP archive',
    ]);
  });

  it('read an archive of sheet files with the pictures they name beside them, in their folder or elsewhere', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    const gif = new Uint8Array([0x47, 0x49, 0x46, 9]);
    const archive = zip([
      { path: 'beasts/Wolf.yaml', data: utf8.encode('name: Wolf\npicture: wolf.PNG\n') },
      { path: 'beasts/wolf.PNG', data: png },
      { path: 'Bat.yaml', data: utf8.encode('name: Bat\npicture: pictures/bat.gif\n') },
      { path: 'art/BAT.GIF', data: gif },
      { path: 'Imp.yaml', data: utf8.encode('name: Imp\npicture: Imp.bmp\n') },
      { path: 'readme.md', data: utf8.encode('# Beasts') },
    ]);
    const read = await readCreatureFiles([{ name: 'beasts.zip', bytes: archive }]);
    expect(read.creatures.map((c) => [c.name, c.picture?.name, c.picture?.type])).toEqual([
      ['Wolf', 'wolf.PNG', 'image/png'],
      ['Bat', 'bat.gif', 'image/gif'],
      ['Imp', undefined, undefined],
    ]);
    expect([...read.creatures[0].picture!.bytes]).toEqual([...png]);
    expect([...read.creatures[1].picture!.bytes]).toEqual([...gif]);
    expect(read.ignored).toEqual(['Imp: picture Imp.bmp (not a PNG, JPEG, GIF or WebP)']);
    expect(read.problems).toEqual([]);

    const broken = zip([{ path: 'x.yaml', data: utf8.encode('[') }]);
    expect((await readCreatureFiles([{ name: 'x.zip', bytes: broken }])).problems).toEqual([
      expect.stringMatching(/^x\.zip: x\.yaml: /),
    ]);
  });

  it('write a creature as an NPC sheet file of the campaign, with its size and color, and its picture when given', () => {
    const text = creatureYaml(orc, context);
    expect(text).toContain('type: NPC\nname: Orc\nsize: 2\ncolor: "#556b2f"\n');
    expect(text).toContain('STR: 12');
    expect(text).toContain('Axe: 40');
    expect(text).not.toContain('picture');
    expect(creatureYaml(orc, context, 'Orc.png')).toContain('color: "#556b2f"\npicture: Orc.png\n');
  });

  it('write and read the name of the form a creature rolls, which is not left out', async () => {
    const orch: Creature = {
      ...orc,
      name: 'Orch',
      sheet: { stats: {}, skills: {}, hp: { total: null, locations: {} } },
      form: { projectId: 'p1', name: 'orch normal.yaml' },
    };
    const text = creatureYaml(orch, context);
    expect(text).toMatch(/\nform: "orch normal.yaml"\n$/);
    expect(creatureYaml(orc, context)).not.toContain('form');

    const read = await readCreatureFiles([
      file('orch.yaml', text),
      file('troll.yaml', "type: NPC\nname: Troll\nform: 'troll'\n"),
    ]);
    expect(read.creatures.map((c) => [c.name, c.form])).toEqual([
      ['Orch', 'orch normal.yaml'],
      ['Troll', 'troll'],
    ]);
    expect(read.ignored).toEqual([]);
  });

  it('write the library as an archive that reads back as the same creatures, with their pictures', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 7]);
    const creatures: Creature[] = [
      orc,
      { ...orc, id: 'c2', name: 'Orc?', imageId: null, size: 1 },
      { ...orc, id: 'c3', name: 'Orc*', imageId: 'img-gone' }, // the same file name once made safe
    ];
    const archive = creatureArchive(
      creatures,
      context,
      new Map([['img-orc', { bytes: png, type: 'image/png' }]]),
    );
    expect([...(await readZipBytes(archive)).keys()]).toEqual([
      'Orc.yaml',
      'Orc.png',
      'Orc_.yaml',
      'Orc_ (2).yaml',
    ]);
    const read = await readCreatureFiles([{ name: 'library.zip', bytes: archive }]);
    expect(read.problems).toEqual([]);
    expect(read.ignored).toEqual([]);
    expect(read.creatures.map((c) => [c.name, c.size, c.color, c.picture?.name])).toEqual([
      ['Orc', 2, '#556b2f', 'Orc.png'],
      ['Orc?', null, '#556b2f', undefined],
      ['Orc*', 2, '#556b2f', undefined],
    ]);
    expect(read.creatures[0].sheet).toMatchObject(orc.sheet);
    expect([...read.creatures[0].picture!.bytes]).toEqual([...png]);
  });
});
