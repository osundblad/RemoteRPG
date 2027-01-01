import { inject, Injectable } from '@angular/core';
import { BoardStore } from '../board.store';
import { withFloors } from '../board-state';
import { Floor } from '../models';

/** GM: floors on the shown map. Changes show at once; a new floor when the server has it. */
@Injectable({ providedIn: 'root' })
export class FloorCommands {
  private readonly store = inject(BoardStore);

  /** Lays a floor on top of the others, on the shown map or the one given (shown when its texture was begun). */
  addFloor(floor: Omit<Floor, 'stackOrder'>, mapId = this.store.activeMap()?.id): void {
    this.store.sendToMap('floor/add', floor, mapId);
  }

  /** Changes everything about a floor but its place in the stack; of the shown map unless told otherwise. */
  updateFloor(floor: Floor, mapId = this.store.activeMap()?.id): void {
    this.change((floors) => floors.map((f) => (f.id === floor.id ? floor : f)), mapId);
    const { stackOrder: _stackOrder, ...values } = floor;
    this.store.sendToMap('floor/update', values, mapId);
  }

  /** Restacks the shown map's floors; {@code topFirst} lists every one, the top one first. */
  reorderFloors(topFirst: string[]): void {
    const place = new Map(topFirst.map((id, i) => [id, topFirst.length - i]));
    this.change((floors) =>
      floors.map((f) => ({ ...f, stackOrder: place.get(f.id) ?? f.stackOrder })),
    );
    this.store.sendToMap('floor/reorder', { floorIds: topFirst });
  }

  removeFloor(floorId: string, undoId: string | null = null): void {
    this.change((floors) => floors.filter((f) => f.id !== floorId));
    this.store.sendToMap('floor/remove', { floorId, undoId });
  }

  private change(change: (floors: Floor[]) => Floor[], mapId = this.store.activeMap()?.id): void {
    if (mapId) {
      this.store.updateBoard((board) => withFloors(board, mapId, change));
    }
  }
}
