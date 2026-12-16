import { Component, inject, input, signal } from '@angular/core';
import { MapExportOptions, MapInfo } from '../../core/models';
import { BoardActions } from '../../pages/board/board-actions';
import { MapExportDialog } from '../map-export-dialog';
import { MAP_FOLDS_KEY, SheetSection } from './sheet-section';

/** Export of the shown map, last in the Map section and folded, as it is seldom needed. */
@Component({
  selector: 'app-map-files-panel',
  imports: [MapExportDialog, SheetSection],
  template: `
    <app-sheet-section
      role="group"
      aria-label="Map file"
      heading="Map file"
      rememberAs="file"
      [rememberIn]="foldsKey"
      startFolded
    >
      <button
        type="button"
        title="Download the map as a file, for another campaign or virtual tabletop"
        [disabled]="exporting()"
        (click)="asking.set(true)"
      >
        {{ exporting() ? 'Exporting...' : 'Export map...' }}
      </button>
    </app-sheet-section>
    @if (asking()) {
      <app-map-export-dialog
        [map]="map()"
        (confirmed)="exportMap($event)"
        (cancelled)="asking.set(false)"
      />
    }
  `,
  styles: `
    app-sheet-section {
      --section-gap: var(--space-sm);
    }
  `,
})
export class MapFilesPanel {
  private readonly actions = inject(BoardActions);
  readonly map = input.required<MapInfo>();
  protected readonly foldsKey = MAP_FOLDS_KEY;
  protected readonly asking = signal(false);
  protected readonly exporting = signal(false);

  protected async exportMap(options: MapExportOptions): Promise<void> {
    this.asking.set(false);
    this.exporting.set(true);
    try {
      await this.actions.exportMap(this.map().id, options);
    } finally {
      this.exporting.set(false);
    }
  }
}
