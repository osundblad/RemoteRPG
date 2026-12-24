import { signal } from '@angular/core';
import { provideBoardStore } from '../../../testing/board-store';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import {
  Distances,
  MapObject,
  Participant,
  SquareScale,
  Token,
  TokenSnap,
} from '../../core/models';
import { BoardActions } from './board-actions';
import { BoardPlacing } from './board-placing';
import { BoardObjects } from './board-objects';
import { BoardTokens } from './board-tokens';
import { BoardMapFiles } from './board-map-files';
import { BoardSelection } from './board-selection';
import { BoardStairs, StairsInHand } from './board-stairs';
import { BoardView } from './board-view';
import { BoardGrid } from './board-grid';
import { GridLineUp } from './grid-line-up';

describe('BoardActions', () => {
  function setup() {
    const store = {
      isGm: signal(true),
      changedSheet: signal(null),
      imageUrl: vi.fn((id: string, size?: number) => `/images/${id}?size=${size}`),
      listTokenImages: vi.fn(async () => []),
      setVision: vi.fn(),
      setAway: vi.fn(),
      updateSettings: vi.fn(),
      setTokenLight: vi.fn(),
      setScale: vi.fn(),
      setTokenSnap: vi.fn(),
      activeMap: signal<{
        scale?: SquareScale | null;
        tokenSnap?: TokenSnap | null;
        highestAbove?: number;
        deepestBelow?: number;
      } | null>(null),
      board: signal<{ settings: { distances?: Distances; tokenSnap?: TokenSnap } } | null>(null),
    };
    const commands = {
      removeToken: vi.fn(),
      lightObjects: vi.fn(),
      uploadMap: vi.fn(async () => undefined),
      setElevationLimits: vi.fn(),
    };
    const selection = { selectToken: vi.fn(), selectObject: vi.fn() };
    const grid = { shape: signal('SQUARES'), setShape: vi.fn() };
    const lineUp = { state: signal(null), start: vi.fn(), cancel: vi.fn(), finish: vi.fn() };
    const stairs = {
      inHand: signal<StairsInHand | null>(null),
      nextTag: signal('A'),
      waysOfToken: vi.fn(() => []),
      take: vi.fn(),
      setInHand: vi.fn(),
      setNextTag: vi.fn(),
    };
    const view = {
      centerOn: vi.fn(),
      contentBounds: vi.fn(() => ({ left: 1, top: 2, right: 3, bottom: 4 })),
      pictureSize: vi.fn(() => null),
      showSheet: vi.fn(),
      confirmRemoval: vi.fn(),
    };
    TestBed.configureTestingModule({
      providers: [
        BoardActions,
        ...provideBoardStore(store),
        { provide: BoardPlacing, useValue: commands },
        { provide: BoardObjects, useValue: commands },
        { provide: BoardTokens, useValue: commands },
        { provide: BoardMapFiles, useValue: commands },
        { provide: BoardSelection, useValue: selection },
        { provide: BoardView, useValue: view },
        { provide: BoardGrid, useValue: grid },
        { provide: GridLineUp, useValue: lineUp },
        { provide: BoardStairs, useValue: stairs },
      ],
    });
    return {
      actions: TestBed.inject(BoardActions),
      store,
      commands,
      selection,
      view,
      grid,
      lineUp,
      stairs,
    };
  }

  it("passes stairs on to the page's stairs", () => {
    const { actions, stairs } = setup();
    const pip = { id: 'pip' } as Token;
    const up = { objectId: 'foot', way: 'UP' as const, works: true, tag: 'A' };

    expect(actions.stairsWaysOf(pip)).toEqual([]);
    actions.takeStairs(pip, up);
    actions.takeStairsInHand(true);
    actions.setNextStairsTag('B');
    stairs.inHand.set({ foot: null });

    expect(stairs.waysOfToken).toHaveBeenCalledWith(pip);
    expect(stairs.take).toHaveBeenCalledExactlyOnceWith(pip, up);
    expect(stairs.setInHand).toHaveBeenCalledExactlyOnceWith(true);
    expect(stairs.setNextTag).toHaveBeenCalledExactlyOnceWith('B');
    expect(actions.stairsInHand()).toEqual({ foot: null });
    expect(actions.nextStairsTag()).toBe('A');
  });

  it("passes the panels' changes on to the store or the page's commands", () => {
    const { actions, store, commands } = setup();

    actions.setVision('pip', 6);
    actions.removeToken('pip');
    actions.setDarkSight({ id: 'pip', visionRadius: 6 } as Token, 2);
    actions.setTokenLight('pip', null);
    actions.lightObjects([], true);
    void actions.uploadMap(new File(['x'], 'cave.png'));

    expect(store.setVision).toHaveBeenCalledWith('pip', 6);
    expect(store.setVision).toHaveBeenCalledWith('pip', 6, 2);
    expect(store.setTokenLight).toHaveBeenCalledWith('pip', null);
    expect(commands.lightObjects).toHaveBeenCalledWith([], true);
    expect(commands.removeToken).toHaveBeenCalledWith('pip');
    expect(commands.uploadMap).toHaveBeenCalledTimes(1);
  });

  it('goes away pausing the players, and comes back with or without letting them move', () => {
    const { actions, store } = setup();
    actions.goAwayPausing();
    expect(store.updateSettings).toHaveBeenLastCalledWith({ playersFrozen: true });
    expect(store.setAway).toHaveBeenLastCalledWith(true);
    expect(actions.takeBackKnowingly()).toBe(false);

    store.updateSettings.mockClear();
    actions.comeBack(false);
    expect(store.updateSettings).not.toHaveBeenCalled();
    expect(store.setAway).toHaveBeenLastCalledWith(false);
    expect([actions.takeBackKnowingly(), actions.takeBackKnowingly()]).toEqual([true, false]);

    actions.comeBack(true);
    expect(store.updateSettings).toHaveBeenLastCalledWith({ playersFrozen: false });
  });

  it('remembers once that the player rules were changed here, and no other setting', () => {
    const { actions } = setup();
    actions.updateSettings({ doorThickness: 12 });
    expect(actions.takeChangedRules()).toBe(false);
    actions.updateSettings({ playersDraw: false });
    expect([actions.takeChangedRules(), actions.takeChangedRules()]).toEqual([true, false]);
  });

  it("gives the shown map's square, its own or the campaign's, and sets the map's own", () => {
    const { actions, store } = setup();
    expect(actions.square()).toEqual({ size: 1.5, unit: 'm' });

    store.board.set({
      settings: {
        distances: { square: { size: 5, unit: 'ft' }, diagonals: 'ALTERNATE', cones: 'DEGREES_53' },
      },
    });
    store.activeMap.set({ scale: null });
    expect(actions.square()).toEqual({ size: 5, unit: 'ft' });

    store.activeMap.set({ scale: { size: 1, unit: 'km' } });
    expect(actions.square()).toEqual({ size: 1, unit: 'km' });

    actions.setScale({ size: 2, unit: 'mi' });
    expect(store.setScale).toHaveBeenCalledWith({ size: 2, unit: 'mi' });
    actions.setTokenSnap('GRID');
    expect(store.setTokenSnap).toHaveBeenCalledWith('GRID');

    // Where tokens land on the shown map: its own placement, else the campaign's from before.
    expect(actions.tokenSnap()).toBe('FREE');
    store.board.set({ settings: { tokenSnap: 'GRID' } });
    expect(actions.tokenSnap()).toBe('GRID');
    store.activeMap.set({ tokenSnap: 'HALF' });
    expect(actions.tokenSnap()).toBe('HALF');
  });

  it("passes the grid's shape and Line up the grid... on to the page's grid and line-up", () => {
    const { actions, grid, lineUp } = setup();
    expect(actions.gridShape()).toBe('SQUARES');
    actions.setGridShape('HEX_FLAT');
    expect(grid.setShape).toHaveBeenCalledExactlyOnceWith('HEX_FLAT');

    expect(actions.lineUpState()).toBeNull();
    actions.startLineUp();
    actions.finishLineUp(7);
    actions.cancelLineUp();
    expect(lineUp.start).toHaveBeenCalledOnce();
    expect(lineUp.finish).toHaveBeenCalledExactlyOnceWith(7);
    expect(lineUp.cancel).toHaveBeenCalledOnce();
  });

  it("gives how far above and below the ground the shown map lets PCs/NPCs go, and sets it through the tokens' commands", () => {
    const { actions, store, commands } = setup();
    expect(actions.elevationRange()).toEqual({ deepest: 0, highest: 0 });

    store.activeMap.set({ highestAbove: 4, deepestBelow: 10 });
    expect(actions.elevationRange()).toEqual({ deepest: 10, highest: 4 });

    actions.setElevationLimits({ highestAbove: 2 });
    expect(commands.setElevationLimits).toHaveBeenCalledExactlyOnceWith({ highestAbove: 2 });
  });

  it("selects through the page's selection and centers, shows sheets and confirms through its view", () => {
    const { actions, selection, view } = setup();
    const gus = { id: 'g', displayName: 'Gus' } as Participant;

    actions.pickToken(null);
    actions.selectObject('chest');
    actions.centerToken({ x: 5, y: 6 } as Token);
    actions.centerObject({ x: 7, y: 8 } as MapObject);
    actions.showSheet();
    actions.removeParticipant(gus);

    expect(selection.selectToken).toHaveBeenCalledWith(null);
    expect(selection.selectObject).toHaveBeenCalledWith('chest');
    expect(view.centerOn.mock.calls).toEqual([
      [5, 6],
      [7, 8],
    ]);
    expect(view.showSheet).toHaveBeenCalled();
    expect(view.confirmRemoval).toHaveBeenCalledWith(gus);
    expect(actions.contentBounds()).toEqual({ left: 1, top: 2, right: 3, bottom: 4 });
  });

  it('counts what a smaller board would leave off the shown map, from where its board is now', () => {
    const { actions, store } = setup();
    expect(actions.leftOffBoard({ left: 0, top: 0, right: 70, bottom: 70 })).toBeNull();

    store.activeMap.set({
      originX: -140,
      originY: 0,
      worldWidth: 840,
      worldHeight: 700,
      tokens: [
        { id: 'aria', type: 'PC', x: -100, y: 100 },
        { id: 'orc', type: 'NPC', x: 300, y: 300 },
      ],
      notes: [],
      objects: [],
      walls: [],
      strokes: [],
      fog: null,
    } as never);

    expect(actions.leftOffBoard({ left: 0, top: 0, right: 700, bottom: 700 })).toEqual({
      pcs: 1,
      npcs: 0,
      objects: 0,
      walls: 0,
      floors: 0,
      drawings: 0,
      notes: 0,
      explored: false,
    });
  });

  it('keeps which sheets are open in windows, the one opened or used last at the end', () => {
    const { actions } = setup();
    actions.openSheetWindow('t1');
    actions.openSheetWindow('t2');
    expect(actions.sheetWindows()).toEqual(['t1', 't2']);

    actions.openSheetWindow('t1');
    expect(actions.sheetWindows()).toEqual(['t2', 't1']);
    actions.closeSheetWindow('t2');
    expect(actions.sheetWindows()).toEqual(['t1']);
  });

  it('keeps a request to open a sheet window to edit until the window takes it', () => {
    const { actions } = setup();
    actions.openSheetWindow('t1', { edit: true });
    expect(actions.sheetWindows()).toEqual(['t1']);
    expect(actions.sheetEditRequests()).toEqual(new Set(['t1']));
    expect(actions.takeEditRequest('t2')).toBe(false);
    expect(actions.takeEditRequest('t1')).toBe(true);
    expect(actions.takeEditRequest('t1')).toBe(false);

    actions.openSheetWindow('t2', { edit: true });
    actions.closeSheetWindow('t2');
    expect(actions.sheetEditRequests()).toEqual(new Set());
  });

  it('hands out image loaders and URLs that keep working when passed on', async () => {
    const { actions, store } = setup();
    const { imageUrl, loadTokenImages } = actions;

    expect(imageUrl('img1', 64)).toBe('/images/img1?size=64');
    await loadTokenImages();
    expect(store.listTokenImages).toHaveBeenCalled();
  });
});
