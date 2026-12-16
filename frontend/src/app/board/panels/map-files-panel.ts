import { FileButton } from '../../ui/file-button';
import {
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  model,
  signal,
  untracked,
} from '@angular/core';
import {
  MapExportOptions,
  MapInfo,
  MapState,
  VttImported,
  VttImportOptions,
} from '../../core/models';
import { isHexes } from '../../core/hexes';
import { BoardActions } from '../../pages/board/board-actions';
import { NoticeService } from '../../ui/notices';
import { MapExportDialog } from '../map-export-dialog';
import { isOnlyLight, isOnlyObstacle } from '../object-alpha';
import { VttImportDialog } from '../vtt-import-dialog';
import { MAP_FOLDS_KEY, SheetSection } from './sheet-section';

/**
 * The GM's export of the shown map as a file, import of such a file as a new map, and import of a Universal VTT file
 * (dd2vtt) into the shown map, last in the Map section and folded, as they are seldom needed.
 */
@Component({
  selector: 'app-map-files-panel',
  imports: [FileButton, MapExportDialog, SheetSection, VttImportDialog],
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
      <button
        type="button"
        appFileButton
        accept=".zip,application/zip"
        fileInputName="file"
        title="Add a map exported from RemoteRPG (.rrpgmap.zip) as a new map, hidden from the players"
        [disabled]="importing()"
        (picked)="onFile($event)"
      >
        {{ importing() ? 'Importing...' : 'Import map...' }}
      </button>
      <button
        type="button"
        appFileButton
        accept=".dd2vtt,.df2vtt,.uvtt,.zip,application/zip"
        fileInputName="vttFile"
        title="A map from Dungeondraft or another map maker in the Universal VTT format (.dd2vtt, .df2vtt, .uvtt, or a zip with one): its picture, size, walls, doors, windows and lights, on this map"
        [disabled]="importingVtt()"
        (picked)="onVttFile($event)"
      >
        {{ importingVtt() ? 'Importing...' : 'Import dd2vtt into this map...' }}
      </button>
      <p class="hint">
        Import map... adds a new map. Import dd2vtt into this map... takes a map from Dungeondraft
        or another map maker, and replaces this map's picture, walls, doors and lights.
      </p>
    </app-sheet-section>
    <!-- Out of the fold: a dd2vtt file chosen on the getting-started card is asked about here while it is folded. -->
    @if (asking()) {
      <app-map-export-dialog
        [map]="map()"
        (confirmed)="exportMap($event)"
        (cancelled)="asking.set(false)"
      />
    }
    @if (toImport(); as chosen) {
      <app-vtt-import-dialog
        [fileName]="chosen.file.name"
        [hasPicture]="!!map().mapImageId"
        [hexes]="hexes()"
        [hasWalls]="hasWalls()"
        [hasLights]="hasLights()"
        [hasFloors]="!!map().floors?.length"
        (confirmed)="importVtt(chosen, $event)"
        (cancelled)="toImport.set(null)"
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
  /** What an import brought in, told in a notice. */
  private readonly notices = inject(NoticeService);

  /** The map being shown. */
  readonly map = input.required<
    MapInfo & Partial<Pick<MapState, 'walls' | 'objects' | 'floors'>>
  >();
  /** Where the Map section remembers its folded parts. */
  protected readonly foldsKey = MAP_FOLDS_KEY;
  /** A Universal VTT file chosen elsewhere (the getting-started card); null again once the panel asks about it. */
  readonly vttFile = model<File | null>(null);

  /** Whether the dialog asking how to export is open. */
  protected readonly asking = signal(false);
  protected readonly exporting = signal(false);
  protected readonly importing = signal(false);
  /** A Universal VTT file is being imported. */
  protected readonly importingVtt = signal(false);

  /** Which map is shown: unlike the map itself, the same while things on it change. */
  private readonly mapId = computed(() => this.map().id);
  /** A Universal VTT file chosen to import, and the map it was chosen for, while the dialog asks how. */
  protected readonly toImport = linkedSignal<string, VttChoice | null>({
    source: this.mapId,
    computation: () => null,
  });
  protected readonly hexes = computed(() => isHexes(this.actions.gridShape()));
  /** Whether the map has walls, or objects that are nothing but obstacles. */
  protected readonly hasWalls = computed(
    () => !!this.map().walls?.length || !!this.map().objects?.some(isOnlyObstacle),
  );
  /** Whether the map has objects that are nothing but a light. */
  protected readonly hasLights = computed(() => !!this.map().objects?.some(isOnlyLight));

  constructor() {
    // A file chosen on the getting-started card: asked about here, once, as one chosen with the button.
    effect(() => {
      const file = this.vttFile();
      const mapId = this.mapId();
      // Not while another is being imported, as the button.
      if (file && !this.importingVtt()) {
        untracked(() => {
          this.vttFile.set(null);
          this.toImport.set({ file, mapId });
        });
      }
    });
  }

  protected async exportMap(options: MapExportOptions): Promise<void> {
    this.asking.set(false);
    this.exporting.set(true);
    try {
      await this.actions.exportMap(this.map().id, options);
    } finally {
      this.exporting.set(false);
    }
  }

  protected async onFile(files: File[]): Promise<void> {
    const [file] = files;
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

  protected onVttFile(files: File[]): void {
    const [file] = files;
    if (file) {
      this.toImport.set({ file, mapId: this.mapId() });
    }
  }

  protected async importVtt({ file, mapId }: VttChoice, options: VttImportOptions): Promise<void> {
    this.toImport.set(null);
    this.importingVtt.set(true);
    try {
      const done = await this.actions.importVtt(mapId, file, options);
      if (done) {
        this.notices.success(importedText(done));
      }
    } finally {
      this.importingVtt.set(false);
    }
  }
}

/** A Universal VTT file and the map to import it on. */
interface VttChoice {
  file: File;
  mapId: string;
}

/** What was imported, in words: "Imported 70 walls, 35 obstacles, 8 doors and 17 lights." */
function importedText(done: VttImported): string {
  const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;
  const parts = [
    count(done.walls, 'wall'),
    ...(done.obstacles ? [count(done.obstacles, 'obstacle')] : []),
    count(done.doors, 'door'),
    ...(done.windows ? [count(done.windows, 'window')] : []),
    ...(done.lights ? [count(done.lights, 'light')] : []),
  ];
  const all = `Imported ${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}.`;
  return done.lightsLeftOut
    ? `${all} ${count(done.lightsLeftOut, 'light')} had no place on the map.`
    : all;
}
