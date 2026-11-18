import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { BoardStore } from './core/board.store';
import { AdminPage } from './pages/admin-page';
import { AdminUsersPage } from './pages/admin-users-page';
import { BoardPage } from './pages/board-page';
import { GeneratorPage } from './pages/generator-page';
import { GeneratorProjectPage, unsavedTableGuard } from './pages/generator-project-page';
import { HomePage } from './pages/home-page';
import { SettingsPage } from './pages/settings-page';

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

export const routes: Routes = [
  { path: '', component: HomePage },
  { path: 'join/:code', component: HomePage },
  { path: 'board', component: BoardPage, canActivate: [requireLogin] },
  { path: 'admin', component: AdminPage, canActivate: [requireGm] },
  // Admins need not be in a campaign; the server lets only admins see the users.
  { path: 'admin/users', component: AdminUsersPage },
  { path: 'settings', component: SettingsPage, canActivate: [requireLogin] },
  { path: 'generator', component: GeneratorPage, canActivate: [requireGm] },
  {
    path: 'generator/:projectId',
    component: GeneratorProjectPage,
    canActivate: [requireGm],
    canDeactivate: [unsavedTableGuard],
  },
  { path: '**', redirectTo: '' },
];
