import { describe, expect, it } from 'vitest';
import {
  creatureText,
  FORMULA_LOCK,
  formParts,
  formSheet,
  formTableName,
  FormContext,
  FormSheet,
  formWithDraft,
  hasDice,
  rollsName,
  TABLE_LOCK,
} from './creature-form';
import { HitLocationTable, HitPoints } from './models';

const human: HitLocationTable = {
  id: 't1',
  name: 'Människa',
  rolls: [],
  totalBox: null,
  locations: [
    { id: 'l1', number: 1, name: 'Höger ben', rolls: [], box: null },
    { id: 'l2', number: 2, name: 'Vänster ben', rolls: [], box: null },
    { id: 'l7', number: 7, name: 'Huvud', rolls: [], box: null },
  ],
};
const beast: HitLocationTable = {
  id: 't2',
  name: 'Fyrbent',
  rolls: [],
  totalBox: null,
  locations: [{ id: 'b1', number: 1, name: 'Svans', rolls: [], box: null }],
};
const hitPoints: HitPoints = {
  enabled: true,
  totalHpUsed: true,
  hitLocationsUsed: true,
  armorEnabled: true,
  tables: [human, beast],
  locationsReduceTotal: false,
};
const context: FormContext = {
  stats: ['STY', 'FYS', 'STO', 'KAR'].map((a) => ({
    id: a.toLowerCase(),
    name: a,
    abbreviation: a,
  })),
  hitPoints,
  fields: [{ key: 'ras' }, { key: 'bonus', type: 'NUMBER' }],
};

const orc = `stats:
  STY: \${sty=nd(4,6)}
  FYS: \${fys=nd(3,6)}
  STO: \${sto=nd(3,6)}
  KAR:
skills:
  # Uppfattning
  Finna Ting:
  Lyssna: \${nd(2,6)+2}
  # Vapen
  $[närstridsvapen.result ras:orch]: \${round($sty/3)+nd(2,6)}
  Sköld: 40 # bra
hp:
  total: \${hp=ceil(($fys+$sto)/2)}
  locations:
    1:
      name: Höger ben
      hp: \${min(floor($hp/4), ceil($hp/5)) + 2}
      ap:
    7:
      name: Huvud
      hp: 4
      ap: 2
attributes:
  ras: orch
  bonus: +2
weapons:
  Dolk: { damage: 1T4, durability: 8 }
  $[närstridsvapen.gear ras:orch]
`;

function read(form: string): FormSheet {
  const result = formSheet(form, context);
  if (!result.ok) {
    throw new Error(result.problem);
  }
  return result;
}

