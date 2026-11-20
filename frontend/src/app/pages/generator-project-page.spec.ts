import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import {
  GeneratorForm,
  GeneratorProject,
  GeneratorTable,
  GeneratorUploadResult,
  SampleSet,
  RandomTable,
} from '../core/generator';
import { GeneratorApiService } from '../core/generator-api.service';
import { PendingSheetImport } from '../core/pending-sheet-import';
import { GeneratorProjectPage } from './generator-project-page';

const project: GeneratorProject = {
  id: 'p1',
  name: 'Enchanted wood',
  description: '',
  isPublic: false,
  ownerName: 'Olle',
  mine: true,
  tableCount: 2,
  formCount: 1,
  updatedAt: '2026-11-09T20:00:00Z',
};

const orc: GeneratorForm = {
  name: 'orc.yaml',
  content: 'type: NPC\nname: $[namn]\n',
  warnings: ['There is no table called namn'],
  updatedAt: '',
};

const paths: GeneratorTable = {
  name: 'paths',
  table: { name: 'paths', entries: [{ weight: 1, result: 'turns [direction]' }] },
  warnings: ['paths, row 1: no table called direction'],
  updatedAt: '',
};

async function render(mine = true, overrides: Record<string, unknown> = {}) {
  const api = {
    project: vi.fn(() => of({ ...project, mine })),
    tables: vi.fn(() =>
      of([
        { name: 'paths', updatedAt: '' },
        { name: 'weather', updatedAt: '' },
      ]),
    ),
    table: vi.fn(() => of(paths)),
    saveTable: vi.fn((_: string, __: string, table: RandomTable) =>
      of({ ...paths, table, warnings: [] }),
    ),
    roll: vi.fn(() => of([{ result: 'turns left', attributes: { kind: ['path'] } }])),
    upload: vi.fn(() =>
      of<GeneratorUploadResult>({
        added: ['direction'],
        replaced: [],
        errors: [],
        conflicts: [],
        undecided: [],
        toFix: [],
      }),
    ),
    forms: vi.fn(() => of([{ name: 'orc.yaml', updatedAt: '' }])),
    form: vi.fn(() => of(orc)),
    saveForm: vi.fn((_: string, __: string, name: string, content: string) =>
      of({ ...orc, name, content, warnings: [] }),
    ),
    rollForm: vi.fn(() => of(['type: NPC\nname: Grak\n', 'type: NPC\nname: Urg\n'])),
    samples: vi.fn(() => of<SampleSet[]>([])),
    addSamples: vi.fn(() => of<GeneratorUploadResult | null>(null)),
  };
  Object.assign(api, overrides);
  const router = { navigate: vi.fn(async () => true) };
  TestBed.configureTestingModule({
    providers: [
      { provide: Router, useValue: router },
      {
        provide: ActivatedRoute,
        useValue: { snapshot: { paramMap: convertToParamMap({ projectId: 'p1' }) } },
      },
      { provide: GeneratorApiService, useValue: api },
    ],
  });
  const fixture = TestBed.createComponent(GeneratorProjectPage);
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  };
  fixture.detectChanges();
  await settle();
  const root = fixture.nativeElement as HTMLElement;
  const button = (label: string) =>
    [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as
      HTMLButtonElement | undefined;
  return { fixture, root, api, router, button, settle };
}

async function openOrc(page: { root: HTMLElement; settle: () => Promise<void> }) {
  const formButton = [...page.root.querySelectorAll('.table-button')].find(
    (b) => b.textContent?.trim() === 'orc.yaml',
  ) as HTMLButtonElement;
  formButton.click();
  await page.settle();
}

