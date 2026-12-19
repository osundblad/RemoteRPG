import { signal } from '@angular/core';
import { floor } from '../../../testing/pixi-board';
import { provideBoardStore } from '../../../testing/board-store';
import { TestBed } from '@angular/core/testing';
import { Observable, of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { provideApi } from '../../../testing/api';

import { Fog, Glow, MapState, Token } from '../../core/models';
import { hexAt, hexCentre } from '../../core/hexes';
import { Rect } from '../../board/placement-areas';
import { BoardPreview, PREVIEW_PC_ID, previewStart } from './board-preview';
import { BoardView } from './board-view';

const S = 70;

const token = (id: string, x: number, y: number): Token =>
  ({ id, type: 'NPC', label: id, x, y, rotation: 0 }) as Token;

/** A 30 by 20 square board as the players see it: one PC standing on the first square of the PC area. */
const map = (tokens: Token[] = [token('pip', 35, 35)]): MapState =>
  ({
    id: 'm1',
    originX: 0,
    originY: 0,
    worldWidth: 30 * S,
    worldHeight: 20 * S,
    defaultVisionRadius: 6,
    tokens,
    objects: [],
    walls: [],
    strokes: [],
    fog: { visible: 'players' } as Fog,
  }) as unknown as MapState;

describe('BoardPreview', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function setup() {
    const store = {
      isGm: signal(true),
      viewAsPlayers: signal(false),
      activeMap: signal<MapState | null>(map()),
      me: signal({ sessionId: 's1', participantId: 'gm' }),
    };
    // The GM sees the whole board unless a test says otherwise.
    const viewRect = signal<Rect | null>({ x: 0, y: 0, width: 30 * S, height: 20 * S });
    const previewMap = vi.fn((): Observable<MapState> =>
      of({
        ...map([token('pip', 35, 35), token('dragon', 1800, 1200)]),
        fog: { visible: 'preview' } as Fog,
        glows: [{ x: 1 } as Glow],
      }),
    );
    TestBed.configureTestingModule({
      providers: [
        BoardPreview,
        ...provideBoardStore(store),
        ...provideApi({ previewMap }),
        { provide: BoardView, useValue: { viewRect: () => viewRect() } },
      ],
    });
    const preview = TestBed.inject(BoardPreview);
    const settle = async () => {
      TestBed.tick();
      await vi.advanceTimersByTimeAsync(200);
    };
    return { preview, store, previewMap, settle, viewRect };
  }

  it('does nothing outside the player view', async () => {
    const { preview, store, previewMap, settle } = setup();
    await settle();
    expect(preview.token()).toBeNull();
    expect(preview.canvasMap()).toBe(store.activeMap());
    expect(previewMap).not.toHaveBeenCalled();
  });

  it("puts a preview PC of the GM's on a free square of the PC area, and shows what it sees besides", async () => {
    const { preview, store, previewMap, settle } = setup();
    store.viewAsPlayers.set(true);
    await settle();

    expect(preview.token()).toMatchObject({
      id: PREVIEW_PC_ID,
      type: 'PC',
      label: 'Preview PC',
      ownerParticipantId: 'gm',
      x: 105, // the square next to Pip's
      y: 35,
      visionRadius: 6,
    });
    expect(previewMap).toHaveBeenCalledWith('s1', 'm1', 105, 35);
    const shown = preview.shownMap()!;
    expect(shown.fog).toEqual({ visible: 'preview' });
    expect(preview.shownMap()?.glows).toEqual([{ x: 1 }]);
    expect(shown.tokens.map((t) => t.id)).toEqual(['pip', 'dragon']);
    expect(preview.canvasMap()!.tokens.map((t) => t.id)).toEqual(['pip', 'dragon', PREVIEW_PC_ID]);
  });

  it('keeps moves on the board as they are now, and adds only what the preview brings into view', async () => {
    const { preview, store, settle } = setup();
    store.viewAsPlayers.set(true);
    await settle();

    store.activeMap.set(map([token('pip', 500, 500)]));

    expect(preview.shownMap()!.tokens).toEqual([
      expect.objectContaining({ id: 'pip', x: 500 }),
      expect.objectContaining({ id: 'dragon' }),
    ]);
  });

  it('asks again once the preview PC has been dragged, and only once it rests', async () => {
    const { preview, store, previewMap, settle } = setup();
    store.viewAsPlayers.set(true);
    await settle();
    previewMap.mockClear();

    for (const x of [300, 400, 500]) {
      preview.move({ tokenId: PREVIEW_PC_ID, x, y: 600, rotation: 0, done: x === 500 });
      TestBed.tick();
      await vi.advanceTimersByTimeAsync(50);
    }
    await settle();

    expect(previewMap.mock.calls).toEqual([['s1', 'm1', 500, 600]]);
    expect(preview.isPreview({ tokenId: PREVIEW_PC_ID, x: 0, y: 0, rotation: 0, done: true })).toBe(
      true,
    );
    expect(preview.isPreview({ tokenId: 'pip', x: 0, y: 0, rotation: 0, done: true })).toBe(false);
  });

  it('goes away when the GM goes back to the GM view', async () => {
    const { preview, store, settle } = setup();
    store.viewAsPlayers.set(true);
    await settle();

    store.viewAsPlayers.set(false);
    await settle();

    expect(preview.token()).toBeNull();
    expect(preview.shownMap()).toBe(store.activeMap());
  });

  it('shows the floors the preview PC brings into view among those the players have, in their stack', async () => {
    const { preview, store, previewMap, settle } = setup();
    const at = (id: string, stackOrder: number) => floor({ id, stackOrder });
    store.activeMap.set({ ...map(), floors: [at('low', 1), at('high', 3)] });
    previewMap.mockReturnValue(of({ ...map(), floors: [at('low', 1), at('middle', 2)] }));
    store.viewAsPlayers.set(true);
    await settle();
    expect(preview.shownMap()?.floors?.map((f) => f.id)).toEqual(['low', 'middle', 'high']);
  });

  it('starts on the square in the middle of the view when the PC area is out of view', async () => {
    const { preview, store, settle, viewRect } = setup();
    viewRect.set({ x: 15 * S, y: 10 * S, width: 11 * S, height: 7 * S });
    store.viewAsPlayers.set(true);
    await settle();
    expect(preview.token()).toMatchObject({ x: 20.5 * S, y: 13.5 * S });
  });

  it('starts on each map shown where the GM looks at that moment', async () => {
    const { preview, store, settle, viewRect } = setup();
    store.viewAsPlayers.set(true);
    await settle();
    expect(preview.token()).toMatchObject({ x: 105, y: 35 });

    viewRect.set({ x: 20 * S, y: 0, width: 9 * S, height: 9 * S });
    store.activeMap.set({ ...map(), id: 'm2' });
    await settle();
    expect(preview.token()).toMatchObject({ x: 24.5 * S, y: 4.5 * S });
  });
});

