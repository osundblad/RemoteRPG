import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { CreatureLibrary } from '../core/creature-library';
import { GeneratorApiService } from '../core/generator-api.service';
import { CampaignStat, CampaignTableProject, Creature, DerivedValue } from '../core/models';
import {
  CampaignTableProjectsEditor,
  rollsTable,
  shadowedTables,
  unrolledCreatures,
} from './campaign-table-projects-editor';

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

/** A creature of the campaign whose form is this text. */
const creature = (name: string, form: string) => ({ name, form }) as Creature;

describe('unrolledCreatures', () => {
  const linked = [
    project('p1', 'Drakar & Demoner', ['vapen', 'namn']),
    project('p2', 'Husregler', ['namn']),
    project('p3', null, ['loot']),
  ];
  const orch = creature('Orch', 'name: $[namn]\nweapons:\n  $[vapen.gear ras:orch]\n');
  const bandit = creature('Bandit', 'name: $[namn]\n');
  const rich = creature('Rich', 'gold: $[loot]\n$[vapenlös]\n');

  it('names the creatures that roll tables only the projects taken off the list have', () => {
    expect(unrolledCreatures(linked, ['p1', 'p2', 'p3'], [orch, bandit, rich])).toEqual([]);
    // Bandit's names still come from Husregler; the table vapenlös is not vapen.
    expect(unrolledCreatures(linked, ['p2'], [orch, bandit, rich])).toEqual([
      { project: 'Drakar & Demoner', creatures: ['Orch'] },
      { project: 'a project that is gone', creatures: ['Rich'] },
    ]);
    expect(unrolledCreatures(linked, [], [orch, bandit])).toEqual([
      { project: 'Drakar & Demoner', creatures: ['Orch', 'Bandit'] },
      { project: 'Husregler', creatures: ['Orch', 'Bandit'] },
    ]);
  });

  it('tells a table rolled from one whose name starts the same', () => {
    expect(rollsTable('$[ vapen ras:orch]', 'vapen')).toBe(true);
    expect(rollsTable('$[vapen]', 'vapen')).toBe(true);
    expect(rollsTable('$[vapen.gear]', 'vapen')).toBe(true);
    expect(rollsTable('$[vapenlös]', 'vapen')).toBe(false);
    expect(rollsTable('vapen', 'vapen')).toBe(false);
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
    creatures: Creature[] = [],
  ) {
    const board = signal({ stats: [str], derivedValues, tablesProjectIds });
    const read = signal<Creature[]>([]);
    const library = {
      projects: signal(linked),
      loadProjects: vi.fn(async () => linked),
      creatures: read,
      loaded: signal(false),
      load: vi.fn(async () => {
        read.set(creatures);
        library.loaded.set(true);
        return creatures;
      }),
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

  it('warns of the creatures that roll tables of a project taken off the list, reading them first', async () => {
    const linked = [project('p1', 'Drakar & Demoner', ['namn']), project('p2', 'Husregler', [])];
    const { root, click, library, button } = create(['p1', 'p2'], [], linked, [
      creature('Orch', 'name: $[namn]\n'),
      creature('Bandit', 'name: $[namn]\n'),
      creature('Troll', 'name: $[namn]\n'),
      creature('Wolf', 'hp:\n  total: 9\n'),
    ]);
    const warnings = () =>
      [...root.querySelectorAll('[role=status]')].map((p) =>
        p.textContent?.replace(/\s+/g, ' ').trim(),
      );
    expect(warnings()).toEqual([]);
    expect(library.load).not.toHaveBeenCalled();

    await click('Remove Husregler');
    expect(warnings()).toEqual([]);
    await click('Remove Drakar & Demoner');
    expect(library.load).toHaveBeenCalledTimes(1); // read once
    expect(warnings()).toEqual([
      "⚠ Orch and 2 other creatures roll tables of Drakar & Demoner, and can't be rolled or added from + NPC without it.",
    ]);
    await click('Revert');
    expect(warnings()).toEqual([]);
    expect(button('Revert')).toBeDefined();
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

  it('forgets why the server refused the projects once one is removed', async () => {
    saveCampaignStats.mockRejectedValue(
      new HttpErrorResponse({ status: 400, error: { message: 'Too large. Remove a project' } }),
    );
    const { root, click } = create(['p1', 'p2']);
    await click('Remove Drakar & Demoner');
    await click('Save');
    expect(root.querySelector('[role=alert]')?.textContent).toContain('Too large');
    await click('Remove Husregler');
    expect(root.querySelector('[role=alert]')?.textContent ?? '').not.toContain('Too large');
  });

  it("says when the linked projects' tables are too large together to be rolled on", () => {
    const sized = (id: string, tableBytes: number) => ({
      ...project(id, id, ['namn']),
      tableBytes,
    });
    const megabyte = 1024 * 1024;
    const { root } = create(
      ['p1', 'p2'],
      [],
      [sized('p1', 12 * megabyte), sized('p2', 11.35 * megabyte)],
    );
    expect(root.textContent?.replace(/\s+/g, ' ')).toContain(
      "⚠ These projects' tables are 23.4 MB together and can be at most 20 MB: values that roll a table are not worked out",
    );
  });

  it("says nothing of the tables' size when they fit", () => {
    const { root } = create(
      ['p1'],
      [],
      [{ ...project('p1', 'a', []), tableBytes: 20 * 1024 * 1024 }],
    );
    expect(root.textContent).not.toContain('MB together');
  });
});
