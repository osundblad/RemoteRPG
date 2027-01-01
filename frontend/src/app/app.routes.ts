import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { AuthService } from './core/auth.service';
import { BoardStore } from './core/board.store';
import { NEW_PAGE_PER_PARAMS } from './core/new-page-per-params';
import { loadBoardPage, PRELOAD_BOARD_PAGE } from './pages/board-page.loader';
import { HomePage } from './pages/home-page';
import { unsavedChangesGuard } from './ui/unsaved-drafts';

const requireLogin: CanActivateFn = async () => {
  const store = inject(BoardStore);
  const router = inject(Router);
  return (await store.restore()) || router.parseUrl('/');
};

/**
 * {@link requireLogin} for the board: its page is asked for at once, so that its scripts are fetched while the server
 * is asked whose tab this is (a reload of the board), not after it has answered.
 */
export const requireLoginForBoard: CanActivateFn = (route, state) => {
  inject(PRELOAD_BOARD_PAGE)();
  return requireLogin(route, state);
};

/**
 * Settings, the user's own preferences, opens with or without a campaign: in one it shows what is the campaign's too,
 * so the tab's campaign login is restored after a reload. Opened from the home page ({@code ?from=home}) it is not:
 * there it is for no campaign, whatever this tab was in last (the page itself ignores a campaign then).
 */
export const settingsGuard: CanActivateFn = async (route) => {
  if (route.queryParamMap.get('from') !== 'home') {
    await inject(BoardStore).restore();
  }
  return true;
};

export const requireGm: CanActivateFn = async () => {
  const store = inject(BoardStore);
  const router = inject(Router);
  if (!(await store.restore())) {
    return router.parseUrl('/');
  }
  return store.isGm() || router.parseUrl('/board');
};

/** Whether the signed-in account is an admin or superadmin; false when that is not known. */
async function isAdmin(auth: AuthService): Promise<boolean> {
  await auth.load(); // when the server cannot be asked, the status stays unknown: not known to be an admin
  return auth.isAdmin();
}

/**
 * A campaign's Pictures page: for its GM, or for a signed-in admin, who manages every campaign without being in one
 * (see AccessControl.md).
 */
export const requireGmOrAdmin: CanActivateFn = async () => {
  const store = inject(BoardStore);
  const router = inject(Router);
  const auth = inject(AuthService);
  const inCampaign = await store.restore();
  if ((inCampaign && store.isGm()) || (await isAdmin(auth))) {
    return true;
  }
  return router.parseUrl(inCampaign ? '/board' : '/');
};

/**
 * The All campaigns page: for a signed-in admin, whether in a campaign or not (the server lets only admins see every
 * campaign). Anyone else goes back to the board, or home when in no campaign.
 */
export const requireAdmin: CanActivateFn = async () => {
  const store = inject(BoardStore);
  const router = inject(Router);
  const auth = inject(AuthService);
  const inCampaign = await store.restore();
  return (await isAdmin(auth)) || router.parseUrl(inCampaign ? '/board' : '/');
};

/**
 * The Users page: for a signed-in admin, as {@link requireAdmin}, but the messages on Telegram link to it, so anyone
 * else, in a campaign or not, gets the home page as `#/users` opens it: it asks them to sign in, says that only admins
 * get in, or that the server cannot be asked, and goes on to the Users page once an admin is signed in.
 */
export const requireAdminOrAsk: CanActivateFn = async () => {
  const store = inject(BoardStore);
  const router = inject(Router);
  const auth = inject(AuthService);
  await store.restore(); // for the link back to the board
  return (await isAdmin(auth)) || router.parseUrl('/users');
};

/**
 * The image library: for anyone signed in, with an account or in a campaign (the server requires one or the other for
 * everything under /api).
 */
export const requireSignedIn: CanActivateFn = async () => {
  const store = inject(BoardStore);
  const router = inject(Router);
  const auth = inject(AuthService);
  if (await store.restore()) {
    return true;
  }
  await auth.load(); // when the server cannot be asked, the status stays unknown: not known to be signed in
  return auth.signedIn() || router.parseUrl('/');
};

/**
 * Every page but the home page is loaded when it is first opened, so the home page (the first visit, and every
 * player joining) does not download the board, its drawing library and the editors.
 */
