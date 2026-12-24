import { InjectionToken } from '@angular/core';

/** The board's page with its drawing library: scripts of their own, fetched when first asked for and kept. */
export function loadBoardPage() {
  return import('./board-page').then((m) => m.BoardPage);
}

/**
 * Starts fetching the board's page before it is opened. Called where the board is about to open (a campaign being
 * joined, made or opened; the board's route being checked), so that its scripts come while the server answers rather
 * than after its answer. A failure says nothing here: the route asks again when it opens the page, and says so.
 */
export const PRELOAD_BOARD_PAGE = new InjectionToken<() => void>('preload board page', {
  providedIn: 'root',
  factory: () => () => void loadBoardPage().catch(() => undefined),
});
