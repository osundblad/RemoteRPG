import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import {
  addingTables,
  bodyForm,
  hitPointsWith,
  projectBodies,
} from '../../testing/hit-location-bodies';
import {
  broughtParts,
  CreatureBodies,
  NOTHING_BROUGHT,
  noRoomText,
  sentence,
} from './creature-bodies';
import { CreatureLibrary } from './creature-library';
import { GeneratorApiService } from './generator-api.service';
import { LibraryBody } from './library-bodies';

describe('CreatureBodies', () => {
  const dod = projectBodies('Drakar & Demoner', 'Kentaurer', 'Serpent');

  function setup(
    options: {
      tables?: string[];
      bodies?: LibraryBody[];
      loaded?: boolean;
      isGm?: boolean;
      linked?: string[];
    } = {},
  ) {
    const board = signal({
      hitPoints: hitPointsWith(...(options.tables ?? ['Humanoid'])),
      tablesProjectIds: options.linked ?? ['dod'],
    });
    const addHitLocationTables = addingTables(board);
    const me = signal({ sessionId: 's1' });
    const bodies = signal(options.bodies ?? dod);
    const projectsLoaded = signal(options.loaded ?? true);
    const library = {
      bodies,
      projectsLoaded,
      loadProjects: vi.fn(async () => {
        projectsLoaded.set(true);
        bodies.set(dod);
        return [];
      }),
    };
    const generatorApi = {
      texts: vi.fn(() => of({ tables: {}, forms: { 'Drake.yaml': bodyForm('Drake') } })),
      project: vi.fn(() => of({ id: 'own', name: 'Mina monster' })),
    };
    TestBed.configureTestingModule({
      providers: [
        ...provideBoardStore({
          me,
          board,
          isGm: signal(options.isGm ?? true),
          addHitLocationTables,
        }),
        { provide: CreatureLibrary, useValue: library },
        { provide: GeneratorApiService, useValue: generatorApi },
      ],
    });
    return {
      bodies: TestBed.inject(CreatureBodies),
      me,
      board,
      addHitLocationTables,
      library,
      generatorApi,
    };
  }

  /** The names of what was brought, as a line says them. */
  const names = (brought: { added: LibraryBody[] }) => brought.added.map((b) => b.table.name);

  it('plans the tables creatures bring: those the campaign lacks that a project has, once each', () => {
    const { bodies } = setup();
    const plan = bodies.plan(['Kentaurer', 'humanoid', 'kentaurer', 'Drake']);
    expect(plan.bring.map((b) => b.table.name)).toEqual(['Kentaurer']);
    expect(plan.none).toEqual(['Drake']);
    expect(bodies.copies(plan.bring)).toEqual([
      expect.objectContaining({
        id: null,
        name: 'Kentaurer',
        totalBox: { x: 0, y: 0, w: 2, h: 2 },
      }),
    ]);
  });

  it('copies none when the campaign was left while the table projects were read', async () => {
    const { bodies, me, addHitLocationTables } = setup({ bodies: [], loaded: false });
    const bringing = bodies.bring(['Kentaurer']);
    me.set({ sessionId: 's2' });
    expect(await bringing).toBe(NOTHING_BROUGHT);
    expect(addHitLocationTables).not.toHaveBeenCalled();
  });

  it('copies them into the campaign at once, and says which', async () => {
    const { bodies, board, addHitLocationTables } = setup();
    const brought = await bodies.bring(['Kentaurer', 'Serpent', 'Humanoid']);
    expect(addHitLocationTables).toHaveBeenCalledTimes(1);
    expect(names(brought)).toEqual(['Kentaurer', 'Serpent']);
    expect(brought.full).toEqual([]);
    expect(brought.failed).toBeNull();
    expect(board().hitPoints.tables.map((t) => t.name)).toEqual([
      'Humanoid',
      'Kentaurer',
      'Serpent',
    ]);
    expect(broughtParts(brought, board().hitPoints)).toEqual([
      'with the hit location tables Kentaurer and Serpent (from Drakar & Demoner)',
    ]);
  });

  it('asks nothing when nothing is named, the campaign has all named, or a player adds them', async () => {
    const { bodies, addHitLocationTables, library } = setup({ loaded: false });
    expect(bodies.needs(['Kentaurer'])).toBe(true);
    expect(bodies.needs(['', 'humanoid'])).toBe(false);
    expect(await bodies.bring([])).toBe(NOTHING_BROUGHT);
    expect(await bodies.bring([' ', 'HUMANOID'])).toBe(NOTHING_BROUGHT);
    expect(library.loadProjects).not.toHaveBeenCalled();
    TestBed.resetTestingModule();

    const player = setup({ isGm: false });
    expect(await player.bodies.bring(['Kentaurer'])).toBe(NOTHING_BROUGHT);
    expect(addHitLocationTables).not.toHaveBeenCalled();
    expect(player.addHitLocationTables).not.toHaveBeenCalled();
  });

  it("reads the campaign's table projects first when they have not been read", async () => {
    const { bodies, library } = setup({ loaded: false, bodies: [] });
    const brought = await bodies.bring(['Kentaurer']);
    expect(library.loadProjects).toHaveBeenCalledTimes(1);
    expect(names(brought)).toEqual(['Kentaurer']);
  });

  it('takes those of the project rolled on when no linked project has them, and not a linked one twice', async () => {
    const { bodies, generatorApi } = setup();
    const brought = await bodies.bring(['Drake'], 'own');
    expect(generatorApi.texts).toHaveBeenCalledWith('own');
    expect(names(brought)).toEqual(['Drake']);
    expect(broughtParts(brought, null)).toEqual([
      'with the hit location table Drake (from Mina monster)',
    ]);

    expect(names(await bodies.bring(['Kentaurer'], 'own'))).toEqual(['Kentaurer']);
    expect(await bodies.bring(['Wyvern'], 'dod')).toEqual({ ...NOTHING_BROUGHT, full: [] });
    // Asked once: not for a table a linked project has, nor of a linked project.
    expect(generatorApi.texts).toHaveBeenCalledTimes(1);
  });

  it("brings none of a project it can't read", async () => {
    const { bodies, generatorApi, addHitLocationTables } = setup();
    generatorApi.texts.mockReturnValue(throwError(() => new Error('gone')));
    expect(await bodies.bring(['Drake'], 'own')).toEqual({ added: [], full: [], failed: null });
    expect(addHitLocationTables).not.toHaveBeenCalled();
  });

  it('leaves out what finds no room, and says the first table is used', async () => {
    const eleven = Array.from({ length: 11 }, (_, i) => `T${i + 1}`);
    const { bodies, board } = setup({ tables: eleven });
    const brought = await bodies.bring(['Kentaurer', 'Serpent']);
    expect(names(brought)).toEqual(['Kentaurer']);
    expect(brought.full).toEqual(['Serpent']);
    expect(broughtParts(brought, board().hitPoints)).toEqual([
      'with the hit location table Kentaurer (from Drakar & Demoner)',
      'no room for the hit location table Serpent (the campaign has 12), so the first table, T1, is used',
    ]);
  });

  it('tells what the server left out for want of room, as a table was added meanwhile', async () => {
    const { bodies, addHitLocationTables, board } = setup();
    addHitLocationTables.mockResolvedValueOnce({
      added: [],
      full: ['Kentaurer'],
      hitPoints: board().hitPoints,
    });
    const brought = await bodies.copy([dod[0]]);
    expect(brought).toEqual({ added: [], full: ['Kentaurer'], failed: null });
  });

  it('says why they could not be copied, and never rejects', async () => {
    const { bodies, addHitLocationTables } = setup();
    addHitLocationTables.mockRejectedValueOnce(new Error('offline'));
    const brought = await bodies.bring(['Kentaurer']);
    expect(brought).toEqual({
      added: [],
      full: [],
      failed: { names: ['Kentaurer'], reason: 'Could not reach the server.' },
    });
    expect(broughtParts(brought, null)).toEqual([
      'without the hit location table Kentaurer (Could not reach the server)',
    ]);
  });

  it('says why NPCs use the first table, starting a sentence where asked', () => {
    expect(noRoomText(['Kentaurer', 'Serpent'], hitPointsWith('Humanoid'))).toBe(
      'no room for the hit location tables Kentaurer and Serpent (the campaign has 12), so the first table, Humanoid, is used',
    );
    expect(noRoomText(['Kentaurer'], null)).toBe(
      'no room for the hit location table Kentaurer (the campaign has 12)',
    );
    expect(sentence('no room')).toBe('No room');
    expect(broughtParts(NOTHING_BROUGHT, null)).toEqual([]);
  });
});
