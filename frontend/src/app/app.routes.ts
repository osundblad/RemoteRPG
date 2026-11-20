import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './core/api.service';
import { BoardStore } from './core/board.store';
import { AdminPage } from './pages/admin-page';
import { AdminUsersPage } from './pages/admin-users-page';
import { BoardPage } from './pages/board-page';
import { GeneratorPage } from './pages/generator-page';
import { ObjectGeneratorPage } from './pages/object-generator-page';
import { GeneratorProjectPage, unsavedTableGuard } from './pages/generator-project-page';
import { HomePage } from './pages/home-page';
import { LibraryPage } from './pages/library-page';
import { SettingsPage } from './pages/settings-page';
import { unsavedChangesGuard } from './ui/unsaved-drafts';

const requireLogin: CanActivateFn = async () => {
  const store = inject(BoardStore);
  const router = inject(Router);
  return (await store.restore()) || router.parseUrl('/');
};

export const requireGm: CanActivateFn = async () => {
  const store = inject(BoardStore);
  const router = inject(Router);
  if (!(await store.restore())) {
    return router.parseUrl('/');
  }
  return store.isGm() || router.parseUrl('/board');
};

/** Whether the account signed in with Google is an admin or superadmin; false when that is not known. */
async function isAdmin(api: ApiService): Promise<boolean> {
  try {
    const role = (await firstValueFrom(api.authStatus())).role;
    return role === 'ADMIN' || role === 'SUPERADMIN';
  } catch {
    // Not known to be an admin.
    return false;
  }
}

/**
 * The Game sessions page: for a GM (who manages their own campaign there), or for an admin signed in with Google,
 * who manages every campaign without being in one (see AccessControl.md).
 */
export const requireGmOrAdmin: CanActivateFn = async () => {
  const store = inject(BoardStore);
  const router = inject(Router);
  const api = inject(ApiService);
  const inCampaign = await store.restore();
  if ((inCampaign && store.isGm()) || (await isAdmin(api))) {
    return true;
  }
  return router.parseUrl(inCampaign ? '/board' : '/');
};

/**
 * The users page: for an admin signed in with Google, whether in a campaign or not (the server lets only admins see
 * the users). Anyone else goes back to the board, or home when in no campaign.
 */
export const requireAdmin: CanActivateFn = async () => {
  const store = inject(BoardStore);
  const router = inject(Router);
  const api = inject(ApiService);
  const inCampaign = await store.restore();
  return (await isAdmin(api)) || router.parseUrl(inCampaign ? '/board' : '/');
};

/**
 * The image library: for anyone signed in, with an account or in a campaign (the server requires one or the other for
 * everything under /api).
 */
export const requireSignedIn: CanActivateFn = async () => {
  const store = inject(BoardStore);
  const router = inject(Router);
  const api = inject(ApiService);
  if (await store.restore()) {
    return true;
  }
  try {
    if ((await firstValueFrom(api.authStatus())).email) {
      return true;
    }
  } catch {
    // Not known to be signed in.
  }
  return router.parseUrl('/');
};

export const routes: Routes = [
  { path: '', component: HomePage },
  { path: 'join/:code', component: HomePage },
  { path: 'board', component: BoardPage, canActivate: [requireLogin] },
  { path: 'admin', component: AdminPage, canActivate: [requireGmOrAdmin] },
  // Admins need not be in a campaign; the server lets only admins see the users.
  { path: 'admin/users', component: AdminUsersPage, canActivate: [requireAdmin] },
  { path: 'settings', component: SettingsPage, canActivate: [requireLogin] },
  // Loaded when opened: its editors are big and only the GM needs them, now and then.
  {
    path: 'campaign',
    loadComponent: () => import('./pages/campaign-page').then((m) => m.CampaignPage),
    canActivate: [requireGm],
    canDeactivate: [unsavedChangesGuard],
  },
  { path: 'generator', component: GeneratorPage, canActivate: [requireGm] },
  // Open to everybody: it only draws in the browser and downloads a zip.
  { path: 'objects', component: ObjectGeneratorPage },
  { path: 'library', component: LibraryPage, canActivate: [requireSignedIn] },
  // Open to everybody: the user guide, which says nothing that is not in the source. Loaded when opened, as it is long.
  { path: 'help', loadComponent: () => import('./pages/help-page').then((m) => m.HelpPage) },
  {
    path: 'generator/:projectId',
    component: GeneratorProjectPage,
    canActivate: [requireGm],
    canDeactivate: [unsavedTableGuard],
  },
  { path: '**', redirectTo: '' },
];
