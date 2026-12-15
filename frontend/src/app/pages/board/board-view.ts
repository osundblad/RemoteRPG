import { inject, Injector } from '@angular/core';
import { Bounds } from '../../board/board-growth';
import { Participant } from '../../core/models';

/**
 * The parts of the board page's own view that the services it provides use: the board's canvas, the tools panel and
 * the page's own dialogs. The board page provides itself as this.
 */
export abstract class BoardView {
  /** The middle of the board's view, where new things are put. */
  abstract viewCenter(): { x: number; y: number };
  /** The part of the map in the window, in map coordinates; null before the board is drawn. */
  abstract viewRect(): { x: number; y: number; width: number; height: number } | null;
  /** Centres the board's view on a point, keeping the zoom. */
  abstract centerOn(x: number, y: number): void;
  /** The area covered by everything on the shown map, for Fit to content. */
  abstract contentBounds(): Bounds | null;
  /** The shown map's background picture size in pixels, for fitting the picture to the grid. */
  abstract pictureSize(): { width: number; height: number } | null;
  /** Shows the Map section of the tools panel, where the GM gives the map room above and below the ground. */
  abstract showMapPanel(): void;
  /** Shows the selected PC/NPC's sheet in the tools panel, its one home. */
  abstract showSheet(): void;
  /** Asks the GM to confirm removing a player from the game. */
  abstract confirmRemoval(participant: Participant): void;
}

/**
 * The board page's view, looked up when it is used rather than when the service asking for it is made: the page makes
 * its services while it is being made itself.
 */
export function lazyBoardView(): () => BoardView {
  const injector = inject(Injector);
  return () => injector.get(BoardView);
}
