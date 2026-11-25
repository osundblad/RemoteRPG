import { Component, inject, input, signal } from '@angular/core';
import { MapExportOptions, MapInfo } from '../../core/models';
import { BoardActions } from '../../pages/board/board-actions';
import { MapExportDialog } from '../map-export-dialog';

/** The GM's export of the shown map as a file, and import of such a file as a new map, last in the Map section. */
@Component({
  selector: 'app-map-files-panel',
  imports: [MapExportDialog],
  template: `
    <fieldset>
      <legend>Export and import</legend>
      <button
        type="button"
        title="Download the map as a file, for another campaign or virtual tabletop"
        [disabled]="exporting()"
        (click)="asking.set(true)"
      >
        {{ exporting() ? 'Exporting...' : 'Export map...' }}
      </button>
      @if (asking()) {
        <app-map-export-dialog
          [map]="map()"
          (confirmed)="exportMap($event)"
          (cancelled)="asking.set(false)"
        />
      }
      <button
        type="button"
        title="Add a map exported from RemoteRPG (.rrpgmap.zip) as a new map, hidden from the players"
        [disabled]="importing()"
        (click)="file.click()"
      >
        {{ importing() ? 'Importing...' : 'Import map...' }}
      </button>
      <input
        #file
        type="file"
        hidden
        accept=".zip,application/zip"
        aria-label="Map file"
        (change)="onFile($event)"
      />
    </fieldset>
  `,
})
export class MapFilesPanel {
  private readonly actions = inject(BoardActions);

  /** The map being shown. */
  readonly map = input.required<MapInfo>();

  /** Whether the dialog asking how to export is open. */
  protected readonly asking = signal(false);
  protected readonly exporting = signal(false);
  protected readonly importing = signal(false);

  protected async exportMap(options: MapExportOptions): Promise<void> {
    this.asking.set(false);
    this.exporting.set(true);
    try {
      await this.actions.exportMap(this.map().id, options);
    } finally {
      this.exporting.set(false);
    }
  }

  protected async onFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // so the same file can be chosen again
    if (!file) {
      return;
    }
    this.importing.set(true);
    try {
      await this.actions.importMap(file);
    } finally {
      this.importing.set(false);
    }
  }
}
