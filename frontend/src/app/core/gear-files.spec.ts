import closeYaml from '../../../../src/test/resources/data/Drakar & Demoner/gear/närstridsvapen.yaml' with {
  loader: 'text',
};
import { beforeAll, describe, expect, it } from 'vitest';
import { deflatedZip, oneFileEach } from '../../testing/zip';
import { fileData, gearMatches, mergeByName, readGearFiles, readZip } from './gear-files';
import { readZipBytes } from './zip-reader';
import { zip } from '../objects/zip-writer';
import { CampaignStat, Gear } from './models';

const stats: CampaignStat[] = [{ id: 's1', name: 'Charisma', abbreviation: 'CHA' }];
const locations = [{ name: 'Chest', number: 5 }];
const utf8 = new TextEncoder();
/** The bundled melee weapons, one file each, deflated in a ZIP archive. */
let closeZip: Uint8Array;

beforeAll(async () => {
  closeZip = await deflatedZip(oneFileEach('närstridsvapen', closeYaml));
});

function piece(name: string, extra: Partial<Gear> = {}): Gear {
  return { id: null, name, active: null, armor: [], stats: [], skills: [], ...extra };
}

function file(name: string, text: string) {
  return { name, bytes: utf8.encode(text) };
}

describe('readZip', () => {
  it('reads every entry of a deflated archive', async () => {
    const entries = await readZip(closeZip);
    expect(entries.size).toBe(34);
    expect(entries.get('närstridsvapen/stridsyxa.yaml')).toContain(
      'Stridsyxa: { damage: "1T8+2{skadebonus}"',
    );
    expect(entries.get('närstridsvapen/knogjärn-stålhätta.yaml')).toContain('Knogjärn/stålhätta');
  });

  it('reads the entries as they are with readZipBytes, pictures too', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 255, 128]);
    const archive = zip([
      { path: 'Orc.yaml', data: utf8.encode('name: Orc\n') },
      { path: 'Orc.png', data: png },
    ]);
    const entries = await readZipBytes(archive);
    expect([...entries.keys()]).toEqual(['Orc.yaml', 'Orc.png']);
    expect([...entries.get('Orc.png')!]).toEqual([...png]);
    expect((await readZip(archive)).get('Orc.yaml')).toBe('name: Orc\n');
  });

  it('passes over what is not YAML, and does not unpack it', async () => {
    const archive = zip([
      { path: 'Whip.yaml', data: utf8.encode('Whip: { damage: 1D3 }') },
      { path: 'Whip.png', data: new Uint8Array(3) },
    ]);
    const view = new DataView(archive.buffer);
    const second = view.getUint32(archive.length - 6, true) + 46 + 'Whip.yaml'.length;
    view.setUint16(second + 10, 12, true); // bzip2, which cannot be unpacked here
    expect([...(await readZip(archive)).keys()]).toEqual(['Whip.yaml']);
  });

  it('refuses what is not an archive', async () => {
    await expect(readZip(utf8.encode('not a zip'))).rejects.toThrow('Not a ZIP archive');
  });
});

