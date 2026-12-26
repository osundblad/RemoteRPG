import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { expect, it, vi } from 'vitest';
import { BoardStore } from '../board.store';
import { JourneyCommands } from './journey-commands';

function setup() {
  const store = { requireSessionId: () => 's1', sendToMap: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: BoardStore, useValue: store },
    ],
  });
  return {
    store,
    commands: TestBed.inject(JourneyCommands),
    http: TestBed.inject(HttpTestingController),
  };
}

it('starts a journey, goes on, halts it and takes it back', async () => {
  const { commands, http } = setup();
  const base = '/api/sessions/s1/maps/m1/journeys';
  const started = commands.start('m1', [1, 2], 'BOAT');
  const request = http.expectOne(base);
  expect(request.request.body).toEqual({ hexes: [1, 2], way: 'BOAT' });
  request.flush({ id: 'j1' });
  expect(await started).toEqual({ id: 'j1' });
  for (const what of ['on', 'halt', 'undo'] as const) {
    const done = commands[what]('m1', 'j1');
    http.expectOne({ method: 'POST', url: `${base}/j1/${what}` }).flush(null);
    await done;
  }
});

it('sends what a player suggests, and takes it away', () => {
  const { commands, store } = setup();
  commands.suggest('m1', [3], 'FOOT');
  expect(store.sendToMap).toHaveBeenCalledWith('travel/suggest', { hexes: [3], way: 'FOOT' }, 'm1');
  commands.dismiss('m1');
  expect(store.sendToMap).toHaveBeenCalledWith('travel/dismiss', { participantId: null }, 'm1');
  commands.dismiss('m1', 'p1');
  expect(store.sendToMap).toHaveBeenLastCalledWith('travel/dismiss', { participantId: 'p1' }, 'm1');
});
