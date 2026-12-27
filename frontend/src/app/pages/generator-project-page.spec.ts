import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { Observable, of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardErrors, provideBoardStore } from '../../testing/board-store';
import {
  GeneratorForm,
  GeneratorProject,
  GeneratorTable,
  GeneratorUploadResult,
  RandomTable,
  SampleSet,
  TableVariable,
} from '../core/generator-models';
import { GeneratorApiService } from '../core/generator-api.service';
import { MapState } from '../core/models';
import { GeneratorProjectHeader } from './generator-project-header';
import { GeneratorProjectPage } from './generator-project-page';
import { NoticeService } from '../ui/notices';

/** The map shown on the board. */
const town = {
  id: 'm1',
  name: 'Town',
  originX: 0,
  originY: 0,
  worldWidth: 2100,
  worldHeight: 1400,
  tokens: [],
  objects: [],
} as unknown as MapState;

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

async function render(
  mine = true,
  overrides: Record<string, unknown> = {},
  query: Record<string, string> = {},
) {
  const api = {
    project: vi.fn(() => of({ ...project, mine })),
    tables: vi.fn(() =>
      of([
        { name: 'paths', updatedAt: '' },
        { name: 'weather', updatedAt: '' },
      ]),
    ),
    table: vi.fn(() => of(paths)),
    tableVariables: vi.fn(() => of<TableVariable[]>([])),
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
    texts: vi.fn(() =>
      of({ tables: { paths: 'turns [direction]' }, forms: { 'orc.yaml': orc.content } }),
    ),
    form: vi.fn(() => of(orc)),
    saveForm: vi.fn((_: string, __: string, name: string, content: string) =>
      of({ ...orc, name, content, warnings: [] }),
    ),
    rollForm: vi.fn(() => of(['type: NPC\nname: Grak\n', 'type: NPC\nname: Urg\n'])),
    samples: vi.fn(() => of<SampleSet[]>([])),
    addSamples: vi.fn(() => of<GeneratorUploadResult | null>(null)),
  };
  Object.assign(api, overrides);
  const board = {
    activeMap: signal(town),
    ...boardErrors(),
    addToken: vi.fn(),
  };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      {
        provide: ActivatedRoute,
        useValue: {
          snapshot: {
            paramMap: convertToParamMap({ projectId: 'p1' }),
            queryParamMap: convertToParamMap(query),
          },
        },
      },
      { provide: GeneratorApiService, useValue: api },
      ...provideBoardStore(board),
    ],
  });
  const router = TestBed.inject(Router);
  vi.spyOn(router, 'navigate').mockResolvedValue(true);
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
  return { fixture, root, api, board, router, button, settle };
}

async function openOrc(page: { root: HTMLElement; settle: () => Promise<void> }) {
  const formButton = [...page.root.querySelectorAll('.table-button')].find(
    (b) => b.textContent?.trim() === 'orc.yaml',
  ) as HTMLButtonElement;
  formButton.click();
  await page.settle();
}