describe('GeneratorProjectPage', () => {
  describe('sample tables', () => {
    function emptyProject() {
      let added = false;
      return {
        tables: vi.fn(() => of(added ? [{ name: 'skadebonus', updatedAt: '' }] : [])),
        forms: vi.fn(() => of(added ? [{ name: 'krokodil.yaml', updatedAt: '' }] : [])),
        samples: vi.fn(() => of([{ name: 'Drakar & Demoner', tables: 4, forms: 2 }])),
        addSamples: vi.fn(() => {
          added = true;
          return of<GeneratorUploadResult>({
            added: ['skadebonus', 'krokodil.yaml'],
            replaced: [],
            errors: [],
            conflicts: [],
            undecided: [],
            toFix: [],
          });
        }),
      };
    }

    it("offers an empty project of the user's own the sample tables, and starts it from the one picked", async () => {
      const { root, api, button, settle } = await render(true, emptyProject());
      const offer = button('Drakar & Demoner: 4 tables, 2 forms');
      expect(root.textContent).toContain(
        'Or start from the sample tables that come with RemoteRPG',
      );

      offer!.click();
      await settle();
      await settle();

      expect(api.addSamples).toHaveBeenCalledWith('p1', 'Drakar & Demoner');
      expect(api.table).toHaveBeenCalledWith('p1', 'skadebonus');
      expect(root.textContent).toContain('Added skadebonus, krokodil.yaml.');
      expect(button('Drakar & Demoner: 4 tables, 2 forms')).toBeUndefined();
    });

    it("offers nothing in a project with tables, or in another game master's", async () => {
      const filled = await render(true);
      expect(filled.api.samples).not.toHaveBeenCalled();
      TestBed.resetTestingModule();

      const empty = emptyProject();
      const others = await render(false, empty);
      expect(empty.samples).not.toHaveBeenCalled();
      expect(others.root.textContent).toContain('This project has no tables.');
    });
  });

  it('cuts long table and form names short in the list, with the whole name in a title', async () => {
    const { root } = await render(true, {
      tables: vi.fn(() => of([{ name: 'magic_items_of_the_old_kingdoms', updatedAt: '' }])),
    });
    const buttons = [...root.querySelectorAll<HTMLButtonElement>('.table-button')];
    expect(buttons.map((b) => [b.textContent?.trim(), b.title])).toEqual([
      ['magic items of the old kingdoms', 'magic items of the old kingdoms'],
      ['orc.yaml', 'orc.yaml'],
    ]);
    expect(buttons.every((b) => b.classList.contains('ellipsis'))).toBe(true);
  });

  it('goes back to the projects or the board with worded buttons', async () => {
    const { root, router } = await render();
    const back = (label: string) =>
      root.querySelector<HTMLButtonElement>(`header [aria-label="${label}"]`)!;
    expect(back('Back to the projects').textContent?.trim()).toBe('Projects');
    expect(back('Back to board').textContent?.trim()).toBe('Board');
    back('Back to the projects').click();
    expect(router.navigate).toHaveBeenCalledWith(['/generator']);
    back('Back to board').click();
    expect(router.navigate).toHaveBeenCalledWith(['/board']);
  });

  it('opens the first table with its warnings', async () => {
    const { root, api } = await render();

    expect(api.table).toHaveBeenCalledWith('p1', 'paths');
    expect(root.querySelector('.table-button.active')?.textContent?.trim()).toBe('paths');
    expect(root.querySelector('ul.warnings')?.textContent).toContain('no table called direction');
    expect((root.querySelector('input.result') as HTMLInputElement).value).toBe(
      'turns [direction]',
    );
  });

  it('saves the changes to the table', async () => {
    const { root, api, fixture, button, settle } = await render();
    expect(button('Save')?.disabled).toBe(true);

    const result = root.querySelector('input.result') as HTMLInputElement;
    result.value = 'ends';
    result.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(root.querySelector('.unsaved')).not.toBeNull();
    expect(fixture.componentInstance.hasUnsavedChanges()).toBe(true);
    button('Save')!.click();
    await settle();

    expect(api.saveTable).toHaveBeenCalledWith('p1', 'paths', {
      name: 'paths',
      entries: [{ weight: 1, result: 'ends' }],
    });
    expect(root.querySelector('.unsaved')).toBeNull();
    expect(root.querySelector('ul.warnings')).toBeNull();
  });

  it('saves a name typed with spaces trimmed and with underscores', async () => {
    const { root, api, fixture, button, settle } = await render();
    const name = root.querySelector('input[aria-label="Table name"]') as HTMLInputElement;
    name.value = ' winding paths ';
    name.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    button('Save')!.click();
    await settle();

    expect(api.saveTable).toHaveBeenCalledWith('p1', 'paths', {
      name: 'winding_paths',
      entries: [{ weight: 1, result: 'turns [direction]' }],
    });
    expect(name.value).toBe('winding paths');
  });

  it('edits the table as JSON in the Raw tab and saves it', async () => {
    const { root, api, fixture, button, settle } = await render();
    button('Raw')!.click();
    fixture.detectChanges();

    const raw = root.querySelector('textarea[aria-label="Table JSON"]') as HTMLTextAreaElement;
    expect(JSON.parse(raw.value)).toEqual(paths.table);
    raw.value = '{"name": "paths", "entries": [{"weight": 3, "result": "ends"}]}';
    raw.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(fixture.componentInstance.hasUnsavedChanges()).toBe(true);

    button('Design')!.click();
    fixture.detectChanges();
    expect((root.querySelector('input.result') as HTMLInputElement).value).toBe('ends');

    button('Save')!.click();
    await settle();
    expect(api.saveTable).toHaveBeenCalledWith('p1', 'paths', {
      name: 'paths',
      entries: [{ weight: 3, result: 'ends' }],
    });
  });

  it('blocks saving and the Design tab while the JSON is broken, until reverted', async () => {
    const { root, fixture, button } = await render();
    button('Raw')!.click();
    fixture.detectChanges();

    const raw = root.querySelector('textarea[aria-label="Table JSON"]') as HTMLTextAreaElement;
    raw.value = '{"name": "paths",';
    raw.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(root.querySelector('[role=alert]')?.textContent).toContain('Line 1, column 18');
    expect(button('Save')!.disabled).toBe(true);
    expect(button('Design')!.disabled).toBe(true);
    expect(fixture.componentInstance.hasUnsavedChanges()).toBe(true);

    button('Revert')!.click();
    fixture.detectChanges();
    const reverted = root.querySelector('textarea[aria-label="Table JSON"]') as HTMLTextAreaElement;
    expect(JSON.parse(reverted.value)).toEqual(paths.table);
    expect(button('Design')!.disabled).toBe(false);
    expect(fixture.componentInstance.hasUnsavedChanges()).toBe(false);
  });

  it('clears the warning once the missing table is uploaded, keeping unsaved changes', async () => {
    const { root, api, fixture, settle } = await render();
    const result = root.querySelector('input.result') as HTMLInputElement;
    result.value = 'turns [direction] twice';
    result.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    api.table.mockReturnValue(of({ ...paths, warnings: [] }));
    const input = root.querySelector('input[type=file]') as HTMLInputElement;
    Object.defineProperty(input, 'files', {
      value: [new File(['{}'], 'direction.json')],
      configurable: true,
    });
    input.dispatchEvent(new Event('change'));
    await settle();
    await settle();

    expect(api.upload).toHaveBeenCalled();
    expect(root.querySelector('ul.warnings')).toBeNull();
    expect((root.querySelector('input.result') as HTMLInputElement).value).toBe(
      'turns [direction] twice',
    );
    expect(fixture.componentInstance.hasUnsavedChanges()).toBe(true);
  });

  it('shows what an upload added for a few seconds', async () => {
    const { root, fixture } = await render();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const input = root.querySelector('input[type=file]') as HTMLInputElement;
      Object.defineProperty(input, 'files', {
        value: [new File(['{}'], 'direction.json')],
        configurable: true,
      });
      input.dispatchEvent(new Event('change'));
      await vi.advanceTimersByTimeAsync(0);
      fixture.detectChanges();
      expect(root.textContent).toContain('Added direction.');

      await vi.advanceTimersByTimeAsync(2500);
      fixture.detectChanges();
      expect(root.textContent).not.toContain('Added direction.');
    } finally {
      vi.useRealTimers();
    }
  });

  describe('a .json or .json5 file that is not clearly a table', () => {
    const dialogButton = (root: HTMLElement, label: string) =>
      [...root.querySelectorAll('[role=dialog] button')].find(
        (b) => b.textContent?.trim() === label,
      ) as HTMLButtonElement;

    async function uploadUndecided(files = [new File(['{'], 'loot.json5')]) {
      const page = await render();
      page.api.upload.mockReturnValueOnce(
        of<GeneratorUploadResult>({
          added: [],
          replaced: [],
          errors: [],
          conflicts: [],
          undecided: [{ file: 'loot.json5', reason: 'not valid JSON5 (line 3, column 7: oops)' }],
          toFix: [],
        }),
      );
      const input = page.root.querySelector('input[type=file]') as HTMLInputElement;
      Object.defineProperty(input, 'files', {
        value: files,
        configurable: true,
      });
      input.dispatchEvent(new Event('change'));
      await page.settle();
      await page.settle();
      return page;
    }

    it('asks whether it is a table or a form, saying why', async () => {
      const { root } = await uploadUndecided();

      const dialog = root.querySelector('[role=dialog]')!;
      expect(dialog.textContent).toContain('Table or form?');
      expect(dialog.textContent).toContain('loot.json5');
      expect(dialog.textContent).toContain('line 3, column 7');
      // A table is what such a file usually is.
      expect((dialog.querySelector('input[type=radio]') as HTMLInputElement).checked).toBe(true);
    });

    it('uploads again as the user says', async () => {
      const { root, api, settle } = await uploadUndecided();

      const form = root.querySelectorAll('[role=dialog] input[type=radio]')[1] as HTMLInputElement;
      form.checked = true;
      form.dispatchEvent(new Event('change'));
      dialogButton(root, 'Upload').click();
      await settle();
      await settle();

      expect(api.upload).toHaveBeenLastCalledWith('p1', [expect.any(File)], false, {
        'loot.json5': 'FORM',
      });
      expect(root.querySelector('[role=dialog]')).toBeNull();
      expect(root.textContent).toContain('Added direction.');
    });

    it('uploads nothing when cancelled', async () => {
      const { root, api, settle } = await uploadUndecided();

      dialogButton(root, 'Cancel').click();
      await settle();

      expect(api.upload).toHaveBeenCalledTimes(1);
      expect(root.querySelector('[role=dialog]')).toBeNull();
      expect(root.textContent).toContain('Nothing was uploaded.');
    });

    it('skips it and uploads the rest when several files were uploaded', async () => {
      const { root, api, settle } = await uploadUndecided([
        new File(['{'], 'loot.json5'),
        new File(['{}'], 'paths.json'),
      ]);
      expect(dialogButton(root, 'Cancel')).toBeUndefined();

      dialogButton(root, 'Skip').click();
      await settle();
      await settle();

      expect(api.upload).toHaveBeenLastCalledWith(
        'p1',
        [expect.any(File), expect.any(File)],
        false,
        {
          'loot.json5': 'SKIP',
        },
      );
      expect(root.textContent).toContain('Added direction.');
    });
  });

  describe('a table uploaded broken', () => {
    const raw = "{table: {name: 'paths', entries: [{result: 'left'}}";

    async function openBroken() {
      const problem = 'not valid JSON5 (line 1, column 50: oops)';
      return render(true, {
        tables: vi.fn(() => of([{ name: 'paths', updatedAt: '', problem }])),
        table: vi.fn(() =>
          of<GeneratorTable>({
            name: 'paths',
            table: null,
            warnings: [],
            updatedAt: '',
            raw,
            problem,
          }),
        ),
      });
    }

    it('is marked in the list and opens in the Raw tab, saying what to fix', async () => {
      const { root } = await openBroken();

      expect(root.querySelector('.table-button .to-fix')?.getAttribute('title')).toContain(
        'Needs fixing in the Raw tab',
      );
      expect(root.querySelector('[role=tab][aria-selected=true]')?.textContent?.trim()).toBe('Raw');
      expect(root.querySelector('ul.warnings')?.textContent).toContain(
        'Fix this table in the Raw tab before it can be rolled',
      );
      expect(root.textContent).toContain('Line 1');
      const design = [...root.querySelectorAll('[role=tab]')].find(
        (t) => t.textContent?.trim() === 'Design',
      ) as HTMLButtonElement;
      expect(design.disabled).toBe(true);
    });

    it('is saved as a table once fixed in the Raw tab, JSON5 and all', async () => {
      const { api, fixture, button, settle } = await openBroken();
      expect(button('Save')?.disabled).toBe(true);

      (fixture.componentInstance as unknown as { editRaw(text: string): void }).editRaw(
        "{table: {name: 'paths', entries: [{result: 'left'}]}}",
      );
      fixture.detectChanges();
      button('Save')!.click();
      await settle();

      expect(api.saveTable).toHaveBeenCalledWith('p1', 'paths', {
        name: 'paths',
        entries: [{ result: 'left' }],
      });
    });
  });

  it('says which uploaded tables are to be fixed', async () => {
    const { root, api, settle } = await render();
    api.upload.mockReturnValueOnce(
      of<GeneratorUploadResult>({
        added: ['loot'],
        replaced: [],
        errors: [],
        conflicts: [],
        undecided: [],
        toFix: ['loot: not valid JSON5 (line 1, column 9: oops)'],
      }),
    );
    const input = root.querySelector('input[type=file]') as HTMLInputElement;
    Object.defineProperty(input, 'files', {
      value: [new File(['{'], 'loot.json5')],
      configurable: true,
    });
    input.dispatchEvent(new Event('change'));
    await settle();
    await settle();

    expect(root.textContent).toContain('Added, but to be fixed in the Raw tab:');
    expect(root.textContent).toContain('loot: not valid JSON5 (line 1, column 9: oops)');
  });

  it('rechecks the warnings when the window gets focus', async () => {
    const { root, api, settle } = await render();
    api.table.mockReturnValue(of({ ...paths, warnings: [] }));
    window.dispatchEvent(new Event('focus'));
    await settle();
    expect(root.querySelector('ul.warnings')).toBeNull();
  });

  it('rolls and shows the results as text, or as JSON on request', async () => {
    const { root, api, settle, fixture } = await render();

    const times = root.querySelector('input[aria-label="Times"]') as HTMLInputElement;
    times.value = '3';
    times.dispatchEvent(new Event('input'));
    const parameters = root.querySelector('input[aria-label="Parameters"]') as HTMLInputElement;
    parameters.value = 'ras:alv, vapen';
    parameters.dispatchEvent(new Event('input'));
    const variables = root.querySelector('input[aria-label="Variables"]') as HTMLInputElement;
    variables.value = ' value=max(1, 2), STO=12 ';
    variables.dispatchEvent(new Event('input'));
    (root.querySelector('.roll form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await settle();

    expect(api.roll).toHaveBeenCalledWith(
      'p1',
      'paths',
      3,
      ['ras:alv', 'vapen'],
      'value=max(1, 2), STO=12',
    );
    // As text by default: the result, and the attributes under it.
    expect(
      [...root.querySelectorAll('.table-results li div')].map((s) => s.textContent?.trim()),
    ).toEqual(['turns left', 'kind: path']);

    // As the server's JSON on request, remembered for next time.
    const json = root.querySelector('.json-toggle input') as HTMLInputElement;
    json.checked = true;
    json.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(JSON.parse(root.querySelector('pre.results')?.textContent ?? '')).toEqual([
      { result: 'turns left', attributes: { kind: ['path'] } },
    ]);
    expect(localStorage.getItem('rrpg.tableResultsAsJson')).toBe('true');
    localStorage.removeItem('rrpg.tableResultsAsJson');
  });

  it('edits a form as text and saves it under a new name', async () => {
    const page = await render();
    const { root, api, fixture, button, settle } = page;
    await openOrc(page);

    expect(api.form).toHaveBeenCalledWith('p1', 'orc.yaml');
    expect(root.querySelector('ul.warnings')?.textContent).toContain('no table called namn');
    const text = root.querySelector('textarea[aria-label="Form text"]') as HTMLTextAreaElement;
    expect(text.value).toBe(orc.content);
    text.value = 'type: NPC\nname: Grak\n';
    text.dispatchEvent(new Event('input'));
    const name = root.querySelector('input[aria-label="Form name"]') as HTMLInputElement;
    name.value = 'goblin';
    name.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(fixture.componentInstance.hasUnsavedChanges()).toBe(true);

    button('Save')!.click();
    await settle();

    expect(api.saveForm).toHaveBeenCalledWith(
      'p1',
      'orc.yaml',
      'goblin.txt',
      'type: NPC\nname: Grak\n',
    );
    expect(fixture.componentInstance.hasUnsavedChanges()).toBe(false);
    expect(root.querySelector('ul.warnings')).toBeNull();
  });

  it('rolls a form and hands a filled-in sheet to the board', async () => {
    const page = await render();
    const { root, api, router, button, settle } = page;
    await openOrc(page);

    expect(root.querySelector('input[aria-label="Parameters"]')).toBeNull();
    expect(root.querySelector('input[aria-label="Variables"]')).toBeNull();
    (root.querySelector('.roll form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await settle();

    expect(api.rollForm).toHaveBeenCalledWith('p1', 'orc.yaml', 1);
    const results = [...root.querySelectorAll('.form-results pre')].map((p) => p.textContent);
    expect(results).toEqual(['type: NPC\nname: Grak\n', 'type: NPC\nname: Urg\n']);

    [...root.querySelectorAll('button')]
      .filter((b) => b.textContent?.trim() === 'Add as PC/NPC')[1]
      .click();
    expect(router.navigate).toHaveBeenCalledWith(['/board']);
    const file = TestBed.inject(PendingSheetImport).take();
    expect(file?.name).toBe('orc-2.yaml');
    expect(await file?.text()).toBe('type: NPC\nname: Urg\n');
    expect(button('Copy')).toBeDefined();
  });

  it('only lets another game master read, roll and download', async () => {
    const { root, button } = await render(false);

    expect(root.textContent).toContain('By Olle, read only');
    expect(button('Save')).toBeUndefined();
    expect(button('Upload')).toBeUndefined();
    expect(button('Roll')).toBeDefined();
    expect(button('Download all')).toBeDefined();
    expect(root.querySelector('input.result')?.hasAttribute('readonly')).toBe(true);
  });
});
