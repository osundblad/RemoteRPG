import { Component, computed, DestroyRef, inject, input } from '@angular/core';
import { MapInfo } from '../../core/models';
import { BoardActions } from '../../pages/board/board-actions';
import { PLACEMENT_KINDS, PLACEMENT_NAMES, PlacementKind } from '../placement-areas';

/**
 * The GM's placement areas of the shown map, in the Map section: where new PCs, NPCs and objects are put. Edit
 * placement areas shows them on the board to drag and resize; Reset puts one back where the board's size puts it; Done
 * (or Escape) hides them again, as does leaving the Map section.
 */
@Component({
  selector: 'app-placement-areas-panel',
  template: `
    <fieldset>
      <legend>Placement areas</legend>
      @if (!actions.editingAreas()) {
        <p class="hint">
          New PCs, NPCs and objects are put in these areas at the edges of the map.
        </p>
        <button type="button" (click)="actions.setEditingAreas(true)">Edit placement areas</button>
      } @else {
        <p class="hint">
          Drag an area on the board to move it, or a corner to resize it. Changes are saved as you
          go.
        </p>
        <ul class="areas">
          @for (area of areas(); track area.kind) {
            <li>
              <span>{{ area.name }}</span>
              <span class="where">{{ area.own ? 'Moved' : 'Default' }}</span>
              <button
                type="button"
                class="small"
                [disabled]="!area.own"
                [attr.aria-label]="'Reset the ' + area.name + ' area'"
                title="Back to the default place and size"
                (click)="actions.resetPlacementArea(area.kind)"
              >
                Reset
              </button>
            </li>
          }
        </ul>
        <button type="button" class="done" (click)="actions.setEditingAreas(false)">Done</button>
      }
    </fieldset>
  `,
  styles: `
    p {
      margin: 0;
    }
    .areas {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .areas li {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
    }
    .where {
      flex: 1;
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .done {
      align-self: flex-end;
    }
  `,
})
export class PlacementAreasPanel {
  readonly map = input.required<MapInfo>();

  /** Shows and hides the areas on the board, and resets them. */
  protected readonly actions = inject(BoardActions);

  /** Each area, and whether the map has its own or uses the default. */
  protected readonly areas = computed(() => {
    const map = this.map();
    const own: Record<PlacementKind, boolean> = {
      pc: !!map.pcArea,
      npc: !!map.npcArea,
      object: !!map.objectArea,
    };
    return PLACEMENT_KINDS.map((kind) => ({ kind, name: PLACEMENT_NAMES[kind], own: own[kind] }));
  });

  constructor() {
    // The areas show only while this part of the Map section does.
    inject(DestroyRef).onDestroy(() => this.actions.setEditingAreas(false));
  }
}
