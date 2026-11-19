import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { requireGm, requireGmOrAdmin, requireSignedIn, routes } from './app.routes';
import { unsavedChangesGuard } from './ui/unsaved-drafts';
import { ApiService } from './core/api.service';
import { BoardStore } from './core/board.store';
import { ServerRole } from './core/models';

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

describe('Game sessions route guard', () => {
  async function activate(restored: boolean, isGm: boolean, role: ServerRole | null | Error) {
    const parseUrl = vi.fn((url: string) => url);
    TestBed.configureTestingModule({
      providers: [
        { provide: BoardStore, useValue: { restore: async () => restored, isGm: () => isGm } },
        { provide: Router, useValue: { parseUrl } },
        {
          provide: ApiService,
          useValue: {
            authStatus: () =>
              role instanceof Error
                ? throwError(() => role)
                : of({ loginRequired: true, canHost: true, email: 'a@b.c', role }),
          },
        },
      ],
    });
    return TestBed.runInInjectionContext(() =>
      requireGmOrAdmin({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot),
    );
  }

  it('allows a game master', async () => {
    expect(await activate(true, true, null)).toBe(true);
  });

  it('allows an admin or superadmin who is in no campaign', async () => {
    expect(await activate(false, false, 'ADMIN')).toBe(true);
    TestBed.resetTestingModule();
    expect(await activate(false, false, 'SUPERADMIN')).toBe(true);
  });

  it('sends anyone else back', async () => {
    expect(await activate(true, false, 'USER')).toBe('/board');
    TestBed.resetTestingModule();
    expect(await activate(false, false, 'PENDING')).toBe('/');
    TestBed.resetTestingModule();
    expect(await activate(false, false, new Error('offline'))).toBe('/');
  });
});

describe('image library route guard', () => {
  async function activate(inCampaign: boolean, email: string | null | Error) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: BoardStore, useValue: { restore: async () => inCampaign } },
        { provide: Router, useValue: { parseUrl: (url: string) => url } },
        {
          provide: ApiService,
          useValue: {
            authStatus: () =>
              email instanceof Error
                ? throwError(() => email)
                : of({ loginRequired: true, canHost: false, email }),
          },
        },
      ],
    });
    return TestBed.runInInjectionContext(() =>
      requireSignedIn({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot),
    );
  }

  it('lets in someone in a campaign, or signed in with an account', async () => {
    expect(await activate(true, null)).toBe(true);
    expect(await activate(false, 'a@b.c')).toBe(true);
  });

  it('sends anyone else home', async () => {
    expect(await activate(false, null)).toBe('/');
    expect(await activate(false, new Error('offline'))).toBe('/');
  });
});

describe('campaign route', () => {
  it('is for the GM, and asks before unsaved changes are left', () => {
    const route = routes.find((r) => r.path === 'campaign');
    expect(route?.canActivate).toEqual([requireGm]);
    expect(route?.canDeactivate).toEqual([unsavedChangesGuard]);
    expect(route?.loadComponent).toBeDefined();
  });
});
