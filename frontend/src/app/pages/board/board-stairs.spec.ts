import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../../testing/board-store';
import { mapObject, token } from '../../../testing/pixi-board';
import type { SettledMove, UntaggedStairs } from '../../core/board.store';
import type { MapObject, MapState, StairsTaken, Token } from '../../core/models';
import { NoticeService } from '../../ui/notices';
import { BoardSelection } from './board-selection';
import { BoardStairs, TOLD_TOGETHER_MS, UNTAGGED_WAIT_MS } from './board-stairs';
import { BoardTokens } from './board-tokens';
import { BoardUndo } from './board-undo';
import { BoardView } from './board-view';

const foot = mapObject({ id: 'foot', x: 105, y: 105, stairs: { up: { tag: 'A' } } });
const top = mapObject({ id: 'top', x: 705, y: 105, stairs: { down: { tag: 'A' } } });
const vasana = token({
  id: 'v',
  type: 'PC',
  label: 'Vasana',
  ownerParticipantId: 'p1',
  x: 105,
  y: 105,
});
const upstairs: Token = { ...vasana, x: 705 };

function setup({ gm = true, objects = [foot, top] as MapObject[] } = {}) {
  const map = (id: string, name: string) =>
    ({
      id,
      name,
      tokens: [vasana],
      objects,
      gridShape: 'SQUARES',
      fogEnabled: false,
      autoRecalculateFog: true,
    }) as unknown as MapState;
  const maps = signal([map('m1', 'Tower'), map('m2', 'Cellar')]);
  const activeMapId = signal('m1');
  const settledMoves = new Subject<SettledMove>();
  const untaggedStairs = new Subject<UntaggedStairs>();
  const seesAsGm = signal(gm);
  const store = {
    settledMoves,
    untaggedStairs,
    activeMapId,
    activeMap: computed(() => maps().find((m) => m.id === activeMapId())),
    board: computed(() => ({ maps: maps() })),
    isGm: signal(gm),
    seesAsGm,
    viewer: signal({ participantId: gm ? 'gm' : 'p1' }),
    takeStairs: vi.fn(),
    makeStairs: vi.fn(),
    updateObject: vi.fn(),
    recalculateFog: vi.fn(),
  };
  const selectedId = signal<string | null>('v');
  const mayMove = signal(true);
  const undo = { deleted: vi.fn(), done: vi.fn() };
  const view = { centerOn: vi.fn(), showSpot: vi.fn(), busy: vi.fn(() => false) };
  TestBed.configureTestingModule({
    providers: [
      BoardStairs,
      ...provideBoardStore(store),
      { provide: BoardSelection, useValue: { selectedId } },
      { provide: BoardTokens, useValue: { mayMoveToken: () => mayMove() } },
      { provide: BoardUndo, useValue: undo },
      { provide: BoardView, useValue: view },
    ],
  });
  const stairs = TestBed.inject(BoardStairs);
  const notices = TestBed.inject(NoticeService);
  TestBed.tick();
  const change = (fields: Partial<MapState>) => {
    maps.update((all) => all.map((m) => (m.id === activeMapId() ? { ...m, ...fields } : m)));
    TestBed.tick();
  };
  /** The server says where a token is, as the store passes it on. */
  const lands = (at: Token, taken: Partial<StairsTaken> | null = null, mapId = 'm1') => {
    maps.update((all) =>
      all.map((m) =>
        m.id === mapId ? { ...m, tokens: [...m.tokens.filter((t) => t.id !== at.id), at] } : m,
      ),
    );
    settledMoves.next({
      mapId,
      token: at,
      stairs: taken && { way: 'UP', byParticipantId: 'p1', ...taken },
    });
    TestBed.tick();
  };
  /** Lets go of Vasana on the stairs, and hears that she landed there. */
  const letGo = () => {
    stairs.released('v');
    lands(vasana);
  };
  const told = () => notices.notices().map((n) => [n.text, n.action?.label ?? null]);
  const act = () => notices.act(notices.notices().at(-1)!.id);
  return {
    stairs,
    store,
    undo,
    view,
    change,
    lands,
    letGo,
    told,
    act,
    selectedId,
    mayMove,
    activeMapId,
    seesAsGm,
    untaggedStairs,
  };
}

