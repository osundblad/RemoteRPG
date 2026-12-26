import { inject, Injectable } from '@angular/core';
import { withLand } from '../board-state';
import { BoardStore } from '../board.store';
import { NewTravelMap, TravelHexes } from '../models';

/** GM: travel maps, and the land on them. */
@Injectable({ providedIn: 'root' })
export class TravelCommands {
  private readonly store = inject(BoardStore);

  /** Makes a travel map and shows it here; an empty name gives it one. */
  addTravelMap(name: string, travel: NewTravelMap): void {
    this.store.expectNewMap();
    this.store.send('maps/add', { name, travel });
  }

  /** Gives hexes of a travel map new values, shown here before the server says so. */
  paint(mapId: string, hexes: TravelHexes): void {
    this.store.updateBoard((board) => withLand(board, mapId, hexes));
    this.store.sendToMap('travel/paint', hexes, mapId);
  }
}
