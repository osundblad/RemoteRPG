import { Component, computed, DestroyRef, effect, inject, input, viewChild } from '@angular/core';
import { MapInfo } from '../../core/models';
import { BoardActions } from '../../pages/board/board-actions';
import { PLACEMENT_KINDS, PLACEMENT_NAMES, PlacementKind } from '../placement-areas';
import { MAP_FOLDS_KEY, SheetSection } from './sheet-section';

/**
 * The GM's placement areas of the shown map, in the Map section: where new PCs, NPCs and objects are put. Edit
 * placement areas shows them on the board to drag and resize; Reset puts one back where the board's size puts it; Done
 * (or Escape) hides them again, as do folding this part and leaving the Map section.
 */
@Component({
  selector: 'app-placement-areas-panel',
  imports: [SheetSection],
  template: `
    <app-sheet-section
      role="group"
      aria-label="Placement areas"
      heading="Placement areas"
      [summary]="summary()"
      rememberAs="placement"
      [rememberIn]="foldsKey"
      startFolded
    >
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
        <ul class="plain-list areas">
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
    </app-sheet-section>
  `,
  styles: `
    app-sheet-section {
      --section-gap: var(--space-sm);
    }
    p {
      margin: 0;
    }
    .areas {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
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
  /** Where the Map section remembers its folded parts. */
  protected readonly foldsKey = MAP_FOLDS_KEY;
  private readonly section = viewChild.required(SheetSection);

  /** The areas folded: being edited, all where the board's size puts them, or some moved. */
  protected readonly summary = computed(() =>
    this.actions.editingAreas()
      ? 'editing'
      : this.areas().some((area) => area.own)
        ? 'moved'
        : 'default',
  );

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
    // The areas show only while this part of the Map section does: not once it is folded, nor once the section is left.
    inject(DestroyRef).onDestroy(() => this.actions.setEditingAreas(false));
    effect(() => {
      if (this.section().folded() && this.actions.editingAreas()) {
        this.actions.setEditingAreas(false);
      }
    });
  }
}
