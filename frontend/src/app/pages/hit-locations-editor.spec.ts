import { signal } from '@angular/core';
import { provideBoardStore } from '../../testing/board-store';
import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CreatureLibrary } from '../core/creature-library';
import {
  CampaignTableProject,
  CharacterSheet,
  Creature,
  HitLocationTable,
  HitPoints,
} from '../core/models';
import { ConfirmService } from '../ui/confirm';
import { NoticeService } from '../ui/notices';
import { uncoveredRolls } from '../core/hit-table-checks';
import { HitLocationsEditor } from './hit-locations-editor';

const table: HitLocationTable = {
  id: 't1',
  name: 'Humanoid',
  rolls: [{ name: 'Melee', die: 20 }],
  locations: [
    { id: 'h1', number: 1, name: 'Head', rolls: [{ from: 19, to: 20 }], box: null },
    { id: 'h2', number: 2, name: 'Chest', rolls: [{ from: 12, to: 12 }], box: null },
    { id: 'h3', number: 3, name: 'Legs', rolls: [{ from: 1, to: 11 }], box: null },
  ],
  totalBox: null,
  rollBox: null,
};
const beast: HitLocationTable = {
  id: 't2',
  name: 'Beast',
  rolls: [{ name: 'Melee', die: 6 }],
  locations: [{ id: 'b1', number: 1, name: 'Legs', rolls: [{ from: 1, to: 6 }], box: null }],
  totalBox: null,
  rollBox: null,
};
const humanoid: HitPoints = {
  enabled: true,
  totalHpUsed: true,
  hitLocationsUsed: true,
  tables: [table],
  locationsReduceTotal: false,
  armorEnabled: false,
  hitRollsInLog: true,
};

/** The hit points with the only table changed. */
function withTable(change: Partial<HitLocationTable>, hp: Partial<HitPoints> = {}): HitPoints {
  return { ...humanoid, ...hp, tables: [{ ...table, ...change }] };
}

describe('uncoveredRolls', () => {
  it('lists the rolls of the die no location covers as ranges', () => {
    expect(uncoveredRolls(table.locations, 0, 20)).toEqual(['13-18']);
    const only = (from: number, to: number) => [
      { id: null, number: null, name: 'A', rolls: [{ from, to }], box: null },
    ];
    expect(uncoveredRolls(only(2, 19), 0, 20)).toEqual(['1', '20']);
    expect(uncoveredRolls([], 0, 20)).toEqual(['1-20']);
    expect(uncoveredRolls(only(1, 4), 0, 6)).toEqual(['5-6']);
  });

  it('looks only at the rolls of the die, however large a range is typed', () => {
    const only = (from: number, to: number) => [
      { id: null, number: null, name: 'A', rolls: [{ from, to }], box: null },
    ];
    const started = performance.now();
    expect(uncoveredRolls(only(3, 999_999_999), 0, 20)).toEqual(['1-2']);
    expect(uncoveredRolls(only(-999_999_999, 4), 0, 6)).toEqual(['5-6']);
    expect(performance.now() - started).toBeLessThan(100);
  });

  it('looks at the ranges of one hit roll, skipping the locations it never hits', () => {
    const locations = [
      { id: null, number: null, name: 'A', rolls: [{ from: 1, to: 10 }, null], box: null },
      {
        id: null,
        number: null,
        name: 'B',
        rolls: [
          { from: 11, to: 20 },
          { from: 3, to: 6 },
        ],
        box: null,
      },
    ];
    expect(uncoveredRolls(locations, 0, 20)).toEqual([]);
    expect(uncoveredRolls(locations, 1, 6)).toEqual(['1-2']);
  });
});

