import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clicksWhileHeld } from '../../../testing/held-enter';
import { provideBoardActions } from '../../../testing/board-actions';
import { boardErrors, provideBoardStore } from '../../../testing/board-store';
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
    const map = signal<unknown>({ id: 'm1', name: 'Town' });
    const roll = vi.fn(() => of([{ result: 'turns left 300m', attributes: { kind: ['path'] } }]));
    const rollForm = vi.fn(() => of(['name: Grishak\nSTR: 14']));
    TestBed.configureTestingModule({
      providers: [
        ...provideBoardStore({ activeMap: map, ...boardErrors() }),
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
    /** Clicks, and waits for what it does: Add to Map may first copy hit location tables. */
    const clickNow = async (label: string) => {
      click(label);
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
    };
    return {
      fixture,
      root,
      actions,
      open,
      select,
      clickNow,
      results,
      rollNow,
      roll,
      rollForm,
      button,
      click,
      map,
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

  it("offers each project's tables, then forms, in alphabetical order, numbers by value", async () => {
    const { open, select } = setup({
      tables: (id: string) =>
        of(
          id === 'p1'
            ? [
                { name: 'room 10', updatedAt: '', problem: null },
                { name: 'Room 2', updatedAt: '', problem: null },
                { name: 'paths', updatedAt: '', problem: null },
              ]
            : [],
        ),
      forms: (id: string) =>
        of(
          id === 'p1'
            ? [
                { name: 'vätte.yaml', updatedAt: '' },
                { name: 'orc.yaml', updatedAt: '' },
              ]
            : [],
        ),
    });
    await open();
    const options = [...select().querySelectorAll('optgroup')[0].querySelectorAll('option')];
    expect(options.map((o) => o.textContent?.trim())).toEqual([
      'paths',
      'Room 2',
      'room 10',
      'Form: orc.yaml',
      'Form: vätte.yaml',
    ]);
  });

  it('rolls a table and shows its result and attributes as text, the newest first', async () => {
    const { open, rollNow, results, roll, button } = setup();
    await open();
    await rollNow();
    await rollNow();

    expect(roll).toHaveBeenCalledWith('p1', 'paths', 1, [], '');
    expect(clicksWhileHeld(button('Roll')!)).toBe(false);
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

    it('is added to the map with the hit location table it brings, saying what was added and what was left out', async () => {
      const { root, actions, clickNow } = await rolled('type: NPC\nname: Grak\nmood: bad\n');
      actions.addMade.mockResolvedValue({
        mapName: 'Town',
        names: ['Grak'],
        counts: { PC: 0, NPC: 1, OBJECT: 0 },
        placed: [],
        problems: [{ index: 0, added: true, details: ['mood'] }],
        tables: ['with the hit location table Orcs (from Monsters)'],
      });
      await clickNow('Add to Map');

      // From the project rolled on, whose hit location tables it may bring.
      expect(actions.addMade).toHaveBeenCalledWith(
        [{ kind: 'NPC', text: 'type: NPC\nname: Grak\nmood: bad\n', fallbackName: 'orc' }],
        'p2',
      );
      expect([...root.querySelectorAll('.results p')].map((p) => p.textContent?.trim())).toEqual([
        'Added Grak to Town, with the hit location table Orcs (from Monsters).',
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
      const { root, actions, clickNow } = await rolled('type: NPC\nname: "Grak\n');
      actions.addMade.mockResolvedValue({
        mapName: 'Town',
        names: [],
        counts: { PC: 0, NPC: 0, OBJECT: 0 },
        placed: [],
        problems: [{ index: 0, added: false, details: ['Missing quote'] }],
      });
      await clickNow('Add to Map');

      expect([...root.querySelectorAll('.results p')].map((p) => p.textContent?.trim())).toEqual([
        'Not added. Missing quote',
      ]);
      expect(root.querySelector('.results [role=alert]')).not.toBeNull();
    });

    it('waits while there is no map', async () => {
      const { fixture, map, root, actions, button, click } = await rolled('type: PC\n');
      click('Add to Map'); // the stand-in adds nothing
      expect(root.querySelector('.results p')).toBeNull();
      expect(actions.addMade).toHaveBeenCalledTimes(1);

      map.set(null);
      fixture.detectChanges();
      expect(button('Add to Map')!.disabled).toBe(true);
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

  it('adds together what the rows of a table have filled in, shown folded under the result', async () => {
    const made = [1, 2].map((n) => ({
      form: 'orc.yaml',
      text: `type: NPC\nname: Orc\nhp: ${n}\n`,
    }));
    const { root, open, rollNow, actions, button, click, results, fixture } = setup({
      roll: () => of([{ result: '2 orcs', attributes: {}, made }]),
    });
    await open();
    await rollNow();

    expect(results()[0]).toEqual(['paths', '2 orcs']);
    expect(root.querySelector('.results summary')?.textContent).toBe('2 forms');
    expect(button('New on Map...')).toBeUndefined();
    click('Add to Map');
    await fixture.whenStable();
    expect(actions.addMade).toHaveBeenCalledWith(
      made.map(({ text }) => ({ kind: 'NPC', text, fallbackName: 'orc' })),
      'p1',
    );
  });

  it('points to the Tables page when there are no tables yet', async () => {
    const { root, open } = setup({ myProjects: () => of({ canOwn: true, projects: [] }) });
    await open();
    expect(root.textContent).toContain('No tables yet.');
  });

  describe('the Variables field', () => {
    const tables = (id: string) =>
      of(
        id === 'p1'
          ? ['moves', 'paths'].map((name) => ({ name, updatedAt: '', problem: null }))
          : [],
      );
    const tableVariables = (_: string, name: string) =>
      of(name === 'moves' ? [{ name: 'value', required: true, text: false }] : []);

    async function opened(api: Partial<Record<keyof GeneratorApiService, unknown>> = {}) {
      const made = setup({ tables, tableVariables, ...api });
      await made.open();
      const settle = async () => {
        made.fixture.detectChanges();
        await made.fixture.whenStable();
        made.fixture.detectChanges();
      };
      await settle();
      const box = () => made.root.querySelector<HTMLInputElement>('input[aria-label="Variables"]');
      const choose = async (choice: Parameters<typeof choiceKey>[0]) => {
        made.select().value = choiceKey(choice);
        made.select().dispatchEvent(new Event('change'));
        await settle();
      };
      const alerts = () =>
        [...made.root.querySelectorAll('[role=alert]')].map((e) => e.textContent?.trim());
      return { ...made, settle, box, choose, alerts };
    }

    it('is there for a table that reads variables only', async () => {
      const { box, choose } = await opened();
      expect(box()!.placeholder).toBe('value=?');
      await choose({ projectId: 'p1', kind: 'table', name: 'paths' });
      expect(box()).toBeNull();
      await choose({ projectId: 'p2', kind: 'form', name: 'orc' });
      expect(box()).toBeNull();
    });

    it('is rolled with, by the button or with Enter, once at a time', async () => {
      const { settle, box, rollNow, roll } = await opened();
      box()!.value = ' value=50 ';
      box()!.dispatchEvent(new Event('input'));
      await rollNow();
      expect(roll).toHaveBeenCalledWith('p1', 'moves', 1, [], 'value=50');

      box()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      box()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      await settle();
      expect(roll).toHaveBeenCalledTimes(2);
    });

    it('shows the errors about it, once, and the roller the others, until something else is chosen', async () => {
      const missing = new HttpErrorResponse({
        status: 400,
        error: { message: 'It needs value', field: 'variables' },
      });
      const failing = vi
        .fn()
        .mockReturnValueOnce(throwError(() => missing))
        .mockReturnValueOnce(throwError(() => new Error('down')));
      const { root, settle, choose, rollNow, alerts } = await opened({ roll: failing });
      await rollNow();
      await settle();
      expect(alerts()).toEqual(['It needs value']);
      expect(root.querySelector('app-table-variables [role=alert]')).not.toBeNull();

      await rollNow();
      await settle();
      expect(alerts()).toEqual(['Could not roll moves.']);

      await choose({ projectId: 'p1', kind: 'table', name: 'paths' });
      expect(alerts()).toEqual([]);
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
