import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, Observable } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { BoardStore } from '../board.store';
import { BoardState } from '../board-state';
import { NO_TIME } from '../game-time';
import { GameTime } from '../models';
import { TimeCommands } from './time-commands';

function setup() {
  let board = { settings: { playersDraw: true } } as unknown as BoardState;
  const store = {
    requireSessionId: () => 's1',
    updateBoard: vi.fn((change: (b: BoardState) => BoardState) => (board = change(board))),
    saveInCampaign: async <T>(save: () => Observable<T>, show: (saved: T) => void) => {
      const saved = await firstValueFrom(save());
      show(saved);
      return saved;
    },
  };
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: BoardStore, useValue: store },
    ],
  });
  return {
    commands: TestBed.inject(TimeCommands),
    http: TestBed.inject(HttpTestingController),
    board: () => board,
  };
}

describe('TimeCommands', () => {
  it('saves how the time is kept and shows what the server stored at once, keeping the other settings', async () => {
    const { commands, http, board } = setup();
    const asked: GameTime = { ...NO_TIME, kept: true, now: 100 };
    const stored: GameTime = { ...asked, roundSeconds: 6 };

    const saved = commands.saveTime(asked);
    const request = http.expectOne('/api/sessions/s1/time');
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual(asked);
    request.flush(stored);

    expect(await saved).toEqual(stored);
    expect(board().settings).toEqual({ playersDraw: true, time: stored });
  });

  it('moves the time by seconds or to a time, and takes a move back', async () => {
    const { commands, http } = setup();

    const by = commands.moveTime({ seconds: 3600 });
    const move = http.expectOne('/api/sessions/s1/time/move');
    expect(move.request.method).toBe('POST');
    expect(move.request.body).toEqual({ seconds: 3600 });
    move.flush({ undoId: 'u1', from: 0, to: 3600 });
    expect(await by).toEqual({ undoId: 'u1', from: 0, to: 3600 });

    void commands.moveTime({ to: 500 });
    expect(http.expectOne('/api/sessions/s1/time/move').request.body).toEqual({ to: 500 });

    void commands.undoTimeMove('u1');
    const undo = http.expectOne('/api/sessions/s1/time/undo');
    expect(undo.request.body).toEqual({ undoId: 'u1' });
  });

  it("lights a new light in place of a token's burnt out one", () => {
    const { commands, http } = setup();

    void commands.relight('t1');

    const request = http.expectOne('/api/sessions/s1/tokens/t1/light/new');
    expect(request.request.method).toBe('POST');
  });
});
