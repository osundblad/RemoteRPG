import {
  computed,
  createEnvironmentInjector,
  EnvironmentInjector,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { provideBoardStore } from '../../../testing/board-store';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AreaTemplate, GmView, Measure, Participant, Ping, SessionInfo } from '../../core/models';
import { GM_PING_COLOR, pingColor } from '../../board/ping-color';
import { BoardFollowing, FollowedCanvas } from './board-following';

const gwen: Participant = { id: 'p-gm', displayName: 'Gwen', role: 'GM', presence: 'CONNECTED' };
const bo: Participant = { id: 'p-bo', displayName: 'Bo', role: 'PLAYER', presence: 'CONNECTED' };

/** The parts of the store following pings and the GM's view uses: two maps, the first shown, and the events. */
function storeDouble(role: 'GM' | 'PLAYER') {
  const shownMap = signal('m1');
  const store = {
    me: signal({ participantId: role === 'GM' ? gwen.id : bo.id, role } as SessionInfo),
    isGm: signal(role === 'GM'),
    board: signal({ maps: [{ id: 'm1' }, { id: 'm2' }], participants: [gwen, bo] }),
    activeMapId: computed(() => shownMap()),
    selectMap: vi.fn((id: string) => shownMap.set(id)),
    gmViewRequested: signal(0),
    publishGmView: vi.fn(),
    incomingPing: new Subject<{ mapId: string; ping: Ping }>(),
    incomingMeasure: new Subject<{ mapId: string; measure: Measure }>(),
    incomingTemplate: new Subject<{ mapId: string; template: AreaTemplate }>(),
    incomingGmView: new Subject<GmView>(),
  };
  return store;
}

