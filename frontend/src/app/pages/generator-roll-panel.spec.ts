import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { Observable, of, Subject, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import {
  GeneratorFormSummary,
  GeneratorTableSummary,
  MAX_ROLLS,
  TableVariable,
} from '../core/generator';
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
const ras: TableVariable = { name: 'ras', required: false, text: true };

function render(
  rollTable = 'winding_paths',
  withForms = true,
  variables: (projectId: string, table: string) => Observable<TableVariable[]> = () => of([]),
) {
  const api = {
    tableVariables: vi.fn(variables),
    roll: vi.fn(() => of([{ result: 'turns left', attributes: { kind: ['path'] } }])),
    rollForm: vi.fn(() => of(['type: NPC\nname: Grak\n'])),
  };
  const board = {
    activeMap: signal<MapState | null>(town),
    lastError: signal<string | null>(null),
    dismissError: vi.fn(() => board.lastError.set(null)),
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
  return { fixture, root, api, board, navigate, field, type, roll, button, click };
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

  describe('the Variables box', () => {
    const note = (root: HTMLElement) => root.querySelector('.variables-note')?.textContent;

    it('hints at the variables the table reads, and tells which are needed', () => {
      const { root, api, fixture, field } = render('winding_paths', true, (_, table) =>
        of(table === 'weather' ? [] : [value, ras]),
      );
      expect(api.tableVariables).toHaveBeenCalledWith('p1', 'winding_paths');
      fixture.detectChanges();
      expect(field('Variables').placeholder).toBe("value=?, ras='?'");
      expect(note(root)).toBe('Needs value. Can use ras.');
      expect(field('Variables').getAttribute('aria-describedby')).toBe(
        root.querySelector('.variables-note')!.id,
      );

      fixture.componentRef.setInput('rollTable', 'weather');
      fixture.detectChanges();
      fixture.detectChanges();
      expect(field('Variables').placeholder).toBe('none used');
      expect(field('Variables').hasAttribute('aria-describedby')).toBe(false);
      expect(note(root)).toBeUndefined();
    });

    it('asks for them again when the tables change, keeping the hint meanwhile', () => {
      const answers = [of([value]), new Subject<TableVariable[]>()];
      let asked = 0;
      const { root, fixture } = render('winding_paths', true, () => answers[asked++]);
      fixture.detectChanges();
      fixture.componentRef.setInput('tables', [...tables]);
      fixture.detectChanges();
      fixture.detectChanges();
      expect(asked).toBe(2);
      expect(note(root)).toBe('Needs value.');

      (answers[1] as Subject<TableVariable[]>).next([ras]);
      fixture.detectChanges();
      expect(note(root)).toBe('Can use ras.');
    });

    it('drops a late answer about another table', () => {
      const late = new Subject<TableVariable[]>();
      const { root, fixture, field } = render('winding_paths', true, (_, table) =>
        table === 'weather' ? of([]) : late,
      );
      expect(field('Variables').placeholder).toBe('value=31, STO=nd(3,6)');
      fixture.componentRef.setInput('rollTable', 'weather');
      fixture.detectChanges();
      late.next([value]);
      fixture.detectChanges();

      expect(field('Variables').placeholder).toBe('none used');
      expect(note(root)).toBeUndefined();
    });

    it('shows an example when they cannot be loaded, and asks for none of a form', () => {
      const failed = render('weather', true, () => throwError(() => new Error('down')));
      failed.fixture.detectChanges();
      expect(failed.field('Variables').placeholder).toBe('value=31, STO=nd(3,6)');
      expect(failed.root.querySelector('[role=alert]')).toBeNull();

      TestBed.resetTestingModule();
      expect(render('orc.yaml').api.tableVariables).not.toHaveBeenCalled();
    });

    it('gets the cursor when a roll without the needed ones fails', async () => {
      const { root, api, fixture, field, type, roll } = render('weather', true, () => of([value]));
      document.body.append(root);
      fixture.detectChanges();
      api.roll.mockReturnValue(throwError(() => new Error('down')));
      await roll();
      expect(document.activeElement).toBe(field('Variables'));

      field('Variables').blur();
      type('Variables', 'value=x');
      await roll();
      expect(document.activeElement).not.toBe(field('Variables'));
      root.remove();
    });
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
      const { root, board, navigate, button, click } = await rolled(
        'type: NPC\nname: Grak\n',
        chest,
        'type: NPC\nname: Urg\n',
      );
      expect(button('New on Map...')).toBeUndefined(); // only for a single one
      expect(button('Add to Map')!.title).toBe('Add all 3 to Town, the map shown on the board');
      click('Add to Map');

      expect(board.addToken.mock.calls.map(([t]) => t.label)).toEqual(['Grak', 'Urg']);
      expect(board.addObject.mock.calls.map(([o]) => o.name)).toEqual(['Chest']);
      expect(navigate).not.toHaveBeenCalled();
      expect(root.querySelector('[role=status]')?.textContent).toBe(
        'Added 2 NPCs and 1 object to Town.',
      );
    });

    it('is named after the form when the text gives no name', async () => {
      const { board, click } = await rolled('type: NPC\n');
      click('Add to Map');

      expect(board.addToken.mock.calls[0][0].label).toBe('orc');
    });

    it('counts only the results that make something', async () => {
      const { board, button, click, root } = await rolled('just text', 'type: NPC\nmood: bad\n');
      expect(button('New on Map...')).toBeDefined();
      click('Add to Map');

      expect(board.addToken).toHaveBeenCalledTimes(1);
      expect(root.textContent).toContain('Result 2: Left out mood.');
    });

    it('says which result could not be added', async () => {
      const { root, click } = await rolled('type: NPC\nname: Grak\n', 'type: NPC\nname: "U\n');
      click('Add to Map');

      expect(root.querySelector('[role=status]')?.textContent).toBe('Added Grak to Town.');
      expect(root.querySelector('[role=alert]')?.textContent).toContain('Result 2: Not added.');
    });

    it("says the server's words instead when it refuses, forgetting what it said before", async () => {
      const { fixture, root, board, click } = await rolled(chest);
      board.lastError.set('An old error');
      click('Add to Map');
      expect(root.querySelector('[role=alert]')).toBeNull();

      board.lastError.set('Too many objects');
      fixture.detectChanges();
      expect(root.querySelector('[role=alert]')?.textContent).toBe('Too many objects');
      expect(root.querySelector('[role=status]')).toBeNull();
    });

    it('waits for the board, and says no more of what was added once something else is rolled', async () => {
      const { fixture, root, board, button, click, roll } = await rolled(chest);
      click('Add to Map');
      board.activeMap.set(null);
      fixture.detectChanges();
      expect(button('Add to Map')!.disabled).toBe(true);
      expect(button('Add to Map')!.title).toBe('The board is still loading');

      await roll();
      expect(root.querySelector('[role=status]')).toBeNull();
    });

    it('offers nothing for texts that make nothing', async () => {
      const { button } = await rolled('just text');
      expect(button('New on Map...')).toBeUndefined();
      expect(button('Add to Map')).toBeUndefined();
      expect(button('Copy')).toBeDefined();
    });
  });
});
