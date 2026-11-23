import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { provideBoardActions } from '../../../testing/board-actions';
import { GeneratorApiService } from '../../core/generator-api.service';
import { attributeLines } from '../../core/generator';
import { PendingNewOnMap } from '../../core/pending-new-on-map';
import { choiceKey, TableRoller } from './table-roller';

describe('attributeLines', () => {
  it('lists the attributes collected by name, leaving out empty ones', () => {
    expect(attributeLines({ kind: ['path', 'road'], age: ['old'], none: [] })).toEqual([
      'age: old',
      'kind: path, road',
    ]);
  });
});

describe('TableRoller', () => {
  afterEach(() => localStorage.clear());

  function setup(api: Partial<Record<keyof GeneratorApiService, unknown>> = {}) {
    const roll = vi.fn(() => of([{ result: 'turns left 300m', attributes: { kind: ['path'] } }]));
    const rollForm = vi.fn(() => of(['name: Grishak\nSTR: 14']));
    TestBed.configureTestingModule({
      providers: [
        {
          provide: GeneratorApiService,
          useValue: {
            myProjects: () =>
              of({
                canOwn: true,
                projects: [
                  { id: 'p1', name: 'Wilderness' },
                  { id: 'p2', name: 'Orcs' },
                ],
              }),
            tables: (id: string) =>
              of(
                id === 'p1'
                  ? [
                      { name: 'paths', updatedAt: '', problem: null },
                      { name: 'broken', updatedAt: '', problem: 'line 2' },
                    ]
                  : [],
              ),
            forms: (id: string) => of(id === 'p2' ? [{ name: 'orc', updatedAt: '' }] : []),
            tableVariables: () => of([]),
            roll,
            rollForm,
            ...api,
          },
        },
      ],
    });
    const actions = provideBoardActions();
    const fixture = TestBed.createComponent(TableRoller);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const open = async () => {
      const details = root.querySelector('details') as HTMLDetailsElement;
      details.open = true;
      details.dispatchEvent(new Event('toggle'));
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const select = () => root.querySelector('select') as HTMLSelectElement;
    const rollButton = () =>
      [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Roll')!;
    const results = () =>
      [...root.querySelectorAll('.results li')].map((li) =>
        [...li.querySelectorAll('span')].map((s) => s.textContent?.trim()),
      );
    const rollNow = async () => {
      rollButton().click();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const button = (label: string) =>
      [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);
    const click = (label: string) => {
      button(label)!.click();
      fixture.detectChanges();
    };
    return {
      fixture,
      root,
      actions,
      open,
      select,
      results,
      rollNow,
      roll,
      rollForm,
      button,
      click,
    };
  }

  it('loads nothing until opened, then offers the tables that can be rolled and the forms, by project', async () => {
    const myProjects = vi.fn(() => of({ canOwn: true, projects: [] }));
    setup({ myProjects });
    expect(myProjects).not.toHaveBeenCalled();
    TestBed.resetTestingModule();

    const { open, select } = setup();
    await open();
    const groups = [...select().querySelectorAll('optgroup')].map((g) => ({
      project: g.label,
      options: [...g.querySelectorAll('option')].map((o) => o.textContent?.trim()),
    }));
    expect(groups).toEqual([
      { project: 'Wilderness', options: ['paths'] },
      { project: 'Orcs', options: ['Form: orc'] },
    ]);
  });

  it('rolls a table and shows its result and attributes as text, the newest first', async () => {
    const { open, rollNow, results, roll } = setup();
    await open();
    await rollNow();
    await rollNow();

    expect(roll).toHaveBeenCalledWith('p1', 'paths', 1, [], '');
    expect(results()).toEqual([
      ['paths', 'turns left 300m', 'kind: path'],
      ['paths', 'turns left 300m', 'kind: path'],
    ]);
  });

  it('says so when the row rolled has no text', async () => {
    const { open, rollNow, results } = setup({ roll: () => of([{ result: '', attributes: {} }]) });
    await open();
    await rollNow();
    expect(results()).toEqual([['paths', '(the row has no text)']]);
  });

  it('fills in a form, and remembers the choice for next time', async () => {
    const { fixture, open, select, rollNow, results, rollForm } = setup();
    await open();
    select().value = choiceKey({ projectId: 'p2', kind: 'form', name: 'orc' });
    select().dispatchEvent(new Event('change'));
    fixture.detectChanges();
    await rollNow();

    expect(rollForm).toHaveBeenCalledWith('p2', 'orc', 1);
    expect(results()).toEqual([['orc', 'name: Grishak\nSTR: 14']]);
    expect(localStorage.getItem('rrpg.tableRollerChoice')).toBe('p2/form/orc');
    TestBed.resetTestingModule();

    const again = setup();
    await again.open();
    expect(again.select().value).toBe('p2/form/orc');
  });

  describe('a form that makes something', () => {
    async function rolled(text: string, form = 'orc.yaml') {
      const made = setup({
        tables: () => of([]),
        forms: (id: string) => of(id === 'p2' ? [{ name: form, updatedAt: '' }] : []),
        rollForm: () => of([text]),
      });
      await made.open();
      await made.rollNow();
      return made;
    }

    it('is added to the map, saying what was added and what was left out', async () => {
      const { root, actions, click } = await rolled('type: NPC\nname: Grak\nmood: bad\n');
      actions.addMade.mockReturnValue({
        mapName: 'Town',
        names: ['Grak'],
        counts: { PC: 0, NPC: 1, OBJECT: 0 },
        placed: [],
        problems: [{ index: 0, added: true, details: ['mood'] }],
      });
      click('Add to Map');

      expect(actions.addMade).toHaveBeenCalledWith([
        { kind: 'NPC', text: 'type: NPC\nname: Grak\nmood: bad\n', fallbackName: 'orc' },
      ]);
      expect([...root.querySelectorAll('.results p')].map((p) => p.textContent?.trim())).toEqual([
        'Added Grak to Town.',
        'Left out mood.',
      ]);
    });

    it('has its buttons above its text, which may be long', async () => {
      const { root, button } = await rolled('type: NPC\nname: Grak\n');
      const text = root.querySelector('.results .text')!;
      expect(
        button('Add to Map')!.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });

    it('says why it was not added', async () => {
      const { root, actions, click } = await rolled('type: NPC\nname: "Grak\n');
      actions.addMade.mockReturnValue({
        mapName: 'Town',
        names: [],
        counts: { PC: 0, NPC: 0, OBJECT: 0 },
        placed: [],
        problems: [{ index: 0, added: false, details: ['Missing quote'] }],
      });
      click('Add to Map');

      expect([...root.querySelectorAll('.results p')].map((p) => p.textContent?.trim())).toEqual([
        'Not added. Missing quote',
      ]);
      expect(root.querySelector('.results [role=alert]')).not.toBeNull();
    });

    it('says nothing while there is no map', async () => {
      const { root, click } = await rolled('type: PC\n');
      click('Add to Map');
      expect(root.querySelector('.results p')).toBeNull();
    });

    it('is opened in the form for a new PC, NPC or object', async () => {
      const { actions, click } = await rolled('type: NPC\nname: Grak\n');
      click('New on Map...');

      expect(TestBed.inject(PendingNewOnMap).takeSheet()?.name).toBe('orc.yaml');
      expect(actions.addMade).not.toHaveBeenCalled();
    });

    it('says why an object cannot be opened', async () => {
      const { root, click } = await rolled('type: Object\nname: "Chest\n', 'chest.yaml');
      click('New on Map...');

      expect(root.querySelector('.results [role=alert]')).not.toBeNull();
      expect(TestBed.inject(PendingNewOnMap).hasObject()).toBe(false);
    });

    it.each([
      ['a text', 'just text', 'orc.yaml'],
      ['a file that is not YAML', 'type: NPC\n', 'orc.txt'],
    ])('offers nothing for %s', async (_, text, form) => {
      const { button } = await rolled(text, form);
      expect(button('New on Map...')).toBeUndefined();
      expect(button('Add to Map')).toBeUndefined();
    });
  });

  it('points to the Tables page when there are no tables yet', async () => {
    const { root, open } = setup({ myProjects: () => of({ canOwn: true, projects: [] }) });
    await open();
    expect(root.textContent).toContain('No tables yet.');
  });

  describe('a table that reads variables', () => {
    const variables = (id: string, name: string) =>
      of(
        name === 'moves'
          ? [
              { name: 'value', required: true, text: false },
              { name: 'ras', required: false, text: true },
            ]
          : name === 'weapons'
            ? [{ name: 'sty', required: false, text: false }]
            : [],
      );
    const tables = (id: string) =>
      of(
        id === 'p1'
          ? ['moves', 'weapons', 'paths'].map((name) => ({ name, updatedAt: '', problem: null }))
          : [],
      );

    async function opened(api: Partial<Record<keyof GeneratorApiService, unknown>> = {}) {
      const made = setup({ tables, tableVariables: variables, ...api });
      await made.open();
      made.fixture.detectChanges();
      const box = () => made.root.querySelector<HTMLInputElement>('input[aria-label="Variables"]');
      const type = (text: string) => {
        box()!.value = text;
        box()!.dispatchEvent(new Event('input'));
        made.fixture.detectChanges();
      };
      const choose = (name: string) => {
        made.select().value = choiceKey({ projectId: 'p1', kind: 'table', name });
        made.select().dispatchEvent(new Event('change'));
        made.fixture.detectChanges();
        made.fixture.detectChanges();
      };
      return { ...made, box, type, choose };
    }

    it('has a box for them that says which, and is rolled with what is typed', async () => {
      const { root, box, type, rollNow, roll } = await opened();
      expect(box()!.placeholder).toBe("value=?, ras='?'");
      const note = root.querySelector(`#${box()!.getAttribute('aria-describedby')}`);
      expect(note?.textContent).toBe('Needs value. Can use ras.');

      type(" value=50, ras='Alv' ");
      await rollNow();

      expect(roll).toHaveBeenCalledWith('p1', 'moves', 1, [], "value=50, ras='Alv'");
    });

    it('is rolled with Enter in the box, once at a time', async () => {
      const { fixture, box, roll } = await opened();
      box()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      box()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      await fixture.whenStable();

      expect(roll).toHaveBeenCalledTimes(1);
    });

    it('keeps what is typed for itself', async () => {
      const { box, type, choose, rollNow, roll } = await opened();
      type('value=50');
      choose('weapons');
      expect(box()!.value).toBe('');
      expect(box()!.placeholder).toBe('sty=?');
      await rollNow();
      expect(roll).toHaveBeenLastCalledWith('p1', 'weapons', 1, [], '');

      choose('moves');
      expect(box()!.value).toBe('value=50');
    });

    it('is told from one that reads none, and from a form, which have no box', async () => {
      const { box, choose, select, fixture } = await opened();
      choose('paths');
      expect(box()).toBeNull();

      select().value = choiceKey({ projectId: 'p2', kind: 'form', name: 'orc' });
      select().dispatchEvent(new Event('change'));
      fixture.detectChanges();
      expect(box()).toBeNull();
    });

    it('puts the cursor in the box when a roll without the needed ones fails', async () => {
      const { root, fixture, box, choose, type, rollNow } = await opened({
        roll: () => throwError(() => new Error('down')),
      });
      document.body.append(fixture.nativeElement);
      await rollNow();
      expect(document.activeElement).toBe(box());

      box()!.blur();
      type('value=x');
      await rollNow();
      expect(document.activeElement).not.toBe(box());

      choose('weapons');
      await rollNow();
      expect(document.activeElement).not.toBe(box());
      root.remove();
    });
  });

  it('says when a roll fails', async () => {
    const { root, fixture, open, rollNow } = setup({
      roll: () => throwError(() => new Error('down')),
    });
    await open();
    await rollNow();
    fixture.detectChanges();
    expect(root.querySelector('.problem[role=alert]')?.textContent).toContain(
      'Could not roll paths.',
    );
  });
});
