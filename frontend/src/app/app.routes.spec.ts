import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { requireGm } from './app.routes';
import { BoardStore } from './core/board.store';

async function activate(restored: boolean, isGm: boolean) {
  const parseUrl = vi.fn((url: string) => url);
  TestBed.configureTestingModule({
    providers: [
      { provide: BoardStore, useValue: { restore: async () => restored, isGm: () => isGm } },
      { provide: Router, useValue: { parseUrl } },
    ],
  });
  const result = await TestBed.runInInjectionContext(() =>
    requireGm({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot),
  );
  return { result, parseUrl };
}

describe('admin route guard', () => {
  it('allows a game master', async () => {
    expect((await activate(true, true)).result).toBe(true);
  });

  it('sends a signed-in player back to the board', async () => {
    expect((await activate(true, false)).result).toBe('/board');
  });

  it('sends a visitor without a session home', async () => {
    expect((await activate(false, false)).result).toBe('/');
  });
});