describe('HitLocationsEditor', () => {
  let saveHitPoints: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    saveHitPoints = vi.fn(async () => undefined);
  });

  function create(
    hitPoints: HitPoints = humanoid,
    linked: {
      projects?: CampaignTableProject[];
      creatures?: Creature[];
      sheets?: CharacterSheet[];
    } = {},
  ) {
    /** The board's saved settings, which a save in another tab changes. */
    const board = signal<{ hitPoints: HitPoints; tablesProjectIds?: string[]; maps?: [] }>({
      hitPoints,
      tablesProjectIds: (linked.projects ?? []).map((p) => p.id),
      maps: [],
    });
    const projects = signal(linked.projects ?? []);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        ...provideBoardStore({
          board,
          saveHitPoints,
          sheets: signal(linked.sheets ?? []),
          ensureSheets: vi.fn(async () => undefined),
        }),
        {
          provide: CreatureLibrary,
          useValue: {
            projects,
            loadProjects: vi.fn(async () => projects()),
            loaded: signal(false),
            creatures: signal([]),
            load: vi.fn(async () => linked.creatures ?? []),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(HitLocationsEditor);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const button = (label: string) =>
      [...root.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
      ) as HTMLButtonElement | undefined;
    const field = (label: string) =>
      root.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement;
    const type = (input: HTMLInputElement, value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const click = async (label: string) => {
      button(label)!.click();
      fixture.detectChanges();
      await fixture.whenStable();
      // Saving may first read the campaign's creatures, outside Angular.
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
    };
    const names = () =>
      [...root.querySelectorAll<HTMLInputElement>('input[aria-label="Hit location name"]')].map(
        (i) => i.value,
      );
    const text = (selector: string) => root.querySelector(selector)?.textContent?.trim() ?? null;
    /** What the table dialog says is wrong, or null. */
    const dialogProblem = () => text('[role=dialog] .problem');
    /** What the editor says is wrong, below the tables, or null. */
    const problem = () => text('app-save-bar .problem');
    /** Answers the question the editor asked through the ConfirmService. */
    const answer = async (confirmed: boolean) => {
      TestBed.inject(ConfirmService).answer(confirmed);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    return {
      board,
      fixture,
      root,
      button,
      field,
      type,
      click,
      names,
      text,
      dialogProblem,
      problem,
      answer,
    };
  }

  /** The question the editor asks, or null. */
  const question = () => TestBed.inject(ConfirmService).question();

  const totalHp = (root: HTMLElement) =>
    root.querySelector('.total input[type=checkbox]') as HTMLInputElement | null;

  it('shows Total HP first, then the tables, and hides them while hit points are not tracked', async () => {
    const { fixture, root, names, field, button, click, text } = create({
      ...humanoid,
      enabled: false,
    });
    expect(totalHp(root)).toBeNull();
    expect(button('Add table')).toBeUndefined();

    const track = root.querySelector('.track input') as HTMLInputElement;
    track.checked = true;
    track.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(totalHp(root)!.checked).toBe(true);
    expect(totalHp(root)!.closest('label')?.textContent?.trim()).toBe('Total HP');
    expect(text('.tables-title')).toBe('Hit Location Tables');
    expect(text('.tables li .aside')).toBe('D20, 3 locations');
    expect(field('Hit location die')).toBeNull();

    await click('Edit table Humanoid');
    expect(text('[role=dialog] h2')).toBe('Edit hit location table');
    expect(field('Table name').value).toBe('Humanoid');
    expect(field('Hit location die').value).toBe('20');
    expect(names()).toEqual(['Head', 'Chest', 'Legs']);
    expect(field('Lowest roll of Head').value).toBe('19');
    expect(field('Highest roll of Head').value).toBe('20');
    expect(root.querySelector('input[aria-label^="HP of"]')).toBeNull();
    expect(button('Move Total HP')).toBeUndefined();
    expect(button('Save')!.disabled).toBe(false);
  });

  it('rolls hit locations in the Dice log unless the GM says only in the figure', async () => {
    const { fixture, root, click } = create();
    const inLog = () =>
      [...root.querySelectorAll('label.option')]
        .find((l) => l.textContent?.includes('Roll hit locations in the Dice log'))
        ?.querySelector('input') as HTMLInputElement;
    expect(inLog().checked).toBe(true);
    inLog().checked = false;
    inLog().dispatchEvent(new Event('change'));
    fixture.detectChanges();
    await click('Save');
    expect(saveHitPoints).toHaveBeenCalledWith(expect.objectContaining({ hitRollsInLog: false }));
  });

  it('turns hit locations off, keeping them for later', async () => {
    const { fixture, root, click, problem, button } = create();
    const used = root.querySelector('.used input') as HTMLInputElement;
    expect(used.checked).toBe(true);
    expect(used.closest('label')?.textContent?.trim()).toBe('Hit locations');
    used.checked = false;
    used.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(root.querySelector('.tables')).toBeNull();
    expect(button('Add table')).toBeUndefined();
    expect(problem()).toBeNull();

    totalHp(root)!.checked = false;
    totalHp(root)!.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(problem()).toBe('Use Total HP or hit locations.');
    totalHp(root)!.checked = true;
    totalHp(root)!.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    await click('Save');
    expect(saveHitPoints).toHaveBeenCalledWith(
      withTable({ totalBox: { x: 0, y: 0, w: 2, h: 2 } }, { hitLocationsUsed: false }),
    );
  });

  it('turns Total HP off, but not when there would be nothing left to track', async () => {
    const { fixture, root, click, problem, button } = create();
    totalHp(root)!.checked = false;
    totalHp(root)!.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(problem()).toBeNull();
    await click('Edit table Humanoid');
    await click('Remove Head');
    await click('Remove Chest');
    await click('Remove Legs');
    await click('Done');
    expect(problem()).toBe('Use Total HP or add a hit location.');
    expect(button('Save')!.disabled).toBe(true);
  });

  it('checks the rolls against the die', async () => {
    const { field, type, click, dialogProblem, button } = create();
    await click('Edit table Humanoid');
    type(field('Hit location die'), '12');
    expect(dialogProblem()).toBe('The rolls of Head must be from 1 to 12.');
    expect(button('Done')!.disabled).toBe(true);
    type(field('Lowest roll of Head'), '12');
    type(field('Highest roll of Head'), '12');
    expect(dialogProblem()).toBe('Head and Chest share rolls.');
    type(field('Hit location die'), '1');
    expect(dialogProblem()).toBe('The die must have from 2 to 100 sides.');
    type(field('Hit location die'), '100');
    type(field('Lowest roll of Head'), '13');
    type(field('Highest roll of Head'), '100');
    expect(dialogProblem()).toBeNull();
    expect(button('Done')!.disabled).toBe(false);
  });

  it('points out rolls that hit no location without refusing them', async () => {
    const { text, button, click } = create();
    await click('Edit table Humanoid');
    expect(text('[role=dialog] .hint[role=status]')).toBe('Rolls 13-18 hit no location.');
    await click('Remove Head');
    expect(text('[role=dialog] .hint[role=status]')).toBe('Rolls 13-20 hit no location.');
    expect(button('Save')!.disabled).toBe(true); // not until the dialog is done
    await click('Done');
    expect(button('Save')!.disabled).toBe(false);
  });

  it('refuses overlapping rolls and rolls off the die', async () => {
    const { field, type, click, dialogProblem, button } = create();
    await click('Edit table Humanoid');
    type(field('Highest roll of Legs'), '12');
    expect(dialogProblem()).toBe('Legs and Chest share rolls.');
    expect(button('Done')!.disabled).toBe(true);
    type(field('Highest roll of Legs'), '21');
    expect(dialogProblem()).toBe('The rolls of Legs must be from 1 to 20.');
    type(field('Highest roll of Legs'), '11');
    type(field('Lowest roll of Head'), '');
    expect(dialogProblem()).toBe('The rolls of Head must be from 1 to 20.');
    type(field('Lowest roll of Head'), '20');
    type(field('Highest roll of Head'), '19');
    expect(dialogProblem()).toBe('The lowest roll of Head is above its highest.');
  });

  it('adds a location on the first free roll and saves the list in its new order', async () => {
    const { fixture, root, field, type, click, names } = create();
    await click('Edit table Humanoid');
    await click('Add location');
    const added = [
      ...root.querySelectorAll<HTMLInputElement>('input[aria-label="Hit location name"]'),
    ].at(-1)!;
    expect(field('Lowest roll of the location').value).toBe('13');
    type(added, ' Arms ');
    type(field('Highest roll of Arms'), '18');
    root
      .querySelectorAll('.locations [data-reorder-handle]')[3]
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, bubbles: true }));
    fixture.detectChanges();
    expect(names()).toEqual(['Head', 'Chest', ' Arms ', 'Legs']);

    await click('Done');
    expect(root.querySelector('[role=dialog]')).toBeNull();
    await click('Save');

    expect(saveHitPoints).toHaveBeenCalledWith(
      withTable({
        locations: [
          table.locations[0],
          table.locations[1],
          { id: null, number: null, name: 'Arms', rolls: [{ from: 13, to: 18 }], box: null },
          table.locations[2],
        ],
      }),
    );
  });

  it('drops the changes of a cancelled dialog', async () => {
    const { root, click, names, button } = create();
    await click('Edit table Humanoid');
    await click('Remove Head');
    expect(names()).toEqual(['Chest', 'Legs']);
    await click('Cancel');
    expect(root.querySelector('[role=dialog]')).toBeNull();
    expect(button('Save')!.disabled).toBe(true);
    await click('Edit table Humanoid');
    expect(names()).toEqual(['Head', 'Chest', 'Legs']);
  });

  it('asks before Escape drops a changed table', async () => {
    const { fixture, root, click, names, button } = create();
    const escape = async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const confirm = () => root.querySelector('app-confirm-dialog [role=dialog]');
    const confirmButton = (label: string) =>
      [...root.querySelectorAll<HTMLButtonElement>('app-confirm-dialog button')].find(
        (b) => b.textContent?.trim() === label,
      )!;

    // Unchanged, it closes at once.
    await click('Edit table Humanoid');
    await escape();
    expect(root.querySelector('[role=dialog]')).toBeNull();

    await click('Edit table Humanoid');
    await click('Remove Head');
    await escape();
    expect(confirm()?.querySelector('h2')?.textContent).toBe('Discard changes?');
    expect(confirm()?.textContent).toContain('The changes to this table are kept only by Done.');
    // Escape (or Cancel) in the question goes back to the table, changes and all.
    await escape();
    expect(confirm()).toBeNull();
    expect(names()).toEqual(['Chest', 'Legs']);
    await escape();
    confirmButton('Cancel').click();
    fixture.detectChanges();
    expect(confirm()).toBeNull();
    expect(names()).toEqual(['Chest', 'Legs']);

    await escape();
    confirmButton('Discard changes').click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(root.querySelector('[role=dialog]')).toBeNull();
    expect(button('Save')!.disabled).toBe(true);
    await click('Edit table Humanoid');
    expect(names()).toEqual(['Head', 'Chest', 'Legs']);
  });

  it('keeps only Total HP when every location is removed', async () => {
    const { click, text } = create();
    await click('Edit table Humanoid');
    await click('Remove Head');
    await click('Remove Chest');
    await click('Remove Legs');
    expect(text('li.empty')).toBe('No hit locations.');
    expect(text('[role=dialog] .hint[role=status]')).toBeNull();
    await click('Done');
    expect(text('.tables li .aside')).toBe('D20, 0 locations');
    await click('Save');
    expect(saveHitPoints).toHaveBeenCalledWith(withTable({ locations: [] }));
  });

  it('shows why the server refused the settings, and reverts', async () => {
    saveHitPoints.mockRejectedValue(
      new HttpErrorResponse({ status: 400, error: { message: 'Head and Chest share rolls' } }),
    );
    const { root, click, names, text } = create();
    await click('Edit table Humanoid');
    await click('Remove Head');
    await click('Done');
    await click('Save');
    expect(root.querySelector('[role=alert]')?.textContent).toContain('Head and Chest share rolls');
    await click('Revert');
    expect(text('[role=alert]')).toBeNull();
    await click('Edit table Humanoid');
    expect(names()).toEqual(['Head', 'Chest', 'Legs']);
  });

  it('saves the figure and whether damage to a location also comes off Total HP', async () => {
    const { fixture, root, click, dialogProblem } = create();
    const reduce = root.querySelector('.reduce input') as HTMLInputElement;
    expect(reduce.closest('label')?.textContent?.trim()).toBe(
      'Damage to a location also comes off Total HP',
    );
    reduce.checked = true;
    reduce.dispatchEvent(new Event('change'));
    await click('Edit table Humanoid');
    await click('Humanoid');
    expect(dialogProblem()).toBeNull();
    expect(root.querySelector('.box.extra')?.textContent?.trim()).toBe('Total HP');
    await click('Done');

    totalHp(root)!.checked = false;
    totalHp(root)!.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(root.querySelector('.reduce')).toBeNull();
    await click('Edit table Humanoid');
    expect(root.querySelector('.box.extra')).toBeNull();
    await click('Cancel');
    totalHp(root)!.checked = true;
    totalHp(root)!.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    await click('Edit table Humanoid');
    expect(root.querySelector('.box.extra')).not.toBeNull();
    await click('Cancel');

    await click('Save');
    expect(saveHitPoints).toHaveBeenCalledWith(
      withTable(
        {
          totalBox: { x: 0, y: 0, w: 2, h: 2 },
          rollBox: null,
          locations: [
            { ...table.locations[0], box: { x: 2, y: 6, w: 2, h: 3 } },
            { ...table.locations[1], box: { x: 4, y: 6, w: 2, h: 3 } },
            { ...table.locations[2], box: { x: 2, y: 4, w: 4, h: 2 } },
          ],
        },
        { locationsReduceTotal: true },
      ),
    );
  });

  it('refuses boxes on top of each other', () => {
    const { problem } = create(
      withTable({
        locations: [
          { ...table.locations[0], box: { x: 0, y: 0, w: 2, h: 2 } },
          { ...table.locations[1], box: { x: 1, y: 1, w: 2, h: 2 } },
          table.locations[2],
        ],
      }),
    );
    expect(problem()).toBe('The boxes of Head and Chest overlap.');
  });

  describe('tables', () => {
    const both: HitPoints = { ...humanoid, tables: [table, beast] };
    const tableNames = (root: HTMLElement) =>
      [...root.querySelectorAll('.tables .table-name')].map((s) => s.textContent?.trim());

    it('deletes a table, or a location in the dialog, with the trashcan every list has', async () => {
      const { root, button, click } = create(both);
      const trash = button('Delete table Beast')!;
      expect(trash.classList).toContain('trash');
      expect(trash.title).toBe('Delete the table');
      await click('Edit table Beast');
      const removeLegs = root.querySelector<HTMLButtonElement>(
        '[role=dialog] button[aria-label="Remove Legs"]',
      )!;
      expect(removeLegs.classList).toContain('trash');
      expect(removeLegs.title).toBe('Remove from the list');
    });

    it('lists the tables, the first being the default, and edits the die and locations of one in a dialog', async () => {
      const { root, field, type, names, click, text, dialogProblem } = create(both);
      expect(tableNames(root)).toEqual(['Humanoid', 'Beast']);
      // A long name is cut short, with the whole of it in a title.
      expect(
        [...root.querySelectorAll<HTMLElement>('.tables .table-name.ellipsis')].map((s) => s.title),
      ).toEqual(['Humanoid', 'Beast']);
      expect(text('.tables li:first-child .default')).toBe('(default)');
      expect(text('.tables li:last-child .default')).toBe('');
      expect(root.querySelector('[role=dialog]')).toBeNull();

      await click('Edit table Beast');
      expect(field('Hit location die').value).toBe('6');
      expect(names()).toEqual(['Legs']);
      type(field('Hit location die'), '4');
      expect(dialogProblem()).toBe('The rolls of Legs must be from 1 to 4.');
      type(field('Highest roll of Legs'), '4');
      await click('Done');

      await click('Save');
      expect(saveHitPoints).toHaveBeenCalledWith({
        ...both,
        tables: [
          table,
          {
            ...beast,
            rolls: [{ name: 'Melee', die: 4 }],
            locations: [{ ...beast.locations[0], rolls: [{ from: 1, to: 4 }] }],
          },
        ],
      });
    });

    it('adds a table without locations in a dialog, which needs a name of its own', async () => {
      const { root, click, names, text, type, field, button, dialogProblem } = create();
      await click('Add table');
      expect(text('[role=dialog] h2')).toBe('Add hit location table');
      expect(tableNames(root)).toEqual(['Humanoid']);
      expect(names()).toEqual([]);
      expect(dialogProblem()).toBe('Every table needs a name.');
      type(field('Table name'), 'humanoid');
      expect(dialogProblem()).toBe('There are two tables called humanoid.');
      expect(button('Add')!.disabled).toBe(true);
      type(field('Table name'), ' Bird ');
      expect(dialogProblem()).toBeNull();

      await click('Add location');
      type(field('Hit location name'), 'Wing');
      await click('Add');
      expect(tableNames(root)).toEqual(['Humanoid', 'Bird']);
      expect(button('Save')!.disabled).toBe(false);
      await click('Save');
      expect(saveHitPoints).toHaveBeenCalledWith({
        ...humanoid,
        tables: [
          table,
          {
            id: null,
            name: 'Bird',
            rolls: [{ name: 'Melee', die: 20 }],
            locations: [
              { id: null, number: null, name: 'Wing', rolls: [{ from: 1, to: 1 }], box: null },
            ],
            totalBox: { x: 0, y: 0, w: 2, h: 2 },
            rollBox: null,
          },
        ],
      });
    });

    describe('when the settings are saved elsewhere while a table is in the dialog', () => {
      const bird: HitLocationTable = { ...beast, id: 't3', name: 'Bird' };
      const three: HitPoints = { ...humanoid, tables: [table, beast, bird] };

      it('puts the table back in the place of the one it was opened for, wherever that is now', async () => {
        const { board, fixture, root, field, type, click } = create(three);
        await click('Edit table Beast');
        type(field('Hit location die'), '8');
        type(field('Highest roll of Legs'), '8');
        // Another tab deletes Humanoid and saves: the draft starts again from [Beast, Bird]
        board.set({ hitPoints: { ...three, tables: [beast, bird] } });
        fixture.detectChanges();
        await click('Done');

        expect(tableNames(root)).toEqual(['Beast', 'Bird']);
        await click('Save');
        expect(saveHitPoints).toHaveBeenCalledWith({
          ...three,
          tables: [
            {
              ...beast,
              rolls: [{ name: 'Melee', die: 8 }],
              locations: [{ ...beast.locations[0], rolls: [{ from: 1, to: 8 }] }],
            },
            bird,
          ],
        });
      });

      it('keeps no changes to a table deleted meanwhile, and says so, replacing no other', async () => {
        const { board, fixture, root, field, type, click, text } = create(three);
        await click('Edit table Beast');
        type(field('Hit location die'), '8');
        type(field('Highest roll of Legs'), '8');
        board.set({ hitPoints: { ...three, tables: [table, bird] } });
        fixture.detectChanges();
        await click('Done');

        expect(tableNames(root)).toEqual(['Humanoid', 'Bird']);
        expect(text('[role=alert]')).toContain('The table Beast is no longer in the settings');
        expect(root.querySelector('[role=dialog]')).toBeNull();
      });
    });

    it('adds no table when its dialog is cancelled', async () => {
      const { root, click, button } = create();
      await click('Add table');
      await click('Cancel');
      expect(tableNames(root)).toEqual(['Humanoid']);
      expect(button('Save')!.disabled).toBe(true);
    });

    it('moves a table with Alt+Up, making it the default', async () => {
      const { fixture, root, click } = create(both);
      root
        .querySelectorAll('.tables [data-reorder-handle]')[1]
        .dispatchEvent(
          new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, bubbles: true }),
        );
      fixture.detectChanges();
      expect(tableNames(root)).toEqual(['Beast', 'Humanoid']);
      await click('Save');
      expect(saveHitPoints).toHaveBeenCalledWith({ ...both, tables: [beast, table] });
    });

    it('has the edit button left of the delete button', () => {
      const { root } = create();
      const labels = [...root.querySelectorAll('.tables li button')].map((b) =>
        b.getAttribute('aria-label'),
      );
      expect(labels).toEqual([
        'Move table Humanoid',
        'Edit table Humanoid',
        'Delete table Humanoid',
      ]);
    });

    it('deletes a saved table only once the GM agrees', async () => {
      const { root, click, answer } = create(both);
      await click('Delete table Beast');
      expect(question()).toEqual({
        heading: 'Delete the table Beast?',
        message:
          'PCs and NPCs using it go over to Humanoid once saved; their HP in it are kept should it come back.',
        confirmLabel: 'Delete',
      });
      await answer(false);
      expect(tableNames(root)).toEqual(['Humanoid', 'Beast']);

      await click('Delete table Beast');
      await answer(true);
      expect(tableNames(root)).toEqual(['Humanoid']);
      await click('Save');
      expect(saveHitPoints).toHaveBeenCalledWith(humanoid);
    });

    it('says when PCs and NPCs are left without hit locations', async () => {
      const { click } = create();
      await click('Delete table Humanoid');
      expect(question()?.message).toBe(
        'PCs and NPCs using it have no hit locations once saved; their HP in it are kept should it come back.',
      );
    });

    it('deletes a table not yet saved without asking', async () => {
      const { root, click, type, field } = create();
      await click('Add table');
      type(field('Table name'), 'Bird');
      await click('Add');
      await click('Delete table Bird');
      expect(question()).toBeNull();
      expect(tableNames(root)).toEqual(['Humanoid']);
    });

    describe('files', () => {
      async function upload(fixture: { detectChanges(): void }, root: HTMLElement, text: string) {
        const input = root.querySelector<HTMLInputElement>('[role=dialog] input[type=file]')!;
        Object.defineProperty(input, 'files', {
          configurable: true,
          value: [new File([text], 'bird.yaml')],
        });
        input.dispatchEvent(new Event('change'));
        await new Promise((resolve) => setTimeout(resolve));
        fixture.detectChanges();
      }

      it('downloads the table in the dialog as a file', async () => {
        const createObjectURL = vi.fn((_: Blob) => 'blob:table');
        vi.stubGlobal('URL', { createObjectURL, revokeObjectURL: vi.fn() });
        const clicked = vi
          .spyOn(HTMLAnchorElement.prototype, 'click')
          .mockImplementation(() => undefined);
        const { click, field, type } = create(both);
        await click('Edit table Beast');
        type(field('Hit location die'), '8');
        await click('Download');
        expect(await createObjectURL.mock.calls[0][0].text()).toBe(
          'type: Hit locations\nBeast:\n  die: 8\n  locations:\n    1:\n      name: Legs\n      rolls: 1-6\n',
        );
        expect((clicked.mock.contexts[0] as HTMLAnchorElement).download).toBe('Beast.yaml');
        clicked.mockRestore();
        vi.unstubAllGlobals();
      });

      it('fills a new table from a file, which Add keeps', async () => {
        const { fixture, root, click, names, field, text } = create();
        await click('Add table');
        await upload(
          fixture,
          root,
          'Bird:\n  die: 6\n  wings: 2\n  locations:\n    1: { name: Wing, rolls: 1-4 }\n    2: { name: Tail, rolls: 5-6 }\n',
        );
        expect(field('Table name').value).toBe('Bird');
        expect(field('Hit location die').value).toBe('6');
        expect(names()).toEqual(['Wing', 'Tail']);
        expect(text('[role=dialog] .notice')).toBe(
          'Filled in from bird.yaml; Add keeps it. Left out: Bird wings.',
        );
        await click('Add');
        await click('Save');
        expect(saveHitPoints).toHaveBeenCalledWith({
          ...humanoid,
          tables: [
            table,
            {
              id: null,
              name: 'Bird',
              rolls: [{ name: 'Melee', die: 6 }],
              locations: [
                { id: null, number: 1, name: 'Wing', rolls: [{ from: 1, to: 4 }], box: null },
                { id: null, number: 2, name: 'Tail', rolls: [{ from: 5, to: 6 }], box: null },
              ],
              totalBox: { x: 0, y: 0, w: 2, h: 2 },
              rollBox: null,
            },
          ],
        });
      });

      it('keeps the ids of the table and of its locations of the same numbers', async () => {
        const { fixture, root, click } = create(both);
        await click('Edit table Beast');
        await upload(
          fixture,
          root,
          'Beast:\n  die: 6\n  locations:\n    1: { name: Hooves, rolls: 1-3 }\n    5: { name: Head, rolls: 4-6 }\n',
        );
        await click('Done');
        await click('Save');
        expect(saveHitPoints).toHaveBeenCalledWith({
          ...both,
          tables: [
            table,
            {
              ...beast,
              locations: [
                { id: 'b1', number: 1, name: 'Hooves', rolls: [{ from: 1, to: 3 }], box: null },
                { id: null, number: 5, name: 'Head', rolls: [{ from: 4, to: 6 }], box: null },
              ],
              totalBox: { x: 0, y: 0, w: 2, h: 2 },
              rollBox: null,
            },
          ],
        });
      });

      it('says why a file is not a table, and keeps the table as it was', async () => {
        const { fixture, root, click, names, text } = create();
        await click('Edit table Humanoid');
        await upload(fixture, root, '- a list');
        expect(text('[role=dialog] [role=alert]')).toBe(
          'Not a hit location table file: The file must give a hit location table.',
        );
        expect(names()).toEqual(['Head', 'Chest', 'Legs']);
      });
    });

    it('names the campaign creatures whose forms name a table being renamed', async () => {
      const creature = (name: string, form: string): Creature =>
        ({ id: name, name, form }) as unknown as Creature;
      const { click, type, field } = create(both, {
        creatures: [
          creature('Varg', 'type: NPC\nhp:\n  table: beast\n'),
          creature('Orch', 'type: NPC\n'),
          creature('Björn', 'hp:\n  table: Beast\n'),
        ],
      });
      await click('Edit table Beast');
      type(field('Table name'), 'Horse');
      await click('Done');
      await click('Save');
      expect(question()?.message).toBe(
        'Sheet and campaign settings files with the old name will not find the table. The ' +
          'campaign creatures Varg and Björn name it by the old name: change their forms to keep using it.',
      );
    });

    it('saves a renamed table only once the GM agrees', async () => {
      const { click, type, field, answer } = create(both);
      await click('Edit table Beast');
      type(field('Table name'), 'Horse');
      await click('Done');
      await click('Save');
      expect(question()).toEqual({
        heading: 'Rename Beast to Horse?',
        message: 'Sheet and campaign settings files with the old name will not find the table.',
        confirmLabel: 'Save and rename',
      });
      await answer(false);
      expect(saveHitPoints).not.toHaveBeenCalled();

      await click('Save');
      await answer(true);
      expect(saveHitPoints).toHaveBeenCalledWith({
        ...both,
        tables: [table, { ...beast, name: 'Horse' }],
      });
    });
  });

  describe('hit rolls', () => {
    const rolls = (root: HTMLElement) =>
      [...root.querySelectorAll('[role=dialog] [role=radiogroup] label')].map((l) =>
        l.textContent?.trim(),
      );
    const pick = (root: HTMLElement, name: string) =>
      root.querySelector<HTMLInputElement>(
        `[role=dialog] [role=radiogroup] input[aria-label="${name}"]`,
      )!;

    it('adds a roll on the die and with the rolls of the one picked, called Ranged, and edits the rolls of each apart', async () => {
      const { root, fixture, field, type, click, text, dialogProblem } = create();
      await click('Edit table Humanoid');
      expect(root.querySelector('[role=dialog] [role=radiogroup]')).toBeNull();

      await click('Add roll');

      expect(rolls(root)).toEqual(['Melee', 'Ranged']);
      expect(pick(root, 'Ranged').checked).toBe(true);
      expect(field('Hit location die')).toBeNull();
      expect(field('Hit roll name').value).toBe('Ranged');
      expect(field('Die of Ranged').value).toBe('20');
      expect(field('Lowest roll of Head').value).toBe('19');
      type(field('Die of Ranged'), '6');
      expect(dialogProblem()).toBe('Ranged: The rolls of Head must be from 1 to 6.');
      // Both ends empty: Ranged never hits the head.
      type(field('Lowest roll of Head'), '');
      expect(dialogProblem()).toBe('Ranged: The rolls of Head must be from 1 to 6.');
      type(field('Highest roll of Head'), '');
      type(field('Lowest roll of Chest'), '5');
      type(field('Highest roll of Chest'), '6');
      type(field('Highest roll of Legs'), '5');
      expect(dialogProblem()).toBe('Ranged: Legs and Chest share rolls.');
      type(field('Highest roll of Legs'), '4');
      expect(dialogProblem()).toBeNull();
      expect(text('[role=dialog] .hint[role=status]')).toBe('Melee: Rolls 13-18 hit no location.');

      pick(root, 'Melee').click();
      fixture.detectChanges();
      expect(field('Die of Melee').value).toBe('20');
      expect(field('Lowest roll of Head').value).toBe('19');
      expect(field('Highest roll of Chest').value).toBe('12');
      await click('Done');
      expect(text('.tables li .aside')).toBe('Melee D20, Ranged D6, 3 locations');

      await click('Save');
      expect(saveHitPoints).toHaveBeenCalledWith({
        ...humanoid,
        tables: [
          {
            ...table,
            rolls: [
              { name: 'Melee', die: 20 },
              { name: 'Ranged', die: 6 },
            ],
            locations: [
              { ...table.locations[0], rolls: [{ from: 19, to: 20 }, null] },
              {
                ...table.locations[1],
                rolls: [
                  { from: 12, to: 12 },
                  { from: 5, to: 6 },
                ],
              },
              {
                ...table.locations[2],
                rolls: [
                  { from: 1, to: 11 },
                  { from: 1, to: 4 },
                ],
              },
            ],
          },
        ],
      });
    });

    it('names each roll once, at most six, and removes the one picked with its rolls', async () => {
      const { root, fixture, field, type, click, button, dialogProblem } = create();
      await click('Edit table Humanoid');
      await click('Add roll');
      await click('Add roll');
      expect(field('Hit roll name').value).toBe('Roll 3');
      type(field('Hit roll name'), ' ranged ');
      expect(dialogProblem()).toBe('There are two hit rolls called ranged.');
      type(field('Hit roll name'), ' ');
      expect(dialogProblem()).toBe('Every hit roll needs a name.');
      expect(rolls(root)).toEqual(['Melee', 'Ranged', 'Roll 3']);
      type(field('Hit roll name'), 'Thrown');
      await click('Add roll');
      await click('Add roll');
      await click('Add roll');
      expect(rolls(root)).toHaveLength(6);
      expect(button('Add roll')!.disabled).toBe(true);

      await click('Remove the roll Roll 6');
      await click('Remove the roll Roll 5');
      await click('Remove the roll Roll 4');
      await click('Remove the roll Thrown');
      expect(rolls(root)).toEqual(['Melee', 'Ranged']);
      expect(pick(root, 'Ranged').checked).toBe(true);
      // The lone roll left keeps a name, though it no longer shows it.
      type(field('Hit roll name'), '');
      pick(root, 'Melee').click();
      fixture.detectChanges();
      await click('Remove the roll Melee');
      expect(root.querySelector('[role=dialog] [role=radiogroup]')).toBeNull();
      expect(field('Hit location die').value).toBe('20');
      await click('Done');
      // Back to one roll called Melee, on the same die with the same rolls: nothing to save.
      expect(button('Save')!.disabled).toBe(true);
    });

    it('gives a new location the first roll of each that no location has yet, and none of a roll without one', async () => {
      const { root, fixture, field, type, click } = create();
      await click('Edit table Humanoid');
      await click('Add roll');
      type(field('Die of Ranged'), '30');
      pick(root, 'Melee').click();
      fixture.detectChanges();
      type(field('Highest roll of Legs'), '18');

      await click('Add location');
      expect(field('Lowest roll of the location').value).toBe('1');
      expect(field('Highest roll of the location').value).toBe('1');
      pick(root, 'Ranged').click();
      fixture.detectChanges();
      expect(field('Lowest roll of the location').value).toBe('13');
      type(field('Hit roll name'), 'Missile');
      pick(root, 'Melee').click();
      fixture.detectChanges();
      await click('Add location');
      pick(root, 'Missile').click();
      fixture.detectChanges();
      const lowest = [
        ...root.querySelectorAll<HTMLInputElement>(
          'input[aria-label="Lowest roll of the location"]',
        ),
      ];
      expect(lowest.map((i) => i.value)).toEqual(['13', '14']);
    });
  });

  describe('tables of the table projects', () => {
    const both: HitPoints = { ...humanoid, tables: [table, beast] };
    const kentaur = (rolls = '1-20', name = 'Legs') =>
      [
        'type: Hit locations',
        'Beast:',
        '  die: 6',
        '  locations:',
        '    1:',
        `      name: ${name}`,
        `      rolls: ${rolls}`,
        '',
      ].join('\n');
    const project = (content: string, table = 'Kentaurer'): CampaignTableProject => ({
      id: 'p1',
      name: 'Drakar & Demoner',
      tables: [],
      forms: [
        { name: 'kentaur.yaml', content: 'type: NPC\n' },
        { name: `${table}.yaml`, content: content.replace('Beast:', `${table}:`) },
      ],
    });
    const summaries = (root: HTMLElement) =>
      [
        ...root.querySelectorAll(
          'ul[aria-label="Hit location tables of the table projects"] .summary',
        ),
      ].map((b) =>
        [...b.querySelectorAll('.name, .more')].map((p) => p.textContent?.trim()).join(' '),
      );
    const dialogText = (root: HTMLElement) =>
      root.querySelector('app-hit-table-clash-dialog')?.textContent?.replace(/\s+/g, ' ').trim();
    const tableNames = (root: HTMLElement) =>
      [...root.querySelectorAll('.tables .table-name')].map((n) => n.textContent?.trim());

    it('lists them with their dice, size and project, and copies one after the campaign tables', async () => {
      const { root, click, fixture } = create(humanoid, { projects: [project(kentaur('1-6'))] });
      await fixture.whenStable();
      fixture.detectChanges();
      expect(summaries(root)).toEqual(['Kentaurer D6 · 1 location · Drakar & Demoner']);

      await click('Copy Kentaurer from Drakar & Demoner to campaign');
      expect(tableNames(root)).toEqual(['Humanoid', 'Kentaurer']);
      expect(summaries(root)).toEqual([
        'Kentaurer D6 · 1 location · Drakar & Demoner · in campaign',
      ]);
      expect(TestBed.inject(NoticeService).notices().at(-1)?.text).toBe(
        "Copied Kentaurer from Drakar & Demoner; Save keeps it. Later changes in Tables don't change this copy.",
      );

      await click('Save');
      const saved = saveHitPoints.mock.calls[0][0] as HitPoints;
      expect(saved.tables[1]).toMatchObject({
        id: null,
        name: 'Kentaurer',
        rolls: [{ die: 6 }],
        locations: [{ id: null, number: 1, name: 'Legs', rolls: [{ from: 1, to: 6 }] }],
        totalBox: null,
      });
    });

    it('opens one to show its figure, with Edit in Tables', async () => {
      const { root, fixture } = create(humanoid, { projects: [project(kentaur('1-6'))] });
      await fixture.whenStable();
      fixture.detectChanges();
      (root.querySelector('.bodies .summary') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(
        root.querySelector('.bodies app-hit-location-table-editor app-hit-figure-layout'),
      ).not.toBeNull();
      const edit = root.querySelector('.bodies a.button') as HTMLAnchorElement;
      expect(edit.textContent?.trim()).toBe('Edit in Tables');
      expect(edit.getAttribute('href')).toContain('/generator/p1?open=Kentaurer.yaml');
    });

    it('replaces a table of the name, its locations of the same number and name keeping their ids', async () => {
      const { root, click, fixture } = create(both, {
        projects: [project(kentaur('1-4'), 'beast')],
      });
      await fixture.whenStable();
      fixture.detectChanges();
      expect(summaries(root)).toEqual([
        'beast D6 · 1 location · Drakar & Demoner · in campaign, differs',
      ]);

      await click('Copy beast from Drakar & Demoner to campaign');
      expect(dialogText(root)).toContain(
        "The campaign already has a table named Beast. Replace it with Drakar & Demoner's",
      );
      // Nothing is lost: Replace is the button Enter takes.
      expect(
        root.querySelector('app-hit-table-clash-dialog button.primary')?.textContent?.trim(),
      ).toBe('Replace');
      await click('Replace');
      expect(root.querySelector('app-hit-table-clash-dialog')).toBeNull();
      expect(summaries(root)).toEqual(['beast D6 · 1 location · Drakar & Demoner · in campaign']);

      await click('Save');
      expect((saveHitPoints.mock.calls[0][0] as HitPoints).tables[1]).toMatchObject({
        id: 't2',
        name: 'Beast',
        locations: [{ id: 'b1', number: 1, name: 'Legs', rolls: [{ from: 1, to: 4 }] }],
      });
    });

    it('names the HP Replace would lose, and then offers Copy as… first', async () => {
      const sheets = [
        { characterId: 'c1', tokenIds: [], locations: [{ locationId: 'b1', max: 5, current: 3 }] },
        { characterId: 'c2', tokenIds: [], locations: [{ locationId: 'b1', max: 4, current: 4 }] },
      ] as unknown as CharacterSheet[];
      const { root, click, type, fixture } = create(both, {
        projects: [project(kentaur('1-6', 'Leg'), 'Beast')],
        sheets,
      });
      await fixture.whenStable();
      fixture.detectChanges();
      await click('Copy Beast from Drakar & Demoner to campaign');
      expect(dialogText(root)).toContain('Legs: 2 PCs and NPCs have HP there');
      expect(
        root.querySelector('app-hit-table-clash-dialog button.primary')?.textContent?.trim(),
      ).toBe('Copy as…');

      await click('Copy as…');
      const name = root.querySelector('app-hit-table-clash-dialog input') as HTMLInputElement;
      expect(name.value).toBe('Beast 2');
      type(name, 'humanoid');
      await click('Copy');
      expect(dialogText(root)).toContain('The campaign has a table called humanoid too.');
      type(name, 'Leg beast');
      await click('Copy');
      expect(tableNames(root)).toEqual(['Humanoid', 'Beast', 'Leg beast']);
    });

    it('tells when a table of the name is the same already, and when the campaign has no room', async () => {
      const twelve = {
        ...humanoid,
        tables: Array.from({ length: 12 }, (_, i) => ({ ...beast, id: `t${i}`, name: `T${i}` })),
      };
      const { click, fixture } = create(twelve, { projects: [project(kentaur('1-6'))] });
      await fixture.whenStable();
      fixture.detectChanges();
      await click('Copy Kentaurer from Drakar & Demoner to campaign');
      expect(TestBed.inject(NoticeService).notices().at(-1)?.text).toBe(
        'The campaign has as many hit location tables as it may (12): delete one to copy Kentaurer.',
      );
    });

    it('says a table of the name is the same already', async () => {
      const { click, fixture } = create(both, { projects: [project(kentaur('1-6'), 'Beast')] });
      await fixture.whenStable();
      fixture.detectChanges();
      await click('Copy Beast from Drakar & Demoner to campaign');
      expect(TestBed.inject(NoticeService).notices().at(-1)?.text).toBe(
        "The campaign's Beast is the same as Drakar & Demoner's.",
      );
    });

    it('asks to link a project when none is', () => {
      const { root } = create();
      expect(root.querySelector('app-hit-tables-from-projects .hint')?.textContent?.trim()).toBe(
        'Link a table project under Table projects to copy its hit location tables here.',
      );
    });
  });

  describe('a table added meanwhile', () => {
    const both: HitPoints = { ...humanoid, tables: [table, beast] };
    it('joins a draft with changes, which starts again for any other change saved', async () => {
      const { board, root, fixture } = create(both);
      const armor = root.querySelector('.track:nth-of-type(2) input') as HTMLInputElement;
      armor.checked = true;
      armor.dispatchEvent(new Event('change'));
      fixture.detectChanges();

      const added = { ...beast, id: 't3', name: 'Kentaurer' };
      board.set({ hitPoints: { ...both, tables: [table, beast, added] } });
      fixture.detectChanges();
      expect(armor.checked).toBe(true);
      expect(
        [...root.querySelectorAll('.tables .table-name')].map((n) => n.textContent?.trim()),
      ).toEqual(['Humanoid', 'Beast', 'Kentaurer']);

      board.set({ hitPoints: { ...both, enabled: true, totalHpUsed: false, tables: [table] } });
      fixture.detectChanges();
      expect((root.querySelector('.track:nth-of-type(2) input') as HTMLInputElement).checked).toBe(
        false,
      );
    });
  });
});
