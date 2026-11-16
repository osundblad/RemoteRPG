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
import armorYaml from '../../../../src/test/resources/data/Drakar & Demoner/gear/rustningar.yaml' with {
  loader: 'text',
};
import closeTable from '../../../../src/test/resources/data/Drakar & Demoner/tables/närstridsvapen.json';
import rangedTable from '../../../../src/test/resources/data/Drakar & Demoner/tables/avståndsvapen.json';
import thrownTable from '../../../../src/test/resources/data/Drakar & Demoner/tables/kastvapen.json';
import { MAX_DAMAGE, MAX_DURABILITY, MAX_GEAR_NAME, MAX_WEAPON_SKILL } from './gear';
import { GearInput } from './models';
import { readZip } from './gear-files';
import { gearFromYaml } from './sheet-yaml';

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
    const files = await readZip(bundle.zip);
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

describe('the bundled armour rustningar', () => {
  function armour(): GearInput[] {
    const ignored: string[] = [];
    const read = gearFromYaml(armorYaml, ignored);
    expect(ignored).toEqual([]);
    if (!read.ok) {
      throw new Error(read.problems.join(', '));
    }
    expect(read.weapons).toEqual([]);
    return read.gear;
  }

  it('read as gear without anything left out, with unique names within the limit', () => {
    const list = armour();

    expect(list).toHaveLength(47);
    expect(new Set(list.map((g) => g.name.toLowerCase())).size).toBe(47);
    for (const g of list) {
      expect(g.name.length).toBeLessThanOrEqual(MAX_GEAR_NAME);
    }
  });

  it('protect the hit locations of the Humanoid table (1-7) that the piece covers', () => {
    const byName = new Map(armour().map((g) => [g.name, g]));

    expect(byName.get('Tunnhjälm')).toMatchObject({ locationAp: { 7: 8 } });
    expect(byName.get('Armskydd, läder')).toMatchObject({ locationAp: { 5: 2, 6: 2 } });
    expect(byName.get('Benskydd, metall')).toMatchObject({ locationAp: { 1: 7, 2: 7 } });
    expect(byName.get('Harnesk, fjällpansar')).toMatchObject({ locationAp: { 3: 6, 4: 6 } });
    expect(byName.get('Hauberk, ringbrynja')).toMatchObject({
      locationAp: { 1: 5, 2: 5, 3: 5, 4: 5, 5: 5, 6: 5 },
    });
    expect(byName.get('Hel rustning, laminerad')).toMatchObject({ ap: 9 });
    for (const g of byName.values()) {
      expect(Object.keys(g.locationAp ?? {}).every((l) => +l >= 1 && +l <= 7)).toBe(true);
    }
  });
});
