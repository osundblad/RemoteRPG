import { signal } from '@angular/core';
import { provideBoardStore } from '../../../testing/board-store';
import { floor, mapObject } from '../../../testing/pixi-board';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Tool } from '../../board/pixi-board';
import { CombatEntry, Floor, MapObject, MapState, Stroke, Token, Wall } from '../../core/models';
import { BoardCommands } from './board-commands';
import { SettingsService } from '../../core/settings.service';
import { BoardPlacing } from './board-placing';
import { BoardObjects } from './board-objects';
import { BoardTokens } from './board-tokens';
import { BoardFloors } from './board-floors';
import { BoardSelection } from './board-selection';
import { BoardStairs } from './board-stairs';
import { BoardTravel } from './board-travel';
import { BoardActions } from './board-actions';
import { GridLineUp, LineUpState } from './grid-line-up';
import { BoardShortcuts } from './board-shortcuts';
import { BoardUndo } from './board-undo';
import { travelMap } from '../../../testing/travel-map';
import { FIRST_BRUSH } from '../../travel/brush';
import { BoardTool } from '../../core/board-tools';
import { NoticeService } from '../../ui/notices';

describe('BoardShortcuts', () => {
  function setup({
    seesAsGm = true,
    canDraw = true,
    map = { turnsEnabled: true } as Partial<MapState>,
    tools = undefined as BoardTool[] | undefined,
  } = {}) {
    const store = {
      board: signal({ settings: { tools } }),
      setTools: vi.fn(),
      seesAsGm: signal(seesAsGm),
      isGm: signal(seesAsGm),
      activeMap: signal(map),
      viewer: signal({ participantId: 'cara', role: seesAsGm ? 'GM' : 'PLAYER' }),
      setActed: vi.fn(),
      next: vi.fn(),
      previous: vi.fn(),
      hold: vi.fn(),
    };
    const selection = {
      selectedToken: signal<Token | null>(null),
      selectedObject: signal<MapObject | null>(null),
      selectedObjects: signal<MapObject[]>([]),
      selectedObjectIds: signal<ReadonlySet<string>>(new Set()),
      selectObject: vi.fn(),
    };
    const commands = {
      mayMark: vi.fn(() => true),
      mayMoveToken: vi.fn(() => true),
      rotateTokenTo: vi.fn(),
      stepElevation: vi.fn(),
      rotateObjectTo: vi.fn(),
      editingAreas: signal(false),
      setEditingAreas: vi.fn(),
      lockObjects: vi.fn(),
      mayRemoveToken: vi.fn(() => true),
      removeToken: vi.fn(),
      removeObjects: vi.fn(),
      deleteWalls: vi.fn(),
      rotateWalls: vi.fn(),
      deleteStrokes: vi.fn(),
      rotateStrokes: vi.fn(),
      pasteStrokes: vi.fn(() => ['line-copy']),
      pasteWalls: vi.fn(() => ['copy-1']),
      copyObjects: vi.fn((objects: readonly MapObject[]) => objects.length > 0),
      pasteObjects: vi.fn((_at: { x: number; y: number }) => false),
    };
    const wallSelection = {
      selectedWalls: signal<readonly Wall[]>([]),
      selectWall: vi.fn(),
      selectWalls: vi.fn(),
      copiedWalls: signal<readonly Wall[]>([]),
      copyWalls: vi.fn(() => wallSelection.selectedWalls().length > 0),
    };
    const strokeSelection = {
      selectedStrokes: signal<readonly Stroke[]>([]),
      selectStroke: vi.fn(),
      selectStrokes: vi.fn(),
      copiedStrokes: signal<readonly Stroke[]>([]),
      copyStrokes: vi.fn(() => strokeSelection.selectedStrokes().length > 0),
    };
    const undo = { undoLast: vi.fn(() => true), redoLast: vi.fn(() => true) };
    const floors = {
      selected: signal<Floor | null>(null),
      selectedId: signal<string | null>(null),
      select: vi.fn(),
      remove: vi.fn(),
    };
    const toolbar = {
      arrowKey: vi.fn(() => false),
      showFloors: vi.fn(),
      showSection: vi.fn(),
      showPaint: vi.fn(),
    };
    const landBrush = signal(FIRST_BRUSH);
    const actions = { centerToken: vi.fn(), centerObject: vi.fn() };
    const lineUp = { state: signal<LineUpState | null>(null), cancel: vi.fn() };
    const stairs = { close: vi.fn(() => false), escape: vi.fn(() => false) };
    const travel = { escape: vi.fn(() => false) };
    TestBed.configureTestingModule({
      providers: [
        { provide: BoardActions, useValue: actions },
        ...provideBoardStore(store),
        { provide: BoardSelection, useValue: selection },
        { provide: BoardPlacing, useValue: commands },
        { provide: BoardObjects, useValue: commands },
        { provide: BoardTokens, useValue: commands },
        { provide: BoardUndo, useValue: undo },
        { provide: BoardFloors, useValue: floors },
        { provide: BoardCommands, useValue: commands },
        { provide: GridLineUp, useValue: lineUp },
        { provide: BoardStairs, useValue: stairs },
        { provide: BoardTravel, useValue: travel },
      ],
    });
    const canvas = {
      resetView: vi.fn(),
      endWallChain: vi.fn(() => false),
      finishFloor: vi.fn(() => false),
      deleteFloorCorner: vi.fn(() => false),
      isBusy: vi.fn(() => false),
      setRotateHeld: vi.fn(),
      pointerOnBoard: vi.fn<() => { x: number; y: number } | null>(() => ({ x: 400, y: 300 })),
      viewCenter: vi.fn(() => ({ x: 100, y: 100 })),
      cancelTokenDrag: vi.fn(() => false),
      addTokenWaypoint: vi.fn(() => false),
      removeTokenWaypoint: vi.fn(() => false),
      clearMeasure: vi.fn(() => false),
      clearTemplate: vi.fn(() => false),
      measureStarts: vi.fn(() => 0),
      keepMeasureOnToolChange: vi.fn(),
    };
    const tool = signal<Tool>('select');
    const drawing = signal(canDraw);
    const openPicture = vi.fn();
    const shortcuts = TestBed.runInInjectionContext(
      () =>
        new BoardShortcuts({
          canvas: () => canvas,
          toolbar: () => toolbar,
          tool,
          landBrush,
          canDraw: drawing,
          openPicture,
          wallSelection,
          strokeSelection,
        }),
    );
    return {
      shortcuts,
      lineUp,
      stairs,
      travel,
      store,
      selection,
      commands,
      undo,
      floors,
      toolbar,
      canvas,
      tool,
      landBrush,
      drawing,
      actions,
      openPicture,
      wallSelection,
      strokeSelection,
    };
  }

  const key = (type: 'keydown' | 'keyup', init: KeyboardEventInit) =>
    new KeyboardEvent(type, { cancelable: true, ...init });

  afterEach(() => localStorage.clear());

  it('undoes with Ctrl+Z or Cmd+Z, and lets the browser have it when there is nothing to undo', () => {
    const { shortcuts, undo } = setup();
    const ctrlZ = key('keydown', { key: 'z', ctrlKey: true });
    shortcuts.onKeydown(ctrlZ);
    expect(undo.undoLast).toHaveBeenCalledTimes(1);
    expect(ctrlZ.defaultPrevented).toBe(true);

    undo.undoLast.mockReturnValue(false);
    const cmdZ = key('keydown', { key: 'Z', metaKey: true });
    shortcuts.onKeydown(cmdZ);
    expect(cmdZ.defaultPrevented).toBe(false);
    expect(undo.redoLast).not.toHaveBeenCalled();
  });

  it('redoes with Ctrl+Shift+Z, Cmd+Shift+Z, Ctrl+Y or Cmd+Y, and lets the browser have it when there is nothing to redo', () => {
    const { shortcuts, undo } = setup();
    const ctrlShiftZ = key('keydown', { key: 'Z', ctrlKey: true, shiftKey: true });
    shortcuts.onKeydown(ctrlShiftZ);
    expect(undo.redoLast).toHaveBeenCalledTimes(1);
    expect(ctrlShiftZ.defaultPrevented).toBe(true);

    undo.redoLast.mockReturnValue(false);
    const cmdShiftZ = key('keydown', { key: 'z', metaKey: true, shiftKey: true });
    shortcuts.onKeydown(cmdShiftZ);
    expect(undo.redoLast).toHaveBeenCalledTimes(2);
    expect(cmdShiftZ.defaultPrevented).toBe(false);
    expect(undo.undoLast).not.toHaveBeenCalled();

    // Ctrl+Y (Cmd+Y on a Mac) redoes too; with Shift it is left alone.
    undo.redoLast.mockReturnValue(true);
    const ctrlY = key('keydown', { key: 'y', ctrlKey: true });
    shortcuts.onKeydown(ctrlY);
    expect(ctrlY.defaultPrevented).toBe(true);
    const cmdY = key('keydown', { key: 'Y', metaKey: true });
    shortcuts.onKeydown(cmdY);
    expect(cmdY.defaultPrevented).toBe(true);
    expect(undo.redoLast).toHaveBeenCalledTimes(4);
    const ctrlShiftY = key('keydown', { key: 'Y', ctrlKey: true, shiftKey: true });
    shortcuts.onKeydown(ctrlShiftY);
    expect(ctrlShiftY.defaultPrevented).toBe(false);
    expect(undo.redoLast).toHaveBeenCalledTimes(4);
    expect(undo.undoLast).not.toHaveBeenCalled();

    // Typing, the text field has it.
    const typed = key('keydown', { key: 'Z', ctrlKey: true, shiftKey: true });
    Object.defineProperty(typed, 'target', { value: document.createElement('textarea') });
    shortcuts.onKeydown(typed);
    const typedY = key('keydown', { key: 'y', ctrlKey: true });
    Object.defineProperty(typedY, 'target', { value: document.createElement('input') });
    shortcuts.onKeydown(typedY);
    expect(undo.redoLast).toHaveBeenCalledTimes(4);
  });

  it.each([
    [true, 1],
    [false, 0],
  ])(
    'opens a hand-drawn picture of the view with I, for the GM only (GM: %s)',
    (seesAsGm, opened) => {
      const { shortcuts, openPicture } = setup({ seesAsGm });
      const press = key('keydown', { key: 'i' });
      shortcuts.onKeydown(press);
      expect(openPicture).toHaveBeenCalledTimes(opened);
      expect(press.defaultPrevented).toBe(opened === 1);
    },
  );

  describe('on a travel map', () => {
    const map = { travel: travelMap() } as Partial<MapState>;
    const on = { map, tools: ['TRAVEL', 'WALLS', 'FLOORS', 'DRAW'] as BoardTool[] };
    const press = (shortcuts: BoardShortcuts, letter: string) => {
      const event = key('keydown', { key: letter });
      shortcuts.onKeydown(event);
      return event.defaultPrevented;
    };

    it('takes up the brush with D and the ruler with its key, and leaves walls, floors and pasting alone', () => {
      const { shortcuts, toolbar, tool, commands } = setup(on);
      expect(press(shortcuts, 'd')).toBe(true);
      expect(toolbar.showPaint).toHaveBeenCalled();
      expect(press(shortcuts, 'w')).toBe(false);
      expect(press(shortcuts, 'i')).toBe(false);
      expect(toolbar.showSection).not.toHaveBeenCalled();
      expect(toolbar.showFloors).not.toHaveBeenCalled();
      expect(press(shortcuts, 't')).toBe(true);
      expect(tool()).toBe('ruler');
      shortcuts.onKeydown(key('keydown', { key: 'v', ctrlKey: true }));
      expect(commands.pasteObjects).not.toHaveBeenCalled();
    });

    describe('with Space held while painting', () => {
      const space = (type: 'keydown' | 'keyup') => key(type, { key: ' ', code: 'Space' });

      it.each(['land', 'height', 'river', 'road', 'site'] as const)(
        'erases what is painted (%s) until it is released',
        (what) => {
          const { shortcuts, tool, landBrush } = setup(on);
          const before = { ...FIRST_BRUSH, what };
          tool.set('land');
          landBrush.set(before);
          const down = space('keydown');
          shortcuts.onKeydown(down);
          expect(landBrush()).toEqual({ ...before, how: 'erase' });
          expect(down.defaultPrevented).toBe(true); // no button in focus is pressed by it
          const up = space('keyup');
          shortcuts.onKeyup(up);
          expect(landBrush()).toEqual(before);
          expect(up.defaultPrevented).toBe(true);
        },
      );

      it('goes back to the fill, but keeps a brush picked by hand meanwhile', () => {
        const { shortcuts, tool, landBrush } = setup(on);
        tool.set('land');
        landBrush.set({ ...FIRST_BRUSH, how: 'fill' });
        shortcuts.onKeydown(space('keydown'));
        shortcuts.releaseHeldKeys();
        expect(landBrush().how).toBe('fill');

        shortcuts.onKeydown(space('keydown'));
        landBrush.set({ ...FIRST_BRUSH, what: 'road', how: 'brush' });
        shortcuts.onKeyup(space('keyup'));
        expect(landBrush()).toMatchObject({ what: 'road', how: 'brush' });
      });

      it('changes nothing in the middle of a stroke, with another tool, or an eraser in hand', () => {
        const { shortcuts, tool, canvas, landBrush } = setup(on);
        const press = () => {
          shortcuts.onKeydown(space('keydown'));
          shortcuts.onKeyup(space('keyup'));
        };
        shortcuts.onKeydown(space('keydown'));
        expect(landBrush().how).toBe('brush');
        shortcuts.onKeyup(space('keyup'));
        tool.set('land');
        canvas.isBusy.mockReturnValueOnce(true);
        shortcuts.onKeydown(space('keydown'));
        expect(landBrush().how).toBe('brush');
        shortcuts.onKeyup(space('keyup'));
        landBrush.set({ ...FIRST_BRUSH, how: 'erase' });
        press();
        expect(landBrush().how).toBe('erase');
      });
    });

    it('gives the brush back after measuring with the ruler key held', () => {
      const { shortcuts, tool, canvas } = setup(on);
      tool.set('land');
      canvas.measureStarts.mockReturnValue(0);
      shortcuts.onKeydown(key('keydown', { key: 't', code: 'KeyT' }));
      expect(tool()).toBe('ruler');
      canvas.measureStarts.mockReturnValue(1);
      shortcuts.onKeyup(key('keyup', { key: 't', code: 'KeyT' }));
      expect(tool()).toBe('land');
    });

    it('says with D that travel maps are off, where they are', () => {
      const { shortcuts, toolbar } = setup({ map, tools: [] });
      press(shortcuts, 'd');
      expect(toolbar.showPaint).not.toHaveBeenCalled();
      expect(TestBed.inject(NoticeService).notices()[0].text).toContain(
        'Travel maps (beta) is off',
      );
    });
  });

  describe('floors', () => {
    const press = (shortcuts: BoardShortcuts, init: KeyboardEventInit) => {
      const event = key('keydown', init);
      shortcuts.onKeydown(event);
      return event.defaultPrevented;
    };

    it('are brought up by their key, for the GM only', () => {
      const gm = setup();
      expect(press(gm.shortcuts, { key: 'o' })).toBe(true);
      expect(gm.toolbar.showFloors).toHaveBeenCalledOnce();
      TestBed.resetTestingModule();
      const player = setup({ seesAsGm: false });
      expect(press(player.shortcuts, { key: 'o' })).toBe(false);
      expect(player.toolbar.showFloors).not.toHaveBeenCalled();
    });

    it.each(['Enter', ' '])('being drawn are closed with %o', (which) => {
      const { shortcuts, canvas } = setup();
      canvas.finishFloor.mockReturnValueOnce(true);
      expect(press(shortcuts, { key: which })).toBe(true);
      expect(canvas.endWallChain).not.toHaveBeenCalled();
    });

    it('leave Enter, Delete and Backspace alone when there is nothing to close or take away', () => {
      const { shortcuts, canvas } = setup();
      for (const which of ['Enter', 'Delete', 'Backspace']) {
        expect(press(shortcuts, { key: which })).toBe(false);
      }
      expect(canvas.deleteFloorCorner).toHaveBeenCalledTimes(2);
    });

    it.each(['Delete', 'Backspace'])('lose a corner with %s', (which) => {
      const { shortcuts, canvas } = setup();
      canvas.deleteFloorCorner.mockReturnValueOnce(true);
      expect(press(shortcuts, { key: which })).toBe(true);
    });

    it('lets go of the site or the hex in hand on a travel map', () => {
      const { shortcuts, stairs, travel } = setup();
      const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      travel.escape.mockReturnValueOnce(true);
      shortcuts.onKeydown(escape);
      expect(stairs.escape).toHaveBeenCalledOnce();
      expect(escape.defaultPrevented).toBe(true);
    });

    it('takes the buttons of a token on stairs away first, then lets go of + Stairs', () => {
      const { shortcuts, stairs } = setup();
      const escape = () => {
        const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
        shortcuts.onKeydown(event);
        return event.defaultPrevented;
      };
      stairs.close.mockReturnValueOnce(true);
      expect(escape()).toBe(true);
      expect(stairs.escape).not.toHaveBeenCalled();

      stairs.escape.mockReturnValueOnce(true);
      expect(escape()).toBe(true);
      expect(stairs.escape).toHaveBeenCalledOnce();
    });

    it('stay selected when Escape stops lining up the grid', () => {
      const { shortcuts, floors, lineUp, canvas } = setup();
      floors.selectedId.set('f1');
      lineUp.state.set({ step: 'first' });
      expect(press(shortcuts, { key: 'Escape' })).toBe(true);
      expect(lineUp.cancel).toHaveBeenCalledOnce();
      expect(canvas.clearMeasure).not.toHaveBeenCalled();
      expect(floors.select).not.toHaveBeenCalled();
    });

    it('are let go of with Escape, once nothing else is', () => {
      const { shortcuts, floors, selection } = setup();
      floors.selectedId.set('f1');
      selection.selectedObjectIds.set(new Set(['chest']));
      press(shortcuts, { key: 'Escape' });
      expect(floors.select).not.toHaveBeenCalled();
      selection.selectedObjectIds.set(new Set());
      expect(press(shortcuts, { key: 'Escape' })).toBe(true);
      expect(floors.select).toHaveBeenCalledExactlyOnceWith(null);
    });

    it('selected are deleted with Ctrl+Delete, by the GM only', () => {
      const planks = floor({ id: 'f1' });
      const gm = setup();
      gm.floors.selected.set(planks);
      expect(press(gm.shortcuts, { key: 'Delete', ctrlKey: true })).toBe(true);
      expect(gm.floors.remove).toHaveBeenCalledExactlyOnceWith(planks);
      TestBed.resetTestingModule();
      const player = setup({ seesAsGm: false });
      player.floors.selected.set(planks);
      expect(press(player.shortcuts, { key: 'Delete', ctrlKey: true })).toBe(false);
      expect(player.floors.remove).not.toHaveBeenCalled();
    });
  });

  describe('Ctrl+Delete', () => {
    const presses = [
      { key: 'Delete', ctrlKey: true },
      { key: 'Delete', metaKey: true },
      { key: 'Backspace', metaKey: true }, // the delete key of a Mac
    ];
    const orc = { id: 'orc' } as Token;

    it.each(presses)('deletes the selected token (%o)', (press) => {
      const { shortcuts, selection, commands } = setup();
      selection.selectedToken.set(orc);
      const event = key('keydown', press);
      shortcuts.onKeydown(event);
      expect(commands.removeToken).toHaveBeenCalledExactlyOnceWith('orc');
      expect(commands.removeObjects).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(true);
    });

    it.each(presses)('deletes every selected object (%o)', (press) => {
      const { shortcuts, selection, commands } = setup();
      const objects = [mapObject({ id: 'chest' }), mapObject({ id: 'rug' })];
      selection.selectedObjects.set(objects);
      const event = key('keydown', press);
      shortcuts.onKeydown(event);
      expect(commands.removeObjects).toHaveBeenCalledExactlyOnceWith(objects);
      expect(event.defaultPrevented).toBe(true);
    });

    it('leaves what the viewer may not delete, and the key to the browser', () => {
      const { shortcuts, selection, commands } = setup({ seesAsGm: false });
      commands.mayRemoveToken.mockReturnValue(false);
      selection.selectedToken.set(orc);
      const onToken = key('keydown', presses[0]);
      shortcuts.onKeydown(onToken);
      selection.selectedToken.set(null);
      selection.selectedObjects.set([mapObject({ id: 'chest' })]);
      const onObject = key('keydown', presses[0]);
      shortcuts.onKeydown(onObject);
      selection.selectedObjects.set([]);
      shortcuts.onKeydown(key('keydown', presses[0]));

      expect(commands.removeToken).not.toHaveBeenCalled();
      expect(commands.removeObjects).not.toHaveBeenCalled();
      expect(onToken.defaultPrevented || onObject.defaultPrevented).toBe(false);
    });

    it.each([
      { key: 'Delete' },
      { key: 'Backspace' },
      { key: 'Delete', ctrlKey: true, shiftKey: true },
      { key: 'Delete', ctrlKey: true, altKey: true },
      { key: 'Delete', ctrlKey: true, repeat: true },
    ])('deletes nothing on %o', (press) => {
      const { shortcuts, selection, commands } = setup();
      selection.selectedToken.set(orc);
      shortcuts.onKeydown(key('keydown', press));
      expect(commands.removeToken).not.toHaveBeenCalled();
    });

    it('deletes nothing while typing, or while something is dragged', () => {
      const { shortcuts, selection, commands, canvas } = setup();
      selection.selectedToken.set(orc);
      const typed = key('keydown', presses[0]);
      Object.defineProperty(typed, 'target', { value: document.createElement('textarea') });
      shortcuts.onKeydown(typed);
      canvas.isBusy.mockReturnValue(true);
      shortcuts.onKeydown(key('keydown', presses[0]));
      expect(commands.removeToken).not.toHaveBeenCalled();
    });
  });

  describe('walls selected with the wall select tool', () => {
    const press = (shortcuts: BoardShortcuts, init: KeyboardEventInit) => {
      const event = key('keydown', init);
      shortcuts.onKeydown(event);
      return event.defaultPrevented;
    };
    const selected = [
      {
        id: 'w1',
        x1: 0,
        y1: 0,
        x2: 70,
        y2: 0,
        kind: 'WALL',
        doorOpen: false,
        revealed: false,
        color: null,
      },
    ] as Wall[];

    it.each([{ key: 'Delete' }, { key: 'Backspace' }, { key: 'Delete', ctrlKey: true }])(
      'are removed with %o by the GM',
      (init) => {
        const { shortcuts, commands, wallSelection } = setup();
        wallSelection.selectedWalls.set(selected);
        expect(press(shortcuts, init)).toBe(true);
        expect(commands.deleteWalls).toHaveBeenCalledExactlyOnceWith(selected);
        expect(wallSelection.selectWall).toHaveBeenCalledWith(null, false);
      },
    );

    it('are turned 15° with the turn keys, a quarter turn with Shift, ahead of a token selected', () => {
      const { shortcuts, commands, wallSelection, selection } = setup();
      wallSelection.selectedWalls.set(selected);
      selection.selectedToken.set({ id: 'pip', rotation: 0 } as Token);
      expect(press(shortcuts, { key: 'e' })).toBe(true);
      expect(press(shortcuts, { key: 'q' })).toBe(true);
      expect(press(shortcuts, { key: 'E', shiftKey: true })).toBe(true);
      expect(press(shortcuts, { key: 'Q', shiftKey: true })).toBe(true);
      expect(commands.rotateWalls.mock.calls).toEqual([
        [selected, 15],
        [selected, -15],
        [selected, 90],
        [selected, -90],
      ]);
      expect(commands.rotateTokenTo).not.toHaveBeenCalled();
    });

    it('are not turned while the board is busy', () => {
      const gm = setup();
      gm.wallSelection.selectedWalls.set(selected);
      gm.canvas.isBusy.mockReturnValue(true);
      expect(press(gm.shortcuts, { key: 'e' })).toBe(false);
      expect(gm.commands.rotateWalls).not.toHaveBeenCalled();
    });

    it('are not turned by a player', () => {
      const { shortcuts, commands, wallSelection } = setup({ seesAsGm: false });
      wallSelection.selectedWalls.set(selected);
      press(shortcuts, { key: 'e' });
      expect(commands.rotateWalls).not.toHaveBeenCalled();
    });

    it('are copied with Ctrl+C (Cmd+C) and pasted with Ctrl+V at the pointer, the copies then selected', () => {
      const { shortcuts, commands, wallSelection, tool } = setup();
      tool.set('wall-select');
      wallSelection.selectedWalls.set(selected);
      expect(press(shortcuts, { key: 'c', ctrlKey: true })).toBe(true);
      expect(wallSelection.copyWalls).toHaveBeenCalledOnce();

      wallSelection.copiedWalls.set(selected);
      expect(press(shortcuts, { key: 'v', metaKey: true })).toBe(true);
      expect(commands.pasteWalls).toHaveBeenCalledExactlyOnceWith(selected, { x: 400, y: 300 });
      expect(wallSelection.selectWalls).toHaveBeenCalledExactlyOnceWith(['copy-1'], false);
    });

    it('leave the objects alone; with the select tool, Ctrl+C and Ctrl+V copy and paste the objects selected', () => {
      const { shortcuts, commands, selection, tool, canvas } = setup();
      const chest = mapObject({ id: 'chest' });
      selection.selectedObjects.set([chest]);
      tool.set('select');
      expect(press(shortcuts, { key: 'c', ctrlKey: true })).toBe(true);
      expect(commands.copyObjects).toHaveBeenCalledExactlyOnceWith([chest]);
      commands.pasteObjects.mockReturnValue(true);
      expect(press(shortcuts, { key: 'v', ctrlKey: true })).toBe(true);
      expect(commands.pasteObjects).toHaveBeenCalledExactlyOnceWith({ x: 400, y: 300 });
      canvas.pointerOnBoard.mockReturnValue(null);
      press(shortcuts, { key: 'v', metaKey: true });
      expect(commands.pasteObjects).toHaveBeenLastCalledWith({ x: 100, y: 100 });
      // With another tool, the browser keeps the keys.
      tool.set('pen');
      expect(press(shortcuts, { key: 'c', ctrlKey: true })).toBe(false);
      expect(press(shortcuts, { key: 'v', ctrlKey: true })).toBe(false);
      expect(commands.pasteWalls).not.toHaveBeenCalled();
    });

    it('are pasted in the middle of the view when the pointer is not over the board', () => {
      const { shortcuts, commands, wallSelection, tool, canvas } = setup();
      tool.set('wall-select');
      wallSelection.copiedWalls.set(selected);
      canvas.pointerOnBoard.mockReturnValue(null);
      press(shortcuts, { key: 'v', ctrlKey: true });
      expect(commands.pasteWalls).toHaveBeenCalledExactlyOnceWith(selected, { x: 100, y: 100 });
    });

    it('leave Ctrl+C and Ctrl+V to the browser with another tool, nothing to copy or paste, or while typing', () => {
      const { shortcuts, commands, wallSelection, tool } = setup();
      wallSelection.selectedWalls.set(selected);
      wallSelection.copiedWalls.set(selected);
      expect(press(shortcuts, { key: 'c', ctrlKey: true })).toBe(false);
      expect(press(shortcuts, { key: 'v', ctrlKey: true })).toBe(false);
      tool.set('wall-select');
      wallSelection.selectedWalls.set([]);
      wallSelection.copiedWalls.set([]);
      expect(press(shortcuts, { key: 'c', ctrlKey: true })).toBe(false);
      expect(press(shortcuts, { key: 'v', ctrlKey: true })).toBe(false);
      wallSelection.copiedWalls.set(selected);
      const input = document.createElement('input');
      const typed = new KeyboardEvent('keydown', { key: 'v', ctrlKey: true, cancelable: true });
      Object.defineProperty(typed, 'target', { value: input });
      shortcuts.onKeydown(typed);
      expect(typed.defaultPrevented).toBe(false);
      expect(commands.pasteWalls).not.toHaveBeenCalled();
    });

    it('are not pasted by a player', () => {
      const { shortcuts, commands, wallSelection, tool } = setup({ seesAsGm: false });
      tool.set('wall-select');
      wallSelection.copiedWalls.set(selected);
      expect(press(shortcuts, { key: 'v', ctrlKey: true })).toBe(false);
      expect(commands.pasteWalls).not.toHaveBeenCalled();
    });

    it('as drawings with the line select tool: removed, turned, let go of, copied and pasted', () => {
      const { shortcuts, commands, strokeSelection, tool } = setup();
      const line = { id: 'l1', points: [0, 0, 70, 0] } as Stroke;
      tool.set('line-select');
      strokeSelection.selectedStrokes.set([line]);
      expect(press(shortcuts, { key: 'e' })).toBe(true);
      expect(press(shortcuts, { key: 'Q', shiftKey: true })).toBe(true);
      expect(commands.rotateStrokes.mock.calls).toEqual([
        [[line], 15],
        [[line], -90],
      ]);
      expect(press(shortcuts, { key: 'c', ctrlKey: true })).toBe(true);
      expect(strokeSelection.copyStrokes).toHaveBeenCalledOnce();
      strokeSelection.copiedStrokes.set([line]);
      expect(press(shortcuts, { key: 'v', ctrlKey: true })).toBe(true);
      expect(commands.pasteStrokes).toHaveBeenCalledExactlyOnceWith([line], { x: 400, y: 300 });
      expect(strokeSelection.selectStrokes).toHaveBeenCalledExactlyOnceWith(['line-copy'], false);
      expect(press(shortcuts, { key: 'Delete' })).toBe(true);
      expect(commands.deleteStrokes).toHaveBeenCalledExactlyOnceWith([line]);
      strokeSelection.selectStroke.mockClear();
      expect(press(shortcuts, { key: 'Escape' })).toBe(true);
      expect(strokeSelection.selectStroke).toHaveBeenCalledExactlyOnceWith(null, false);
    });

    it('leave drawings alone for a viewer who may not draw', () => {
      const { shortcuts, commands, strokeSelection, tool } = setup({
        seesAsGm: false,
        canDraw: false,
      });
      const line = { id: 'l1', points: [0, 0, 70, 0] } as Stroke;
      tool.set('line-select');
      strokeSelection.selectedStrokes.set([line]);
      strokeSelection.copiedStrokes.set([line]);
      press(shortcuts, { key: 'e' });
      press(shortcuts, { key: 'Delete' });
      press(shortcuts, { key: 'v', ctrlKey: true });
      expect(commands.rotateStrokes).not.toHaveBeenCalled();
      expect(commands.deleteStrokes).not.toHaveBeenCalled();
      expect(commands.pasteStrokes).not.toHaveBeenCalled();
    });

    it('are not removed by a player', () => {
      const { shortcuts, commands, wallSelection } = setup({ seesAsGm: false });
      wallSelection.selectedWalls.set(selected);
      press(shortcuts, { key: 'Delete' });
      expect(commands.deleteWalls).not.toHaveBeenCalled();
    });

    it('are let go of with Escape; without any, Delete does nothing to walls', () => {
      const { shortcuts, commands, wallSelection } = setup();
      press(shortcuts, { key: 'Delete' });
      expect(commands.deleteWalls).not.toHaveBeenCalled();
      wallSelection.selectedWalls.set(selected);
      expect(press(shortcuts, { key: 'Escape' })).toBe(true);
      expect(wallSelection.selectWall).toHaveBeenCalledExactlyOnceWith(null, false);
      expect(commands.deleteWalls).not.toHaveBeenCalled();
    });
  });

  it('puts a token being dragged back with Escape before anything else, its measure staying', () => {
    const { shortcuts, canvas } = setup();
    canvas.cancelTokenDrag.mockReturnValueOnce(true);
    canvas.clearMeasure.mockReturnValue(true);

    const escape = key('keydown', { key: 'Escape' });
    shortcuts.onKeydown(escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(canvas.clearMeasure).not.toHaveBeenCalled();

    shortcuts.onKeydown(key('keydown', { key: 'Escape' }));
    expect(canvas.clearMeasure).toHaveBeenCalledTimes(1);
  });

  describe('while a token is dragged', () => {
    it('sets a waypoint with the end-line key (Space), ending nothing else, and keeps its release from a button', () => {
      const { shortcuts, canvas, tool } = setup();
      tool.set('pen');
      canvas.addTokenWaypoint.mockReturnValue(true);

      const space = key('keydown', { key: ' ', code: 'Space' });
      shortcuts.onKeydown(space);
      const release = key('keyup', { key: ' ', code: 'Space' });
      shortcuts.onKeyup(release);

      expect(space.defaultPrevented).toBe(true);
      expect(canvas.addTokenWaypoint).toHaveBeenCalledTimes(1);
      expect(canvas.finishFloor).not.toHaveBeenCalled();
      expect(canvas.endWallChain).not.toHaveBeenCalled();
      expect(tool()).toBe('pen'); // no eraser held
      expect(release.defaultPrevented).toBe(true);
    });

    it('takes the last waypoint back with Backspace, before a floor corner or what is selected', () => {
      const { shortcuts, canvas } = setup();
      canvas.removeTokenWaypoint.mockReturnValueOnce(true);
      canvas.deleteFloorCorner.mockReturnValue(true);

      const backspace = key('keydown', { key: 'Backspace' });
      shortcuts.onKeydown(backspace);

      expect(backspace.defaultPrevented).toBe(true);
      expect(canvas.deleteFloorCorner).not.toHaveBeenCalled();
      shortcuts.onKeydown(key('keydown', { key: 'Backspace' }));
      expect(canvas.deleteFloorCorner).toHaveBeenCalledTimes(1);
    });

    it('leaves the end-line key to the rest when no token is dragged', () => {
      const { shortcuts, canvas } = setup();

      shortcuts.onKeydown(key('keydown', { key: ' ', code: 'Space' }));

      expect(canvas.addTokenWaypoint).toHaveBeenCalledTimes(1);
      expect(canvas.finishFloor).toHaveBeenCalledTimes(1);
      expect(canvas.endWallChain).toHaveBeenCalledTimes(1);
    });
  });

  it('takes the measure away with Escape before anything else', () => {
    const { shortcuts, canvas } = setup();
    canvas.clearMeasure.mockReturnValueOnce(true);
    canvas.endWallChain.mockReturnValue(true);

    const escape = key('keydown', { key: 'Escape' });
    shortcuts.onKeydown(escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(canvas.endWallChain).not.toHaveBeenCalled();

    shortcuts.onKeydown(key('keydown', { key: 'Escape' }));
    expect(canvas.endWallChain).toHaveBeenCalledTimes(1);
  });

  it('takes the area template away with Escape only while a shape is in hand, before the measure', () => {
    const { shortcuts, canvas, tool } = setup();
    canvas.clearTemplate.mockReturnValue(true);
    canvas.clearMeasure.mockReturnValue(true);

    shortcuts.onKeydown(key('keydown', { key: 'Escape' }));
    expect(canvas.clearTemplate).not.toHaveBeenCalled(); // the Move tool: the measure only
    expect(canvas.clearMeasure).toHaveBeenCalledTimes(1);

    tool.set('cone-area');
    const escape = key('keydown', { key: 'Escape' });
    shortcuts.onKeydown(escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(canvas.clearTemplate).toHaveBeenCalledTimes(1);
    expect(canvas.clearMeasure).toHaveBeenCalledTimes(1);

    // None left: the measure goes next.
    canvas.clearTemplate.mockReturnValue(false);
    shortcuts.onKeydown(key('keydown', { key: 'Escape' }));
    expect(canvas.clearMeasure).toHaveBeenCalledTimes(2);
  });

  describe('the ruler key', () => {
    it('takes the ruler, which a tap keeps', () => {
      const { shortcuts, tool, canvas } = setup();
      tool.set('pen');

      const press = key('keydown', { key: 't', code: 'KeyT' });
      shortcuts.onKeydown(press);
      expect(press.defaultPrevented).toBe(true);
      expect(tool()).toBe('ruler');
      shortcuts.onKeyup(key('keyup', { key: 't', code: 'KeyT' }));

      expect(tool()).toBe('ruler');
      expect(canvas.keepMeasureOnToolChange).not.toHaveBeenCalled();
    });

    it('held while measuring gives the tool back, keeping the measure', () => {
      const { shortcuts, tool, canvas } = setup();
      tool.set('wall');
      canvas.measureStarts.mockReturnValue(3);

      shortcuts.onKeydown(key('keydown', { key: 't', code: 'KeyT' }));
      canvas.measureStarts.mockReturnValue(4); // a drag measured
      // Shift pressed meanwhile makes the key report another character; its position still lets go of it.
      const release = key('keyup', { key: 'T', code: 'KeyT' });
      shortcuts.onKeyup(release);

      expect(release.defaultPrevented).toBe(true);
      expect(canvas.keepMeasureOnToolChange).toHaveBeenCalledTimes(1);
      expect(tool()).toBe('wall');
    });

    it("gives Move back for a tool no longer the viewer's, and keeps a tool picked by hand meanwhile", () => {
      const { shortcuts, tool, canvas, drawing } = setup({ seesAsGm: false });
      tool.set('pen');
      shortcuts.onKeydown(key('keydown', { key: 't', code: 'KeyT' }));
      canvas.measureStarts.mockReturnValue(1);
      drawing.set(false);
      shortcuts.releaseHeldKeys();
      expect(tool()).toBe('select');

      tool.set('pen');
      drawing.set(true);
      shortcuts.onKeydown(key('keydown', { key: 't', code: 'KeyT' }));
      tool.set('line');
      canvas.measureStarts.mockReturnValue(2);
      shortcuts.onKeyup(key('keyup', { key: 't', code: 'KeyT' }));
      expect(tool()).toBe('line');
    });

    it('does nothing with the ruler in hand already, and is not taken while something is dragged', () => {
      const { shortcuts, tool, canvas } = setup();
      tool.set('ruler');
      shortcuts.onKeydown(key('keydown', { key: 't', code: 'KeyT' }));
      canvas.measureStarts.mockReturnValue(1);
      shortcuts.onKeyup(key('keyup', { key: 't', code: 'KeyT' }));
      expect(tool()).toBe('ruler');

      tool.set('select');
      canvas.isBusy.mockReturnValue(true);
      const press = key('keydown', { key: 't', code: 'KeyT' });
      shortcuts.onKeydown(press);
      expect(tool()).toBe('select');
      expect(press.defaultPrevented).toBe(false);
    });
  });

  it('ends a wall chain with Escape first, and then editing the placement areas', () => {
    const { shortcuts, canvas, commands } = setup();
    commands.editingAreas.set(true);
    canvas.endWallChain.mockReturnValueOnce(true);

    shortcuts.onKeydown(key('keydown', { key: 'Escape' }));
    expect(commands.setEditingAreas).not.toHaveBeenCalled();

    const escape = key('keydown', { key: 'Escape' });
    shortcuts.onKeydown(escape);
    expect(commands.setEditingAreas).toHaveBeenCalledWith(false);
    expect(escape.defaultPrevented).toBe(true);
  });

  it('lets go of the objects selected with Escape, once nothing else is under way', () => {
    const { shortcuts, selection } = setup();
    const nothing = key('keydown', { key: 'Escape' });
    shortcuts.onKeydown(nothing);
    expect(selection.selectObject).not.toHaveBeenCalled();
    expect(nothing.defaultPrevented).toBe(false);

    selection.selectedObjectIds.set(new Set(['chest', 'rug']));
    const escape = key('keydown', { key: 'Escape' });
    shortcuts.onKeydown(escape);
    expect(selection.selectObject).toHaveBeenCalledWith(null);
    expect(escape.defaultPrevented).toBe(true);
  });

  it('shows the draw and wall tools with their keys, as far as the viewer may use them', () => {
    const player = setup({ seesAsGm: false, canDraw: false });
    player.shortcuts.onKeydown(key('keydown', { key: 'd' }));
    player.shortcuts.onKeydown(key('keydown', { key: 'w' }));
    expect(player.tool()).toBe('select');
    expect(player.toolbar.showSection).not.toHaveBeenCalled();

    TestBed.resetTestingModule();
    const gm = setup();
    gm.shortcuts.onKeydown(key('keydown', { key: 'w' }));
    gm.shortcuts.onKeydown(key('keydown', { key: 'd' }));
    expect(gm.toolbar.showSection.mock.calls).toEqual([['Walls'], ['Draw']]);
    gm.shortcuts.onKeydown(key('keydown', { key: 'm' }));
    expect(gm.tool()).toBe('select');
  });

  it("tells the GM when a key's tool is off in the campaign, with a button that turns it on", () => {
    const gm = setup({ tools: [] });
    const draw = key('keydown', { key: 'd' });
    gm.shortcuts.onKeydown(draw);
    gm.shortcuts.onKeydown(key('keydown', { key: 'w' }));
    gm.shortcuts.onKeydown(key('keydown', { key: 'o' }));
    expect(draw.defaultPrevented).toBe(true);
    expect(gm.toolbar.showSection).not.toHaveBeenCalled();
    expect(gm.toolbar.showFloors).not.toHaveBeenCalled();
    const notices = TestBed.inject(NoticeService);
    expect(notices.notices().map((n) => n.text)).toEqual([
      'Draw is off in this campaign.',
      'Walls is off in this campaign.',
      'Floors is off in this campaign.',
    ]);
    notices.act(notices.notices()[0].id);
    expect(gm.store.setTools).toHaveBeenCalledExactlyOnceWith({ DRAW: true });
  });

  it("leaves a player's key for a tool that is off to the browser, without a word", () => {
    const player = setup({ seesAsGm: false, tools: [] });
    const draw = key('keydown', { key: 'd' });
    player.shortcuts.onKeydown(draw);
    expect(draw.defaultPrevented).toBe(false);
    expect(TestBed.inject(NoticeService).notices()).toEqual([]);
  });

  it('centers the map on the selected PC/NPC, or else object, with C, as a double-click on its row does', () => {
    const { shortcuts, selection, actions } = setup({ seesAsGm: false });
    const press = () => {
      const event = key('keydown', { key: 'c' });
      shortcuts.onKeydown(event);
      return event.defaultPrevented;
    };
    expect(press()).toBe(false); // nothing selected: the key is the browser's
    expect(actions.centerToken).not.toHaveBeenCalled();

    const chest = { id: 'chest', x: 1, y: 2 } as MapObject;
    selection.selectedObject.set(chest);
    expect(press()).toBe(true);
    expect(actions.centerObject).toHaveBeenCalledWith(chest);

    const pip = { id: 'pip' } as Token;
    selection.selectedToken.set(pip);
    expect(press()).toBe(true);
    expect(actions.centerToken).toHaveBeenCalledWith(pip);
    expect(actions.centerObject).toHaveBeenCalledTimes(1);

    TestBed.inject(SettingsService).setShortcut('center', 'x');
    expect(press()).toBe(false);
    shortcuts.onKeydown(key('keydown', { key: 'x' }));
    expect(actions.centerToken).toHaveBeenCalledTimes(2);
  });

  describe('in a fight', () => {
    const hero = { id: 'hero', type: 'PC', ownerParticipantId: 'cara', acted: false } as Token;
    const orc = { id: 'orc', type: 'NPC', ownerParticipantId: null, acted: false } as Token;
    const entry = (id: string, tokenIds: string[]): CombatEntry => ({
      id,
      tokenIds,
      label: null,
      value: 10,
      valueHidden: false,
      card: null,
      extraOf: null,
      waited: false,
      keepCard: false,
      acted: false,
      passed: false,
      held: false,
      surprised: false,
      hidden: false,
      problem: null,
    });
    const fight = (current: string): Partial<MapState> => ({
      turnsEnabled: true,
      tokens: [hero, orc],
      combat: {
        stage: 'RUNNING',
        cardsLeft: null,
        current,
        entries: [entry('e1', ['hero']), entry('e2', ['orc'])],
      },
    });

    it("ends a player's own turn with N or A, and holds it with H", () => {
      const { shortcuts, store, selection } = setup({ seesAsGm: false, map: fight('e1') });

      shortcuts.onKeydown(key('keydown', { key: 'n' }));
      expect(store.next).toHaveBeenCalledWith('e1');
      shortcuts.onKeydown(key('keydown', { key: 'h' }));
      expect(store.hold).toHaveBeenCalledWith('e1');
      selection.selectedToken.set(hero);
      shortcuts.onKeydown(key('keydown', { key: 'a' }));
      expect(store.next).toHaveBeenCalledTimes(2);
      expect(store.setActed).not.toHaveBeenCalled();
    });

    it("leaves somebody else's turn alone, and the acted mark to A", () => {
      const { shortcuts, store, selection } = setup({ seesAsGm: false, map: fight('e2') });
      const n = key('keydown', { key: 'n' });

      shortcuts.onKeydown(n);
      shortcuts.onKeydown(key('keydown', { key: 'N', shiftKey: true }));
      expect(store.next).not.toHaveBeenCalled();
      expect(store.previous).not.toHaveBeenCalled();
      expect(n.defaultPrevented).toBe(false);
      selection.selectedToken.set(hero);
      shortcuts.onKeydown(key('keydown', { key: 'a' }));
      expect(store.setActed).toHaveBeenCalledWith('hero', true);
    });

    it('lets the GM end any turn with N and go back with Shift+N', () => {
      const { shortcuts, store } = setup({ map: fight('e2') });

      shortcuts.onKeydown(key('keydown', { key: 'n' }));
      expect(store.next).toHaveBeenCalledWith('e2');
      shortcuts.onKeydown(key('keydown', { key: 'N', shiftKey: true }));
      expect(store.previous).toHaveBeenCalled();
    });
  });

  it('takes a shortcut on a digit pressed with Shift by the key it is on', () => {
    const { shortcuts, store, selection } = setup();
    TestBed.inject(SettingsService).setShortcut('acted', '1');
    selection.selectedToken.set({ id: 'pip', acted: false } as Token);

    shortcuts.onKeydown(key('keydown', { key: '!', code: 'Digit1', shiftKey: true }));

    expect(store.setActed).toHaveBeenCalledWith('pip', true);
  });

  it('erases while the end-line key is held in a drawing tool, and gives the tool back on release', () => {
    const { shortcuts, tool } = setup();
    tool.set('pen');

    shortcuts.onKeydown(key('keydown', { key: ' ', code: 'Space' }));
    expect(tool()).toBe('eraser');
    // Shift pressed meanwhile makes the key report another character; its position still ends the eraser.
    const release = key('keyup', { key: 'Unidentified', code: 'Space' });
    shortcuts.onKeyup(release);
    expect(tool()).toBe('pen');
    expect(release.defaultPrevented).toBe(true);
  });

  it('gives Move rather than the pen back when drawing was switched off while the key was held', () => {
    const { shortcuts, tool, drawing } = setup({ seesAsGm: false });
    tool.set('pen');
    shortcuts.onKeydown(key('keydown', { key: ' ', code: 'Space' }));
    drawing.set(false);

    shortcuts.onKeyup(key('keyup', { key: ' ', code: 'Space' }));

    expect(tool()).toBe('select');
  });

  it('keeps a tool picked by hand while the end-line key was held, and lets go of held keys when the window does', () => {
    const { shortcuts, tool, canvas } = setup();
    tool.set('wall');

    shortcuts.onKeydown(key('keydown', { key: ' ', code: 'Space' }));
    expect(tool()).toBe('wall-eraser');
    tool.set('door');
    shortcuts.releaseHeldKeys();

    expect(tool()).toBe('door');
    expect(canvas.setRotateHeld).toHaveBeenLastCalledWith(false);
  });

  it('turns the selected PC/NPC or object in steps of 15 degrees, when the viewer may move it', () => {
    const { shortcuts, selection, commands } = setup();
    selection.selectedToken.set({ id: 'pip', rotation: 10 } as Token);
    shortcuts.onKeydown(key('keydown', { key: 'e' }));
    expect(commands.rotateTokenTo).toHaveBeenCalledWith('pip', 15);

    commands.mayMoveToken.mockReturnValue(false);
    shortcuts.onKeydown(key('keydown', { key: 'q' }));
    expect(commands.rotateTokenTo).toHaveBeenCalledTimes(1);

    selection.selectedToken.set(null);
    selection.selectedObject.set({ id: 'chest', rotation: 0 } as MapObject);
    shortcuts.onKeydown(key('keydown', { key: 'q' }));
    expect(commands.rotateObjectTo).toHaveBeenCalledWith('chest', -15);

    // Not a locked one, not even for the GM.
    selection.selectedObject.set({ id: 'chest', rotation: 0, locked: true } as MapObject);
    shortcuts.onKeydown(key('keydown', { key: 'e' }));
    expect(commands.rotateObjectTo).toHaveBeenCalledTimes(1);
  });

  it('raises and lowers the selected PC/NPC a square with Page Up and Page Down, 5 with Shift, when the viewer may move it', () => {
    const { shortcuts, selection, commands } = setup();
    const pip = { id: 'pip' } as Token;
    shortcuts.onKeydown(key('keydown', { key: 'PageUp' }));
    expect(commands.stepElevation).not.toHaveBeenCalled(); // nothing selected

    selection.selectedToken.set(pip);
    const up = key('keydown', { key: 'PageUp' });
    shortcuts.onKeydown(up);
    shortcuts.onKeydown(key('keydown', { key: 'PageDown', shiftKey: true }));
    expect(commands.stepElevation.mock.calls).toEqual([
      [pip, 1, false],
      [pip, -5, false],
    ]);
    expect(up.defaultPrevented).toBe(true); // the page does not scroll

    commands.mayMoveToken.mockReturnValue(false);
    shortcuts.onKeydown(key('keydown', { key: 'PageUp' }));
    expect(commands.stepElevation).toHaveBeenCalledTimes(2);
  });

  it('goes on raising or lowering while the key is held, telling that it is held', () => {
    const { shortcuts, selection, commands } = setup();
    const pip = { id: 'pip' } as Token;
    selection.selectedToken.set(pip);

    shortcuts.onKeydown(key('keydown', { key: 'PageDown' }));
    const held = key('keydown', { key: 'PageDown', repeat: true });
    shortcuts.onKeydown(held);
    shortcuts.onKeydown(key('keydown', { key: 'PageUp', repeat: true, shiftKey: true }));

    expect(commands.stepElevation.mock.calls).toEqual([
      [pip, -1, false],
      [pip, -1, true],
      [pip, 5, true],
    ]);
    expect(held.defaultPrevented).toBe(true);
    // Other shortcuts still act once a press.
    shortcuts.onKeydown(key('keydown', { key: 'q', repeat: true }));
    expect(commands.rotateTokenTo).not.toHaveBeenCalled();
  });

  it('locks the selected objects in place with L, as the primary one is not, for the GM only', () => {
    const { shortcuts, selection, commands } = setup();
    shortcuts.onKeydown(key('keydown', { key: 'l' }));
    expect(commands.lockObjects).not.toHaveBeenCalled(); // nothing selected

    const chest = mapObject({ id: 'chest' });
    const rug = mapObject({ id: 'rug', locked: true });
    selection.selectedObject.set(chest);
    selection.selectedObjects.set([chest, rug]);
    shortcuts.onKeydown(key('keydown', { key: 'l' }));
    expect(commands.lockObjects).toHaveBeenLastCalledWith([chest, rug], true);
    selection.selectedObject.set(rug);
    shortcuts.onKeydown(key('keydown', { key: 'l' }));
    expect(commands.lockObjects).toHaveBeenLastCalledWith([chest, rug], false);

    TestBed.resetTestingModule();
    const player = setup({ seesAsGm: false });
    player.selection.selectedObject.set(mapObject({ id: 'chest', playersCanMove: true }));
    player.shortcuts.onKeydown(key('keydown', { key: 'l' }));
    expect(player.commands.lockObjects).not.toHaveBeenCalled();
  });
});