export const routes: Routes = [
  { path: '', component: HomePage },
  { path: 'join/:code', component: HomePage },
  // The ways to sign in, opened on the home page: the link in the messages about a change to them
  { path: 'ways', component: HomePage, data: { ways: true } },
  // Who asked for the Users page and is not known to be an admin (requireAdminOrAsk)
  { path: 'users', component: HomePage, data: { users: true } },
  {
    path: 'board',
    loadComponent: loadBoardPage,
    canActivate: [requireLoginForBoard],
  },
  {
    path: 'admin',
    loadComponent: () => import('./pages/admin-page').then((m) => m.AdminPage),
    canActivate: [requireAdmin],
  },
  // A campaign's pictures, for its GM or an admin (who need not be in it); another campaign is another page.
  {
    path: 'admin/pictures/:campaignId',
    loadComponent: () =>
      import('./pages/pictures/campaign-pictures-page').then((m) => m.CampaignPicturesPage),
    canActivate: [requireGmOrAdmin],
    data: NEW_PAGE_PER_PARAMS,
  },
  // Admins need not be in a campaign; the server lets only admins see the users.
  {
    path: 'admin/users',
    loadComponent: () => import('./pages/admin-users-page').then((m) => m.AdminUsersPage),
    canActivate: [requireAdminOrAsk],
  },
  {
    path: 'admin/limits',
    loadComponent: () => import('./pages/limits/limits-page').then((m) => m.LimitsPage),
    canActivate: [requireAdmin],
    canDeactivate: [unsavedChangesGuard],
  },
  {
    path: 'settings',
    loadComponent: () => import('./pages/settings-page').then((m) => m.SettingsPage),
    canActivate: [settingsGuard],
  },
  {
    path: 'campaign',
    loadComponent: () => import('./pages/campaign-page').then((m) => m.CampaignPage),
    canActivate: [requireGm],
    canDeactivate: [unsavedChangesGuard],
  },
  {
    path: 'campaign/sheet-designer',
    loadComponent: () => import('./pages/sheet-designer-page').then((m) => m.SheetDesignerPage),
    canActivate: [requireGm],
    canDeactivate: [unsavedChangesGuard],
  },
  {
    path: 'generator',
    loadComponent: () => import('./pages/generator-page').then((m) => m.GeneratorPage),
    canActivate: [requireGm],
  },
  // Open to everybody: it only draws in the browser and downloads a zip.
  {
    path: 'objects',
    loadComponent: () => import('./pages/object-generator-page').then((m) => m.ObjectGeneratorPage),
  },
  // Open to everybody too: it draws in the browser; opened from a map, its GM makes it that map's background.
  {
    path: 'backgrounds',
    loadComponent: () =>
      import('./pages/background-generator-page').then((m) => m.BackgroundGeneratorPage),
  },
  // Open to everybody too: it cuts tokens out of pictures in the browser.
  {
    path: 'tokens',
    loadComponent: () => import('./pages/token-maker-page').then((m) => m.TokenMakerPage),
    canDeactivate: [unsavedChangesGuard],
  },
  // Open to everybody too: it crops pictures and makes their files smaller in the browser.
  {
    path: 'picture-tool',
    loadComponent: () => import('./pages/picture-tool-page').then((m) => m.PictureToolPage),
    canDeactivate: [unsavedChangesGuard],
  },
  {
    path: 'library',
    loadComponent: () => import('./pages/library-page').then((m) => m.LibraryPage),
    canActivate: [requireSignedIn],
  },
  // Open to everybody: the user guide, which says nothing that is not in the source.
  { path: 'help', loadComponent: () => import('./pages/help-page').then((m) => m.HelpPage) },
  // Open to everybody, as the help is: the step-by-step guides, and one of them.
  {
    path: 'guide',
    loadComponent: () => import('./pages/guides/guides-page').then((m) => m.GuidesPage),
  },
  {
    path: 'guide/:name',
    loadComponent: () => import('./pages/guides/guide-page').then((m) => m.GuidePage),
    // Another guide is another page, opening at its top.
    data: NEW_PAGE_PER_PARAMS,
  },
  // Open to everybody: who made it, and the open source it is made with.
  {
    path: 'feedback',
    loadComponent: () => import('./pages/feedback-page').then((m) => m.FeedbackPage),
  },
  { path: 'about', loadComponent: () => import('./pages/about-page').then((m) => m.AboutPage) },
  // Open to everybody: the terms of use, which people accept by signing in or joining.
  { path: 'terms', loadComponent: () => import('./pages/terms-page').then((m) => m.TermsPage) },
  {
    path: 'generator/:projectId',
    loadComponent: () =>
      import('./pages/generator-project-page').then((m) => m.GeneratorProjectPage),
    canActivate: [requireGm],
    canDeactivate: [unsavedChangesGuard],
    // Another project is another page: the page reads which one once, and keeps the open table's drafts.
    data: NEW_PAGE_PER_PARAMS,
  },
  { path: '**', redirectTo: '' },
];
