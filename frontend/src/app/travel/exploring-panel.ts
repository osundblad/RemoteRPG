import { Component, inject } from '@angular/core';
import { MAP_FOLDS_KEY, SheetSection } from '../board/panels/sheet-section';
import { BoardTravel } from '../pages/board/board-travel';
import { SegmentedControl, SegmentOption } from '../ui/segmented-control';

/** GM: how far around a party the travel map shown is explored, in the Map section. */
@Component({
  selector: 'app-exploring-panel',
  imports: [SegmentedControl, SheetSection],
  template: `
    @if (travel.travel(); as map) {
      <app-sheet-section
        role="group"
        aria-label="Exploring"
        heading="Exploring"
        rememberAs="exploring"
        [rememberIn]="foldsKey"
      >
        <div class="field">
          <span>Hexes explored around a party</span>
          <app-segmented-control
            label="Hexes explored around a party"
            [options]="distances"
            [value]="map.rules?.exploredAround ?? 1"
            (picked)="travel.setExploredAround($event)"
          />
        </div>
      </app-sheet-section>
    }
  `,
  styles: `
    app-sheet-section {
      --section-gap: var(--space-sm);
    }
  `,
})
export class ExploringPanel {
  protected readonly travel = inject(BoardTravel);
  protected readonly foldsKey = MAP_FOLDS_KEY;
  protected readonly distances: readonly SegmentOption<number>[] = [0, 1, 2, 3, 4, 5].map(
    (hexes) => ({
      value: hexes,
      label: hexes === 1 ? '1 hex' : `${hexes} hexes`,
      text: `${hexes}`,
      title: hexes ? `A party sees ${hexes} away` : 'Only the hex a party comes to',
    }),
  );
}
