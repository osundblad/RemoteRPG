import { signal } from '@angular/core';
import { floor } from '../../../testing/pixi-board';
import { provideBoardStore } from '../../../testing/board-store';
import { TestBed } from '@angular/core/testing';
import { Observable, of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiService } from '../../core/api.service';
import { Fog, Glow, MapState, Token } from '../../core/models';
import { BoardPreview, PREVIEW_PC_ID } from './board-preview';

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
        { provide: ApiService, useValue: { previewMap } },
      ],
    });
    const preview = TestBed.inject(BoardPreview);
    const settle = async () => {
      TestBed.tick();
      await vi.advanceTimersByTimeAsync(200);
    };
    return { preview, store, previewMap, settle };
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
});
