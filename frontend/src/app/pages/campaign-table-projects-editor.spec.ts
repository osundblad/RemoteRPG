import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { CreatureLibrary } from '../core/creature-library';
import { GeneratorApiService } from '../core/generator-api.service';
import { CampaignStat, CampaignTableProject, DerivedValue } from '../core/models';
import { CampaignTableProjectsEditor, shadowedTables } from './campaign-table-projects-editor';

const str: CampaignStat = { id: 's1', name: 'Strength', abbreviation: 'STR' };

/** A linked project as the campaign reads it, with tables of these names. */
const project = (id: string, name: string | null, tables: string[]): CampaignTableProject => ({
  id,
  name,
  tables,
  forms: [],
});

describe('shadowedTables', () => {
  const rolls = (formula: string): DerivedValue => ({ name: 'X', section: 'stats', formula });

  it('names the tables two projects have that a derived value rolls, highest up first', () => {
    const projects = [
      project('p1', 'Husregler', ['skadebonus', 'loot']),
      project('p2', 'Drakar & Demoner', ['skadebonus', 'loot', 'förflyttning']),
      project('p3', null, ['skadebonus']),
    ];
    expect(shadowedTables(projects, [rolls('$[skadebonus value=$STY+$STO]')])).toEqual([
      {
        table: 'skadebonus',
        projects: ['Husregler', 'Drakar & Demoner', 'a project that is gone'],
      },
    ]);
    // Neither a table only one project has, nor one no formula rolls, nor a name another begins with.
    expect(
      shadowedTables(projects, [
        rolls('$[förflyttning value=$SMI] + $[skadebonusar] + $[loot.part]'),
      ]),
    ).toEqual([{ table: 'loot', projects: ['Husregler', 'Drakar & Demoner'] }]);
    expect(shadowedTables(projects, [])).toEqual([]);
  });
});

