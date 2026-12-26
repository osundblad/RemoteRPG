import { TestBed } from '@angular/core/testing';
import { provideBoardStore } from '../testing/board-store';
import {
  ActivatedRouteSnapshot,
  CanActivateFn,
  convertToParamMap,
  Router,
  RouterStateSnapshot,
} from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import {
  requireAdmin,
  requireAdminOrAsk,
  requireGm,
  requireGmOrAdmin,
  requireLoginForBoard,
  requireSignedIn,
  routes,
  settingsGuard,
} from './app.routes';
import { loadBoardPage, PRELOAD_BOARD_PAGE } from './pages/board-page.loader';
import { unsavedChangesGuard } from './ui/unsaved-drafts';
import { provideApi } from '../testing/api';

import { ServerRole } from './core/models';

async function activate(restored: boolean, isGm: boolean) {
  const parseUrl = vi.fn((url: string) => url);
  TestBed.configureTestingModule({
    providers: [
      ...provideBoardStore({ restore: async () => restored, isGm: () => isGm }),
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

/** Runs {@code guard} for someone in a campaign or not, as a GM or not, whose account has {@code role}. */
async function activateWithRole(
  guard: CanActivateFn,
  restored: boolean,
  isGm: boolean,
  role: ServerRole | null | Error,
) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      ...provideBoardStore({ restore: async () => restored, isGm: () => isGm }),
      { provide: Router, useValue: { parseUrl: (url: string) => url } },
      ...provideApi({
        authStatus: () =>
          role instanceof Error
            ? throwError(() => role)
            : of({ loginRequired: true, canHost: true, email: 'a@b.c', role }),
      }),
    ],
  });
  return TestBed.runInInjectionContext(() =>
    guard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot),
  );
}

describe('Pictures page route guard', () => {
  const activate = (restored: boolean, isGm: boolean, role: ServerRole | null | Error) =>
    activateWithRole(requireGmOrAdmin, restored, isGm, role);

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

describe('Users page route guard', () => {
  const activate = (restored: boolean, isGm: boolean, role: ServerRole | null | Error) =>
    activateWithRole(requireAdminOrAsk, restored, isGm, role);

  it('guards the Users page', () => {
    expect(routes.find((r) => r.path === 'admin/users')?.canActivate).toEqual([requireAdminOrAsk]);
  });

  it('allows an admin or superadmin, in a campaign or not', async () => {
    expect(await activate(false, false, 'ADMIN')).toBe(true);
    expect(await activate(true, false, 'SUPERADMIN')).toBe(true);
  });

  it('asks anyone else to sign in or says why not, also in a campaign or with the server away', async () => {
    expect(await activate(false, false, null)).toBe('/users');
    expect(await activate(true, true, 'USER')).toBe('/users');
    expect(await activate(true, false, new Error('offline'))).toBe('/users');
  });
});

describe('All campaigns route guard', () => {
  const activate = (restored: boolean, isGm: boolean, role: ServerRole | null | Error) =>
    activateWithRole(requireAdmin, restored, isGm, role);

  it('guards the All campaigns page', () => {
    expect(routes.find((r) => r.path === 'admin')?.canActivate).toEqual([requireAdmin]);
  });

  it('allows an admin or superadmin, in a campaign or not', async () => {
    expect(await activate(false, false, 'ADMIN')).toBe(true);
    expect(await activate(true, false, 'SUPERADMIN')).toBe(true);
  });

  it('sends a GM or anyone else who is no admin back to the board, or home when in no campaign', async () => {
    expect(await activate(true, true, 'USER')).toBe('/board');
    expect(await activate(true, false, null)).toBe('/board');
    expect(await activate(false, false, 'PENDING')).toBe('/');
    expect(await activate(false, false, new Error('offline'))).toBe('/');
  });
});

describe('image library route guard', () => {
  async function activate(inCampaign: boolean, email: string | null | Error) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        ...provideBoardStore({ restore: async () => inCampaign }),
        { provide: Router, useValue: { parseUrl: (url: string) => url } },
        ...provideApi({
          authStatus: () =>
            email instanceof Error
              ? throwError(() => email)
              : of({ loginRequired: true, canHost: false, email }),
        }),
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

describe('route guards together', () => {
  it('ask the server who is signed in once, however many of them run', async () => {
    const authStatus = vi.fn(() =>
      of({ loginRequired: true, canHost: true, email: 'a@b.c', role: 'ADMIN' as const }),
    );
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        ...provideBoardStore({ restore: async () => false, isGm: () => false }),
        { provide: Router, useValue: { parseUrl: (url: string) => url } },
        ...provideApi({ authStatus }),
      ],
    });
    const run = (guard: CanActivateFn) =>
      TestBed.runInInjectionContext(() =>
        guard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot),
      );

    expect(await run(requireAdmin)).toBe(true);
    expect(await run(requireGmOrAdmin)).toBe(true);
    expect(await run(requireSignedIn)).toBe(true);

    expect(authStatus).toHaveBeenCalledTimes(1);
  });
});

