import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { BoardStore } from '../board.store';
import { BoardState } from '../board-state';
import { Clock } from '../models';
import { ClockCommands } from './clock-commands';

const guards: Clock = {
  id: 'g',
  name: 'Guards alerted',
  segments: 6,
  filled: 2,
  kind: 'DANGER',
  shown: true,
  pinned: false,
  playersFill: false,
};

function setup(clocks: Clock[] = [guards]) {
  let board = { clocks } as unknown as BoardState;
  const store = {
    send: vi.fn(),
    requireSessionId: () => 's1',
    updateBoard: vi.fn((change: (b: BoardState) => BoardState) => (board = change(board))),
  };
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: BoardStore, useValue: store },
    ],
  });
  return {
    commands: TestBed.inject(ClockCommands),
    http: TestBed.inject(HttpTestingController),
    store,
    clocks: () => board.clocks ?? [],
  };
}

describe('ClockCommands', () => {
  it('shows a new clock at once, empty and off the board, and sends it', () => {
    const { commands, store, clocks } = setup([]);
    const add = { id: 'r', name: 'Ritual', segments: 8, kind: 'PROGRESS' as const, shown: false };

    commands.add(add);

    expect(clocks()).toEqual([{ ...add, filled: 0, pinned: false, playersFill: false }]);
    expect(store.send).toHaveBeenCalledWith('clock/add', add);
  });

  it('changes a clock at once, fewer segments than are filled leaving it full, and sends the change', () => {
    const { commands, store, clocks } = setup();

    commands.update({ clockId: 'g', segments: 2, pinned: true });

    expect(clocks()[0]).toMatchObject({
      segments: 2,
      filled: 2,
      pinned: true,
      name: 'Guards alerted',
    });
    expect(store.send).toHaveBeenCalledWith('clock/update', {
      clockId: 'g',
      segments: 2,
      pinned: true,
    });
  });

  it('deletes a clock at once, keeping it under the undo id', () => {
    const { commands, store, clocks } = setup();

    commands.remove('g', 'u1');

    expect(clocks()).toEqual([]);
    expect(store.send).toHaveBeenCalledWith('clock/remove', { clockId: 'g', undoId: 'u1' });
  });

  it('fills a clock over HTTP and shows it as the server left it', async () => {
    const { commands, http, clocks } = setup();

    const filled = commands.fill('g', { add: 1 });
    const request = http.expectOne('/api/sessions/s1/clocks/g/filled');
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ add: 1 });
    request.flush({ clock: { ...guards, filled: 3 }, line: 'l1', from: 2 });

    expect(await filled).toEqual({ clock: { ...guards, filled: 3 }, line: 'l1', from: 2 });
    expect(clocks()[0].filled).toBe(3);
    http.verify();
  });
});