describe('CampaignTableProjectsEditor', () => {
  let saveCampaignStats: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    saveCampaignStats = vi.fn(async () => undefined);
  });

  function create(
    tablesProjectIds: string[] = [],
    derivedValues: DerivedValue[] = [],
    linked: CampaignTableProject[] = [],
  ) {
    const board = signal({ stats: [str], derivedValues, tablesProjectIds });
    const library = {
      projects: signal(linked),
      loadProjects: vi.fn(async () => linked),
    };
    TestBed.configureTestingModule({
      providers: [
        ...provideBoardStore({ board, saveCampaignStats }),
        { provide: CreatureLibrary, useValue: library },
        {
          provide: GeneratorApiService,
          useValue: {
            myProjects: () =>
              of({
                canOwn: true,
                projects: [
                  { id: 'p1', name: 'Drakar & Demoner' },
                  { id: 'p2', name: 'Husregler' },
                ],
              }),
            searchPublic: () =>
              of([
                { id: 'p2', name: 'Husregler' },
                { id: 'p3', name: 'Shared monsters' },
              ]),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(CampaignTableProjectsEditor);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const button = (label: string) =>
      [...root.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
      ) as HTMLButtonElement;
    const selects = () => [
      ...root.querySelectorAll<HTMLSelectElement>('select[aria-label="Table project"]'),
    ];
    const choose = (index: number, id: string) => {
      selects()[index].value = id;
      selects()[index].dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };
    const click = async (label: string) => {
      button(label).click();
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
    };
    return { fixture, root, board, library, button, selects, choose, click };
  }

  it('adds rows to choose projects in, saves them in order, and reverts them', async () => {
    const { root, button, selects, choose, click, fixture, board, library } = create(
      [],
      [{ name: 'Skadebonus', section: 'weapons', formula: '$STR' }],
    );
    expect(library.loadProjects).toHaveBeenCalled();
    const options = (index: number) =>
      [...selects()[index].querySelectorAll('optgroup')].map(
        (g) => `${g.label}: ${[...g.querySelectorAll('option')].map((o) => o.textContent?.trim())}`,
      );
    expect(root.querySelector('[aria-label="Table projects"]')?.textContent?.trim()).toBe('None');

    await click('Add table project');
    expect(selects()[0].value).toBe('');
    expect(options(0)).toEqual([
      'Your projects: Drakar & Demoner,Husregler',
      'Public projects: Shared monsters',
    ]);
    expect(root.querySelector('.problem')?.textContent).toContain('Choose a project in every row.');
    expect(button('Save').disabled).toBe(true);
    choose(0, 'p1');
    expect(button('Save').disabled).toBe(false);
    await click('Revert');
    expect(selects()).toHaveLength(0);
    expect(button('Save').disabled).toBe(true);

    await click('Add table project');
    choose(0, 'p1');
    await click('Add table project');
    expect(options(1)).toEqual(['Your projects: Husregler', 'Public projects: Shared monsters']);
    choose(1, 'p3');
    await click('Add table project');
    choose(2, 'p2');
    for (let step = 0; step < 2; step++) {
      button('Move Husregler').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true }),
      );
      fixture.detectChanges();
    }
    expect(selects().map((s) => s.value)).toEqual(['p2', 'p1', 'p3']);
    await click('Save');
    // With the derived values as saved: the very list, so one being edited stays as it is.
    expect(saveCampaignStats).toHaveBeenCalledWith(
      [str],
      undefined,
      [{ name: 'Skadebonus', section: 'weapons', formula: '$STR' }],
      ['p2', 'p1', 'p3'],
    );
    expect(saveCampaignStats.mock.calls[0][2]).toBe(board().derivedValues);
  });

  it('removes a project from the list', async () => {
    const { button, click } = create(['p1', 'p2']);
    expect(button('Remove Drakar & Demoner').classList).toContain('trash');
    await click('Remove Drakar & Demoner');
    await click('Save');
    expect(saveCampaignStats).toHaveBeenCalledWith([str], undefined, [], ['p2']);
    expect(button('Remove Husregler')).toBeDefined();
  });

  it("names a linked project that is someone else's as the campaign reads it", async () => {
    const { selects } = create(['p9', 'p8', 'p1'], [], [project('p9', 'Monsters of Bo', [])]);
    expect(selects().map((s) => s.selectedOptions[0].textContent?.trim())).toEqual([
      'Monsters of Bo',
      'A linked project (not yours)',
      'Drakar & Demoner',
    ]);
  });

  it('warns of a table two projects have that a derived value rolls, in the order chosen', async () => {
    const linked = [
      project('p1', 'Drakar & Demoner', ['skadebonus']),
      project('p2', 'Husregler', ['skadebonus']),
    ];
    const { root, button, fixture } = create(
      ['p1', 'p2'],
      [{ name: 'Skadebonus', section: 'weapons', formula: '$[skadebonus value=$STR]' }],
      linked,
    );
    const warning = () =>
      root.querySelector('[role=status]')?.textContent?.replace(/\s+/g, ' ').trim();
    expect(warning()).toBe(
      "⚠ Drakar & Demoner and Husregler both have a table named skadebonus: derived values roll Drakar & Demoner's, the one highest up.",
    );
    button('Move Husregler').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true }),
    );
    fixture.detectChanges();
    expect(warning()).toContain("derived values roll Husregler's");
    button('Remove Drakar & Demoner').click();
    fixture.detectChanges();
    expect(warning()).toBeUndefined();
  });

  it('shows why the server refused the projects', async () => {
    saveCampaignStats.mockRejectedValue(
      new HttpErrorResponse({
        status: 400,
        error: { message: 'Skadebonus: there is no table skadebonus' },
      }),
    );
    const { root, click } = create(['p1']);
    await click('Remove Drakar & Demoner');
    await click('Save');
    expect(root.querySelector('[role=alert]')?.textContent).toContain(
      'Skadebonus: there is no table skadebonus',
    );
  });
});
