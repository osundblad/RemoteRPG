import closeYaml from '../../../../src/test/resources/data/Drakar & Demoner/gear/närstridsvapen.yaml' with {
  loader: 'text',
};
import rangedYaml from '../../../../src/test/resources/data/Drakar & Demoner/gear/avståndsvapen.yaml' with {
  loader: 'text',
};
import thrownYaml from '../../../../src/test/resources/data/Drakar & Demoner/gear/kastvapen.yaml' with {
  loader: 'text',
};
import closeZip from '../../../../src/test/resources/data/Drakar & Demoner/gear/närstridsvapen.zip' with {
  loader: 'binary',
};
import rangedZip from '../../../../src/test/resources/data/Drakar & Demoner/gear/avståndsvapen.zip' with {
  loader: 'binary',
};
import thrownZip from '../../../../src/test/resources/data/Drakar & Demoner/gear/kastvapen.zip' with {
  loader: 'binary',
};
import closeTable from '../../../../src/test/resources/data/Drakar & Demoner/tables/närstridsvapen.json';
import rangedTable from '../../../../src/test/resources/data/Drakar & Demoner/tables/avståndsvapen.json';
import thrownTable from '../../../../src/test/resources/data/Drakar & Demoner/tables/kastvapen.json';
import { MAX_DAMAGE, MAX_DURABILITY, MAX_GEAR_NAME, MAX_WEAPON_SKILL } from './gear';
import { GearInput } from './models';
import { gearFromYaml } from './sheet-yaml';

/** The entries of a ZIP archive by name, as text: stored or deflated, the methods archives use. */
async function unzip(bytes: Uint8Array): Promise<Map<string, string>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) {
    end--;
  }
  if (end < 0) {
    throw new Error('Not a ZIP archive');
  }
  const count = view.getUint16(end + 10, true);
  let entry = view.getUint32(end + 16, true);
  const files = new Map<string, string>();
  const utf8 = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (view.getUint32(entry, true) !== 0x02014b50) {
      throw new Error('Bad central directory');
    }
    const method = view.getUint16(entry + 10, true);
    const size = view.getUint32(entry + 20, true);
    const nameLength = view.getUint16(entry + 28, true);
    const extraLength = view.getUint16(entry + 30, true);
    const commentLength = view.getUint16(entry + 32, true);
    const local = view.getUint32(entry + 42, true);
    const name = utf8.decode(bytes.subarray(entry + 46, entry + 46 + nameLength));
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = bytes.slice(start, start + size);
    const content =
      method === 0
        ? data
        : new Uint8Array(
            await new Response(
              new ReadableStream<BufferSource>({
                start(controller) {
                  controller.enqueue(data);
                  controller.close();
                },
              }).pipeThrough(new DecompressionStream('deflate-raw')),
            ).arrayBuffer(),
          );
    files.set(name, utf8.decode(content));
    entry += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}

function weapons(yaml: string): GearInput[] {
  const ignored: string[] = [];
  const read = gearFromYaml(yaml, ignored, 'weapons');
  expect(ignored).toEqual([]);
  if (!read.ok) {
    throw new Error(read.problems.join(', '));
  }
  expect(read.gear).toEqual([]);
  return read.weapons;
}

interface TableRow {
  result: string;
  attributes: Record<string, string[]>;
}

function tableRows(file: unknown): TableRow[] {
  return (file as { table: { entries: TableRow[] } }).table.entries;
}

const BUNDLES = [
  {
    name: 'närstridsvapen',
    yaml: closeYaml,
    zip: closeZip,
    table: closeTable,
    count: 34,
    durability: true,
    damageBonus: true,
  },
  {
    name: 'avståndsvapen',
    yaml: rangedYaml,
    zip: rangedZip,
    table: rangedTable,
    count: 10,
    durability: false,
    damageBonus: false,
  },
  {
    name: 'kastvapen',
    yaml: thrownYaml,
    zip: thrownZip,
    table: thrownTable,
    count: 3,
    durability: false,
    damageBonus: true,
  },
];

describe.each(BUNDLES)('the bundled weapons $name', (bundle) => {
  it('read as weapons without anything left out, within the limits', () => {
    const list = weapons(bundle.yaml);

    expect(list).toHaveLength(bundle.count);
    expect(new Set(list.map((w) => w.name.toLowerCase())).size).toBe(bundle.count);
    for (const w of list) {
      expect(w.name.length).toBeLessThanOrEqual(MAX_GEAR_NAME);
      expect(w.damage?.length ?? 0).toBeGreaterThan(0);
      expect(w.damage!.length).toBeLessThanOrEqual(MAX_DAMAGE);
      expect(w.skill).toBe(w.name);
      expect(w.skill!.length).toBeLessThanOrEqual(MAX_WEAPON_SKILL);
      if (w.durability !== undefined) {
        expect(w.durability).toBeGreaterThanOrEqual(0);
        expect(w.durability).toBeLessThanOrEqual(MAX_DURABILITY);
      }
    }
    expect(list.some((w) => w.durability !== undefined)).toBe(bundle.durability);
  });

  it('add the damage bonus to their damage when the weapon gets it', () => {
    for (const w of weapons(bundle.yaml)) {
      expect(w.damage!.endsWith('{skadebonus}')).toBe(bundle.damageBonus);
    }
  });

  it('match the table of the same name', () => {
    const rows = tableRows(bundle.table);
    const list = weapons(bundle.yaml);

    expect(rows.map((r) => r.result)).toEqual(list.map((w) => w.name));
    rows.forEach((row, i) => {
      expect(row.attributes['skada']).toEqual([list[i].damage!.replace(/\{skadebonus\}$/, '')]);
      expect(weapons(row.attributes['gear'][0])).toEqual([list[i]]);
    });
  });

  it('have a file of their own in the ZIP, one weapon each', async () => {
    const files = await unzip(bundle.zip);
    const list = weapons(bundle.yaml);

    expect(files.size).toBe(bundle.count);
    for (const name of files.keys()) {
      expect(name).toMatch(new RegExp(`^${bundle.name}/[^/ ]+\\.yaml$`));
    }
    const zipped = [...files.values()].flatMap((text) => {
      const one = weapons(text);
      expect(one).toHaveLength(1);
      return one;
    });
    expect(zipped).toEqual(list);
  });
});

it('keeps the plus of a damage that is only a bonus', () => {
  expect(weapons(closeYaml).find((w) => w.name === 'Knogjärn/stålhätta')?.damage).toBe(
    '+1{skadebonus}',
  );
});