describe('BoardStairs', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  describe('the buttons beside a token', () => {
    it('come once the server has said where the token let go of landed', () => {
      const { stairs, lands } = setup();

      lands(vasana); // moved there by someone else
      expect(stairs.offer()).toBeNull();
      stairs.released('v');
      expect(stairs.offer()).toBeNull();
      lands(vasana);

      expect(stairs.offer()).toMatchObject({ token: { id: 'v' }, ways: [{ way: 'UP' }] });
    });

    it('do not come where a wall stopped it beside the stairs, or on none', () => {
      const { stairs, lands } = setup();
      stairs.released('v');
      lands({ ...vasana, x: 35 });
      lands(vasana);

      expect(stairs.offer()).toBeNull();
    });

    it.each<[string, (s: ReturnType<typeof setup>) => void]>([
      ['the token moves', (s) => s.change({ tokens: [{ ...vasana, x: 110 }] })],
      ['another is selected', (s) => s.selectedId.set('orc')],
      ['another map is shown', (s) => s.activeMapId.set('m2')],
      ['the stairs are removed', (s) => s.change({ objects: [] })],
      ['the GM pauses the moves', (s) => s.mayMove.set(false)],
    ])('go when %s, and do not come back by themselves', (_when, happens) => {
      const set = setup();
      set.letGo();

      happens(set);
      TestBed.tick();
      expect(set.stairs.offer()).toBeNull();

      set.selectedId.set('v');
      set.activeMapId.set('m1');
      set.mayMove.set(true);
      set.change({ tokens: [vasana], objects: [foot, top] });
      expect(set.stairs.offer()).toBeNull();
    });

    it('close when asked to, saying whether they were there', () => {
      const { stairs, letGo } = setup();
      letGo();

      expect(stairs.close()).toBe(true);
      expect(stairs.offer()).toBeNull();
      expect(stairs.close()).toBe(false);
    });

    it('offer nothing to who may not move the token', () => {
      const { stairs, mayMove, letGo } = setup({ gm: false });
      mayMove.set(false);
      letGo();

      expect(stairs.offer()).toBeNull();
      expect(stairs.waysOfToken(vasana)).toEqual([]);
    });
  });

  describe('taking stairs', () => {
    it('sends the way, and with the arrival centers the view and offers Undo', () => {
      const { stairs, store, undo, view, letGo, lands } = setup({ gm: false });
      letGo();
      const { token: pc, ways } = stairs.offer()!;

      stairs.take(pc, ways[0]);
      expect(stairs.offer()).toBeNull();
      const undoId = store.takeStairs.mock.calls[0][3];
      expect(store.takeStairs).toHaveBeenCalledExactlyOnceWith('v', 'foot', 'UP', undoId);
      expect(undo.deleted).not.toHaveBeenCalled();
      lands(upstairs, {});

      expect(view.centerOn).toHaveBeenCalledExactlyOnceWith(705, 105);
      const [id, text, again, mapId] = undo.deleted.mock.calls[0];
      expect([id, text, mapId]).toEqual([undoId, 'Vasana went up the stairs', 'm1']);
      again('again');
      expect(store.takeStairs).toHaveBeenLastCalledWith('v', 'foot', 'UP', 'again');
    });

    it('sends nothing for a way without a match', () => {
      const { stairs, store, letGo } = setup({ objects: [foot] });
      letGo();
      const { token: pc, ways } = stairs.offer()!;

      stairs.take(pc, ways[0]);

      expect(store.takeStairs).not.toHaveBeenCalled();
    });

    it('follows the token back when Undo puts it back, once', () => {
      const { stairs, view, letGo, lands } = setup();
      letGo();
      stairs.take(vasana, stairs.offer()!.ways[0]);
      lands(upstairs, { byParticipantId: 'gm' });
      lands(vasana);
      expect(view.centerOn).toHaveBeenLastCalledWith(105, 105);

      lands(vasana);
      expect(view.centerOn).toHaveBeenCalledTimes(2);
    });

    it('leaves the view alone in the middle of a drag', () => {
      const { stairs, view, letGo, lands } = setup();
      letGo();
      view.busy.mockReturnValue(true);
      stairs.take(vasana, stairs.offer()!.ways[0]);
      lands(upstairs, { byParticipantId: 'gm' });

      expect(view.centerOn).not.toHaveBeenCalled();
    });

    it('tells a player to wait where the fog waits for the GM', () => {
      const { stairs, undo, change, letGo, lands } = setup({ gm: false });
      change({ fogEnabled: true, autoRecalculateFog: false });
      letGo();
      stairs.take(vasana, stairs.offer()!.ways[0]);
      lands(upstairs, {});

      expect(undo.deleted.mock.calls[0][1]).toBe(
        'Vasana went up the stairs. The GM will show what is there.',
      );
    });

    it('offers the GM to show the way back when it is hidden, with Undo still in the history', () => {
      const hidden = { ...top, revealed: false };
      const { stairs, store, undo, letGo, lands, told, act } = setup({ objects: [foot, hidden] });
      letGo();
      stairs.take(vasana, stairs.offer()!.ways[0]);
      lands(upstairs, { byParticipantId: 'gm', backHiddenId: 'top' });

      expect(undo.done).toHaveBeenCalledOnce();
      expect(told()).toEqual([
        ['Vasana went up the stairs. The stairs back are hidden from the players.', 'Show them'],
      ]);
      act();
      expect(store.updateObject).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ objectId: 'top', revealed: true }),
      );
    });
  });

  describe('stairs somebody else took', () => {
    it('are told to the GM with Show, on another map with its name', () => {
      const { view, lands, told, act } = setup();
      lands(upstairs, {}, 'm2');

      expect(told()).toEqual([['Vasana went up the stairs on Cellar', 'Show']]);
      expect(view.centerOn).not.toHaveBeenCalled();
      act();
      expect(view.showSpot).toHaveBeenCalledExactlyOnceWith('m2', 705, 105);
    });

    it('are told together when several go within a few seconds', () => {
      const { lands, told } = setup();
      const other = (id: string) => ({ ...upstairs, id, label: id });
      lands(upstairs, {});
      lands(other('Bo'), {});
      lands(other('Cy'), {});
      expect(told()).toEqual([['3 went up the stairs', 'Show']]);

      vi.advanceTimersByTime(TOLD_TOGETHER_MS);
      lands(other('Di'), {});
      expect(told().at(-1)).toEqual(['Di went up the stairs', 'Show']);
    });

    it('offer Update FoW where the fog waits for it', () => {
      const { store, change, lands, told, act } = setup();
      change({ fogEnabled: true, autoRecalculateFog: false });
      lands(upstairs, {});

      expect(told()).toEqual([
        ['Vasana went up the stairs. The players see nothing new there yet.', 'Update FoW'],
      ]);
      act();
      expect(store.recalculateFog).toHaveBeenCalledOnce();
    });

    it('take the player of the PC along, and tell the other players nothing', () => {
      const { view, lands, told } = setup({ gm: false });
      lands({ ...upstairs, id: 'bo', ownerParticipantId: 'p2' }, { byParticipantId: 'gm' });
      expect(told()).toEqual([]);

      lands(upstairs, { byParticipantId: 'gm' });
      expect(told()).toEqual([['The GM took Vasana up the stairs.', null]]);
      expect(view.centerOn).toHaveBeenCalledExactlyOnceWith(705, 105);
    });
  });

  it('says what stairs under the pointer do, but not of those that lead nowhere', () => {
    const lone = mapObject({ id: 'lone', stairs: { up: { tag: 'B' } } });
    const { stairs } = setup({ objects: [foot, top, lone] });

    expect(stairs.tipOf('foot')).toBe('Stairs up. Put a PC or NPC here to use them.');
    expect(stairs.tipOf('lone')).toBeNull();
    expect(stairs.tipOf(null)).toBeNull();
  });

  describe('the + Stairs tool', () => {
    it('joins two places clicked with the next free letter, and stays in hand', () => {
      const { stairs, store } = setup();
      stairs.setInHand(true);
      expect(stairs.nextTag()).toBe('B');

      stairs.place({ x: 300, y: 300 });
      expect(stairs.inHand()?.foot?.at).toEqual({ x: 315, y: 315 });
      stairs.place({ x: 900, y: 300 });

      expect(store.makeStairs).toHaveBeenCalledExactlyOnceWith(
        { objectId: expect.any(String), x: 315, y: 315 },
        { objectId: expect.any(String), x: 875, y: 315 },
        'B',
        expect.any(String),
      );
      expect(stairs.inHand()).toEqual({ foot: null });
      expect(stairs.nextTag()).toBe('C'); // B is on its way
    });

    it('uses the objects clicked, and the tag typed', () => {
      const flight = mapObject({ id: 'flight', x: 315, y: 315 });
      const { stairs, store } = setup({ objects: [foot, top, flight] });
      stairs.setInHand(true);
      stairs.setNextTag(' roof! ');
      stairs.place({ x: 320, y: 320 });
      stairs.place({ x: 105, y: 105 });

      expect(store.makeStairs).toHaveBeenCalledExactlyOnceWith(
        { objectId: 'flight' },
        { objectId: 'foot' },
        'roof',
        expect.any(String),
      );
      expect(stairs.nextTag()).toBe('B');
    });

    it('says so of stairs that go that way already, the foot clicked twice and a tag in use', () => {
      const { stairs, store, told } = setup();
      stairs.setInHand(true);
      stairs.place({ x: 105, y: 105 });
      expect(stairs.inHand()).toEqual({ foot: null });
      stairs.place({ x: 300, y: 300 });
      stairs.place({ x: 301, y: 301 });
      stairs.setNextTag('a');
      stairs.place({ x: 900, y: 300 });

      expect(told().map(([text]) => text)).toEqual([
        'These stairs already go up, with tag A.',
        'That is the foot of the stairs. Click where their top is.',
        'Tag a is on foot up A already. Use another tag.',
      ]);
      expect(store.makeStairs).not.toHaveBeenCalled();
    });

    it('tells when the stairs are on the map, and shows both to the players', () => {
      const { stairs, store, undo, change, told, act } = setup();
      stairs.setInHand(true);
      stairs.place({ x: 300, y: 300 });
      stairs.place({ x: 900, y: 300 });
      const [from, to, tag, undoId] = store.makeStairs.mock.calls[0];
      const made = (id: string, ways: MapObject['stairs']) =>
        mapObject({ id, revealed: false, stairs: ways });
      change({ objects: [foot, top, made(from.objectId, { up: { tag } })] });
      expect(told()).toEqual([]);
      change({
        objects: [made(from.objectId, { up: { tag } }), made(to.objectId, { down: { tag } })],
      });

      expect(told()).toEqual([
        ['Stairs B made. Players cannot use them while they are hidden.', 'Show both'],
      ]);
      expect(undo.done).toHaveBeenCalledExactlyOnceWith(
        undoId,
        'Stairs B made',
        expect.any(Function),
        'm1',
      );
      act();
      expect(store.updateObject).toHaveBeenCalledTimes(2);
    });

    it('offers Undo at once when both are shown already', () => {
      const { stairs, store, undo, change } = setup();
      stairs.setInHand(true);
      stairs.place({ x: 300, y: 300 });
      stairs.place({ x: 900, y: 300 });
      const [from, to] = store.makeStairs.mock.calls[0];
      change({
        objects: [
          mapObject({ id: from.objectId, stairs: { up: { tag: 'B' } } }),
          mapObject({ id: to.objectId, stairs: { down: { tag: 'B' } } }),
        ],
      });

      expect(undo.deleted).toHaveBeenCalledOnce();
      expect(undo.deleted.mock.calls[0][1]).toBe('Stairs B made');
    });

    it('lets go of the foot with Escape, then of the tool', () => {
      const { stairs } = setup();
      stairs.setInHand(true);
      stairs.place({ x: 300, y: 300 });

      expect(stairs.escape()).toBe(true);
      expect(stairs.inHand()).toEqual({ foot: null });
      expect(stairs.escape()).toBe(true);
      expect(stairs.inHand()).toBeNull();
      expect(stairs.escape()).toBe(false);
    });

    it('forgets the foot with the map, and goes with the GM view; a player never has it', () => {
      const { stairs, activeMapId, seesAsGm } = setup();
      stairs.setInHand(true);
      stairs.place({ x: 300, y: 300 });
      activeMapId.set('m2');
      TestBed.tick();
      expect(stairs.inHand()).toEqual({ foot: null });

      seesAsGm.set(false);
      TestBed.tick();
      expect(stairs.inHand()).toBeNull();
      stairs.setInHand(true);
      expect(stairs.inHand()).toBeNull();
    });
  });

  it('tells of stairs that came without their tags, those of one import at once', () => {
    const { untaggedStairs, told } = setup();
    untaggedStairs.next({ name: 'Stairs down A', tags: ['A'] });
    vi.advanceTimersByTime(UNTAGGED_WAIT_MS);
    untaggedStairs.next({ name: 'Stairs up A', tags: ['A'] });
    untaggedStairs.next({ name: 'Stairs up B', tags: ['B', 'A'] });
    vi.advanceTimersByTime(UNTAGGED_WAIT_MS);

    expect(told().map(([text]) => text)).toEqual([
      'Stairs down A came without its tag: A is taken on this map.',
      '2 stairs came without their tags: A, B are taken on this map.',
    ]);
  });
});