describe('BoardFollowing', () => {
  let injector: EnvironmentInjector;
  const canvas = {
    getView: vi.fn(() => ({ centerX: 10, centerY: 20, scale: 2 })),
    showView: vi.fn(),
    showPing: vi.fn(),
    showMeasure: vi.fn(),
    showTemplate: vi.fn(),
    dropMyTemplate: vi.fn(),
  } satisfies FollowedCanvas;

  function setup(role: 'GM' | 'PLAYER' = 'PLAYER') {
    const store = storeDouble(role);
    TestBed.configureTestingModule({ providers: [...provideBoardStore(store)] });
    injector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    const following = runInInjectionContext(injector, () => new BoardFollowing(() => canvas));
    TestBed.tick();
    return { store, following };
  }

  const ping = (participantId: string, x: number, pull = false): Ping => ({
    participantId,
    x,
    y: 0,
    pull,
  });

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("shows the others' measures in their color with their name, and not the viewer's own coming back", () => {
    const { store } = setup('PLAYER');
    const measure = (participantId: string): Measure => ({
      participantId,
      fromX: 35,
      fromY: 35,
      toX: 105,
      toY: 35,
      ended: false,
      shown: true,
    });

    store.incomingMeasure.next({ mapId: 'm1', measure: measure(gwen.id) });
    store.incomingMeasure.next({ mapId: 'm1', measure: measure(bo.id) });
    store.incomingMeasure.next({ mapId: 'm1', measure: measure('p-gone') });

    expect(canvas.showMeasure.mock.calls).toEqual([
      ['m1', measure(gwen.id), GM_PING_COLOR, 'Gwen'],
      ['m1', measure('p-gone'), pingColor('p-gone', undefined), ''],
    ]);
  });

  describe('area templates', () => {
    const cone = (participantId: string): AreaTemplate => ({
      participantId,
      shape: 'CONE',
      originX: 70,
      originY: 105,
      originSize: null,
      originTokenId: null,
      towardX: 490,
      towardY: 105,
      size: 4,
      ended: true,
      shown: true,
    });
    const cleared = (participantId: string, clearedBy: string | null): AreaTemplate => ({
      ...cone(participantId),
      shape: null,
      originX: null,
      originY: null,
      towardX: null,
      towardY: null,
      size: null,
      clearedBy,
    });

    it("shows the others' in their color with their name, and not the viewer's own coming back", () => {
      const { store } = setup('PLAYER');

      store.incomingTemplate.next({ mapId: 'm1', template: cone(gwen.id) });
      store.incomingTemplate.next({ mapId: 'm1', template: cone(bo.id) });
      store.incomingTemplate.next({ mapId: 'm1', template: cleared(bo.id, null) });

      expect(canvas.showTemplate.mock.calls).toEqual([
        ['m1', cone(gwen.id), GM_PING_COLOR, 'Gwen'],
      ]);
      expect(canvas.dropMyTemplate).not.toHaveBeenCalled();
    });

    it("lets go of the viewer's own when a game master took it away", () => {
      const { store } = setup('PLAYER');

      store.incomingTemplate.next({ mapId: 'm1', template: cleared(bo.id, gwen.id) });

      expect(canvas.dropMyTemplate).toHaveBeenCalledTimes(1);
      expect(canvas.showTemplate).not.toHaveBeenCalled();
    });

    it("passes on a game master's taking away of another's, for the canvas to take it away", () => {
      const { store } = setup('GM');

      store.incomingTemplate.next({ mapId: 'm1', template: cleared(bo.id, gwen.id) });

      expect(canvas.showTemplate).toHaveBeenCalledWith(
        'm1',
        cleared(bo.id, gwen.id),
        expect.any(String),
        'Bo',
      );
      expect(canvas.dropMyTemplate).not.toHaveBeenCalled();
    });
  });

  it('gives the viewer the color of their pings for their measures, by their real role', () => {
    expect(setup('GM').following.myColor()).toBe(GM_PING_COLOR);
    TestBed.resetTestingModule();
    expect(setup('PLAYER').following.myColor()).toBe(pingColor(bo.id, 'PLAYER'));
  });

  it('shows two pings that come in a row, both, in the color of whoever pinged', () => {
    const { store } = setup();

    store.incomingPing.next({ mapId: 'm1', ping: ping(gwen.id, 1) });
    store.incomingPing.next({ mapId: 'm1', ping: ping(gwen.id, 2) });

    expect(canvas.showPing.mock.calls.map(([mapId, x, , , name]) => [mapId, x, name])).toEqual([
      ['m1', 1, 'Gwen'],
      ['m1', 2, 'Gwen'],
    ]);
  });

  it("makes another map's tab blink for a while, until that map is shown", () => {
    const { store, following } = setup();

    store.incomingPing.next({ mapId: 'm2', ping: ping(gwen.id, 1) });
    expect([...following.pingedMaps().keys()]).toEqual(['m2']);
    expect(canvas.showPing).not.toHaveBeenCalled();
    vi.advanceTimersByTime(6000);
    expect(following.pingedMaps().size).toBe(0);

    store.incomingPing.next({ mapId: 'm2', ping: ping(gwen.id, 1) });
    store.selectMap('m2');
    TestBed.tick();
    expect(following.pingedMaps().size).toBe(0);
  });

  it("follows the GM's pull to their map, keeping the zoom, but not one's own", () => {
    const { store } = setup();

    store.incomingPing.next({ mapId: 'm2', ping: ping(gwen.id, 5, true) });
    expect(canvas.showView).toHaveBeenCalledWith('m2', 5, 0, 2);
    expect(store.selectMap).toHaveBeenCalledWith('m2');
    expect(canvas.showPing).toHaveBeenCalledWith('m2', 5, 0, expect.any(String), 'Gwen');

    store.incomingPing.next({ mapId: 'm1', ping: ping(bo.id, 7, true) }); // Bo's own
    expect(canvas.showView).toHaveBeenCalledTimes(1);
  });

  it('jumps to each GM view that comes, unless it is on a map hidden from the player', () => {
    const { store } = setup();

    store.incomingGmView.next({ mapId: 'm2', centerX: 1, centerY: 2, scale: 3 });
    store.incomingGmView.next({ mapId: 'm1', centerX: 4, centerY: 5, scale: 6 });
    store.incomingGmView.next({ mapId: 'hidden', centerX: 0, centerY: 0, scale: 1 });

    expect(canvas.showView.mock.calls).toEqual([
      ['m2', 1, 2, 3],
      ['m1', 4, 5, 6],
    ]);
    expect(store.selectMap.mock.calls).toEqual([['m2'], ['m1']]);
  });

  it("answers a player's ask with where the GM is looking, once", () => {
    const { store } = setup('GM');

    store.gmViewRequested.set(1);
    TestBed.tick();

    expect(store.publishGmView).toHaveBeenCalledWith({
      mapId: 'm1',
      centerX: 10,
      centerY: 20,
      scale: 2,
    });
    expect(store.gmViewRequested()).toBe(0);
  });

  it('stops following once the board is left', () => {
    const { store } = setup();
    injector.destroy();

    store.incomingPing.next({ mapId: 'm1', ping: ping(gwen.id, 1) });
    store.incomingGmView.next({ mapId: 'm2', centerX: 1, centerY: 2, scale: 3 });

    expect(canvas.showPing).not.toHaveBeenCalled();
    expect(canvas.showView).not.toHaveBeenCalled();
  });
});