describe('previewStart', () => {
  const board = (extra: Partial<MapState> = {}, tokens: Token[] = []): MapState =>
    ({ ...map(tokens), ...extra }) as MapState;
  const rect = (x: number, y: number, width: number, height: number): Rect => ({
    x,
    y,
    width,
    height,
  });

  it('keeps the free square of the PC area where a new PC would go while it is wholly in view', () => {
    expect(previewStart(board({}, [token('pip', 35, 35)]), rect(0, 0, 10 * S, 5 * S))).toEqual({
      x: 105,
      y: 35,
    });
  });

  it('keeps the PC area before the board is drawn', () => {
    expect(previewStart(board(), null)).toEqual({ x: 35, y: 35 });
  });

  it('goes to the middle of the view when the PC area square is only partly in view', () => {
    expect(previewStart(board(), rect(S / 2, 0, 8 * S, 5 * S))).toEqual({ x: 4.5 * S, y: 2.5 * S });
  });

  it('takes the free square nearest the middle of the view when a token stands there', () => {
    const view = rect(10 * S, 10 * S, 7 * S, 7 * S);
    expect(previewStart(board({}, [token('ogre', 13.5 * S, 13.5 * S)]), view)).toEqual({
      x: 13.5 * S,
      y: 12.5 * S,
    });
  });

  it('keeps clear of the squares a large token covers', () => {
    const ogre = { ...token('ogre', 13 * S, 13 * S), size: 2 } as Token;
    // The ogre covers the four squares from (12, 12) to (14, 14), the view's middle among them.
    const spot = previewStart(board({}, [ogre]), rect(10 * S, 10 * S, 7 * S, 7 * S));
    const onOgre = spot.x > 12 * S && spot.x < 14 * S && spot.y > 12 * S && spot.y < 14 * S;
    expect(onOgre).toBe(false);
    expect(spot).toEqual({ x: 14.5 * S, y: 13.5 * S });
  });

  it('stays on the board when the view reaches past its edge', () => {
    expect(previewStart(board(), rect(25 * S, 15 * S, 20 * S, 20 * S))).toEqual({
      x: 29.5 * S,
      y: 19.5 * S,
    });
  });

  it('honours a board that does not start at the origin', () => {
    const shifted = board({ originX: -10 * S, originY: -5 * S });
    expect(previewStart(shifted, rect(0, 0, 5 * S, 5 * S))).toEqual({ x: 2.5 * S, y: 2.5 * S });
  });

  it.each(['HEX_POINTY', 'HEX_FLAT'] as const)(
    'starts on the middle of a hex on %s maps, in the PC area or the view',
    (gridShape) => {
      const hexes = board({ gridShape });
      const inArea = previewStart(hexes, null);
      expect(inArea).toEqual(hexCentre(gridShape, hexAt(gridShape, inArea.x, inArea.y)));

      const inView = previewStart(hexes, rect(15 * S, 10 * S, 10 * S, 6 * S));
      const middle = hexCentre(gridShape, hexAt(gridShape, 20 * S, 13 * S));
      expect(inView.x).toBeCloseTo(middle.x);
      expect(inView.y).toBeCloseTo(middle.y);
    },
  );

  it('skips a hex a token stands on', () => {
    const gridShape = 'HEX_POINTY';
    const middle = hexCentre(gridShape, hexAt(gridShape, 20 * S, 13 * S));
    const spot = previewStart(
      board({ gridShape }, [token('ogre', middle.x, middle.y)]),
      rect(15 * S, 10 * S, 10 * S, 6 * S),
    );
    expect(spot).not.toEqual(middle);
    expect(Math.hypot(spot.x - middle.x, spot.y - middle.y)).toBeLessThan(S * 1.1);
  });
});
