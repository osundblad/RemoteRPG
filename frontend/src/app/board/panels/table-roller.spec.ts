import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GeneratorApiService } from '../../core/generator-api.service';
import { attributeLines } from '../../core/generator';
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
            roll,
            rollForm,
            ...api,
          },
        },
      ],
    });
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
    return { fixture, root, open, select, results, rollNow, roll, rollForm };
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

    expect(roll).toHaveBeenCalledWith('p1', 'paths', 1, []);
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

  it('points to the Tables page when there are no tables yet', async () => {
    const { root, open } = setup({ myProjects: () => of({ canOwn: true, projects: [] }) });
    await open();
    expect(root.textContent).toContain('No tables yet.');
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
