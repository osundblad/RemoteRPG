import { computed, inject, Injectable, linkedSignal } from '@angular/core';
import { BoardStore } from '../../core/board.store';

/**
 * What is selected on the board, on the map shown: one PC/NPC, or one or more objects (the GM picks several with
 * Ctrl/Cmd+click or a box on the map, Shift+drag or Ctrl/Cmd+drag, or in the object list). Provided by the board page.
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
  /**
   * The primary selected object, the one picked last: its card and editor show, and it turns. Tokens and objects are
   * never selected together.
   */
  readonly selectedObjectId = linkedSignal<unknown, string | null>({
    source: this.shown,
    computation: () => null,
  });
  /** Every selected object, the primary one included; empty while a token, or nothing, is selected. */
  readonly selectedObjectIds = linkedSignal<unknown, ReadonlySet<string>>({
    source: this.shown,
    computation: () => new Set<string>(),
  });

  readonly selectedToken = computed(() => {
    const id = this.selectedId();
    return this.store.activeMap()?.tokens.find((t) => t.id === id) ?? null;
  });

  readonly selectedObject = computed(() => {
    const id = this.selectedObjectId();
    return this.store.activeMap()?.objects.find((o) => o.id === id) ?? null;
  });

  /** The selected objects still on the map, bottom first (as the map keeps them). */
  readonly selectedObjects = computed(() => {
    const ids = this.selectedObjectIds();
    return (this.store.activeMap()?.objects ?? []).filter((o) => ids.has(o.id));
  });

  selectToken(id: string | null): void {
    this.selectedId.set(id);
    this.selectedObjectId.set(null);
    this.selectedObjectIds.set(new Set());
  }

  /** Selects just this object; null clears the selection. */
  selectObject(id: string | null): void {
    this.selectedObjectId.set(id);
    this.selectedObjectIds.set(new Set(id ? [id] : []));
    this.selectedId.set(null);
  }

  /**
   * Adds the object to the selection, as the primary one, or takes it away (Ctrl/Cmd+click); taking away the primary
   * one makes the one picked before it primary.
   */
  toggleObject(id: string): void {
    const ids = new Set(this.selectedObjectIds());
    if (ids.delete(id)) {
      const primary = this.selectedObjectId();
      this.selectedObjectId.set(primary === id ? ([...ids].at(-1) ?? null) : primary);
    } else {
      ids.add(id);
      this.selectedObjectId.set(id);
    }
    this.selectedObjectIds.set(ids);
    this.selectedId.set(null);
  }

  /**
   * Selects these objects (a box drawn on the map, a range in the list), the last one primary; with {@code add}, along
   * with those already selected. None, without {@code add}, clears the selection.
   */
  selectObjects(ids: readonly string[], add = false): void {
    const kept = add ? [...this.selectedObjectIds()] : [];
    const all = new Set([...kept, ...ids]);
    this.selectedObjectIds.set(all);
    this.selectedObjectId.set(ids.at(-1) ?? (add ? this.selectedObjectId() : null));
    this.selectedId.set(null);
  }
}
