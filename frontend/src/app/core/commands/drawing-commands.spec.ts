import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardSession } from '../../../testing/board-session';
import { DrawingCommands } from './drawing-commands';

describe('DrawingCommands', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('adds a line to the map shown', async () => {
    const { last } = await boardSession();

    TestBed.inject(DrawingCommands).addStroke('#ff0000', 3, [0, 0, 70, 70], 'line-1');

    expect(last()).toEqual({
      destination: 'map/m1/stroke/add',
      body: { id: 'line-1', color: '#ff0000', width: 3, points: [0, 0, 70, 70], asPlayer: false },
    });
  });

  it('marks a line the GM draws in the player view as a player’s', async () => {
    const { store, last } = await boardSession();
    store.setViewAsPlayers(true);

    TestBed.inject(DrawingCommands).addStroke('#ff0000', 3, [0, 0, 70, 70]);

    expect(last()?.body).toMatchObject({ id: null, asPlayer: true });
  });

  it('erases parts of lines, in the player view only of the players’', async () => {
    const { store, sent } = await boardSession();
    const drawing = TestBed.inject(DrawingCommands);

    drawing.eraseAlong([0, 0, 10, 10], 8, 'u1');
    store.setViewAsPlayers(true);
    drawing.eraseAlong([5, 5], 4);

    expect(sent.filter((m) => m.destination === 'map/m1/stroke/erase-along')).toEqual([
      {
        destination: 'map/m1/stroke/erase-along',
        body: { path: [0, 0, 10, 10], radius: 8, asPlayer: false, undoId: 'u1' },
      },
      {
        destination: 'map/m1/stroke/erase-along',
        body: { path: [5, 5], radius: 4, asPlayer: true, undoId: null },
      },
    ]);
  });

  it('erases a line, and clears all lines, the players’ or the viewer’s own, each to be undone', async () => {
    const { sent } = await boardSession();
    const drawing = TestBed.inject(DrawingCommands);

    drawing.eraseStroke('line-1', 'u1');
    drawing.clearStrokes('u2');
    drawing.clearPlayerStrokes();
    drawing.clearMyStrokes('u3');

    expect(sent).toEqual([
      { destination: 'map/m1/stroke/erase', body: { strokeId: 'line-1', undoId: 'u1' } },
      { destination: 'map/m1/stroke/clear', body: { undoId: 'u2' } },
      { destination: 'map/m1/stroke/clear-players', body: { undoId: null } },
      { destination: 'map/m1/stroke/clear-mine', body: { undoId: 'u3' } },
    ]);
  });
});