describe('creature forms', () => {
  it('say whether they roll anything and whether they name their NPCs', () => {
    expect(hasDice('stats:\n  STY: 12\n')).toBe(false);
    expect(hasDice('stats:\n  STY: ${3T6}\n')).toBe(true);
    expect(hasDice('weapons:\n  $[vapen]\n')).toBe(true);
    expect(rollsName('name: $[namn]\nstats:\n')).toBe(true);
    expect(rollsName('stats:\n  name: 1\n')).toBe(false);
  });

  describe('read for the sheet form', () => {
    it('show dice and formulas, locking those that use the values above or tables', () => {
      const { draft, locks, rolledWeapons, sheet } = read(orc);
      expect(draft.stats).toEqual({ sty: 'nd(4,6)', fys: 'nd(3,6)', sto: 'nd(3,6)', kar: '' });
      expect(locks.has('stats.sty')).toBe(false);
      expect(draft.skills).toEqual([
        { name: 'Finna Ting', value: '', experience: '', held: '', origin: 0 },
        { name: 'Lyssna', value: 'nd(2,6)+2', experience: '', held: '', origin: 1 },
        {
          name: '$[närstridsvapen.result ras:orch]',
          value: 'round($sty/3)+nd(2,6)',
          experience: '',
          held: '',
          origin: 2,
          nameLock: TABLE_LOCK,
          valueLock: FORMULA_LOCK,
        },
        { name: 'Sköld', value: '40', experience: '', held: '', origin: 3 },
      ]);
      expect(draft.total).toBe('ceil(($fys+$sto)/2)');
      expect(locks.get('total')).toBe(FORMULA_LOCK);
      expect(draft.locations).toEqual({
        l1: 'min(floor($hp/4), ceil($hp/5)) + 2',
        l2: '',
        l7: '4',
      });
      expect(locks.get('locations.l1')).toBe(FORMULA_LOCK);
      expect(draft.locationAp).toEqual({ l1: '', l2: '', l7: '2' });
      expect(draft.fields).toEqual({ ras: 'orch', bonus: '+2' });
      expect(draft.weapons.map((w) => [w.id, w.name, w.damage])).toEqual([
        ['form-weapons-0', 'Dolk', '1T4'],
      ]);
      expect(rolledWeapons).toEqual(['$[närstridsvapen.gear ras:orch]']);
      // The sheet form shows the locations the form has, and Total HP.
      expect(sheet.locations.map((l) => l.locationId)).toEqual(['l1', 'l7']);
      expect(sheet.total).not.toBeNull();
    });

    it('read an empty form as an empty sheet', () => {
      const { draft } = read('');
      expect(draft.stats).toEqual({ sty: '', fys: '', sto: '', kar: '' });
      expect(draft.skills).toEqual([]);
    });

    it('tells that a text of very many lists in lists cannot be read', () => {
      const form = `${'- '.repeat(100_000)}\nz: 1`;
      expect(formSheet(form, context).ok).toBe(false);
      expect(formTableName(form)).toBe('');
    });

    it('refuses its own placeholders, also written with escapes', () => {
      const problem = 'The text has __rrpg in it, which the sheet form uses itself.';
      for (const text of ['__rrpg0__', '"\\x5f_rrpg9__"', '"\\x5f_rrpg0__ ${3T6}"']) {
        for (const form of [`stats:\n  STY: ${text}\n`, `skills:\n  ${text}: 1\n`]) {
          expect(formSheet(form, context)).toEqual({ ok: false, problem });
        }
        expect(formTableName(`hp:\n  table: ${text}\n`)).toBe('');
      }
      expect(formSheet('stats:\n  STY: "\\x41 ${3T6}"\n', context).ok).toBe(true);
      expect(formSheet('description: | # ${a}\n  A ${b}\n', context).ok).toBe(true);
    });

    it('say why a form cannot be shown', () => {
      expect(formSheet('stats:\n  STY: ${3T6\n', context)).toEqual({
        ok: false,
        problem: 'Line 2: ${ has no } to end it on its line.',
      });
      const broken = formSheet('stats:\n  STY: 1\n bad: [\n', context);
      expect(broken.ok).toBe(false);
      expect(formSheet('- a list\n', context)).toEqual({
        ok: false,
        problem: 'The text is no sheet: it should be a list of entries such as stats:.',
      });
    });
  });

  describe('written back', () => {
    it('give the text back as it was when nothing changed', () => {
      expect(formWithDraft(orc, read(orc).draft, context)).toBe(orc);
    });

    it('write dice typed into a cell, keeping the name the roll is kept under', () => {
      const { draft } = read(orc);
      const out = formWithDraft(orc, { ...draft, stats: { ...draft.stats, sty: '3T6' } }, context);
      // Only the line changed: the comments, the order, the tables and the formulas stay as they were.
      expect(out).toBe(orc.replace('STY: ${sty=nd(4,6)}', 'STY: ${sty=3T6}'));
    });

    it('write numbers as numbers, dice in ${} and nothing as empty', () => {
      const { draft } = read(orc);
      const out = formWithDraft(
        orc,
        { ...draft, stats: { ...draft.stats, sty: '12', fys: '${2T6+3}', kar: '2T6' } },
        context,
      );
      expect(out).toContain('STY: ${sty=12}\n');
      expect(out).toContain('FYS: ${fys=2T6+3}\n');
      expect(out).toContain('KAR: ${2T6}\n');
      const emptied = formWithDraft(
        orc,
        {
          ...draft,
          skills: draft.skills.map((s) => (s.name === 'Sköld' ? { ...s, value: '' } : s)),
        },
        context,
      );
      expect(emptied).toContain('  Sköld: # bra\n');
    });

    it('add a stat the text has none of to its stats', () => {
      const form = 'stats:\n  STY: 10\n';
      const out = formWithDraft(
        form,
        { ...read(form).draft, stats: { sty: '10', fys: '', sto: '3T6', kar: '' } },
        context,
      );
      expect(out).toBe('stats:\n  STY: 10\n  STO: ${3T6}\n');
      const none = formWithDraft(
        '',
        { ...read('').draft, stats: { sty: '', fys: '', sto: '', kar: '9' } },
        context,
      );
      expect(none).toBe('stats:\n  KAR: 9\n');
    });

    it('rename, add and take away skills, moving a group comment to the entry after', () => {
      const { draft } = read(orc);
      const skills = draft.skills
        .filter((s) => s.name !== 'Finna Ting')
        .map((s) => (s.name === 'Lyssna' ? { ...s, name: 'Lyssna noga', value: '15' } : s));
      const out = formWithDraft(
        orc,
        {
          ...draft,
          skills: [...skills, { name: 'Simma', value: '3T6', experience: '', held: '' }],
        },
        context,
      );
      expect(out).toContain(
        'skills:\n  # Uppfattning\n  Lyssna noga: 15\n  # Vapen\n' +
          '  $[närstridsvapen.result ras:orch]: ${round($sty/3)+nd(2,6)}\n  Sköld: 40 # bra\n  Simma: ${3T6}\nhp:',
      );
    });

    it('write a skill given as a map into its value', () => {
      const form = 'skills:\n  Sköld: { value: 40, experience: 2 }\n';
      const { draft } = read(form);
      const out = formWithDraft(
        form,
        { ...draft, skills: [{ ...draft.skills[0], value: '2T6' }] },
        context,
      );
      expect(out).toBe('skills:\n  Sköld: { value: ${2T6}, experience: 2 }\n');
    });

    it('write hit locations into their entries, and make those missing', () => {
      const { draft } = read(orc);
      const out = formWithDraft(
        orc,
        {
          ...draft,
          locations: { ...draft.locations, l2: 'T6+2', l7: '5' },
          locationAp: { ...draft.locationAp, l7: '' },
        },
        context,
      );
      expect(out).toContain('    7:\n      name: Huvud\n      hp: 5\n      ap:\n');
      expect(out).toContain('    2:\n      name: Vänster ben\n      hp: ${T6+2}\n');
    });

    it('name another hit location table and write its locations anew', () => {
      const { draft } = read(orc);
      const out = formWithDraft(orc, { ...draft, tableId: 't2', locations: { b1: '8' } }, context);
      expect(out).toContain(
        'hp:\n  total: ${hp=ceil(($fys+$sto)/2)}\n  locations:\n    1:\n      name: Svans\n      hp: 8\n  table: Fyrbent\n',
      );
    });

    it('keep attribute numbers as written', () => {
      const { draft } = read(orc);
      const out = formWithDraft(
        orc,
        { ...draft, fields: { ras: 'människa', bonus: '+2' } },
        context,
      );
      expect(out).toContain('attributes:\n  ras: människa\n  bonus: +2\n');
    });

    it('write weapons changed, taken away and added on one line each, keeping those that roll', () => {
      const { draft } = read(orc);
      const dagger = draft.weapons[0];
      const changed = formWithDraft(
        orc,
        { ...draft, weapons: [{ ...dagger, damage: '1T4+1' }] },
        context,
      );
      expect(changed).toContain(
        'weapons:\n  Dolk: { damage: 1T4+1, durability: 8 }\n  $[närstridsvapen.gear ras:orch]\n',
      );
      const gone = formWithDraft(orc, { ...draft, weapons: [] }, context);
      expect(gone).toContain('weapons:\n  $[närstridsvapen.gear ras:orch]\n');
      const added = formWithDraft(
        orc,
        { ...draft, weapons: [dagger, { ...dagger, id: 'new', name: 'Spjut', damage: '1T6' }] },
        context,
      );
      expect(added).toContain(
        '  $[närstridsvapen.gear ras:orch]\n  Spjut: { damage: 1T6, durability: 8 }\n',
      );
    });

    it('leave a form the sheet form cannot show as it is', () => {
      expect(formWithDraft('stats: [\n', read('').draft, context)).toBe('stats: [\n');
    });
  });

  describe('parts of a sheet file', () => {
    it('tells of a look that cannot be used however much else the file has, or why it was not read', () => {
      const unknown = Array.from({ length: 1100 }, (_, n) => `x${n}: 1\n`).join('');
      expect(formParts(`${unknown}size: 7\n`).ignored).toEqual(['size 7']);

      const skills = Array.from({ length: 150 }, (_, n) => `  s${n}: *a\n`).join('');
      const repeats = formParts(`size: 2\nstats: {STY: &a 1}\nskills:\n${skills}`);
      expect(repeats).toMatchObject({ problem: null, look: {} });
      expect(repeats.ignored).toEqual([
        'size (The file uses its aliases (*name) too often to be read.)',
      ]);
    });

    it('take out the name, look and description, keeping the rest as written', () => {
      const parts = formParts(
        'type: NPC\nname: Orch 3\nsize: 2\ncolor: "#556B2F"\npicture: orch.png\ndescription: Grön\n' +
          '# Värden\nstats:\n  STY: ${3T6} # starkt\n',
      );
      expect(parts).toEqual({
        form: '# Värden\nstats:\n  STY: ${3T6} # starkt\n',
        name: 'Orch 3',
        description: 'Grön',
        look: { size: 2, color: '#556b2f', picture: 'orch.png' },
        ignored: [],
        formFile: null,
        problem: null,
      });
      expect(formParts('size: 7\ncolor: blue\nstats: {}\n')).toMatchObject({
        form: 'stats: {}\n',
        look: {},
        ignored: ['size 7', 'color blue'],
      });
    });

    it('read a line with very many rolls about as fast as as many lines', () => {
      const started = performance.now();
      expect(formParts(`a: ${'${}'.repeat(80_000)}`).problem).toBeNull();
      const long = 'n'.repeat(101);
      expect(formParts(`name: ${long}\nname: ${long}\nstats: {}\n`).ignored).toHaveLength(1);
      expect(formParts(`a: ${'$[]'.repeat(80_000)}`).problem).toBeNull();
      expect(formParts(`weapons:\n  $[a]${' #'.repeat(120_000)}\rx`)).toBeDefined();
      expect(formParts(`a: ${'}'.repeat(100_000)}`).problem).toMatch(/ at line 1, column \d+$/);
      expect(performance.now() - started).toBeLessThan(4000);
    });

    it('take a table alone on its line for an entry, whatever blanks and comment are around it', () => {
      for (const line of [
        '$[vapen]',
        '\t $[vapen] ',
        '$[vapen] # bra',
        '$[vapen]\t#',
        '$[vapen] # bra\r',
      ]) {
        const form = `weapons:\n  Dolk: 1\n  ${line.trimStart()}\n`;
        expect(formParts(form)).toMatchObject({ form, problem: null });
      }
      expect(formParts('weapons:\n  Dolk: 1\n  $[a] $[b]\n').problem).not.toBeNull();
    });

    it('keep a table and its comment readable, with either kind of line ending', () => {
      for (const end of ['\n', '\r\n']) {
        const lines = ['name: Orc', 'weapons:', '  $[vapen] # bra', '  Yxa: 2', ''];
        const { form, problem } = formParts(lines.join(end));
        expect(problem).toBeNull();
        expect(form).toContain('  $[vapen] # bra');
        expect(formParts(form)).toMatchObject({ form, problem: null });
      }
      expect(formParts(`a: &a []\nb: [${'*a,'.repeat(201)}]`).problem).toContain('too often');
    });

    it('keep a comment line after an entry without a value where it is', () => {
      const form =
        'skills:\n  # Tjuv\n  Smyga:\n  Gömma Sig:\n  # Vapen\n  $[vapen]: 9\n  Sköld: # bra\n' +
        '  Lyssna:\n\n  # a\n\n  # b\n  Hoppa: 3\n  Fly:\n  # sist\nhp:\n  total: 3\n';
      expect(formParts(`type: NPC\nname: Orch\n${form}`).form).toBe(form);
      expect(formWithDraft(form, read(form).draft, context)).toBe(form);
    });

    it('keep a name or description that rolls in the form', () => {
      const parts = formParts('name: $[namn]\ndescription: ${d(6)} ärr\nstats:\n  STY: 9\n');
      expect(parts.name).toBeNull();
      expect(parts.description).toBeNull();
      expect(parts.form).toBe('name: $[namn]\ndescription: ${d(6)} ärr\nstats:\n  STY: 9\n');
    });

    it('find the table project form an older creature file names', () => {
      expect(formParts('name: Orch\nform: "orch normal.yaml"\n')).toMatchObject({
        form: '',
        name: 'Orch',
        formFile: 'orch normal.yaml',
      });
    });

    it('keep a text that cannot be read as it is, saying why', () => {
      const parts = formParts('name: Orch\nstats: [\n');
      expect(parts.form).toBe('name: Orch\nstats: [\n');
      expect(parts.name).toBeNull();
      expect(parts.problem).toBeTruthy();
    });
  });

  it('write a creature as a sheet file: name, look and description, then the form', () => {
    const creature = {
      name: 'Orch',
      form: 'stats:\n  STY: ${3T6}',
      description: 'Grön',
      size: 2,
      color: '#556b2f',
    };
    expect(creatureText(creature, 'Orch.png')).toBe(
      'type: NPC\nname: Orch\nsize: 2\ncolor: "#556b2f"\npicture: Orch.png\ndescription: Grön\nstats:\n  STY: ${3T6}\n',
    );
    expect(creatureText({ ...creature, form: 'name: $[namn]\n', description: null, size: 1 })).toBe(
      'type: NPC\ncolor: "#556b2f"\nname: $[namn]\n',
    );
    // What it gives back is what formParts reads.
    const parts = formParts(creatureText(creature));
    expect([parts.name, parts.description, parts.form]).toEqual([
      'Orch',
      'Grön',
      'stats:\n  STY: ${3T6}\n',
    ]);
  });
});
