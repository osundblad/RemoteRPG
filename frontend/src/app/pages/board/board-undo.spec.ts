import { computed, signal } from '@angular/core';
import { provideBoardStore } from '../../../testing/board-store';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { floor } from '../../../testing/pixi-board';
import { AddedThing, Floor, MapState, Token } from '../../core/models';
import { NOTICE_ACTION_MS } from '../../core/notice-time';
import { NoticeService } from '../../ui/notices';
import { PLAIN_LAND, travelMap, travelSite } from '../../../testing/travel-map';
import { JourneyCommands } from '../../core/commands/journey-commands';
import { TravelCommands, TravelStep } from '../../core/commands/travel-commands';
import { hexesOf, Land } from '../../travel/land';
import { HILLS } from '../../travel/land-kinds';
import { BoardUndo } from './board-undo';

describe('BoardUndo', () => {
  function setup() {
    const map = signal({
      id: 'm1',
      tokens: [{ id: 'pip', x: 0, y: 0 }],
      objects: [],
      strokes: [{ id: 's1' }],
      walls: [],
    } as unknown as MapState);
    /** The campaign's other maps; none unless a test sets them. */
    const others = signal<MapState[]>([]);
    /** Another map, when that is the one shown. */
    const shown = signal<MapState | null>(null);
    const store = {
      activeMap: computed(() => shown() ?? map()),
      viewAsPlayers: signal(false),
      selectMap: vi.fn((id: string) => shown.set(id === map().id ? null : shown())),
      board: computed(() => ({ maps: [map(), ...others()] })),
      restoreDeleted: vi.fn(),
      moveToken: vi.fn(),
      setVision: vi.fn(),
      setTokenElevation: vi.fn(),
      moveObject: vi.fn(),
      eraseStroke: vi.fn(),
      removeWall: vi.fn(),
      styleWalls: vi.fn(),
      moveWalls: vi.fn(),
      placeWalls: vi.fn(),
      styleStrokes: vi.fn(),
      moveStrokes: vi.fn(),
      placeStrokes: vi.fn(),
      removeFloor: vi.fn(),
      removeObject: vi.fn(),
      removeToken: vi.fn(),
      removeNote: vi.fn(),
      updateFloor: vi.fn(),
      showError: vi.fn(),
      /** What waits for the server to say what was added, by request id (r1, r2, ...). */
      waiting: new Map<string, (things: AddedThing[]) => void>(),
      whenAdded: vi.fn(function (this: { waiting: Map<string, unknown> }, then) {
        const requestId = `r${store.waiting.size + 1}`;
        store.waiting.set(requestId, then);
        return requestId;
      }),
    };
    TestBed.configureTestingModule({
      providers: [BoardUndo, ...provideBoardStore(store)],
    });
    return { undo: TestBed.inject(BoardUndo), store, map, others, shown };
  }

  it('undoes and redoes a stroke painted on a travel map', () => {
    const { undo, map } = setup();
    const travel = travelMap();
    map.update((m) => ({ ...m, travel }));
    const paint = vi.spyOn(TestBed.inject(TravelCommands), 'paint');
    paint.mockImplementation((_, hexes) =>
      map.update((m) => ({ ...m, travel: Land.painted(m.travel!, hexes) })),
    );
    undo.paintLand('m1', hexesOf(new Map([[4, { ...PLAIN_LAND, terrain: HILLS }]]), ['terrain']));
    expect(Land.of(map().travel!).at(4).terrain).toBe(HILLS);

    undo.undoLast();
    expect(map().travel).toEqual(travel);
    undo.redoLast();
    expect(Land.of(map().travel!).at(4).terrain).toBe(HILLS);
  });

  it('offers to undo what was done on a travel map, and to do it again', () => {
    const { undo } = setup();
    const back: TravelStep = { does: 'explore', hexes: [4], explored: false };
    const step: TravelStep = { ...back, explored: true };
    const act = vi.spyOn(TestBed.inject(TravelCommands), 'do').mockReturnValueOnce(back);
    undo.travel('m1', step, '1 hex marked as explored');
    expect(offer()?.text).toBe('1 hex marked as explored');

    act.mockReturnValueOnce(step);
    undoFromNotice();
    expect(act).toHaveBeenLastCalledWith('m1', back);
    expect(redoOffer()?.text).toBe('Undone: 1 hex marked as explored');

    act.mockReturnValueOnce(back);
    undo.redoLast();
    expect(act).toHaveBeenLastCalledWith('m1', step);
    expect(offer()?.text).toBe('1 hex marked as explored');
  });

  it('keeps no step on a travel map when nothing was done, and tells of none it is not asked to', () => {
    const { undo } = setup();
    const step: TravelStep = { does: 'site', id: 's', site: null };
    const act = vi.spyOn(TestBed.inject(TravelCommands), 'do').mockReturnValueOnce(null);
    undo.travel('m1', step, 'Weis deleted');
    expect(offer()).toBeUndefined();
    expect(undo.undoLast()).toBe(false);

    act.mockReturnValueOnce(step).mockReturnValueOnce(step);
    undo.travel('m1', step);
    expect(offer()).toBeUndefined();
    expect(undo.undoLast()).toBe(true);
  });

  it('takes a whole journey back, and says why when it cannot', async () => {
    const { undo, store } = setup();
    const back = vi.spyOn(TestBed.inject(JourneyCommands), 'undo').mockResolvedValue();
    undo.traveled('m1', 'j1', 'The party traveled 2 hexes, 4 h');
    expect(offer()?.text).toBe('The party traveled 2 hexes, 4 h');
    undoFromNotice();
    expect(back).toHaveBeenCalledExactlyOnceWith('m1', 'j1');
    expect(undo.redoLast()).toBe(false);
    expect(undo.undoLast()).toBe(false);

    back.mockRejectedValue(new Error('moved on'));
    undo.traveled('m1', 'j2', 'The party traveled 1 hex, 2 h');
    expect(undo.undoLast()).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(store.showError).toHaveBeenCalledWith('Could not take the journey back.');
  });

  it('says that undoing the adding of a site took it away, with what was typed in it', () => {
    const { undo } = setup();
    const remove: TravelStep = { does: 'site', id: 'weis', site: null };
    const add: TravelStep = { ...remove, site: travelSite({ playerText: 'Typed since' }) };
    const act = vi.spyOn(TestBed.inject(TravelCommands), 'do').mockReturnValueOnce(remove);
    undo.travel('m1', add);
    act.mockReturnValueOnce(add);
    undo.undoLast();
    expect(redoOffer()?.text).toBe('Weis removed');
    act.mockReturnValueOnce(remove);
    undo.redoLast();
    expect(act).toHaveBeenLastCalledWith('m1', add);
  });

  /** The Undo notice shown, if any. */
  const offer = () =>
    TestBed.inject(NoticeService)
      .notices()
      .find((n) => n.action?.label === 'Undo');
  /** Presses the Undo notice's button. */
  const undoFromNotice = () => TestBed.inject(NoticeService).act(offer()!.id);
  /** The Redo notice shown, if any. */
  const redoOffer = () =>
    TestBed.inject(NoticeService)
      .notices()
      .find((n) => n.action?.label === 'Redo');

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('asks the server to put back what was deleted, from Ctrl+Z or once from the notice', () => {
    const { undo, store } = setup();

    undo.deleted('u1', 'Orc deleted', null);
    expect(offer()?.text).toBe('Orc deleted');
    undoFromNotice();
    expect(store.restoreDeleted).toHaveBeenCalledWith('u1');
    expect(offer()).toBeUndefined();
    expect(undo.undoLast()).toBe(false); // already undone

    undo.deleted('u2', 'Rat deleted', null);
    expect(undo.undoLast()).toBe(true);
    expect(store.restoreDeleted).toHaveBeenLastCalledWith('u2');
    expect(offer()).toBeUndefined();
  });

  it('offers to put back what was deleted on no map (a handout) from the notice only, not Ctrl+Z', () => {
    const { undo, store } = setup();

    undo.deletedOffMap('u1', 'Letter deleted');
    expect(offer()?.text).toBe('Letter deleted');
    expect(undo.undoLast()).toBe(false);
    expect(store.restoreDeleted).not.toHaveBeenCalled();

    undoFromNotice();
    expect(store.restoreDeleted).toHaveBeenCalledExactlyOnceWith('u1');
    expect(offer()).toBeUndefined();

    undo.deletedOffMap('u2', 'Map deleted');
    vi.advanceTimersByTime(NOTICE_ACTION_MS);
    expect(offer()).toBeUndefined();
  });

  it('puts turned walls back exactly where they were, those still there', () => {
    const { undo, store, map } = setup();
    map.set({ ...map(), walls: [{ id: 'a' }] } as unknown as MapState);
    const a = { id: 'a', x1: 0, y1: 0, x2: 70, y2: 0 };
    undo.wallsPlaced([a, { id: 'gone', x1: 0, y1: 70, x2: 70, y2: 70 }]);

    expect(undo.undoLast()).toBe(true);
    expect(store.placeWalls).toHaveBeenCalledExactlyOnceWith([a]);
    undo.wallsPlaced([{ id: 'gone', x1: 0, y1: 0, x2: 70, y2: 0 }]);
    expect(undo.undoLast()).toBe(false);
    undo.wallsPlaced([]);
    expect(undo.undoLast()).toBe(false);
  });

  it('takes pasted objects away again, those still there', () => {
    const { undo, store, map } = setup();
    map.set({ ...map(), objects: [{ id: 'copy-1' }] } as unknown as MapState);
    undo.rememberAdded('remove-objects', ['copy-1', 'gone']);

    expect(undo.undoLast()).toBe(true);
    expect(store.removeObject).toHaveBeenCalledExactlyOnceWith('copy-1', expect.any(String));
    undo.rememberAdded('remove-objects', ['gone']);
    expect(undo.undoLast()).toBe(false);
  });

  it('makes drawings look, lie and turn as they did, those still there', () => {
    const { undo, store, map } = setup();
    map.set({
      ...map(),
      strokes: [
        { id: 'a', points: [] },
        { id: 'b', points: [] },
      ],
    } as unknown as MapState);

    undo.strokesStyled([
      { id: 'a', color: '#ff0000', width: 6 },
      { id: 'gone', color: '#000000', width: 4 },
    ]);
    undo.strokesMoved(['a', 'b', 'gone'], 35, -70);
    undo.strokesPlaced([{ id: 'b', points: [0, 0, 70, 0] }]);

    expect(undo.undoLast()).toBe(true);
    expect(store.placeStrokes).toHaveBeenCalledExactlyOnceWith([
      { id: 'b', points: [0, 0, 70, 0] },
    ]);
    expect(undo.undoLast()).toBe(true);
    expect(store.moveStrokes).toHaveBeenCalledExactlyOnceWith(['a', 'b'], -35, 70);
    expect(undo.undoLast()).toBe(true);
    expect(store.styleStrokes).toHaveBeenCalledExactlyOnceWith(['a'], {
      color: '#ff0000',
      width: 6,
    });

    undo.strokesMoved(['gone'], 35, 0);
    expect(undo.undoLast()).toBe(false);
    undo.strokesStyled([]);
    undo.strokesPlaced([]);
    expect(undo.undoLast()).toBe(false);
  });

  it('moves walls back, those still there', () => {
    const { undo, store, map } = setup();
    map.set({ ...map(), walls: [{ id: 'a' }, { id: 'b' }] } as unknown as MapState);
    undo.wallsMoved(['a', 'gone', 'b'], 35, -70);

    expect(undo.undoLast()).toBe(true);
    expect(store.moveWalls).toHaveBeenCalledExactlyOnceWith(['a', 'b'], -35, 70);

    undo.wallsMoved(['gone'], 35, 0);
    expect(undo.undoLast()).toBe(false);
    undo.wallsMoved([], 35, 0);
    expect(undo.undoLast()).toBe(false);
  });

  it('makes walls look as they did, those still there, each look in one go', () => {
    const { undo, store, map } = setup();
    map.set({ ...map(), walls: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] } as unknown as MapState);
    undo.wallsStyled([
      { id: 'a', thickness: 'THICK', cap: 'BUTT', color: '#000000' },
      { id: 'b', thickness: 'THICK', cap: 'BUTT', color: '#000000' },
      { id: 'c', thickness: 'THIN', cap: 'ROUND', color: '' },
      { id: 'gone', thickness: 'THIN', cap: 'ROUND', color: '' },
    ]);

    expect(undo.undoLast()).toBe(true);

    expect(store.styleWalls.mock.calls).toEqual([
      [['a', 'b'], { thickness: 'THICK', cap: 'BUTT', color: '#000000' }],
      [['c'], { thickness: 'THIN', cap: 'ROUND', color: '' }],
    ]);
    // Nothing left of it: nothing to undo.
    undo.wallsStyled([{ id: 'gone', thickness: 'THIN', cap: 'ROUND', color: '' }]);
    expect(undo.undoLast()).toBe(false);
    undo.wallsStyled([]);
    expect(undo.undoLast()).toBe(false);
  });

  it('puts the notice away after a while, leaving Ctrl+Z', () => {
    const { undo } = setup();
    undo.deleted('u1', 'Orc deleted', null);

    vi.advanceTimersByTime(NOTICE_ACTION_MS);

    expect(offer()).toBeUndefined();
    expect(undo.undoLast()).toBe(true);
  });

  it('offers Undo for the newest deletion only, and takes the offer away when the board is left', () => {
    const { undo, store } = setup();
    const notices = TestBed.inject(NoticeService);
    undo.deleted('u1', 'Orc deleted', null);
    undo.deleted('u2', 'Rat deleted', null);

    expect(notices.notices().map((n) => n.text)).toEqual(['Rat deleted']);
    undoFromNotice();
    expect(store.restoreDeleted).toHaveBeenCalledExactlyOnceWith('u2');

    undo.deleted('u3', 'Bat deleted', null);
    expect(notices.notices().map((n) => n.text)).toEqual(['Bat deleted']);
    TestBed.resetTestingModule(); // the board page and its BoardUndo are gone
    expect(notices.notices()).toEqual([]);
  });

  it('puts a moved token back where its drag began, skipping what is no longer there', () => {
    const { undo, store, map } = setup();
    const at = (x: number) => ({
      kind: 'token' as const,
      id: 'pip',
      mapId: 'm1',
      x,
      y: 0,
      rotation: 0,
    });
    undo.moving(at(0));
    undo.moving(at(5));
    undo.moved(at(9));
    undo.rememberAdded('erase-strokes', ['gone']); // a drawing erased since

    expect(undo.undoLast()).toBe(true);
    expect(store.eraseStroke).not.toHaveBeenCalled();
    expect(store.moveToken).toHaveBeenCalledWith('pip', 0, 0, 0, true, 'm1', [], { placed: true });

    undo.moving(at(0));
    undo.moved(at(3));
    map.update((m) => ({ ...m, tokens: [] }));
    expect(undo.undoLast()).toBe(false);
  });

  it('puts a PC/NPC back as high as it was, unless it is gone', () => {
    const { undo, store, map } = setup();

    undo.elevationChanged('m1', 'pip', 3);
    expect(undo.undoLast()).toBe(true);
    expect(store.setTokenElevation).toHaveBeenCalledWith('pip', 3, 'm1');

    undo.elevationChanged('m1', 'pip', 0);
    map.update((m) => ({ ...m, tokens: [] }));
    expect(undo.undoLast()).toBe(false);
  });

  it('does not put back an object locked in place since it was moved, and says so', () => {
    const { undo, store, map } = setup();
    map.update((m) => ({ ...m, objects: [{ id: 'crate', locked: true }] }) as unknown as MapState);
    const at = (x: number) => ({
      kind: 'object' as const,
      id: 'crate',
      mapId: 'm1',
      x,
      y: 0,
      rotation: 0,
    });
    undo.rememberAdded('erase-strokes', ['s1']); // drawn before the move: not undone in its place
    undo.moving(at(0));
    undo.moved(at(9));

    expect(undo.undoLast()).toBe(true);
    expect(store.eraseStroke).not.toHaveBeenCalled();
    expect(store.moveObject).not.toHaveBeenCalled();
    expect(store.showError).toHaveBeenCalledWith(expect.stringContaining('locked'));
  });

  it('puts objects dragged together back at once, all but those locked since', () => {
    const { undo, store, map } = setup();
    map.update(
      (m) =>
        ({
          ...m,
          objects: [
            { id: 'crate', locked: false },
            { id: 'barrel', locked: true },
          ],
        }) as unknown as MapState,
    );
    const at = (id: string, x: number) => ({
      kind: 'object' as const,
      id,
      mapId: 'm1',
      x,
      y: 0,
      rotation: 0,
    });
    undo.moving(at('crate', 0));
    undo.moving(at('barrel', 70));
    undo.moved([at('crate', 9), at('barrel', 79)]);

    expect(undo.undoLast()).toBe(true);
    expect(store.moveObject.mock.calls).toEqual([['crate', 0, 0, 0, true]]);
    expect(store.showError).toHaveBeenCalledWith(
      'One of the objects is locked in place, so it was not moved back.',
    );
    expect(undo.undoLast()).toBe(false); // one step for the whole drag
  });

  describe('floors', () => {
    const planks = floor({ id: 'f1', name: 'Planks', stackOrder: 1 });
    const withFloors = (map: ReturnType<typeof setup>['map'], floors: Floor[]) =>
      map.update((m) => ({ ...m, floors }));

    it('laid here are deleted again, those still there', () => {
      const { undo, store, map } = setup();
      withFloors(map, [planks]);
      undo.rememberAdded('remove-floors', ['f1', 'gone']);
      undo.rememberAdded('remove-floors', ['gone']);
      undo.rememberAdded('remove-floors', ['f1'], 'm2'); // on a map not shown
      expect(undo.undoLast()).toBe(true);
      expect(store.removeFloor.mock.calls).toEqual([['f1', expect.any(String)]]);
      expect(undo.undoLast()).toBe(false);
    });

    it('changed are as they were, but for their place in the stack', () => {
      const { undo, store, map } = setup();
      withFloors(map, [{ ...planks, name: 'Deck', stackOrder: 5 }]);
      undo.floorEdited(planks);
      expect(undo.undoLast()).toBe(true);
      expect(store.updateFloor).toHaveBeenCalledExactlyOnceWith({ ...planks, stackOrder: 5 });

      undo.floorEdited(planks);
      withFloors(map, []); // deleted since
      expect(undo.undoLast()).toBe(false);
    });
  });

  it('keeps a deletion on another map for when that is shown', () => {
    const { undo, store, map } = setup();
    undo.deleted('u1', 'Floors removed', null, 'm2');
    expect(undo.undoLast()).toBe(false);
    map.update((m) => ({ ...m, id: 'm2' }));
    expect(undo.undoLast()).toBe(true);
    expect(store.restoreDeleted).toHaveBeenCalledWith('u1');
  });

  it('takes a door away and has the server put back the walls it cut, in one step', () => {
    const { undo, store, map } = setup();
    map.update((m) => ({ ...m, walls: [{ id: 'door' }] }) as unknown as MapState);

    undo.addDoor(() => ({ ids: ['door'], undoId: 'cut-1' }));
    expect(undo.undoLast()).toBe(true);

    expect(store.removeWall).toHaveBeenCalledWith('door');
    expect(store.restoreDeleted).toHaveBeenCalledWith('cut-1');
  });

  it('makes one step of a sweep of the eraser', () => {
    const { undo, store } = setup();
    const sent: string[] = [];
    const erase = () => undo.erase((undoId) => sent.push(undoId));

    erase();
    vi.advanceTimersByTime(500);
    erase();
    vi.advanceTimersByTime(1500);
    erase();
    const [first, , second] = sent;
    expect(sent).toEqual([first, first, second]);
    expect(second).not.toBe(first);

    undo.undoLast();
    undo.undoLast();
    expect(store.restoreDeleted.mock.calls).toEqual([[second], [first]]);
    expect(undo.undoLast()).toBe(false);
  });
  describe('redo', () => {
    it('deletes again what was put back, under a new undo id each time', () => {
      const { undo, store } = setup();
      const send = vi.fn();
      undo.deleted('u1', 'Orc deleted', send);

      expect(undo.redoLast()).toBe(false); // nothing undone yet
      expect(undo.undoLast()).toBe(true);
      expect(store.restoreDeleted).toHaveBeenLastCalledWith('u1');
      expect(undo.redoLast()).toBe(true);
      const again = send.mock.calls[0][0] as string;
      expect(again).not.toBe('u1');
      expect(undo.redoLast()).toBe(false);

      expect(undo.undoLast()).toBe(true);
      expect(store.restoreDeleted).toHaveBeenLastCalledWith(again);
      expect(undo.redoLast()).toBe(true);
      expect(send).toHaveBeenCalledTimes(2);
      expect(send.mock.calls[1][0]).not.toBe(again);
    });

    it('cannot redo a deletion it has no way to send again', () => {
      const { undo } = setup();
      undo.deleted('u1', 'Orc deleted', null);
      expect(undo.undoLast()).toBe(true);
      expect(undo.redoLast()).toBe(false);
    });

    it('redoes from the notice, not from a deletion put back on no map', () => {
      const { undo } = setup();
      const send = vi.fn();
      undo.deleted('u1', 'Orc deleted', send);
      undoFromNotice();
      expect(undo.redoLast()).toBe(true);
      expect(send).toHaveBeenCalledOnce();

      undo.deletedOffMap('u2', 'Letter deleted');
      undoFromNotice();
      expect(undo.redoLast()).toBe(false);
    });

    it('erases a whole sweep of the eraser again, under one undo id', () => {
      const { undo, store } = setup();
      const sent: string[][] = [[], []];
      undo.erase((undoId) => sent[0].push(undoId));
      undo.erase((undoId) => sent[1].push(undoId));

      undo.undoLast();
      expect(undo.redoLast()).toBe(true);
      const again = sent[0][1];
      expect(again).not.toBe(sent[0][0]);
      expect(sent[1]).toEqual([sent[0][0], again]);

      undo.undoLast();
      expect(store.restoreDeleted).toHaveBeenLastCalledWith(again);
    });

    it('has the server put back what was made here and taken away by an undo', () => {
      const { undo, store } = setup();
      undo.rememberAdded('erase-strokes', ['s1', 'gone']);

      undo.undoLast();
      const [[id, kept]] = store.eraseStroke.mock.calls;
      expect(id).toBe('s1');
      expect(undo.redoLast()).toBe(true);
      expect(store.restoreDeleted).toHaveBeenCalledExactlyOnceWith(kept);

      undo.undoLast();
      expect(store.eraseStroke).toHaveBeenLastCalledWith('s1', expect.any(String));
      expect(store.eraseStroke.mock.calls[1][1]).not.toBe(kept);
    });

    it('adds a door again, cutting the walls again, and takes the new one away on the next undo', () => {
      const { undo, store, map } = setup();
      let made = 0;
      const add = vi.fn(() => {
        made++;
        return { ids: [`door-${made}`], undoId: `cut-${made}` };
      });
      undo.addDoor(add);
      map.update((m) => ({ ...m, walls: [{ id: 'door-1' }] }) as unknown as MapState);

      undo.undoLast();
      expect(undo.redoLast()).toBe(true);
      expect(add).toHaveBeenCalledTimes(2);
      map.update((m) => ({ ...m, walls: [{ id: 'door-2' }] }) as unknown as MapState);

      undo.undoLast();
      expect(store.removeWall).toHaveBeenLastCalledWith('door-2');
      expect(store.restoreDeleted).toHaveBeenLastCalledWith('cut-2');
    });

    it('moves a token to where it was before the undo', () => {
      const { undo, store, map } = setup();
      const at = (x: number) => ({
        kind: 'token' as const,
        id: 'pip',
        mapId: 'm1',
        x,
        y: 0,
        rotation: 0,
      });
      undo.moving(at(0));
      undo.moved(at(9));
      map.update((m) => ({ ...m, tokens: [{ id: 'pip', x: 9, y: 0, rotation: 90 }] }) as MapState);

      undo.undoLast();
      expect(undo.redoLast()).toBe(true);
      expect(store.moveToken).toHaveBeenLastCalledWith('pip', 9, 0, 90, true, 'm1', [], {
        placed: true,
      });
    });

    it('puts a PC/NPC as high as it was before the undo, unless it is gone', () => {
      const { undo, store, map } = setup();
      map.update((m) => ({ ...m, tokens: [{ id: 'pip', elevation: 2 }] }) as unknown as MapState);
      undo.elevationChanged('m1', 'pip', 0);

      undo.undoLast();
      expect(undo.redoLast()).toBe(true);
      expect(store.setTokenElevation).toHaveBeenLastCalledWith('pip', 2, 'm1');

      undo.undoLast();
      map.update((m) => ({ ...m, tokens: [] }));
      expect(undo.redoLast()).toBe(false);
    });

    it('moves, turns and restyles walls and drawings as they were before the undo', () => {
      const { undo, store, map } = setup();
      map.set({
        ...map(),
        walls: [{ id: 'w', x1: 70, y1: 0, x2: 70, y2: 70, thickness: 'THICK', color: '#ff0000' }],
        strokes: [{ id: 's', color: '#00ff00', width: 8, points: [0, 70, 70, 70] }],
      } as unknown as MapState);
      undo.wallsMoved(['w'], 35, 0);
      undo.wallsPlaced([{ id: 'w', x1: 0, y1: 0, x2: 70, y2: 0 }]);
      undo.wallsStyled([{ id: 'w', thickness: 'THIN', cap: 'ROUND', color: '' }]);
      undo.strokesMoved(['s'], 0, 35);
      undo.strokesPlaced([{ id: 's', points: [0, 0, 70, 0] }]);
      undo.strokesStyled([{ id: 's', color: '#000000', width: 4 }]);
      for (let i = 0; i < 6; i++) {
        undo.undoLast();
      }

      for (let i = 0; i < 6; i++) {
        expect(undo.redoLast()).toBe(true);
      }
      expect(undo.redoLast()).toBe(false);

      expect(store.moveWalls).toHaveBeenLastCalledWith(['w'], 35, 0);
      expect(store.placeWalls).toHaveBeenLastCalledWith([
        { id: 'w', x1: 70, y1: 0, x2: 70, y2: 70 },
      ]);
      expect(store.styleWalls).toHaveBeenLastCalledWith(['w'], {
        thickness: 'THICK',
        cap: 'ROUND',
        color: '#ff0000',
      });
      expect(store.moveStrokes).toHaveBeenLastCalledWith(['s'], 0, 35);
      expect(store.placeStrokes).toHaveBeenLastCalledWith([{ id: 's', points: [0, 70, 70, 70] }]);
      expect(store.styleStrokes).toHaveBeenLastCalledWith(['s'], { color: '#00ff00', width: 8 });
    });

    it('makes a floor as it was before the undo', () => {
      const { undo, store, map } = setup();
      const planks = floor({ id: 'f1', name: 'Planks', stackOrder: 1 });
      const deck = { ...planks, name: 'Deck' };
      map.update((m) => ({ ...m, floors: [deck] }));
      undo.floorEdited(planks);

      undo.undoLast();
      expect(undo.redoLast()).toBe(true);
      expect(store.updateFloor).toHaveBeenLastCalledWith(deck);
    });

    it('lets go of what can be redone on a map once something new is done there', () => {
      const { undo, map } = setup();
      const send = vi.fn();
      undo.deleted('u1', 'Orc deleted', send);
      undo.undoLast();

      undo.rememberAdded('erase-strokes', ['s9'], 'm2'); // on another map: kept
      undo.strokesMoved(['s1'], 35, 0); // on this one: let go
      expect(undo.redoLast()).toBe(false);
      expect(send).not.toHaveBeenCalled();

      undo.deleted('u2', 'Rat deleted', send);
      undo.undoLast();
      map.update((m) => ({ ...m, id: 'm2' }));
      expect(undo.redoLast()).toBe(false); // what was undone on m1 waits for m1
    });
  });

  describe('the notice of a deletion', () => {
    /** Presses the Redo notice's button. */
    const redoFromNotice = () => TestBed.inject(NoticeService).act(redoOffer()!.id);

    it('goes Undo, Redo, Undo: puts back and deletes again, from its button or the keys', () => {
      const { undo, store } = setup();
      const send = vi.fn();
      undo.deleted('u1', 'Goblin deleted', send);

      undoFromNotice();
      expect(store.restoreDeleted).toHaveBeenLastCalledWith('u1');
      expect(offer()).toBeUndefined();
      expect(redoOffer()?.text).toBe('Undone: Goblin deleted');

      redoFromNotice();
      const again = send.mock.calls[0][0];
      expect(again).not.toBe('u1');
      expect(redoOffer()).toBeUndefined();
      expect(offer()?.text).toBe('Goblin deleted');

      expect(undo.undoLast()).toBe(true);
      expect(store.restoreDeleted).toHaveBeenLastCalledWith(again);
      expect(redoOffer()?.text).toBe('Undone: Goblin deleted');
      expect(undo.redoLast()).toBe(true);
      expect(send).toHaveBeenCalledTimes(2);
      expect(offer()?.text).toBe('Goblin deleted');
      // One card at a time, all along.
      expect(TestBed.inject(NoticeService).notices()).toHaveLength(1);
    });

    it('leaves telling of something done to the page, which Ctrl+Z still undoes', () => {
      const { undo, store } = setup();
      const send = vi.fn();
      undo.done('u1', 'Stairs A made', send, 'm1');
      expect(TestBed.inject(NoticeService).notices()).toEqual([]);

      expect(undo.undoLast()).toBe(true);
      expect(store.restoreDeleted).toHaveBeenLastCalledWith('u1');
      expect(redoOffer()?.text).toBe('Undone: Stairs A made');
      redoFromNotice();
      expect(send).toHaveBeenCalledOnce();
    });

    it('tells nothing of erasing undone, nor offers Redo for what cannot be deleted again', () => {
      const { undo } = setup();
      undo.erase(() => undefined);
      undo.undoLast();
      expect(TestBed.inject(NoticeService).notices()).toEqual([]);

      undo.deleted('u2', 'Map picture removed', null);
      undoFromNotice();
      expect(TestBed.inject(NoticeService).notices()).toEqual([]);
    });

    it('goes the same way for a handout or clock, from the notice alone', () => {
      const { undo, store } = setup();
      const send = vi.fn();
      undo.deletedOffMap('u1', 'Clock Doom deleted', send);

      undoFromNotice();
      expect(store.restoreDeleted).toHaveBeenLastCalledWith('u1');
      expect(redoOffer()?.text).toBe('Undone: Clock Doom deleted');
      redoFromNotice();
      expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(String));
      expect(offer()?.text).toBe('Clock Doom deleted');
      undoFromNotice();
      expect(store.restoreDeleted).toHaveBeenLastCalledWith(send.mock.calls[0][0]);
      // Ctrl+Z, which undoes what was done on the map shown, never reaches it.
      expect(undo.undoLast()).toBe(false);
      expect(undo.redoLast()).toBe(false);
    });
  });

  describe('adds', () => {
    const orc = (n: number, fields: Partial<Token> = {}) =>
      ({ id: `orc${n}`, label: `Orc ${n}`, x: 70 * n + 35, y: 35, ...fields }) as Token;

    /** Sets up with Orc 1 to Orc 3 on the map, added in one go, which the server has said. */
    function withOrcs(fresh = false) {
      const made = setup();
      made.map.update(
        (m) => ({ ...m, tokens: [orc(1), orc(2), orc(3)], notes: [] }) as unknown as MapState,
      );
      const next = made.undo.adding('m1', fresh);
      const requests = [next('token'), next('token'), next('token')];
      requests.forEach((r, i) =>
        made.store.waiting.get(r!)!([{ id: `orc${i + 1}`, x: 70 * (i + 1) + 35, y: 35 }]),
      );
      return made;
    }

    it('tells how many were added once they are, with Undo', () => {
      const { undo, store, map } = withOrcs();
      const requestId = undo.adding('m1', false, (n) => `${n} added to Old mill`)('token');
      expect(offer()).toBeUndefined(); // the server may still refuse it
      map.update((m) => ({ ...m, tokens: [orc(4), orc(5)] }) as unknown as MapState);
      store.waiting.get(requestId!)!([4, 5].map((n) => ({ id: `orc${n}`, x: 70 * n + 35, y: 35 })));
      expect(offer()?.text).toBe('2 added to Old mill');
      undoFromNotice();
      expect(store.removeToken.mock.calls.map(([id]) => id)).toEqual(['orc4', 'orc5']);
    });

    it('is undone from the notice on the map it was done on, also once another is shown', () => {
      const { undo, store, map, shown } = withOrcs();
      const requestId = undo.adding('m1', false, (n) => `${n} added to Old mill`)('token');
      map.update((m) => ({ ...m, tokens: [orc(4)] }) as unknown as MapState);
      store.waiting.get(requestId!)!([{ id: 'orc4', x: 315, y: 35 }]);
      shown.set({ ...map(), id: 'land', tokens: [] });
      undoFromNotice();
      expect(store.selectMap).toHaveBeenCalledExactlyOnceWith('m1');
      expect(store.removeToken.mock.calls.map(([id]) => id)).toEqual(['orc4']);
    });

    it('is kept for Ctrl+Z when the notice is pressed in the player view', () => {
      const { undo, store, map } = withOrcs();
      const requestId = undo.adding('m1', false, (n) => `${n} added to Old mill`)('token');
      map.update((m) => ({ ...m, tokens: [orc(4)] }) as unknown as MapState);
      store.waiting.get(requestId!)!([{ id: 'orc4', x: 315, y: 35 }]);
      store.viewAsPlayers.set(true);
      undoFromNotice();
      expect(store.removeToken).not.toHaveBeenCalled();
      expect(store.showError).toHaveBeenCalledWith('Leave the player view to undo that.');
      store.viewAsPlayers.set(false);
      expect(undo.undoLast()).toBe(true);
      expect(store.removeToken.mock.calls.map(([id]) => id)).toEqual(['orc4']);
    });

    it('takes away PCs/NPCs added together as one step, saying so, and the notice puts them back', () => {
      const { undo, store } = withOrcs();
      expect(store.whenAdded).toHaveBeenCalledTimes(3);

      expect(undo.undoLast()).toBe(true);
      expect(store.removeToken.mock.calls.map(([id]) => id)).toEqual(['orc1', 'orc2', 'orc3']);
      const undoId = store.removeToken.mock.calls[0][1];
      expect(store.removeToken.mock.calls.every(([, u]) => u === undoId)).toBe(true);
      expect(redoOffer()?.text).toBe('Orc 1\u20133 removed');

      TestBed.inject(NoticeService).act(redoOffer()!.id);
      expect(store.restoreDeleted).toHaveBeenCalledExactlyOnceWith(undoId);
      expect(redoOffer()).toBeUndefined();
      expect(offer()?.text).toBe('Undone: Orc 1\u20133 removed'); // and the way back again
      expect(undo.redoLast()).toBe(false); // already redone

      // Back again, they can be taken away again, under a new undo id.
      expect(undo.undoLast()).toBe(true);
      expect(store.removeToken).toHaveBeenCalledTimes(6);
      expect(store.removeToken.mock.calls[3][1]).not.toBe(undoId);
    });

    it('spares who was new to a party and has been put on another map since', () => {
      const { undo, store, map, others } = withOrcs(true);
      map.update((m) => ({
        ...m,
        tokens: m.tokens.map((t) => ({ ...t, characterId: `c-${t.id}` })),
      }));
      const [orc] = map().tokens;
      others.set([{ ...map(), id: 'mill', tokens: [{ ...orc, id: 'copy' }] }]);
      expect(undo.undoLast()).toBe(true);
      expect(store.removeToken.mock.calls.map(([id]) => id)).toEqual(['orc2', 'orc3']);
      expect(store.showError).toHaveBeenCalledWith(expect.stringContaining('Orc 1 has been used'));
    });

    it('puts back what was taken away with Ctrl+Shift+Z too, without a notice, and takes it away again', () => {
      const { undo, store } = withOrcs();
      undo.undoLast();
      const undoId = store.removeToken.mock.calls[0][1];

      expect(undo.redoLast()).toBe(true);
      expect(store.restoreDeleted).toHaveBeenCalledExactlyOnceWith(undoId);
      expect(redoOffer()).toBeUndefined(); // the notice went with what it offered
      expect(offer()?.text).toBe('Undone: Orc 1\u20133 removed');

      expect(undo.undoLast()).toBe(true);
      expect(store.removeToken).toHaveBeenCalledTimes(6);
      expect(redoOffer()?.text).toBe('Orc 1\u20133 removed');
    });

    it('passes over adds the server has not told of yet, or that are gone, to undo the step before', () => {
      const { undo, store, map } = setup();
      undo.deleted('u1', 'Rat deleted', null);
      undo.adding('m1')('token'); // never answered, as when it was refused
      undo.added([{ of: 'token', id: 'gone', x: 0, y: 0 }]);
      map.update((m) => ({ ...m, notes: [] }) as unknown as MapState);

      expect(undo.undoLast()).toBe(true);
      expect(store.removeToken).not.toHaveBeenCalled();
      expect(store.restoreDeleted).toHaveBeenCalledWith('u1');
    });

    it('leaves PCs/NPCs in the fight or moved since, saying why, and takes away the rest', () => {
      const { undo, store, map } = withOrcs();
      map.update(
        (m) =>
          ({
            ...m,
            tokens: [orc(1, { x: 500 }), orc(2), orc(3)],
            combat: { entries: [{ id: 'e1', tokenIds: ['orc2'], label: null, value: 12 }] },
          }) as unknown as MapState,
      );

      expect(undo.undoLast()).toBe(true);
      expect(store.showError).toHaveBeenCalledWith(
        '2 of them have been used since they were added, so they were not removed. Delete them from their rows instead.',
      );
      expect(store.removeToken.mock.calls.map(([id]) => id)).toEqual(['orc3']);
      expect(redoOffer()?.text).toBe('Orc 3 removed');
    });

    it('uses up a step of which everything was used since, saying why, rather than undo an older one', () => {
      const { undo, store, map } = setup();
      undo.deleted('u1', 'Rat deleted', null);
      map.update(
        (m) =>
          ({
            ...m,
            tokens: [orc(1)],
            notes: [],
            combat: { entries: [{ id: 'e1', tokenIds: ['orc1'], label: null, value: 3 }] },
          }) as unknown as MapState,
      );
      undo.added([{ of: 'token', id: 'orc1', x: 105, y: 35 }]);

      expect(undo.undoLast()).toBe(true);
      expect(store.showError).toHaveBeenCalledWith(
        'Orc 1 has been used since it was added, so it was not removed. Delete it from its row instead.',
      );
      expect(store.removeToken).not.toHaveBeenCalled();
      expect(store.restoreDeleted).not.toHaveBeenCalled();
      expect(redoOffer()).toBeUndefined();
      expect(undo.redoLast()).toBe(false);

      // The next Ctrl+Z goes on to the step before.
      expect(undo.undoLast()).toBe(true);
      expect(store.restoreDeleted).toHaveBeenCalledWith('u1');
    });

    it('takes away objects and notes added in the same way; an object moved since is left, saying why, a note not', () => {
      const { undo, store, map } = setup();
      map.update(
        (m) =>
          ({
            ...m,
            objects: [{ id: 'chest', name: 'Chest', x: 70, y: 70 }],
            notes: [{ id: 'n1', title: '', x: 140, y: 140 }],
          }) as unknown as MapState,
      );
      undo.added([
        { of: 'object', id: 'chest', x: 70, y: 70 },
        { of: 'note', id: 'n1', x: 140, y: 140 },
      ]);

      expect(undo.undoLast()).toBe(true);
      const undoId = store.removeObject.mock.calls[0][1];
      expect(store.removeObject).toHaveBeenCalledExactlyOnceWith('chest', undoId);
      expect(store.removeNote).toHaveBeenCalledExactlyOnceWith('n1', undoId);
      expect(redoOffer()?.text).toBe('Chest and Note removed');

      undo.redoLast();
      map.update(
        (m) =>
          ({
            ...m,
            objects: [{ id: 'chest', name: 'Chest', x: 75, y: 70 }],
            notes: [{ id: 'n1', title: 'Trap', x: 300, y: 300 }],
          }) as unknown as MapState,
      );
      expect(undo.undoLast()).toBe(true);
      expect(store.showError).toHaveBeenCalledWith(
        'Chest has been moved since it was added, so it was not removed.',
      );
      expect(store.removeNote).toHaveBeenCalledTimes(2); // moved by the GM, as only the GM moves notes
      expect(store.removeObject).toHaveBeenCalledTimes(1);
      expect(redoOffer()?.text).toBe('Trap removed');
    });

    it('keeps the step of an add on the map it went onto, and lets go of what could be redone there', () => {
      const { undo, store, map } = setup();
      undo.deleted('u1', 'Rat deleted', () => undefined);
      undo.undoLast(); // can be redone now
      undo.added([{ of: 'token', id: 'pip', x: 0, y: 0 }], 'm2');

      expect(undo.redoLast()).toBe(true); // the add went onto m2: m1's redo stays
      map.update((m) => ({ ...m, id: 'm2', notes: [] }) as unknown as MapState);
      expect(undo.undoLast()).toBe(true);
      expect(store.removeToken).toHaveBeenCalledWith('pip', expect.any(String));
    });
  });

  describe('of PCs brought to the party', () => {
    const corner = { x: 35, y: 35 };
    const party = { x: 735, y: 735 };
    function joining(...names: string[]) {
      const view = setup();
      const sent: unknown[][] = [];
      const place = (id: string, x: number, y: number) =>
        view.map.update((m) => ({
          ...m,
          tokens: m.tokens.map((t) => (t.id === id ? { ...t, x, y } : t)),
        }));
      view.map.update((m) => ({
        ...m,
        tokens: names.map((n) => ({ id: n, label: n, ...corner, rotation: 90 }) as Token),
      }));
      view.store.moveToken.mockImplementation((id, x, y, _rotation, _done, _mapId, _way, how) => {
        expect(how).toEqual({ placed: true }); // nothing is explored on the way
        sent.push(['move', id, x, y]);
        place(id, x, y);
      });
      view.store.setVision.mockImplementation((id, radius) => sent.push(['vision', id, radius]));
      view.undo.joinParty({
        kind: 'join',
        mapId: 'm1',
        joined: names.map((n) => ({ id: n, name: n, corner, party, visionRadius: 6 })),
      });
      return { ...view, sent, place };
    }

    it('moves a PC before it sees, and blinds it before it goes back, so the corner stays unseen', () => {
      const { undo, sent } = joining('Ari');
      expect(sent).toEqual([
        ['move', 'Ari', 735, 735],
        ['vision', 'Ari', 6],
      ]);
      expect(offer()?.text).toBe('Ari joined the party.');

      sent.length = 0;
      undoFromNotice();
      expect(sent).toEqual([
        ['vision', 'Ari', 0],
        ['move', 'Ari', 35, 35],
      ]);
      expect(redoOffer()?.text).toBe('Undone: Ari joined the party');

      sent.length = 0;
      expect(undo.redoLast()).toBe(true);
      expect(sent).toEqual([
        ['move', 'Ari', 735, 735],
        ['vision', 'Ari', 6],
      ]);
    });

    it('leaves one moved since where it is, saying so, and those deleted out', () => {
      const { undo, store, sent, place, map } = joining('Ari', 'Bo');
      expect(offer()?.text).toBe('Ari and Bo joined the party.');
      place('Ari', 900, 900);
      sent.length = 0;
      expect(undo.undoLast()).toBe(true);
      expect(store.showError).toHaveBeenCalledWith('Ari moved since, and stays there.');
      expect(sent.map(([, id]) => id)).toEqual(['Bo', 'Bo']);

      map.update((m) => ({ ...m, tokens: [] }));
      expect(undo.redoLast()).toBe(false);
    });
  });
});
