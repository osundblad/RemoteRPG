import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { boardErrors, provideBoardStore } from '../../testing/board-store';
import {
  addingTables,
  bodyForm,
  hitPointsWith,
  projectBodies,
} from '../../testing/hit-location-bodies';
import { CreatureLibrary } from '../core/creature-library';
import { LibraryBody } from '../core/library-bodies';
import { MAX_ROLLS } from '../core/generator';
import {
  GeneratorFormSummary,
  GeneratorRollResult,
  GeneratorTableSummary,
  TableVariable,
} from '../core/generator-models';
import { GeneratorApiService } from '../core/generator-api.service';
import { MapState } from '../core/models';
import { PendingNewOnMap } from '../core/pending-new-on-map';
import { GeneratorRollPanel } from './generator-roll-panel';

const tables: GeneratorTableSummary[] = [
  { name: 'winding_paths', updatedAt: '', problem: null },
  { name: 'weather', updatedAt: '', problem: null },
];
const forms: GeneratorFormSummary[] = [{ name: 'orc.yaml', updatedAt: '' }];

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

const value: TableVariable = { name: 'value', required: true, text: false };

function render(
  rollTable = 'winding_paths',
  withForms = true,
  variables: (projectId: string, table: string) => Observable<TableVariable[]> = () => of([]),
) {
  const api = {
    tableVariables: vi.fn(variables),
    roll: vi.fn(() =>
      of<GeneratorRollResult[]>([{ result: 'turns left', attributes: { kind: ['path'] } }]),
    ),
    rollForm: vi.fn(() => of(['type: NPC\nname: Grak\n'])),
    // The project rolled on, with a form of a hit location table.
    texts: vi.fn(() =>
      of({
        tables: {},
        forms: { 'Kentaurer.yaml': bodyForm('Kentaurer') } as Record<string, string>,
      }),
    ),
    project: vi.fn(() => of({ id: 'p1', name: 'Mina monster' })),
  };
  const board = {
    me: signal({ sessionId: 's1' }),
    activeMap: signal<MapState | null>(town),
    ...boardErrors(),
    addToken: vi.fn(),
    addObject: vi.fn(),
  };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: GeneratorApiService, useValue: api },
      ...provideBoardStore(board),
    ],
  });
  const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const fixture = TestBed.createComponent(GeneratorRollPanel);
  fixture.componentRef.setInput('projectId', 'p1');
  fixture.componentRef.setInput('tables', tables);
  fixture.componentRef.setInput('forms', withForms ? forms : []);
  fixture.componentRef.setInput('rollTable', rollTable);
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const field = (label: string) =>
    root.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
  const type = (label: string, text: string) => {
    field(label).value = text;
    field(label).dispatchEvent(new Event('input'));
  };
  const roll = async () => {
    root.querySelector('form')!.dispatchEvent(new Event('submit'));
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
  return { fixture, root, api, board, navigate, field, type, roll, button, click, clickNow };
}