describe('readGearFiles', () => {
  const options = { weapons: true, stats, locations, onSheet: false };

  it('reads no more once there are 2000 pieces, and says so', async () => {
    const pieces = (n: number, of: string) =>
      Array.from({ length: n }, (_, i) => `${of}${i}:\n`).join('');
    const read = await readGearFiles(
      [file('a.yaml', pieces(1999, 'a')), file('b.yaml', 'Whip:'), file('c.yaml', 'Axe:')],
      options,
    );
    expect(read.weapons).toHaveLength(2000);
    expect(read.problems).toEqual([
      'c.yaml: more than 2000 pieces in all, so the rest was left out',
    ]);

    const many = await readGearFiles(
      [file('a.yaml', pieces(20_000, 'a')), file('b.yaml', 'Whip:')],
      options,
    );
    expect(many.weapons).toEqual([]);
    expect(many.problems).toEqual([
      'a.yaml: more than 2000 pieces in all, so the rest was left out',
    ]);
  });

  it('names the first thousand things left out, also when a file repeats its own', async () => {
    const ap = Array.from({ length: 150 }, (_, i) => `${i + 6}: 1`).join(', ');
    const repeats = Array.from({ length: 98 }, (_, i) => `b${i}: *a\n`).join('');
    const read = await readGearFiles(
      [
        file('a.yaml', `a: &a { ap: { ${ap} } }\n${repeats}`),
        file('b.yaml', 'Whip: { ap: { 9: 1 } }'),
      ],
      options,
    );
    expect(read.weapons).toHaveLength(100);
    expect(read.ignored).toHaveLength(1001);
    expect(read.ignored.slice(-2)).toEqual(['b5 location 105', '...']);
  });

  it('cuts long names of what is left out, and names a few of the errors of a file', async () => {
    const read = await readGearFiles(
      [
        file('a.yaml', `Whip:\n${'😀'.repeat(300)}: [1]`),
        file('b.yaml', `a: "${'\\q'.repeat(50)}"`),
      ],
      options,
    );
    expect(read.ignored).toEqual([`${'😀'.repeat(48)}... (a name has at most 100 characters)`]);
    expect(read.problems).toHaveLength(1);
    expect(read.problems[0].split(', ')).not.toHaveLength(50);
    expect(read.problems[0].length).toBeLessThan(1100);
  });

  it('reads the others beside a file whose piece holds itself', async () => {
    const read = await readGearFiles(
      [file('a.yaml', 'Whip: &a [*a]'), file('b.yaml', 'Axe:')],
      options,
    );
    expect(read.weapons.map((w) => w.name)).toEqual(['Axe']);
    expect(read.problems).toEqual([
      'a.yaml: The file repeats with an alias (*name) what has aliases itself.',
    ]);
  });

  it('refuses a text longer than gear takes, whether or not it is in an archive', async () => {
    const read = await readGearFiles(
      [file('long.yaml', '#'.repeat(250_001)), file('a.yaml', `Whip:\n${'#'.repeat(249_994)}`)],
      options,
    );
    expect(read.problems).toEqual(['long.yaml: too long for a file of gear']);
    expect(read.weapons.map((w) => w.name)).toEqual(['Whip']);
  });

  it('names an archive that unpacks to too much among the problems, and reads the others', async () => {
    const bomb = await deflatedZip([
      { path: 'a.yaml', text: '#'.repeat(11 * 1024 * 1024) },
      { path: 'b.yaml', text: '#'.repeat(11 * 1024 * 1024) },
    ]);
    const read = await readGearFiles(
      [{ name: 'bomb.zip', bytes: bomb }, file('whip.yaml', 'Whip: { damage: 1D3 }')],
      options,
    );
    expect(read.problems).toEqual(['bomb.zip: more than 20 MB of YAML to unpack']);
    expect(read.weapons.map((w) => w.name)).toEqual(['Whip']);
  });

  it('reads the weapons of a ZIP and a YAML file, leaving out what the campaign does not have', async () => {
    const read = await readGearFiles(
      [
        { name: 'närstridsvapen.zip', bytes: closeZip },
        file('more.yaml', 'Whip: { damage: 1D3, stats: { CHA: 1, XYZ: 2 }, ap: { 5: 1, 9: 2 } }'),
      ],
      options,
    );
    expect(read.problems).toEqual([]);
    expect(read.gear).toEqual([]);
    expect(read.weapons).toHaveLength(35);
    expect(read.weapons.find((w) => w.name === 'Stridsyxa')).toMatchObject({
      weapon: true,
      damage: '1T8+2{skadebonus}',
      durabilityMax: 11,
      durability: null,
      active: null,
    });
    expect(read.weapons.at(-1)?.stats).toEqual([{ statId: 's1', change: 1 }]);
    expect(read.ignored).toEqual(['Whip XYZ', 'Whip location 9']);
  });

  it('reads gear and weapons apart from a gear upload, and names the files it cannot read', async () => {
    const read = await readGearFiles(
      [
        file('kit.yaml', 'gear:\n  Ring: {}\nweapons:\n  Club: { damage: 1D6 }\n'),
        file('broken.yml', 'not: [yaml'),
        { name: 'bad.zip', bytes: utf8.encode('nope') },
      ],
      { ...options, weapons: false, onSheet: true },
    );
    expect(read.gear.map((g) => [g.name, g.active])).toEqual([['Ring', true]]);
    expect(read.weapons.map((g) => [g.name, g.active])).toEqual([['Club', true]]);
    expect(read.problems).toHaveLength(2);
    expect(read.problems[0]).toMatch(/^broken\.yml: /);
    expect(read.problems[1]).toBe('bad.zip: Not a ZIP archive');
  });

  it('reads the contents of chosen files', async () => {
    const [data] = await fileData([new File(['Sword: {}'], 'arms.yaml')]);
    expect(data.name).toBe('arms.yaml');
    expect(new TextDecoder().decode(data.bytes)).toBe('Sword: {}');
  });
});

describe('mergeByName', () => {
  it('replaces a piece of the same name, ignoring case and keeping its id, and adds the rest once', () => {
    const merged = mergeByName(
      [piece('Axe', { id: 'w1', damage: '1D6' }), piece('Bow', { id: 'w2' })],
      [piece('axe', { damage: '1D8' }), piece('Sword'), piece('SWORD', { damage: 'x' })],
    );
    expect(merged.added).toBe(1);
    expect(merged.replaced).toBe(1);
    expect(merged.list.map((g) => [g.id, g.name, g.damage ?? null])).toEqual([
      ['w1', 'axe', '1D8'],
      ['w2', 'Bow', null],
      [null, 'Sword', null],
    ]);
  });
});

describe('gearMatches', () => {
  const sword = piece('Långsvärd', { damage: '1T8+1{skadebonus}', skill: 'Svärd' });

  it.each([
    ['', true],
    ['  ', true],
    ['lång', true],
    ['1t8', true],
    ['SVÄRD', true],
    ['yxa', false],
  ])('matches %j: %s', (query, matches) => {
    expect(gearMatches(sword, query)).toBe(matches);
  });
});
