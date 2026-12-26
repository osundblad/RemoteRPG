import { describe, expect, it } from 'vitest';
import { deflatedZip } from '../../../testing/zip';
import { readZipBytes } from '../../core/zip-reader';
import { Creature } from '../../core/models';
import { zip } from '../../objects/zip-writer';
import { creatureArchive, creatureYaml, readCreatureFiles } from './creature-files';

const utf8 = new TextEncoder();

const orc: Creature = {
  id: 'c1',
  name: 'Orc',
  form: 'stats:\n  STR: ${3T6}\nskills:\n  Axe: 40\nhp:\n  total: 11\n',
  description: null,
  size: 2,
  color: '#556b2f',
  imageId: 'img-orc',
  source: null,
};

const file = (name: string, text: string) => ({ name, bytes: utf8.encode(text) });

describe('creature files', () => {
  it('read a sheet file as a creature named without its number, its look and description apart from its form', async () => {
    const read = await readCreatureFiles([
      file(
        'orc.yaml',
        'type: NPC\nname: Orc 3\nsize: 2\ncolor: "#556B2F"\ndescription: Grumpy\nstats:\n  STR: ${3T6}\n' +
          'skills:\n  Axe: { value: 40, experience: 2, held: 1 }\n',
      ),
      file('Cave troll.yml', 'type: PC\nstats:\n  STR: 20\n'),
    ]);
    expect(read).toEqual({
      creatures: [
        {
          name: 'Orc',
          // The form as written: the NPCs added from it start without experience all the same.
          form: 'stats:\n  STR: ${3T6}\nskills:\n  Axe: { value: 40, experience: 2, held: 1 }\n',
          description: 'Grumpy',
          size: 2,
          color: '#556b2f',
          picture: null,
          formFile: null,
        },
        {
          name: 'Cave troll',
          form: 'stats:\n  STR: 20\n',
          description: null,
          size: null,
          color: null,
          picture: null,
          formFile: null,
        },
      ],
      ignored: [],
      problems: [],
    });
  });

  it('name what of their look they leave out after the creature, and the files they cannot read', async () => {
    const read = await readCreatureFiles([
      file('rat.yaml', 'name: Rat\nsize: 7\npicture: Rat.png\nspells: []\n'),
      file('notes.txt', 'hello'),
      file('broken.yaml', '- a list'),
      file('bad.zip', 'not a zip'),
    ]);
    expect(read.creatures.map((c) => [c.name, c.form])).toEqual([['Rat', 'spells: []\n']]);
    expect(read.ignored).toEqual(['Rat: picture Rat.png (not beside it)', 'Rat: size 7']);
    expect(read.problems).toEqual([
      'notes.txt: not a sheet file (YAML) or a ZIP archive of them',
      'broken.yaml: The text is no sheet: it should be a list of entries such as stats:.',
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

  it('name an archive that unpacks to too much among the problems, and read the others', async () => {
    const half = '#'.repeat(11 * 1024 * 1024);
    const bomb = await deflatedZip([
      { path: 'a.yaml', text: half },
      { path: 'b.yaml', text: half },
    ]);
    const read = await readCreatureFiles([
      { name: 'bomb.zip', bytes: bomb },
      { name: 'Orc.yaml', bytes: utf8.encode('type: npc') },
    ]);
    expect(read.problems).toEqual(['bomb.zip: more than 20 MB of YAML to unpack']);
    expect(read.creatures.map((c) => c.name)).toEqual(['Orc']);
  });

  it('share what they may unpack to, several archives together', async () => {
    const most = await deflatedZip([{ path: 'a.yaml', text: '#'.repeat(11 * 1024 * 1024) }]);
    const read = await readCreatureFiles([
      { name: 'one.zip', bytes: most },
      { name: 'two.zip', bytes: most },
    ]);
    expect(read.problems).toEqual([
      'one.zip: a.yaml: too long for a creature',
      'two.zip: more than 20 MB of YAML to unpack, all ZIP files together',
    ]);
  });

  it('refuse a text too long for a creature, whether or not it is in an archive', async () => {
    const read = await readCreatureFiles([
      { name: 'long.yaml', bytes: utf8.encode('#'.repeat(250_001)) },
      { name: 'Orc.yaml', bytes: utf8.encode(`type: npc\n${'#'.repeat(249_990)}`) },
    ]);
    expect(read.problems).toEqual(['long.yaml: too long for a creature']);
    expect(read.creatures.map((c) => c.name)).toEqual(['Orc']);
  });

  it('name a file that cannot be read once its description is taken out, and read the others', async () => {
    const read = await readCreatureFiles([
      file('alias.yaml', 'description: &d x\nskills: *d\n'),
      file('Orc.yaml', 'type: npc'),
    ]);
    expect(read.problems).toEqual(['alias.yaml: Something in it cannot be read']);
    expect(read.creatures.map((c) => c.name)).toEqual(['Orc']);
  });

  it('take no name longer than 100 characters, and say what was left out after a cut one', async () => {
    const long = 'n'.repeat(300);
    const read = await readCreatureFiles([
      file('Orc.yaml', `name: ${long}\nsize: 9`),
      file(`${long}.yaml`, 'size: 9'),
      file(`${long}.txt`, ''),
    ]);
    const cut = `${'n'.repeat(97)}...`;
    expect(read.creatures.map((c) => c.name)).toEqual(['Orc', cut]);
    expect(read.ignored).toEqual([
      'Orc: size 9',
      `Orc: name ${cut} (a name has at most 100 characters)`,
      `${cut}: size 9`,
    ]);
    expect(read.problems).toEqual([`${cut}: not a sheet file (YAML) or a ZIP archive of them`]);
  });

  it('name the first thousand things left out of all the files', async () => {
    const read = await readCreatureFiles(
      Array.from({ length: 1100 }, (_, i) => file(`Orc ${i}.yaml`, 'size: 9')),
    );
    expect(read.creatures).toHaveLength(1100);
    expect(read.ignored).toHaveLength(1001);
  });

  it('take no other ending for a picture than those the campaign takes', async () => {
    const data = utf8.encode('picture: x.constructor');
    const read = await readCreatureFiles([
      { name: 'orc.zip', bytes: zip([{ path: 'Orc.yaml', data }]) },
    ]);
    expect(read.ignored).toEqual(['Orc: picture x.constructor (not a PNG, JPEG, GIF or WebP)']);
  });

  it('leave what is neither a sheet file nor a picture in an archive alone', async () => {
    const bytes = zip([
      { path: 'Orc.yaml', data: utf8.encode('type: npc') },
      { path: 'notes.pdf', data: utf8.encode('notes') },
    ]);
    const view = new DataView(bytes.buffer);
    const second = view.getUint32(bytes.length - 6, true) + 46 + 'Orc.yaml'.length;
    view.setUint16(second + 10, 12, true); // bzip2, which cannot be unpacked here
    const read = await readCreatureFiles([{ name: 'orc.zip', bytes }]);
    expect(read.problems).toEqual([]);
    expect(read.creatures).toHaveLength(1);
  });

  it('write a creature as an NPC sheet file with its look, its picture when given, and its form', () => {
    const text = creatureYaml(orc);
    expect(text).toBe(
      'type: NPC\nname: Orc\nsize: 2\ncolor: "#556b2f"\nstats:\n  STR: ${3T6}\nskills:\n  Axe: 40\nhp:\n  total: 11\n',
    );
    expect(creatureYaml(orc, 'Orc.png')).toContain('color: "#556b2f"\npicture: Orc.png\nstats:');
  });

  it('read the table project form a creature file of before named', async () => {
    const read = await readCreatureFiles([
      file('orch.yaml', 'type: NPC\nname: Orch\nform: "orch normal.yaml"\n'),
      file('troll.yaml', "type: NPC\nname: Troll\nform: 'troll'\n"),
    ]);
    expect(read.creatures.map((c) => [c.name, c.formFile, c.form])).toEqual([
      ['Orch', 'orch normal.yaml', ''],
      ['Troll', 'troll', ''],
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
    expect(read.creatures[0].form).toBe(orc.form);
    expect([...read.creatures[0].picture!.bytes]).toEqual([...png]);
  });
});