describe('GeneratorRollPanel', () => {
  afterEach(() => localStorage.removeItem('rrpg.tableResultsAsJson'));

  it('offers the tables, by the names they are shown with, and the forms apart from them', () => {
    const { root } = render();
    const groups = [...root.querySelectorAll('optgroup')].map((g) => [
      g.label,
      [...g.querySelectorAll('option')].map((o) => o.textContent?.trim()),
    ]);
    expect(groups).toEqual([
      ['Tables', ['winding paths', 'weather']],
      ['Forms', ['orc.yaml']],
    ]);

    TestBed.resetTestingModule();
    const only = render('weather', false);
    expect(only.root.querySelector('optgroup')).toBeNull();
    expect(only.root.querySelectorAll('option')).toHaveLength(2);
  });

  it('makes the table chosen the one to roll', () => {
    const { fixture, root } = render();
    const select = root.querySelector('select')!;
    select.value = 'weather';
    select.dispatchEvent(new Event('change'));

    expect(fixture.componentInstance.rollTable()).toBe('weather');
  });

  it('rolls a table as many times as asked, with its parameters and variables', async () => {
    const { root, api, type, roll } = render();
    type('Times', '3');
    type('Parameters', 'ras:alv, vapen');
    type('Variables', ' value=31 ');
    await roll();

    expect(api.roll).toHaveBeenCalledWith(
      'p1',
      'winding_paths',
      3,
      ['ras:alv', 'vapen'],
      'value=31',
    );
    expect(
      [...root.querySelectorAll('.table-results li div')].map((d) => d.textContent?.trim()),
    ).toEqual(['turns left', 'kind: path']);
  });

  describe('the Variables field', () => {
    const missing = new HttpErrorResponse({
      status: 400,
      error: { message: 'It needs value', field: 'variables' },
    });

    it('is there for every table, and not for a form', () => {
      expect(render('weather').field('Variables').placeholder).toBe('none used');
      TestBed.resetTestingModule();

      const { api, field } = render('orc.yaml');
      expect(field('Variables')).toBeNull();
      expect(api.tableVariables).not.toHaveBeenCalled();
    });

    it('hints at what the table reads, asked for again when the tables change', () => {
      const { api, fixture, field } = render('weather', true, () => of([value]));
      fixture.detectChanges();
      expect(field('Variables').placeholder).toBe('value=?');
      fixture.componentRef.setInput('tables', [...tables]);
      fixture.detectChanges();
      expect(api.tableVariables).toHaveBeenCalledTimes(2);
    });

    it('shows the errors about it, once, and the panel the others', async () => {
      const { root, api, roll } = render('weather', true, () => of([value]));
      api.roll.mockReturnValueOnce(throwError(() => missing));
      await roll();
      const alerts = () => [...root.querySelectorAll('[role=alert]')].map((e) => e.textContent);
      expect(alerts()).toEqual(['It needs value']);
      expect(root.querySelector('app-table-variables [role=alert]')).not.toBeNull();

      api.roll.mockReturnValueOnce(throwError(() => new Error('down')));
      await roll();
      expect(alerts()).toEqual(['Could not roll the table.']);
      expect(root.querySelector('app-table-variables [role=alert]')).toBeNull();

      await roll();
      expect(alerts()).toEqual([]);
    });
  });

  it('forgets what went wrong when something else is chosen', async () => {
    const { root, api, fixture, roll } = render();
    api.roll.mockReturnValueOnce(throwError(() => new Error('down')));
    await roll();
    expect(root.querySelector('[role=alert]')).not.toBeNull();
    fixture.componentRef.setInput('rollTable', 'weather');
    fixture.detectChanges();
    expect(root.querySelector('[role=alert]')).toBeNull();
  });

  it('keeps Times between 1 and the most rolls the server makes', async () => {
    const { api, type, roll } = render();
    type('Times', '0');
    await roll();
    type('Times', String(MAX_ROLLS + 50));
    await roll();

    expect(api.roll.mock.calls.map((call) => (call as unknown[])[2])).toEqual([1, MAX_ROLLS]);
  });

  it("says why a roll failed, in the server's words", async () => {
    const { root, api, roll } = render();
    api.roll.mockReturnValueOnce(
      throwError(
        () => new HttpErrorResponse({ status: 400, error: { message: 'No table called x' } }),
      ),
    );
    await roll();

    expect(root.querySelector('[role=alert]')?.textContent).toBe('No table called x');
    expect(root.querySelector('.results-head')).toBeNull();
  });

  it('says that it rolls what is saved while the open table has changes', () => {
    const { fixture, root } = render();
    expect(root.querySelector('.hint')).toBeNull();

    fixture.componentRef.setInput('dirty', true);
    fixture.detectChanges();
    expect(root.querySelector('.hint')?.textContent).toContain('Rolls what is saved');
  });

  it('rolls a form without parameters, and hands a filled-in sheet to the board under the form name', async () => {
    const { root, api, board, navigate, field, roll, click } = render('orc.yaml');
    expect(field('Parameters')).toBeNull();
    await roll();

    expect(api.rollForm).toHaveBeenCalledWith('p1', 'orc.yaml', 1);
    expect(root.querySelector('.form-results pre')?.textContent).toBe('type: NPC\nname: Grak\n');
    click('New on Map...');

    expect(navigate).toHaveBeenCalledWith(['/board']);
    expect(board.addToken).not.toHaveBeenCalled();
    // One result keeps the form's name; several are numbered.
    expect(TestBed.inject(PendingNewOnMap).takeSheet()?.name).toBe('orc.yaml');
  });

  describe('what the rows of a table have filled in', () => {
    const orc = { form: 'orc.yaml', text: 'type: NPC\nname: Orc\n' };
    const note = { form: 'note.txt', text: 'Beware' };

    async function rolled(...made: { form: string; text: string }[][]) {
      const panel = render('weather');
      panel.api.roll.mockReturnValue(
        of(made.map((m) => ({ result: 'orcs', attributes: {}, made: m }))),
      );
      await panel.roll();
      return panel;
    }

    it('is added to the map together, from every result, and shown folded', async () => {
      const { root, board, navigate, button, clickNow } = await rolled([orc, note], [orc]);
      expect(button('New on Map...')).toBeUndefined();
      await clickNow('Add to Map');

      expect(board.addToken.mock.calls.map(([t]) => t.label)).toEqual(['Orc 1', 'Orc 2']);
      expect(root.querySelector('[role=status]')?.textContent?.trim()).toBe(
        'Added 2 NPCs to Town.',
      );
      expect(navigate).not.toHaveBeenCalled();
      expect(root.querySelector('details summary')?.textContent).toBe('3 forms');
      expect(root.querySelectorAll('details pre')).toHaveLength(3);
      expect(root.querySelectorAll('.table-results li')).toHaveLength(2);
    });

    it('is opened in the form for a new one when it is a single one', async () => {
      const { navigate, click } = await rolled([orc, note]);
      click('New on Map...');

      expect(navigate).toHaveBeenCalledWith(['/board']);
      expect(TestBed.inject(PendingNewOnMap).hasSheet()).toBe(true);
    });

    it('is nothing for most tables', async () => {
      const { root, button } = await rolled([]);
      expect(button('Add to Map')).toBeUndefined();
      expect(root.querySelector('details')).toBeNull();
    });
  });

  describe('what a form makes', () => {
    const chest = 'type: Object\nname: Chest\nwidth: 2\n';

    async function rolled(...texts: string[]) {
      const made = render('orc.yaml');
      made.api.rollForm.mockReturnValue(of(texts));
      await made.roll();
      return made;
    }

    it('opens an object in the form for a new one', async () => {
      const { navigate, click } = await rolled(chest);
      click('New on Map...');

      expect(navigate).toHaveBeenCalledWith(['/board']);
      expect(TestBed.inject(PendingNewOnMap).takeObject()).toMatchObject({
        name: 'Chest',
        width: 2,
      });
    });

    it('says why an object cannot be opened', async () => {
      const { root, navigate, click } = await rolled('type: Object\nname: "Chest\n');
      click('New on Map...');

      expect(navigate).not.toHaveBeenCalled();
      expect(root.querySelector('[role=alert]')).not.toBeNull();
    });

    it('is added to the map straight away, however many, and stays on the page', async () => {
      const { root, board, navigate, button, clickNow } = await rolled(
        'type: NPC\nname: Grak\n',
        chest,
        'type: NPC\nname: Urg\n',
      );
      expect(button('New on Map...')).toBeUndefined(); // only for a single one
      expect(button('Add to Map')!.title).toBe('Add all 3 to Town, the map shown on the board');
      await clickNow('Add to Map');

      expect(board.addToken.mock.calls.map(([t]) => t.label)).toEqual(['Grak', 'Urg']);
      expect(board.addObject.mock.calls.map(([o]) => o.name)).toEqual(['Chest']);
      expect(navigate).not.toHaveBeenCalled();
      expect(root.querySelector('[role=status]')?.textContent?.trim()).toBe(
        'Added 2 NPCs and 1 object to Town.',
      );
    });

    it('is named after the form when the text gives no name', async () => {
      const { board, clickNow } = await rolled('type: NPC\n');
      await clickNow('Add to Map');

      expect(board.addToken.mock.calls[0][0].label).toBe('orc');
    });

    it('counts only the results that make something', async () => {
      const { board, button, clickNow, root } = await rolled('just text', 'type: NPC\nmood: bad\n');
      expect(button('New on Map...')).toBeDefined();
      await clickNow('Add to Map');

      expect(board.addToken).toHaveBeenCalledTimes(1);
      expect(root.textContent).toContain('orc.yaml 2: Left out mood.');
    });

    it('says which result could not be added', async () => {
      const { root, clickNow } = await rolled('type: NPC\nname: Grak\n', 'type: NPC\nname: "U\n');
      await clickNow('Add to Map');

      expect(root.querySelector('[role=status]')?.textContent?.trim()).toBe('Added Grak to Town.');
      expect(root.querySelector('[role=alert]')?.textContent).toContain('orc.yaml 2: Not added.');
    });

    it("says the server's words instead when it refuses, forgetting what it said before", async () => {
      const { fixture, root, board, clickNow } = await rolled(chest);
      board.latestError.set({ text: 'An old error' });
      await clickNow('Add to Map');
      expect(root.querySelector('[role=alert]')).toBeNull();

      board.latestError.set({ text: 'Too many objects' });
      fixture.detectChanges();
      expect(root.querySelector('[role=alert]')?.textContent).toBe('Too many objects');
      expect(root.querySelector('[role=status]')).toBeNull();
    });

    it('waits for the board, and says no more of what was added once something else is rolled', async () => {
      const { fixture, root, board, button, clickNow, roll } = await rolled(chest);
      await clickNow('Add to Map');
      board.activeMap.set(null);
      fixture.detectChanges();
      expect(button('Add to Map')!.disabled).toBe(true);
      expect(button('Add to Map')!.title).toBe('The board is still loading');

      await roll();
      expect(root.querySelector('[role=status]')).toBeNull();
    });

    it('keeps the number of its result in the name of its file', async () => {
      const { click } = await rolled('just text', 'type: NPC\nname: Urg\n');
      click('New on Map...');

      expect(TestBed.inject(PendingNewOnMap).takeSheet()?.name).toBe('orc-2.yaml');
    });

    describe('naming a hit location table the campaign lacks', () => {
      const kentaur = 'type: NPC\nname: Kentaur\nhp:\n  table: Kentaurer\n';

      /**
       * The panel in a campaign with these tables, whose linked projects have these bodies; the project rolled on
       * (not linked) has a form of Kentaurer.
       */
      async function rolledIn(tables: string[], linked: LibraryBody[]) {
        TestBed.configureTestingModule({
          providers: [
            {
              provide: CreatureLibrary,
              useValue: {
                projectsLoaded: signal(true),
                bodies: signal(linked),
                loadProjects: vi.fn(async () => []),
              },
            },
          ],
        });
        const made = render('orc.yaml');
        const board = signal({ hitPoints: hitPointsWith(...tables), tablesProjectIds: ['dod'] });
        const addHitLocationTables = addingTables(board);
        Object.assign(made.board, { board, isGm: signal(true), addHitLocationTables });
        made.api.rollForm.mockReturnValue(of([kentaur]));
        await made.roll();
        await made.clickNow('Add to Map');
        return {
          ...made,
          addHitLocationTables,
          status: () => made.root.querySelector('[role=status]')?.textContent?.trim(),
        };
      }

      it("copies it from the campaign's table projects first, so the NPC gets it, and says so", async () => {
        const { board, addHitLocationTables, status, api } = await rolledIn(
          ['Humanoid'],
          projectBodies('Drakar & Demoner', 'Kentaurer'),
        );
        expect(addHitLocationTables).toHaveBeenCalledWith([
          expect.objectContaining({ id: null, name: 'Kentaurer' }),
        ]);
        expect(addHitLocationTables.mock.invocationCallOrder[0]).toBeLessThan(
          board.addToken.mock.invocationCallOrder[0],
        );
        expect(board.addToken.mock.calls[0][0].sheet.hp.table).toBe('Kentaurer');
        expect(status()).toBe(
          'Added Kentaur to Town, with the hit location table Kentaurer (from Drakar & Demoner).',
        );
        expect(api.texts).not.toHaveBeenCalled();
      });

      it('else from the project rolled on, which the campaign does not link', async () => {
        const { addHitLocationTables, status, api } = await rolledIn(['Humanoid'], []);
        expect(api.texts).toHaveBeenCalledWith('p1');
        expect(addHitLocationTables).toHaveBeenCalledTimes(1);
        expect(status()).toBe(
          'Added Kentaur to Town, with the hit location table Kentaurer (from Mina monster).',
        );
      });

      it('copies nothing when the campaign has it', async () => {
        const { addHitLocationTables, status, api, board } = await rolledIn(
          ['Humanoid', 'kentaurer'],
          projectBodies('Drakar & Demoner', 'Kentaurer'),
        );
        expect(addHitLocationTables).not.toHaveBeenCalled();
        expect(api.texts).not.toHaveBeenCalled();
        expect(board.addToken).toHaveBeenCalledTimes(1);
        expect(status()).toBe('Added Kentaur to Town.');
      });

      it('says why the NPC uses the first table when the campaign has no room for it', async () => {
        const twelve = Array.from({ length: 12 }, (_, i) => `T${i + 1}`);
        const { addHitLocationTables, status } = await rolledIn(
          twelve,
          projectBodies('Drakar & Demoner', 'Kentaurer'),
        );
        expect(addHitLocationTables).not.toHaveBeenCalled();
        expect(status()).toBe(
          'Added Kentaur to Town, no room for the hit location table Kentaurer (the campaign has 12), so the first table, T1, is used.',
        );
      });
    });

    it('offers nothing for texts that make nothing', async () => {
      const { button } = await rolled('just text');
      expect(button('New on Map...')).toBeUndefined();
      expect(button('Add to Map')).toBeUndefined();
      expect(button('Copy')).toBeDefined();
    });
  });
});