describe('settings route guard', () => {
  async function open(query: Record<string, string>, restored: boolean) {
    const restore = vi.fn(async () => restored);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [...provideBoardStore({ restore })] });
    const route = { queryParamMap: convertToParamMap(query) } as ActivatedRouteSnapshot;
    const allowed = await TestBed.runInInjectionContext(() =>
      settingsGuard(route, {} as RouterStateSnapshot),
    );
    return { allowed, restore };
  }

  it('guards the settings page', () => {
    expect(routes.find((r) => r.path === 'settings')?.canActivate).toEqual([settingsGuard]);
  });

  it("restores the tab's campaign, and opens without one too", async () => {
    expect(await open({}, true)).toEqual({ allowed: true, restore: expect.any(Function) });
    const none = await open({}, false);
    expect(none.allowed).toBe(true);
    expect(none.restore).toHaveBeenCalledOnce();
  });

  it('opened from the home page, leaves the campaign the tab was in alone', async () => {
    const fromHome = await open({ from: 'home' }, true);
    expect(fromHome.allowed).toBe(true);
    expect(fromHome.restore).not.toHaveBeenCalled();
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

describe('page loading', () => {
  it('loads every page but the home page when it is first opened', () => {
    const pages = routes.filter((r) => r.path !== '**');
    const eager = pages.filter((r) => r.component).map((r) => r.path);
    expect(eager).toEqual(['', 'join/:code', 'ways', 'users']);
    expect(pages.filter((r) => !r.component).every((r) => r.loadComponent)).toBe(true);
  });

  it('asks before unsaved changes to a table project are left, as on the campaign page', () => {
    const route = routes.find((r) => r.path === 'generator/:projectId');
    expect(route?.canActivate).toEqual([requireGm]);
    expect(route?.canDeactivate).toEqual([unsavedChangesGuard]);
  });

  it('lets anybody make tokens, and asks before those not saved are left', () => {
    const route = routes.find((r) => r.path === 'tokens');
    expect(route?.canActivate).toBeUndefined();
    expect(route?.canDeactivate).toEqual([unsavedChangesGuard]);
  });

  it('loads the board page with the route', async () => {
    const route = routes.find((r) => r.path === 'board');
    const { BoardPage } = await import('./pages/board-page');
    expect(await route?.loadComponent?.()).toBe(BoardPage);
    expect(await loadBoardPage()).toBe(BoardPage);
    expect(route?.canActivate).toEqual([requireLoginForBoard]);
  });

  describe('the board', () => {
    async function open(restored: boolean) {
      const preload = vi.fn();
      const parseUrl = vi.fn((url: string) => url);
      let fetchingWhenAsked = false;
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          ...provideBoardStore({
            restore: async () => {
              fetchingWhenAsked = preload.mock.calls.length === 1;
              return restored;
            },
          }),
          { provide: Router, useValue: { parseUrl } },
          { provide: PRELOAD_BOARD_PAGE, useValue: preload },
        ],
      });
      const result = await TestBed.runInInjectionContext(() =>
        requireLoginForBoard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot),
      );
      return { result, preload, fetchingWhenAsked };
    }

    it('has its page fetched while the server is asked whose tab this is, and opens for someone in a campaign', async () => {
      const { result, preload, fetchingWhenAsked } = await open(true);

      expect(result).toBe(true);
      expect(fetchingWhenAsked).toBe(true);
      expect(preload).toHaveBeenCalledOnce();
    });

    it('sends a visitor without a session home, as every page of a campaign does', async () => {
      expect((await open(false)).result).toBe('/');
    });

    it('fetches its page without a word when that fails: the route says so when it opens the page', () => {
      TestBed.resetTestingModule();

      expect(() => TestBed.inject(PRELOAD_BOARD_PAGE)()).not.toThrow();
    });
  });
});