function told(): string[] {
  return TestBed.inject(NoticeService)
    .notices()
    .map(({ kind, text }) => `${kind}: ${text}`);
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
      expect(told()).toEqual(['success: Added skadebonus, krokodil.yaml.']);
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

  it('links back to the projects or the board with worded links in the page header', async () => {
    const { root } = await render();
    const back = (label: string) =>
      root.querySelector<HTMLAnchorElement>(`app-page-header a[aria-label="${label}"]`)!;
    expect(back('Back to the projects').textContent?.trim()).toBe('Projects');
    expect(back('Back to the projects').getAttribute('href')).toBe('/generator');
    expect(back('Back to board').textContent?.trim()).toBe('Board');
    expect(back('Back to board').getAttribute('href')).toBe('/board');
    expect(root.querySelector('app-page-header h1')?.textContent).toBe('Enchanted wood');
    expect(root.querySelector('app-page-header .meta')?.textContent).toBe('Private');
  });

  describe('editing the project', () => {
    /** The page, attached so that the focus can be checked. */
    let attached: HTMLElement | undefined;

    async function open(updateProject = vi.fn((): Observable<GeneratorProject> => of(project))) {
      const page = await render(true, { updateProject });
      attached = page.root;
      document.body.appendChild(page.root);
      const edit = () => page.root.querySelector<HTMLButtonElement>('[aria-label="Edit project"]');
      const field = (label: string) =>
        page.root.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
      edit()!.click();
      await page.settle();
      return { ...page, edit, field, updateProject };
    }

    afterEach(() => attached?.remove());

    it('puts the cursor in the name, and Escape leaves it as it was with the focus back on the edit button', async () => {
      const { fixture, root, edit, field, updateProject, settle } = await open();
      const header = fixture.debugElement.query(By.directive(GeneratorProjectHeader))
        .componentInstance as GeneratorProjectHeader;
      expect(header.editingProject()).toBe(true);
      expect(document.activeElement).toBe(field('Project name'));
      expect(root.querySelector('app-page-header h1')).toBeNull();

      field('Project description')!.value = 'Typed';
      field('Project description')!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
      await settle();

      expect(header.editingProject()).toBe(false);
      expect(field('Project name')).toBeNull();
      expect(updateProject).not.toHaveBeenCalled();
      expect(root.querySelector('app-page-header h1')?.textContent).toBe('Enchanted wood');
      expect(document.activeElement).toBe(edit());
    });

    it('saves it, says in the form why the server refused it, and puts the focus back once saved', async () => {
      const updateProject = vi
        .fn<() => Observable<GeneratorProject>>()
        .mockReturnValueOnce(
          throwError(
            () => new HttpErrorResponse({ status: 409, error: { message: 'Name taken' } }),
          ),
        )
        .mockReturnValueOnce(
          of({ ...project, name: 'Dark wood', description: 'Paths', isPublic: true }),
        );
      const { root, edit, field, settle } = await open(updateProject);
      const save = () => root.querySelector<HTMLButtonElement>('.project-form [type="submit"]')!;
      const type = (label: string, text: string) => {
        field(label)!.value = text;
        field(label)!.dispatchEvent(new Event('input'));
      };
      type('Project name', ' Dark wood ');
      type('Project description', 'Paths');
      await settle();

      save().click();
      await settle();
      expect(root.querySelector('.project-form [role="alert"]')?.textContent).toContain(
        'Name taken',
      );
      expect(field('Project name')).not.toBeNull();

      save().click();
      await settle();
      expect(updateProject).toHaveBeenLastCalledWith('p1', {
        name: 'Dark wood',
        description: 'Paths',
        isPublic: false,
      });
      expect(field('Project name')).toBeNull();
      expect(root.querySelector('app-page-header h1')?.textContent).toBe('Dark wood');
      expect(root.querySelector('app-page-header p')?.textContent).toBe('Paths');
      expect(root.querySelector('app-page-header .meta')?.textContent).toBe('Public');
      expect(document.activeElement).toBe(edit());
    });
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

  it('opens the table or form the link names, as Edit in Tables links to a creature form', async () => {
    const { root, api } = await render(true, {}, { open: 'orc.yaml' });

    expect(api.form).toHaveBeenCalledWith('p1', 'orc.yaml');
    expect(api.table).not.toHaveBeenCalled();
    expect(root.querySelector('.table-button.active')?.textContent?.trim()).toBe('orc.yaml');
    TestBed.resetTestingModule();

    const gone = await render(true, {}, { open: 'dragon.yaml' });
    expect(gone.api.table).toHaveBeenCalledWith('p1', 'paths');
    expect(gone.api.form).not.toHaveBeenCalled();
  });

  describe('finding tables and forms', () => {
    const tables = [
      { name: 'weather', updatedAt: '' },
      { name: 'Room_10', updatedAt: '' },
      { name: 'room_2', updatedAt: '' },
      { name: 'paths', updatedAt: '' },
    ];
    const texts = {
      tables: { weather: 'Rain\nkind: wet', paths: 'turns [direction]', Room_10: '', room_2: '' },
      forms: {
        'vätte.yaml': 'type: NPC\nname: Vätte\ndescription: |\n  **Svartfolk** – s. 54\n',
        'orc.yaml': 'type: NPC\nname: Orch\ndescription: Svartfolk\n',
        'blodsalv.yaml': 'type: NPC\n',
      },
    };
    /** The server's lists, in an order of their own; forms added are listed from then on. */
    const lists = () => {
      const forms = [
        { name: 'vätte.yaml', updatedAt: '' },
        { name: 'orc.yaml', updatedAt: '' },
        { name: 'blodsalv.yaml', updatedAt: '' },
      ];
      return {
        tables: vi.fn(() => of(tables)),
        forms: vi.fn(() => of([...forms])),
        texts: vi.fn(() => of(texts)),
        form: vi.fn((_: string, name: string) => of({ ...orc, name })),
        createForm: vi.fn((_: string, name: string) => {
          forms.push({ name, updatedAt: '' });
          return of({ ...orc, name, content: '', warnings: [] });
        }),
        createTable: vi.fn((_: string, name: string) =>
          of({ ...paths, name, table: { name, entries: [] }, warnings: [] }),
        ),
      };
    };
    /** The names a list shows, without the line a search found them by. */
    const listed = (root: HTMLElement, label: string) =>
      [...root.querySelectorAll(`ul[aria-label="${label}"] .table-button`)].map((b) =>
        [...b.childNodes]
          .filter((n) => n.nodeType === Node.TEXT_NODE)
          .map((n) => n.textContent)
          .join('')
          .trim(),
      );
    const lines = (root: HTMLElement) =>
      [...root.querySelectorAll('.table-button .found')].map((l) => l.textContent);
    const headings = (root: HTMLElement) =>
      [...root.querySelectorAll('.list-heading h2')].map((h) => h.textContent?.trim());
    const search = (root: HTMLElement) =>
      root.querySelector('input[aria-label="Search tables and forms"]') as HTMLInputElement;
    const typeIn = (
      page: Awaited<ReturnType<typeof render>>,
      input: HTMLInputElement,
      text: string,
    ) => {
      input.value = text;
      input.dispatchEvent(new Event('input'));
      page.fixture.detectChanges();
    };
    const press = (
      page: Awaited<ReturnType<typeof render>>,
      input: HTMLInputElement,
      key: string,
    ) => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true, bubbles: true }));
      page.fixture.detectChanges();
    };
    const scrolled: Element[] = [];

    beforeEach(() => {
      scrolled.length = 0;
      Object.defineProperty(Element.prototype, 'scrollIntoView', {
        configurable: true,
        value(this: Element) {
          scrolled.push(this);
        },
      });
    });

    afterEach(() => {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    });

    it("lists them in alphabetical order, numbers by value, whatever the server's order, and opens the first", async () => {
      const { root, api } = await render(true, lists());

      expect(listed(root, 'Tables')).toEqual(['paths', 'room 2', 'Room 10', 'weather']);
      expect(listed(root, 'Forms')).toEqual(['blodsalv.yaml', 'orc.yaml', 'vätte.yaml']);
      expect(headings(root)).toEqual(['Tables · 4', 'Forms · 3', 'Hit location tables · 0']);
      expect(api.table).toHaveBeenCalledWith('p1', 'paths');
      expect(scrolled.map((b) => b.textContent?.trim())).toEqual(['paths']);
    });

    it('scrolls the list to the table or form the link opens', async () => {
      await render(true, lists(), { open: 'vätte.yaml' });
      expect(scrolled.map((b) => b.textContent?.trim())).toEqual(['vätte.yaml']);
    });

    it('finds by name, then by text with the line found; Enter opens the best, Escape shows all again', async () => {
      const page = await render(true, lists());
      const { root, api } = page;
      const field = search(root);

      typeIn(page, field, 'svartfolk');
      expect(listed(root, 'Tables')).toEqual([]);
      expect(root.querySelector('ul[aria-label="Tables"] .empty')?.textContent?.trim()).toBe(
        'No table matches.',
      );
      expect(listed(root, 'Forms')).toEqual(['orc.yaml', 'vätte.yaml']);
      expect(lines(root)).toEqual(['description: Svartfolk', 'Svartfolk – s. 54']);
      expect(headings(root)).toEqual([
        'Tables · 0 of 4',
        'Forms · 2 of 3',
        'Hit location tables · 0 of 0',
      ]);

      typeIn(page, field, 'ORCH');
      expect(listed(root, 'Forms')).toEqual(['orc.yaml']); // the name it gives
      expect(lines(root)).toEqual([]);
      press(page, field, 'Enter');
      await page.settle();
      expect(api.form).toHaveBeenCalledWith('p1', 'orc.yaml');

      typeIn(page, field, 'wet');
      expect(listed(root, 'Tables')).toEqual(['weather']);
      expect(lines(root)).toEqual(['kind: wet']);

      press(page, field, 'Escape');
      expect(field.value).toBe('');
      expect(listed(root, 'Tables')).toHaveLength(4);
      expect(listed(root, 'Forms')).toHaveLength(3);
    });

    it('adds a form from New under its heading, opening it in sight', async () => {
      const api = lists();
      const page = await render(true, api);
      const { root } = page;
      const newButtons = [...root.querySelectorAll<HTMLButtonElement>('.list-heading button')];
      expect(newButtons.map((b) => b.textContent?.trim())).toEqual(['New', 'New', 'New']);

      newButtons[1].click();
      page.fixture.detectChanges();
      const name = root.querySelector('input[aria-label="New form name"]') as HTMLInputElement;
      expect(document.activeElement).toBe(name);
      expect(newButtons[1].getAttribute('aria-expanded')).toBe('true');
      press(page, name, 'Escape');
      expect(root.querySelector('input[aria-label="New form name"]')).toBeNull();

      newButtons[1].click();
      page.fixture.detectChanges();
      const again = root.querySelector('input[aria-label="New form name"]') as HTMLInputElement;
      typeIn(page, again, 'zombie');
      expect(root.querySelector('.list .hint')?.textContent).toBe('Saved as zombie.txt');
      again.form!.requestSubmit();
      await page.settle();

      expect(api.createForm).toHaveBeenCalledWith('p1', 'zombie.txt');
      expect(root.querySelector('input[aria-label="New form name"]')).toBeNull();
      expect(listed(root, 'Forms')).toContain('zombie.txt');
      expect(root.querySelector('.table-button.active')?.textContent?.trim()).toBe('zombie.txt');
      expect(scrolled.at(-1)?.textContent?.trim()).toBe('zombie.txt');
    });

    it('says that a full project takes no more, before a name is typed', async () => {
      const many = (count: number, extension: string) =>
        Array.from({ length: count }, (_, i) => ({ name: `n${i}${extension}`, updatedAt: '' }));
      const api = {
        ...lists(),
        tables: vi.fn(() => of(many(1000, ''))),
        forms: vi.fn(() => of(many(999, '.txt'))),
      };
      const page = await render(true, api);
      const { root } = page;
      const newButtons = [...root.querySelectorAll<HTMLButtonElement>('.list-heading button')];

      newButtons[0].click();
      page.fixture.detectChanges();
      expect(root.querySelector('.problem')?.textContent).toBe(
        'This project has 1000 tables, the most it can have',
      );
      expect(root.querySelector('input[aria-label="New table name"]')).toBeNull();

      newButtons[1].click();
      page.fixture.detectChanges();
      expect(root.querySelector('input[aria-label="New form name"]')).not.toBeNull();
    });

    it('offers what was searched for as the name of a new one when nothing matches', async () => {
      const api = lists();
      const page = await render(true, api);
      const { root } = page;
      typeIn(page, search(root), 'zombie');
      expect(root.querySelector('.find [role=status]')?.textContent).toBe(
        'Nothing matches "zombie".',
      );
      const offers = [...root.querySelectorAll<HTMLButtonElement>('.list .empty button')];
      expect(offers.map((b) => b.textContent?.trim())).toEqual([
        'New table "zombie"',
        'New form "zombie"',
      ]);

      offers[0].click();
      page.fixture.detectChanges();
      const name = root.querySelector('input[aria-label="New table name"]') as HTMLInputElement;
      expect(name.value).toBe('zombie');
      expect(
        [...root.querySelectorAll('.list .empty button')].map((b) => b.textContent?.trim()),
      ).toEqual(['New form "zombie"']);
      name.form!.requestSubmit();
      await page.settle();
      expect(api.createTable).toHaveBeenCalledWith('p1', 'zombie');
      expect(search(root).value).toBe('');
    });

    it('finds a table or form by what was saved in it since the page opened', async () => {
      const saved = { ...texts, tables: { ...texts.tables, paths: 'ends' } };
      const api = { ...lists(), texts: vi.fn(() => of(texts)) };
      const page = await render(true, api);
      const { root, fixture, button, settle } = page;
      api.texts.mockReturnValue(of(saved));

      const result = root.querySelector('input.result') as HTMLInputElement;
      result.value = 'ends';
      result.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      button('Save')!.click();
      await settle();
      typeIn(page, search(root), 'ends');
      expect(listed(root, 'Tables')).toEqual(['paths']);
      expect(lines(root)).toEqual(['ends']);

      typeIn(page, search(root), '');
      await openOrc(page);
      const text = root.querySelector('textarea[aria-label="Form text"]') as HTMLTextAreaElement;
      text.value = 'type: NPC\nname: Orch\nnote: zombie\n';
      text.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      button('Save')!.click();
      await settle();
      typeIn(page, search(root), 'zombie');
      expect(listed(root, 'Forms')).toEqual(['orc.yaml']);
      expect(lines(root)).toEqual(['note: zombie']);
    });

    it("offers nothing to add in another game master's project", async () => {
      const page = await render(false, lists());
      const { root } = page;
      expect(root.querySelectorAll('.list-heading button')).toHaveLength(0);
      typeIn(page, search(root), 'zombie');
      expect(root.querySelectorAll('.list .empty button')).toHaveLength(0);
      expect([...root.querySelectorAll('.list .empty')].map((e) => e.textContent?.trim())).toEqual([
        'No table matches.',
        'No form matches.',
      ]);
    });
    describe('by labels', () => {
      /** The lists of tables and forms, a table and two forms labeled. */
      const labeled = () => ({
        ...lists(),
        texts: vi.fn(() =>
          of({
            ...texts,
            forms: {
              ...texts.forms,
              'vätte.yaml': 'type: NPC\nname: Vätte\nlabels: [Svartfolk]\n',
              'orc.yaml': 'type: NPC\nname: Orch\nlabels: [svartfolk, Människor]\n',
            },
            tableLabels: { weather: ['Väder'] },
          }),
        ),
      });
      const labelList = (root: HTMLElement) =>
        [...root.querySelectorAll('ul[aria-label="Labels"] button')].map((b) =>
          b.textContent?.replace(/\s+/g, ' ').trim(),
        );
      const labelButton = (root: HTMLElement, name: string) =>
        [...root.querySelectorAll('ul[aria-label="Labels"] button')].find((b) =>
          b.textContent?.trim().startsWith(name),
        ) as HTMLButtonElement;

      it('are listed up to 500, and the search finds the others', async () => {
        const all = Array.from({ length: 501 }, (_, i) => `L${1000 + i}`);
        const forms = { ...texts.forms, 'orc.yaml': `type: NPC\nlabels: [${all.join(', ')}]\n` };
        const page = await render(true, {
          ...lists(),
          texts: vi.fn(() => of({ ...texts, forms })),
        });
        const { root } = page;
        const items = () => root.querySelectorAll('ul[aria-label="Labels"] li');

        expect(labelList(root)).toHaveLength(500);
        expect(items()[500].textContent).toBe('The first 500. Search to find the others.');
        typeIn(page, search(root), 'L1500');
        expect(labelList(root)).toEqual(['L1500 1']);
        expect(items()).toHaveLength(1);
      });

      it('are listed with how many carry them, and a click shows only what carries one', async () => {
        const page = await render(true, labeled());
        const { root, fixture } = page;

        expect(headings(root)[0]).toBe('Labels · 3');
        expect(labelList(root)).toEqual(['Människor 1', 'Svartfolk 2', 'Väder 1']);

        labelButton(root, 'Svartfolk').click();
        fixture.detectChanges();

        expect(search(root).value).toBe('label:Svartfolk ');
        expect(labelButton(root, 'Svartfolk').getAttribute('aria-pressed')).toBe('true');
        expect(listed(root, 'Tables')).toEqual([]);
        expect(listed(root, 'Forms')).toEqual(['orc.yaml', 'vätte.yaml']);

        labelButton(root, 'Svartfolk').click();
        fixture.detectChanges();
        expect(search(root).value).toBe('');
        expect(listed(root, 'Forms')).toHaveLength(3);
      });

      it('find as names do, and label: keeps only what carries one', async () => {
        const page = await render(true, labeled());
        const { root } = page;

        typeIn(page, search(root), 'människa');
        expect(listed(root, 'Forms')).toEqual(['orc.yaml']);
        expect(lines(root)).toEqual(['Label: Människor']);
        expect(headings(root)[0]).toBe('Labels · 1 of 3');
        expect(labelList(root)).toEqual(['Människor 1']);

        typeIn(page, search(root), 'label:svartfolk vät');
        expect(listed(root, 'Forms')).toEqual(['vätte.yaml']);

        // Nothing carries it: no table or form is offered by that name.
        typeIn(page, search(root), 'label:troll');
        expect(root.querySelector('.find .empty')?.textContent).toContain('Nothing matches');
        expect(root.querySelectorAll('.list .empty button')).toHaveLength(0);
      });

      it('are completed in the search', async () => {
        const page = await render(true, labeled());
        const { root } = page;
        const field = search(root);
        field.dispatchEvent(new Event('focus'));

        typeIn(page, field, 'lab');
        press(page, field, 'Tab');
        expect(field.value).toBe('label:');
        expect(
          [...root.querySelectorAll('[role=option] .text')].map((o) => o.textContent).sort(),
        ).toEqual(['Människor', 'Svartfolk', 'Väder']);
      });

      it('are put on the open form as an unsaved change of its text, and saved with it', async () => {
        const page = await render(true, labeled());
        const { root, api, fixture, button, settle } = page;
        await openOrc(page);
        const text = () =>
          root.querySelector('textarea[aria-label="Form text"]') as HTMLTextAreaElement;

        (root.querySelector('app-item-labels button.add') as HTMLButtonElement).click();
        fixture.detectChanges();
        const find = root.querySelector(
          'input[aria-label="Find or create a label"]',
        ) as HTMLInputElement;
        typeIn(page, find, 'Skog');
        press(page, find, 'Enter');

        expect(text().value).toBe('type: NPC\nname: $[namn]\nlabels: [Skog]\n');
        expect(fixture.componentInstance.hasUnsavedChanges()).toBe(true);
        button('Save')!.click();
        await settle();
        expect(api.saveForm).toHaveBeenCalledWith(
          'p1',
          'orc.yaml',
          'orc.yaml',
          'type: NPC\nname: $[namn]\nlabels: [Skog]\n',
        );
        expect(labelList(root)).toContain('Skog 1');
      });

      it('are put on the open table, in its JSON too, and taken off by Revert', async () => {
        const page = await render(true, labeled());
        const { root, api, fixture, button, settle } = page;
        (
          [...root.querySelectorAll('.table-button')].find(
            (b) => b.textContent?.trim() === 'paths',
          ) as HTMLButtonElement
        ).click();
        await settle();

        (root.querySelector('app-item-labels button.add') as HTMLButtonElement).click();
        fixture.detectChanges();
        const find = root.querySelector(
          'input[aria-label="Find or create a label"]',
        ) as HTMLInputElement;
        typeIn(page, find, 'väd');
        press(page, find, 'Enter');

        expect(
          [...root.querySelectorAll('app-item-labels .row > .tag')].map((t) =>
            t.firstChild?.textContent?.trim(),
          ),
        ).toEqual(['Väder']);
        button('Revert')!.click();
        fixture.detectChanges();
        expect(root.querySelectorAll('app-item-labels .row > .tag')).toHaveLength(0);

        // The search stays open for another label.
        const again = root.querySelector(
          'input[aria-label="Find or create a label"]',
        ) as HTMLInputElement;
        typeIn(page, again, 'Vägar');
        press(page, again, 'Enter');
        button('Raw')!.click();
        fixture.detectChanges();
        const raw = root.querySelector('textarea[aria-label="Table JSON"]') as HTMLTextAreaElement;
        expect(JSON.parse(raw.value)).toMatchObject({ name: 'paths', labels: ['Vägar'] });
        button('Save')!.click();
        await settle();
        expect(api.saveTable).toHaveBeenCalledWith(
          'p1',
          'paths',
          expect.objectContaining({ name: 'paths', labels: ['Vägar'] }),
        );
      });

      it("are only shown in another game master's project", async () => {
        const content = 'type: NPC\nname: Orch\nlabels: [svartfolk, Människor]\n';
        const page = await render(false, {
          ...labeled(),
          form: vi.fn((_: string, name: string) => of({ ...orc, name, content })),
        });
        const { root } = page;
        await openOrc(page);

        expect(root.querySelector('app-item-labels button')).toBeNull();
        expect(
          [...root.querySelectorAll('app-item-labels .row > .tag')].map((t) =>
            t.textContent?.trim(),
          ),
        ).toEqual(['svartfolk', 'Människor']);
      });
    });
  });

  it('keeps what is open in the address, so a table or form has a link of its own', async () => {
    const page = await render();
    const navigate = vi.mocked(page.router.navigate);
    const opened = () => navigate.mock.calls.map(([, extras]) => extras?.queryParams?.['open']);
    expect(opened()).toEqual(['paths']);
    expect(navigate.mock.calls[0][1]).toMatchObject({ replaceUrl: true });

    await openOrc(page);
    expect(opened().at(-1)).toBe('orc.yaml');
  });

  it('deletes the open table after asking, taking it out of the address', async () => {
    const deleteTable = vi.fn(() => of(null));
    const page = await render(true, { deleteTable });
    const { root, settle } = page;
    root.querySelector<HTMLButtonElement>('button[aria-label="Delete table paths"]')!.click();
    await settle();
    [...root.querySelectorAll<HTMLButtonElement>('app-confirm-dialog button')]
      .find((b) => b.textContent?.trim() === 'Delete table')!
      .click();
    await settle();

    expect(deleteTable).toHaveBeenCalledWith('p1', 'paths');
    expect(vi.mocked(page.router.navigate).mock.calls.at(-1)?.[1]?.queryParams).toEqual({
      open: null,
    });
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

  describe('a save under way', () => {
    function typeResult(root: HTMLElement, text: string) {
      const result = root.querySelector('input.result') as HTMLInputElement;
      result.value = text;
      result.dispatchEvent(new Event('input'));
    }

    const savedEnds: GeneratorTable = {
      ...paths,
      table: { name: 'paths', entries: [{ weight: 1, result: 'ends' }] },
      warnings: [],
    };

    it('keeps what is typed while it saves, unsaved against what was saved', async () => {
      const saving = new Subject<GeneratorTable>();
      const { root, fixture, button, settle } = await render(true, {
        saveTable: vi.fn(() => saving),
      });
      typeResult(root, 'ends');
      fixture.detectChanges();
      button('Save')!.click();
      typeResult(root, 'ends here');
      fixture.detectChanges();

      saving.next(savedEnds);
      saving.complete();
      await settle();

      expect((root.querySelector('input.result') as HTMLInputElement).value).toBe('ends here');
      expect(root.querySelector('.unsaved')).not.toBeNull();
      expect(fixture.componentInstance.hasUnsavedChanges()).toBe(true);
    });

    it('takes the saved table when nothing was typed meanwhile', async () => {
      const saving = new Subject<GeneratorTable>();
      const { root, fixture, button, settle } = await render(true, {
        saveTable: vi.fn(() => saving),
      });
      typeResult(root, 'ends');
      fixture.detectChanges();
      button('Save')!.click();

      saving.next(savedEnds);
      saving.complete();
      await settle();

      expect(root.querySelector('.unsaved')).toBeNull();
      expect(fixture.componentInstance.hasUnsavedChanges()).toBe(false);
    });

    /** Saves "paths", then opens "weather" discarding the changes, before the save has answered. */
    async function openWeatherWhileSaving(saved: GeneratorTable) {
      const saving = new Subject<GeneratorTable>();
      const weather: GeneratorTable = {
        name: 'weather',
        table: { name: 'weather', entries: [{ weight: 1, result: 'rain' }] },
        warnings: [],
        updatedAt: '',
      };
      const page = await render(true, {
        saveTable: vi.fn(() => saving),
        table: vi.fn((_: string, name: string) => of(name === 'weather' ? weather : paths)),
      });
      const { root, fixture, button, settle } = page;
      typeResult(root, 'ends');
      fixture.detectChanges();
      button('Save')!.click();
      const weatherButton = [...root.querySelectorAll('.table-button')].find(
        (b) => b.textContent?.trim() === 'weather',
      ) as HTMLButtonElement;
      weatherButton.click();
      fixture.detectChanges();
      button('Discard changes')!.click();
      await settle();
      expect((root.querySelector('input.result') as HTMLInputElement).value).toBe('rain');

      saving.next(saved);
      saving.complete();
      await settle();
      return page;
    }

    function current(root: HTMLElement): string | undefined {
      return root.querySelector('.table-button[aria-current="true"]')?.textContent?.trim();
    }

    it('leaves the table opened meanwhile as it is when it ends', async () => {
      const { root, fixture } = await openWeatherWhileSaving(savedEnds);

      expect((root.querySelector('input.result') as HTMLInputElement).value).toBe('rain');
      expect(current(root)).toBe('weather');
      expect(root.querySelector('.unsaved')).toBeNull();
      expect(fixture.componentInstance.hasUnsavedChanges()).toBe(false);
    });

    it('renames the table in the lists but keeps the one opened meanwhile selected', async () => {
      const renamed: GeneratorTable = {
        ...savedEnds,
        name: 'winding_paths',
        table: { name: 'winding_paths', entries: [{ weight: 1, result: 'ends' }] },
      };
      const { root, api } = await openWeatherWhileSaving(renamed);

      expect(api.tables).toHaveBeenCalledTimes(2);
      expect(current(root)).toBe('weather');
      expect((root.querySelector('input.result') as HTMLInputElement).value).toBe('rain');
    });

    it("keeps a form's text typed while it saves", async () => {
      const saving = new Subject<GeneratorForm>();
      const page = await render(true, { saveForm: vi.fn(() => saving) });
      const { root, fixture, button, settle } = page;
      await openOrc(page);
      const text = root.querySelector('textarea[aria-label="Form text"]') as HTMLTextAreaElement;
      text.value = 'type: NPC\nname: Grak\n';
      text.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      button('Save')!.click();
      text.value = 'type: NPC\nname: Grak the Bold\n';
      text.dispatchEvent(new Event('input'));
      fixture.detectChanges();

      saving.next({ ...orc, content: 'type: NPC\nname: Grak\n', warnings: [] });
      saving.complete();
      await settle();

      expect(
        (root.querySelector('textarea[aria-label="Form text"]') as HTMLTextAreaElement).value,
      ).toBe('type: NPC\nname: Grak the Bold\n');
      expect(fixture.componentInstance.hasUnsavedChanges()).toBe(true);
      expect(root.querySelector('ul.warnings')).toBeNull();
    });
  });

  it('counts weight mods being typed as unsaved before the field is left, and saves them', async () => {
    const { root, api, fixture, button, settle } = await render();
    const more = root.querySelector('button[aria-label="More of row 1"]') as HTMLButtonElement;
    more.click();
    fixture.detectChanges();
    expect(button('Save')!.disabled).toBe(true);

    const mods = root.querySelector(
      'textarea[aria-label="Weight mods of row 1"]',
    ) as HTMLTextAreaElement;
    mods.value = 'race:elf: *10';
    mods.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(fixture.componentInstance.hasUnsavedChanges()).toBe(true);
    expect(root.querySelector('.unsaved')).not.toBeNull();
    expect(button('Save')!.disabled).toBe(false);
    button('Save')!.click();
    await settle();
    expect(api.saveTable).toHaveBeenCalledWith('p1', 'paths', {
      name: 'paths',
      entries: [{ weight: 1, result: 'turns [direction]', weightMods: { 'race:elf': '*10' } }],
    });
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

  describe('table tabs', () => {
    const tabs = (root: HTMLElement) => [
      ...root.querySelectorAll<HTMLButtonElement>('[role=tablist] > [role=tab]'),
    ];
    const selected = (root: HTMLElement) =>
      root.querySelector('[role=tab][aria-selected=true]')?.textContent?.trim();
    const press = (tab: HTMLElement, key: string) =>
      tab.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

    it('are a tab list with only the selected tab in the Tab order, naming the panel it shows', async () => {
      const { root, fixture } = await render();
      expect(root.querySelector('[role=tablist]')?.getAttribute('aria-label')).toBe('Table view');
      const [design, raw] = tabs(root);
      expect([design.textContent?.trim(), raw.textContent?.trim()]).toEqual(['Design', 'Raw']);
      expect(design.getAttribute('aria-selected')).toBe('true');
      expect(raw.getAttribute('aria-selected')).toBe('false');
      expect([design.tabIndex, raw.tabIndex]).toEqual([0, -1]);
      expect(design.getAttribute('aria-controls')).toBe('table-panel');
      const panel = root.querySelector('[role=tabpanel]')!;
      expect(panel.id).toBe('table-panel');
      expect(panel.getAttribute('aria-labelledby')).toBe(design.id);

      raw.click();
      fixture.detectChanges();
      expect([design.tabIndex, raw.tabIndex]).toEqual([-1, 0]);
      expect(panel.getAttribute('aria-labelledby')).toBe(raw.id);
    });

    it('move with the arrow keys, round from the last to the first, and with Home and End', async () => {
      const { root, fixture } = await render();
      const [design, raw] = tabs(root);
      const steps: [HTMLElement, string, HTMLElement][] = [
        [design, 'ArrowRight', raw],
        [raw, 'ArrowRight', design],
        [design, 'ArrowLeft', raw],
        [raw, 'Home', design],
        [design, 'End', raw],
      ];
      for (const [from, key, to] of steps) {
        press(from, key);
        fixture.detectChanges();
        expect(selected(root), `${key} from ${from.textContent?.trim()}`).toBe(
          to.textContent?.trim(),
        );
        expect(document.activeElement).toBe(to);
      }
    });

    it('do not move to Design while the JSON is broken', async () => {
      const { root, fixture } = await render();
      const [, raw] = tabs(root);
      raw.click();
      fixture.detectChanges();
      const text = root.querySelector('textarea[aria-label="Table JSON"]') as HTMLTextAreaElement;
      text.value = '{"name": "paths",';
      text.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      raw.focus();

      press(raw, 'ArrowRight');
      fixture.detectChanges();

      expect(selected(root)).toBe('Raw');
      expect(document.activeElement).toBe(raw);
    });
  });

  describe('unsaved changes', () => {
    /** Whether the browser would ask before the tab is closed or reloaded. */
    function unloadAsks(): boolean {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    }

    it('has the browser ask before closing the tab while the table is unsaved', async () => {
      const { root, fixture } = await render();
      expect(unloadAsks()).toBe(false);

      const result = root.querySelector('input.result') as HTMLInputElement;
      result.value = 'ends';
      result.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(unloadAsks()).toBe(true);

      fixture.destroy();
      expect(unloadAsks()).toBe(false);
    });

    it("counts a change to the project's name and description, until it is saved or canceled", async () => {
      const updateProject = vi.fn((_: string, changes: Partial<GeneratorProject>) =>
        of({ ...project, ...changes }),
      );
      const { root, fixture, button, settle } = await render(true, { updateProject });
      const page = fixture.componentInstance;
      const edit = () => {
        (root.querySelector('[aria-label="Edit project"]') as HTMLButtonElement).click();
        fixture.detectChanges();
      };
      const typeName = (name: string) => {
        const input = root.querySelector('input[aria-label="Project name"]') as HTMLInputElement;
        input.value = name;
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();
      };

      edit();
      expect(page.hasUnsavedChanges()).toBe(false);
      typeName('Dark wood');
      expect(page.hasUnsavedChanges()).toBe(true);
      expect(unloadAsks()).toBe(true);
      typeName('Enchanted wood');
      expect(page.hasUnsavedChanges()).toBe(false);

      typeName('Dark wood');
      button('Cancel')!.click();
      fixture.detectChanges();
      expect(page.hasUnsavedChanges()).toBe(false);
      expect(unloadAsks()).toBe(false);

      edit();
      typeName('Dark wood');
      (root.querySelector('form.project-form') as HTMLFormElement).dispatchEvent(
        new Event('submit'),
      );
      await settle();
      expect(updateProject).toHaveBeenCalledWith('p1', {
        name: 'Dark wood',
        description: '',
        isPublic: false,
      });
      expect(page.hasUnsavedChanges()).toBe(false);
    });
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

  it('tells what an upload added at the top of the page', async () => {
    const { root, fixture } = await render();
    const input = root.querySelector('input[type=file]') as HTMLInputElement;
    Object.defineProperty(input, 'files', {
      value: [new File(['{}'], 'direction.json')],
      configurable: true,
    });
    input.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    expect(
      TestBed.inject(NoticeService)
        .notices()
        .map(({ kind, text }) => ({ kind, text })),
    ).toEqual([{ kind: 'success', text: 'Added direction.' }]);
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
      expect(told()).toContain('success: Added direction.');
    });

    it('uploads nothing when canceled', async () => {
      const { root, api, settle } = await uploadUndecided();

      dialogButton(root, 'Cancel').click();
      await settle();

      expect(api.upload).toHaveBeenCalledTimes(1);
      expect(root.querySelector('[role=dialog]')).toBeNull();
      expect(told()).toEqual(['info: Nothing was uploaded.']);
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
      expect(told()).toContain('success: Added direction.');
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

    it('keeps the Design tab closed while a row has attributes that are not lists', async () => {
      const problem = 'attributes must be lists';
      const { root, button } = await render(true, {
        tables: vi.fn(() => of([{ name: 'paths', updatedAt: '', problem }])),
        table: vi.fn(() =>
          of<GeneratorTable>({
            name: 'paths',
            table: null,
            warnings: [],
            updatedAt: '',
            raw: '{"name": "paths", "entries": [{"result": "x", "attributes": {"type": "weapon"}}]}',
            problem,
          }),
        ),
      });

      expect(root.textContent).toContain('The table paths, row 1: attribute "type" must be a list');
      const design = [...root.querySelectorAll('[role=tab]')].find(
        (t) => t.textContent?.trim() === 'Design',
      ) as HTMLButtonElement;
      expect(design.disabled).toBe(true);
      expect(button('Save')?.disabled).toBe(true);
    });

    it('is saved as a table once fixed in the Raw tab, JSON5 and all', async () => {
      const { root, api, fixture, button, settle } = await openBroken();
      expect(root.querySelector('.to-fix')).not.toBeNull();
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
      expect(root.querySelector('.to-fix')).toBeNull();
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

  it('asks for the variables of the table to roll again when it is saved', async () => {
    const { api, root, fixture, button, settle } = await render();
    expect(api.tableVariables).toHaveBeenLastCalledWith('p1', 'paths');
    const asked = api.tableVariables.mock.calls.length;
    api.tableVariables.mockReturnValue(of([{ name: 'STO', required: false, text: false }]));

    const result = root.querySelector('input.result') as HTMLInputElement;
    result.value = 'turns ${$STO}';
    result.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(api.tableVariables).toHaveBeenCalledTimes(asked);
    button('Save')!.click();
    await settle();
    await settle();

    expect(api.tableVariables).toHaveBeenCalledTimes(asked + 1);
    expect(root.querySelector('app-table-variables .hint')?.textContent).toBe('Can use STO.');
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

  it('rolls a form and adds the filled-in sheets to the map', async () => {
    const page = await render();
    const { root, api, board, router, button, settle } = page;
    await openOrc(page);

    expect(root.querySelector('input[aria-label="Parameters"]')).toBeNull();
    expect(root.querySelector('input[aria-label="Variables"]')).toBeNull();
    (root.querySelector('.roll form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await settle();

    expect(api.rollForm).toHaveBeenCalledWith('p1', 'orc.yaml', 1);
    const results = [...root.querySelectorAll('.form-results pre')].map((p) => p.textContent);
    expect(results).toEqual(['type: NPC\nname: Grak\n', 'type: NPC\nname: Urg\n']);

    vi.mocked(router.navigate).mockClear(); // opening the form put it in the address
    button('Add to Map')!.click();
    expect(board.addToken.mock.calls.map(([t]) => t.label)).toEqual(['Grak', 'Urg']);
    expect(router.navigate).not.toHaveBeenCalled();
    expect(button('Copy')).toBeDefined();
  });

  describe('hit location tables', () => {
    const kentaur: GeneratorForm = {
      name: 'Kentaurer.yaml',
      content: [
        'type: Hit locations',
        'labels: [Djur]',
        'Kentaurer:',
        '  die: 20',
        '  total hp box: 0,0,2,2',
        '  locations:',
        '    1:',
        '      name: Bakben # 1/2 av KP',
        '      rolls: 1-10',
        '      box: 4,4,2,2',
        '    2:',
        '      name: Huvud # 1/4 av KP',
        '      rolls: 11-20',
        '',
      ].join('\n'),
      warnings: [],
      updatedAt: '',
    };
    const createForm = vi.fn((_: string, name: string, content: string) =>
      of({ name, content, warnings: [], updatedAt: '' }),
    );
    const withBody = (mine = true, query: Record<string, string> = {}) =>
      render(
        mine,
        {
          forms: vi.fn(() =>
            of([
              { name: 'Kentaurer.yaml', updatedAt: '' },
              { name: 'orc.yaml', updatedAt: '' },
            ]),
          ),
          texts: vi.fn(() =>
            of({
              tables: {},
              forms: { 'orc.yaml': orc.content, 'Kentaurer.yaml': kentaur.content },
            }),
          ),
          form: vi.fn((_: string, name: string) => of(name === 'Kentaurer.yaml' ? kentaur : orc)),
          saveForm: vi.fn((_: string, __: string, name: string, content: string) =>
            of({ ...kentaur, name, content }),
          ),
          createForm,
        },
        query,
      );
    const listed = (root: HTMLElement, label: string) =>
      [...root.querySelectorAll(`ul[aria-label="${label}"] .table-button`)].map((b) =>
        b.textContent?.trim(),
      );
    const field = (root: HTMLElement, label: string) =>
      root.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement;

    it('lists them on their own, by the table name, and not among the forms to fill in or roll', async () => {
      const { root } = await withBody();
      expect(listed(root, 'Hit location tables')).toEqual(['Kentaurer']);
      expect(listed(root, 'Forms')).toEqual(['orc.yaml']);
      expect(root.querySelector('#forms-heading')?.textContent).toContain('· 1');
      expect(root.querySelector('#bodies-heading')?.textContent).toContain('· 1');
      const rollable = [...root.querySelectorAll('.roll option')].map((o) => o.textContent?.trim());
      expect(rollable).not.toContain('Kentaurer.yaml');
    });

    it('opens one in Design, where a change keeps its labels and comments, and the file takes the table name', async () => {
      const { root, api, fixture, button, settle } = await withBody(true, {
        open: 'Kentaurer.yaml',
      });
      expect(root.querySelector('section.editor')?.getAttribute('aria-label')).toBe(
        'Hit location table',
      );
      expect(root.querySelector('input[aria-label="Form name"]')).toBeNull();
      expect(field(root, 'Table name').value).toBe('Kentaurer');
      // Total HP is always placed in a project: a campaign that does not track it leaves it out.
      expect([...root.querySelectorAll('.box.extra')].map((b) => b.textContent?.trim())).toContain(
        'Total HP',
      );

      const name = field(root, 'Table name');
      name.value = 'Kentaur';
      name.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      button('Save')!.click();
      await settle();

      const [, from, to, content] = vi.mocked(api.saveForm).mock.calls[0];
      expect([from, to]).toEqual(['Kentaurer.yaml', 'Kentaur.yaml']);
      expect(content).toContain('type: Hit locations\nlabels: [Djur]\nKentaur:\n');
      expect(content).toContain('name: Bakben # 1/2 av KP');
    });

    it('edits one as text, Design waiting while the text holds no table, and Save with it', async () => {
      const { root, fixture, button } = await withBody(true, { open: 'Kentaurer.yaml' });
      const tab = (label: string) =>
        [...root.querySelectorAll('[role="tab"]')].find(
          (t) => t.textContent?.trim() === label,
        ) as HTMLButtonElement;
      tab('Text').click();
      fixture.detectChanges();
      const text = root.querySelector(
        'textarea[aria-label="Hit location table text"]',
      ) as HTMLTextAreaElement;
      expect(text.value).toBe(kentaur.content);

      text.value = 'type: Hit locations\n';
      text.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(root.querySelector('.tab-panel .problem')?.textContent).toContain(
        'No hit location table to design',
      );
      expect(tab('Design').getAttribute('aria-disabled') ?? String(tab('Design').disabled)).toBe(
        'true',
      );
      expect(button('Save')!.disabled).toBe(true);

      text.value = kentaur.content.replace('rolls: 11-20', 'rolls: 9-20');
      text.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(button('Save')!.title).toBe(
        'Fix the text first: a campaign would leave out a part of it.',
      );
      expect(button('Save')!.disabled).toBe(true);
      expect(root.querySelector('.tab-panel .problem')?.textContent).toContain(
        'Design would leave out: location 2 Huvud 9-20',
      );
    });

    it('keeps a location in Design while its rolls are typed over another, saying why it cannot be saved', async () => {
      const { root, fixture, button } = await withBody(true, { open: 'Kentaurer.yaml' });
      const lowest = root.querySelector(
        'input[aria-label="Lowest roll of Huvud"]',
      ) as HTMLInputElement;
      lowest.value = '9';
      lowest.dispatchEvent(new Event('input'));
      fixture.detectChanges();

      expect(root.querySelector('input[aria-label="Lowest roll of Huvud"]')).not.toBeNull();
      expect(root.querySelector('.problem')?.textContent).toBe('Bakben and Huvud share rolls.');
      expect(button('Save')!.title).toBe('Bakben and Huvud share rolls.');
      expect(button('Save')!.disabled).toBe(true);
    });

    it('adds a new one as a form named after it, without locations on a D20 and with Total HP', async () => {
      const { root, fixture, settle } = await withBody();
      const heading = root.querySelector('#bodies-heading')!.parentElement!;
      (heading.querySelector('button') as HTMLButtonElement).click();
      fixture.detectChanges();
      const name = field(root, 'New hit location table name');
      name.value = ' Bevingade varelser ';
      name.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      (name.closest('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
      await settle();

      expect(createForm).toHaveBeenCalledWith(
        'p1',
        'Bevingade varelser.yaml',
        'type: Hit locations\nBevingade varelser:\n  die: 20\n  total hp box: 0,0,2,2\n  locations:\n',
      );
      expect(field(root, 'Table name').value).toBe('Bevingade varelser');
    });

    it('shows one read only to another game master, as a list and a figure with nothing to drag', async () => {
      const { root } = await withBody(false, { open: 'Kentaurer.yaml' });
      expect(root.querySelector('#bodies-heading')).not.toBeNull();
      expect(root.querySelector('input[aria-label="Table name"]')).toBeNull();
      const rows = [...root.querySelectorAll('table.read-only tbody tr')].map((r) =>
        [...r.querySelectorAll('td')].map((d) => d.textContent?.trim()),
      );
      expect(rows).toEqual([
        ['1', 'Bakben', '1-10'],
        ['2', 'Huvud', '11-20'],
      ]);
      expect(root.querySelector('app-hit-figure-layout .tools')).toBeNull();
      expect(root.querySelector('app-hit-figure-layout span.body')?.textContent?.trim()).toBe(
        'Bakben',
      );
    });

    it('lists one by its table name, and renames its form only when the table is renamed', async () => {
      const serpent = kentaur.content.replace('Kentaurer:', 'Serpent:');
      const { root, api, fixture, button, settle } = await render(
        true,
        {
          forms: vi.fn(() => of([{ name: 'Serpenter.yaml', updatedAt: '' }])),
          texts: vi.fn(() => of({ tables: {}, forms: { 'Serpenter.yaml': serpent } })),
          form: vi.fn(() => of({ ...kentaur, name: 'Serpenter.yaml', content: serpent })),
          saveForm: vi.fn((_: string, __: string, name: string, content: string) =>
            of({ ...kentaur, name, content }),
          ),
        },
        { open: 'Serpenter.yaml' },
      );
      expect(listed(root, 'Hit location tables')).toEqual(['Serpent']);

      const lowest = field(root, 'Lowest roll of Huvud');
      lowest.value = '12';
      lowest.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      button('Save')!.click();
      await settle();
      expect(vi.mocked(api.saveForm).mock.calls[0].slice(1, 3)).toEqual([
        'Serpenter.yaml',
        'Serpenter.yaml',
      ]);
    });

    it('hides the list from another game master when the project has none', async () => {
      const { root } = await render(false);
      expect(root.querySelector('#bodies-heading')).toBeNull();
    });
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
