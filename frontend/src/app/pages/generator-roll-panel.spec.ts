import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GeneratorFormSummary, GeneratorTableSummary, MAX_ROLLS } from '../core/generator';
import { GeneratorApiService } from '../core/generator-api.service';
import { PendingSheetImport } from '../core/pending-sheet-import';
import { GeneratorRollPanel } from './generator-roll-panel';

const tables: GeneratorTableSummary[] = [
  { name: 'winding_paths', updatedAt: '', problem: null },
  { name: 'weather', updatedAt: '', problem: null },
];
const forms: GeneratorFormSummary[] = [{ name: 'orc.yaml', updatedAt: '' }];

function render(rollTable = 'winding_paths', withForms = true) {
  const api = {
    roll: vi.fn(() => of([{ result: 'turns left', attributes: { kind: ['path'] } }])),
    rollForm: vi.fn(() => of(['type: NPC\nname: Grak\n'])),
  };
  TestBed.configureTestingModule({
    providers: [provideRouter([]), { provide: GeneratorApiService, useValue: api }],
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
  return { fixture, root, api, navigate, field, type, roll };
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
    const { root, api, navigate, field, roll } = render('orc.yaml');
    expect(field('Parameters')).toBeNull();
    await roll();

    expect(api.rollForm).toHaveBeenCalledWith('p1', 'orc.yaml', 1);
    expect(root.querySelector('.form-results pre')?.textContent).toBe('type: NPC\nname: Grak\n');
    const add = [...root.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Add as PC/NPC',
    )!;
    add.click();

    expect(navigate).toHaveBeenCalledWith(['/board']);
    // One result keeps the form's name; several are numbered (see the page's spec).
    expect(TestBed.inject(PendingSheetImport).take()?.name).toBe('orc.yaml');
  });
});
