import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { RandomTable } from '../core/generator-models';
import { GeneratorTableEditor, ROWS_A_PAGE } from './generator-table-editor';

const paths: RandomTable = {
  name: 'paths',
  entries: [
    { weight: 3, result: 'turns $[direction]' },
    { weight: 1, result: 'ends' },
  ],
  subTables: [{ name: 'direction', entries: [{ result: 'left' }, { result: 'right' }] }],
};

function render(table: RandomTable = paths, readOnly = false) {
  const fixture = TestBed.createComponent(GeneratorTableEditor);
  fixture.componentRef.setInput('table', table);
  fixture.componentRef.setInput('readOnly', readOnly);
  const changes: (RandomTable | null)[] = [];
  fixture.componentInstance.changed.subscribe((t) => changes.push(t));
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const type = (selector: string, value: string, event = 'input') => {
    const input = root.querySelector(selector) as HTMLInputElement | HTMLTextAreaElement;
    input.value = value;
    input.dispatchEvent(new Event(event));
  };
  const button = (label: string) =>
    [...root.querySelectorAll('button')].find(
      (b) => b.textContent?.trim().startsWith(label) || b.getAttribute('aria-label') === label,
    ) as HTMLButtonElement;
  return { fixture, root, changes, type, button };
}

describe('GeneratorTableEditor', () => {
  it('gives the syntax of a result above the rows as the tables use it', () => {
    const { root } = render();

    expect(root.querySelector('.col-result .hint')?.textContent?.trim()).toBe(
      '$[name] rolls a table, $1 is the first expression',
    );
  });

  it('shows the rows with their share and the sub-tables nested', () => {
    const { root } = render();

    const shares = [...root.querySelectorAll(':scope > ul.rows .share')].map((s) =>
      s.textContent?.trim(),
    );
    expect(shares).toEqual(['75%', '25%']);
    expect(root.querySelector('details.sub summary')?.textContent?.trim()).toBe('direction');
    expect(root.querySelectorAll('app-generator-table-editor input.result')).toHaveLength(2);
  });

  it('sends every change up as a new table', () => {
    const { changes, type, button } = render();

    type('input[aria-label="Weight of row 2"]', '5');
    type('input[aria-label="Result of row 1"]', 'goes [direction] far');
    button('Add row').click();

    expect(changes[0]?.entries?.[1]).toEqual({ weight: 5, result: 'ends' });
    expect(changes[1]?.entries?.[0].result).toBe('goes [direction] far');
    expect(changes[2]?.entries).toHaveLength(3);
  });

  it('shows what a row without a result adds instead: its attributes, else its parameters', () => {
    const { root } = render({
      name: 'effects',
      entries: [
        {
          result: '',
          attributes: { effekt: ['+1 skada'], typ: ['magi', 'vapen'] },
          parameters: ['x'],
        },
        { result: '', parameters: ['vapen', 'race:elf'] },
        { result: '' },
      ],
    });

    const placeholders = [...root.querySelectorAll('input.result')].map((i) =>
      i.getAttribute('placeholder'),
    );
    expect(placeholders).toEqual([
      'effekt: +1 skada; typ: magi, vapen',
      'parameters: vapen, race:elf',
      'Result',
    ]);
  });

  it('marks the weight of rows with weight mods and their chance as before the mods', () => {
    const { root } = render({
      name: 'effects',
      entries: [
        { weight: 0, result: '[vapen]', weightMods: { vapen: '+10' } },
        { weight: 1, result: 'plain' },
      ],
    });

    const modded = root.querySelector('input[aria-label="Weight of row 1"]') as HTMLInputElement;
    expect(modded.classList).toContain('modded');
    expect(modded.title).toBe('Weight 0, changed while set: vapen +10');
    const plain = root.querySelector('input[aria-label="Weight of row 2"]') as HTMLInputElement;
    expect(plain.classList).not.toContain('modded');
    expect(plain.title).toBe('');
    const shares = [...root.querySelectorAll('.share')].map((s) => s.textContent?.trim());
    expect(shares).toEqual(['~0%', '100%']);
  });

  it('shows underscores in names as spaces and accepts names with spaces', () => {
    const { root, changes, type } = render({
      name: 'magic_items',
      entries: [],
      subTables: [{ name: 'magic_weapons', entries: [] }],
    });

    const name = root.querySelector('input[aria-label="Table name"]') as HTMLInputElement;
    expect(name.value).toBe('magic items');
    expect(root.querySelector('details.sub summary')?.textContent?.trim()).toBe('magic weapons');
    type('input[aria-label="Table name"]', ' magic armor ');
    expect(changes[0]?.name).toBe(' magic armor ');
  });

  it('marks results and names the server would refuse', () => {
    const { root, fixture } = render({ name: 'bad-name', entries: [{ result: '$[two words]' }] });
    fixture.detectChanges();

    expect(root.querySelector('input[aria-label="Table name"]')?.classList).toContain('invalid');
    expect(root.querySelector('input.result')?.classList).toContain('invalid');
  });

  it('marks a result as the server reads it: plain brackets are text, an unclosed ${ is not', () => {
    const { root, fixture } = render({
      name: 'coins',
      entries: [{ result: 'Coins [see DMG]' }, { result: '${d(6)' }],
    });
    fixture.detectChanges();

    const results = [...root.querySelectorAll('input.result')] as HTMLInputElement[];
    expect(results.map((r) => r.classList.contains('invalid'))).toEqual([false, true]);
    expect(results[1].title).toBe('${ is never closed');
  });

  it('edits the extras of a row behind More', () => {
    const { fixture, changes, type, button } = render();

    button('More of row 1').click();
    fixture.detectChanges();
    type('textarea[aria-label="Weight mods of row 1"]', 'ras:alv: *10', 'input');
    type('input[aria-label="Parameters set by row 1"]', 'vapen, ras:alv', 'input');
    button('Add expression').click();

    expect(changes[0]?.entries?.[0].weightMods).toEqual({ 'ras:alv': '*10' });
    expect(changes[1]?.entries?.[0].parameters).toEqual(['vapen', 'ras:alv']);
    expect(changes[2]?.entries?.[0].expressions).toEqual(['']);
  });

  // The table's own rows: its sub-table, drawn inside it, has rows of the same numbers.
  it('makes a row the fallback behind More: else for its weight, out of the shares, without weight mods or limits', () => {
    const { fixture, root, changes, button } = render();
    button('More of row 2').click();
    fixture.detectChanges();
    const toggle = () =>
      root.querySelector(
        ':scope > ul.rows input[aria-label="Fallback row 2"]',
      ) as HTMLInputElement | null;
    expect(
      root.querySelector(':scope > ul.rows textarea[aria-label="Weight mods of row 2"]'),
    ).not.toBeNull();

    toggle()!.checked = true;
    toggle()!.dispatchEvent(new Event('change'));
    expect(changes.at(-1)?.entries).toEqual([
      { weight: 3, result: 'turns $[direction]' },
      { result: 'ends', fallback: true },
    ]);

    fixture.componentRef.setInput('table', changes.at(-1));
    fixture.detectChanges();
    expect(root.querySelector(':scope > ul.rows input[aria-label="Weight of row 2"]')).toBeNull();
    expect(root.querySelector(':scope > ul.rows .weight.fallback')?.textContent?.trim()).toBe(
      'else',
    );
    const shares = [...root.querySelectorAll(':scope > ul.rows .share')].map((s) =>
      s.textContent?.trim(),
    );
    expect(shares).toEqual(['100%', '']);
    expect(
      root.querySelector(':scope > ul.rows textarea[aria-label="Weight mods of row 2"]'),
    ).toBeNull();
    expect(root.querySelector(':scope > ul.rows input[aria-label="Limit of row 2"]')).toBeNull();
    expect(toggle()!.checked).toBe(true);
  });

  it('has no fallback in a range table', () => {
    const { fixture, root, button } = render({
      name: 'r',
      type: 'range',
      entries: [{ range: '*', result: 'x' }],
    });
    button('More of row 1').click();
    fixture.detectChanges();
    expect(root.querySelector('input[aria-label="Fallback row 1"]')).toBeNull();
  });

  it('changes the table at every key in a parsed field, keeping the text as typed until it is left', () => {
    const { root, fixture, changes, type, button } = render();
    button('More of row 1').click();
    fixture.detectChanges();
    const attributes = 'textarea[aria-label="Attributes of row 1"]';

    // As the page does: the table it is given follows each change
    type(attributes, 'typ:');
    fixture.componentRef.setInput('table', changes.at(-1));
    fixture.detectChanges();
    expect(changes.at(-1)?.entries?.[0].attributes?.['typ'] ?? []).toEqual([]);
    expect((root.querySelector(attributes) as HTMLTextAreaElement).value).toBe('typ:');

    type(attributes, 'typ: vapen,');
    fixture.componentRef.setInput('table', changes.at(-1));
    fixture.detectChanges();
    expect(changes.at(-1)?.entries?.[0].attributes).toEqual({ typ: ['vapen'] });
    expect((root.querySelector(attributes) as HTMLTextAreaElement).value).toBe('typ: vapen,');

    root.querySelector(attributes)!.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    expect((root.querySelector(attributes) as HTMLTextAreaElement).value).toBe('typ: vapen');
  });

  it('edits the parameters and attributes of the table itself', () => {
    const { root, fixture, changes, type, button } = render();
    expect(root.querySelector('textarea[aria-label="Attributes of paths"]')).toBeNull();

    button('Parameters and attributes of paths').click();
    fixture.detectChanges();
    type('input[aria-label="Parameters set by paths"]', 'vapen, ras:alv', 'input');
    type('textarea[aria-label="Attributes of paths"]', 'typ: vapen', 'input');
    type('input[aria-label="Parameters set by paths"]', ' ', 'input');

    expect(changes[0]?.parameters).toEqual(['vapen', 'ras:alv']);
    expect(changes[1]?.attributes).toEqual({ typ: ['vapen'] });
    expect(changes[2]).not.toHaveProperty('parameters');
  });

  it('opens the parameters and attributes of a table that has them', () => {
    const { root, button } = render({
      ...paths,
      parameters: ['vapen'],
      attributes: { typ: ['vapen'] },
    });

    expect(button('Parameters and attributes of paths').textContent).toContain('(2)');
    expect(
      (root.querySelector('input[aria-label="Parameters set by paths"]') as HTMLInputElement).value,
    ).toBe('vapen');
  });

  it('adds and removes sub-tables', () => {
    const { root, changes, button } = render();

    button('Add sub-table').click();
    (
      root.querySelector('button[aria-label="Remove sub-table direction"]') as HTMLButtonElement
    ).click();

    expect(changes[0]?.subTables?.map((t) => t.name)).toEqual(['direction', 'sub_2']);
    expect(changes[1]?.subTables).toEqual([]);
  });

  it('shows the range of each row of a range table, without weights or chances', () => {
    const { root, fixture, changes, type, button } = render({
      name: 'skadebonus',
      type: 'range',
      entries: [
        { range: '1-4', result: '' },
        { range: '5-*', result: 'd4', weightMods: { x: '+1' } },
        { range: '7-3', result: 'bad' },
      ],
    });

    const ranges = [...root.querySelectorAll('input.range')] as HTMLInputElement[];
    expect(ranges.map((r) => r.value)).toEqual(['1-4', '5-*', '7-3']);
    expect(ranges.map((r) => r.classList.contains('invalid'))).toEqual([false, false, true]);
    expect(root.querySelector('input.weight')).toBeNull();
    expect(root.querySelector('.share')).toBeNull();
    expect(root.querySelector('.columns')?.textContent).toContain('Range');
    expect(root.querySelector('.columns')?.textContent).not.toContain('%');

    type('input[aria-label="Range of row 1"]', '1-3');
    button('Add row').click();
    button('More of row 2').click();
    fixture.detectChanges();

    expect(changes[0]?.entries?.[0]).toEqual({ range: '1-3', result: '' });
    expect(changes[1]?.entries?.[3]).toEqual({ range: '0-0', result: '' });
    expect(root.querySelector('textarea[aria-label="Weight mods of row 2"]')).toBeNull();
  });

  it('sets the variable a range table looks up, value when left empty, and has no value field for weights', () => {
    const { root, changes, type } = render({
      name: 'skadebonus',
      type: 'range',
      entries: [{ range: '*', result: '' }],
    });
    const value = root.querySelector('input[aria-label="Value of skadebonus"]') as HTMLInputElement;
    expect(value.value).toBe('');
    expect(value.placeholder).toBe('value');

    type('input[aria-label="Value of skadebonus"]', ' STO ', 'input');
    expect(changes.at(-1)?.value).toBe('STO');
    type('input[aria-label="Value of skadebonus"]', '  ', 'input');
    expect(changes.at(-1)).not.toHaveProperty('value', expect.anything());

    expect(render().root.querySelector('input[aria-label^="Value of"]')).toBeNull();
  });

  it('turns weights into consecutive ranges and back when the type changes', () => {
    const { root, changes } = render();
    const select = root.querySelector('select[aria-label="Type of paths"]') as HTMLSelectElement;
    expect(select.value).toBe('weight');

    select.value = 'range';
    select.dispatchEvent(new Event('change'));

    expect(changes[0]?.type).toBe('range');
    expect(changes[0]?.entries).toEqual([
      { range: '1-3', result: 'turns $[direction]' },
      { range: '4-4', result: 'ends' },
    ]);
    expect(changes[0]?.subTables?.[0]).toEqual(paths.subTables?.[0]);

    const back = render(changes[0]!);
    const rangeSelect = back.root.querySelector('select') as HTMLSelectElement;
    expect(rangeSelect.value).toBe('range');
    rangeSelect.value = 'weight';
    rangeSelect.dispatchEvent(new Event('change'));
    expect(back.changes[0]?.entries).toEqual(paths.entries);
  });

  it('only shows the table in read only mode', () => {
    const { root } = render(paths, true);

    expect(root.querySelector('input.result')?.hasAttribute('readonly')).toBe(true);
    const labels = [...root.querySelectorAll('button')].map((b) => b.textContent?.trim());
    expect(labels).not.toContain('Add row');
    expect(root.querySelector('button.trash')).toBeNull();
  });

  describe('the forms to fill in', () => {
    const band: RandomTable = {
      name: 'band',
      entries: [{ weight: 1, forms: { 'orc.yaml': '$1', 'gone.yaml': '2' } }],
      subTables: [{ name: 'more', entries: [{ result: 'x' }] }],
    };
    const opened = (table = band, readOnly = false) => {
      const editor = render(table, readOnly);
      editor.fixture.componentRef.setInput('formNames', ['orc.yaml', 'wolf.yaml', 'a.yaml']);
      editor.fixture.detectChanges();
      editor.button('More of row 1').click();
      editor.fixture.detectChanges();
      return editor;
    };
    const add = 'select[aria-label="Add a form to row 1"]';

    it('are listed with how many, those the project does not have marked, and counted under More', () => {
      const { root } = opened();
      const names = [...root.querySelectorAll('.form-name')];
      expect(names.map((n) => n.textContent?.trim())).toEqual(['orc.yaml', 'gone.yaml']);
      expect(names.map((n) => n.classList.contains('unknown'))).toEqual([false, true]);
      expect(
        [...root.querySelectorAll<HTMLInputElement>('.form-count')].map((i) => i.value),
      ).toEqual(['$1', '2']);
      expect(root.querySelector('.rows .more')?.textContent?.trim()).toBe('More (2)');
      expect(root.querySelector<HTMLInputElement>('input.result')!.placeholder).toBe(
        'forms: orc.yaml, gone.yaml',
      );
    });

    it('are added once from the project, changed and removed', () => {
      const { root, changes, type, button } = opened();
      const options = [...root.querySelector(add)!.querySelectorAll('option')];
      expect(options.map((o) => o.textContent)).toEqual(['Add form...', 'wolf.yaml', 'a.yaml']);

      type(add, 'wolf.yaml', 'change');
      type('input[aria-label="How many of orc.yaml in row 1"]', 'd(4) ? 1 : 2');
      button('Remove form gone.yaml').click();
      type(add, '', 'change');

      expect(changes.map((c) => c!.entries![0].forms)).toEqual([
        { 'orc.yaml': '$1', 'gone.yaml': '2', 'wolf.yaml': '1' },
        { 'orc.yaml': 'd(4) ? 1 : 2', 'gone.yaml': '2' },
        { 'orc.yaml': '$1' },
      ]);
      expect(root.querySelector<HTMLSelectElement>(add)!.value).toBe('');
    });

    it('are no more of a row when the last is removed', () => {
      const { changes, button } = opened({
        name: 'band',
        entries: [{ weight: 1, result: 'x', forms: { 'orc.yaml': '1' } }],
      });
      button('Remove form orc.yaml').click();
      expect(changes[0]!.entries![0]).toEqual({ weight: 1, result: 'x' });
    });

    it('are offered in sub-tables too, and cannot be changed read only', () => {
      const { root, fixture } = opened();
      const sub = root.querySelector('app-generator-table-editor')!;
      (sub.querySelector('.rows .more') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(sub.querySelectorAll(`${add} option`)).toHaveLength(4);
      TestBed.resetTestingModule();

      const readOnly = opened(band, true).root;
      expect(readOnly.querySelector(add)).toBeNull();
      expect(readOnly.querySelector<HTMLInputElement>('.form-count')!.readOnly).toBe(true);
    });

    it('tells when the project has none', () => {
      const editor = render();
      editor.button('More of row 1').click();
      editor.fixture.detectChanges();
      expect(editor.root.textContent).toContain('The project has no forms yet.');
    });
  });

  describe('a table with more rows than a page', () => {
    const count = 2 * ROWS_A_PAGE + 5;
    const long: RandomTable = {
      name: 'long',
      entries: Array.from({ length: count }, (_, i) => ({ weight: 1, result: `r${i + 1}` })),
    };
    const results = (root: HTMLElement) =>
      [...root.querySelectorAll<HTMLInputElement>('input.result')].map((i) => i.value);

    it('draws a page of them, and goes to the others', () => {
      const { fixture, root, button, changes, type } = render(long);
      expect(results(root)).toHaveLength(ROWS_A_PAGE);
      expect(root.querySelector('.pages')!.textContent).toContain('of 405');
      expect(button('Previous').disabled).toBe(true);

      button('Next').click();
      fixture.detectChanges();
      expect(results(root)[0]).toBe('r201');
      type('input.result', 'changed');
      expect(changes.at(-1)!.entries![200].result).toBe('changed');

      const pages = root.querySelector<HTMLSelectElement>('.pages select')!;
      expect([...pages.options].map((o) => o.textContent)).toEqual(['1-200', '201-400', '401-405']);
      pages.value = '2';
      pages.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      expect(results(root)).toEqual(['r401', 'r402', 'r403', 'r404', 'r405']);
      expect(button('Next').disabled).toBe(true);
    });

    it('shows a row added at the end, and the last page left when rows go', () => {
      const { fixture, root, button, changes } = render(long);
      button('Add row').click();
      fixture.componentRef.setInput('table', changes.at(-1)!);
      fixture.detectChanges();
      expect(results(root)).toHaveLength(6);

      fixture.componentRef.setInput('table', { ...long, entries: long.entries!.slice(0, 3) });
      fixture.detectChanges();
      expect(results(root)).toEqual(['r1', 'r2', 'r3']);
      expect(root.querySelector('.pages')).toBeNull();
    });

    it('follows a row moved past the end of the page', () => {
      const { fixture, root, changes } = render(long);
      const handles = root.querySelectorAll<HTMLElement>('[data-reorder-handle]');
      handles[ROWS_A_PAGE - 1].dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true }),
      );
      fixture.componentRef.setInput('table', changes.at(-1)!);
      fixture.detectChanges();
      expect(results(root).slice(0, 2)).toEqual(['r200', 'r202']);
    });
  });
});
