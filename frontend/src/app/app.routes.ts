import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { BoardStore } from './core/board.store';
import { BoardPage } from './pages/board-page';
import { HomePage } from './pages/home-page';

const requireLogin: CanActivateFn = async () => {
  const store = inject(BoardStore);
  const router = inject(Router);
  return (await store.restore()) || router.parseUrl('/');
};

export const routes: Routes = [
  { path: '', component: HomePage },
  { path: 'join/:code', component: HomePage },
  { path: 'board', component: BoardPage, canActivate: [requireLogin] },
  { path: '**', redirectTo: '' },
];
