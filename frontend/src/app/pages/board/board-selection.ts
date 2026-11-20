import { computed, inject, Injectable, linkedSignal } from '@angular/core';
import { BoardStore } from '../../core/board.store';

/**
 * What is selected on the board: one PC/NPC or one object at a time, on the map shown. Provided by the board page.
 *
 * What is selected on one map means nothing on another, and a token selected in one view may not exist, or not be
 * editable, in the other (the GM's own view and the player view), so showing another map or switching the view clears
 * the selection.
 */
@Injectable()
export class BoardSelection {
  private readonly store = inject(BoardStore);

  /** The map shown and the view it is shown in; the selection is cleared when either changes. */
  private readonly shown = () => [this.store.activeMapId(), this.store.viewAsPlayers()];

  /** The selected PC/NPC's id. */
  readonly selectedId = linkedSignal<unknown, string | null>({
    source: this.shown,
    computation: () => null,
  });
  /** The selected object; only one thing is selected at a time, a token or an object. */
  readonly selectedObjectId = linkedSignal<unknown, string | null>({
    source: this.shown,
    computation: () => null,
  });

  readonly selectedToken = computed(() => {
    const id = this.selectedId();
    return this.store.activeMap()?.tokens.find((t) => t.id === id) ?? null;
  });

  readonly selectedObject = computed(() => {
    const id = this.selectedObjectId();
    return this.store.activeMap()?.objects.find((o) => o.id === id) ?? null;
  });

  selectToken(id: string | null): void {
    this.selectedId.set(id);
    this.selectedObjectId.set(null);
  }

  selectObject(id: string | null): void {
    this.selectedObjectId.set(id);
    this.selectedId.set(null);
  }
}
