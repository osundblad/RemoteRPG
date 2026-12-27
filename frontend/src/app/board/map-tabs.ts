import { RRPG_MAP_ACCEPT, VTT_MAP_ACCEPT } from './map-file-kind';
import { Component, ElementRef, inject, input, output, signal, viewChild } from '@angular/core';
import { MapInfo, NewTravelMap, VttImportOptions } from '../core/models';
import { NewTravelMapDialog } from '../travel/new-travel-map-dialog';
import { FileButton } from '../ui/file-button';
import { Icon } from '../ui/icon';
import { Menu, MenuItem } from '../ui/menu';
import { moveItem, ReorderRow, RowReorder } from '../ui/row-reorder';
import { VttImportDialog } from './vtt-import-dialog';
import { LimitsService } from '../core/limits';

/**
 * Tabs for switching between the maps of the campaign. The game master also gets an eye per tab that shows or hides
 * the map for the players (as an eye marks what is hidden from them elsewhere), a plus menu for creating maps, a delete button, and double-click renames. The GM
 * moves a tab by dragging it onto another one, or with Alt+Left/Right while it has focus.
 */
@Component({
  selector: 'app-map-tabs',
  imports: [FileButton, Icon, Menu, MenuItem, NewTravelMapDialog, ReorderRow, VttImportDialog],
  template: `
    <div class="bar">
      <div class="strip" role="tablist" aria-label="Maps">
        @for (map of maps(); track map.id; let i = $index) {
          <div
            #tab
            class="tab"
            role="presentation"
            [appReorderRow]="reorder"
            [reorderIndex]="i"
            [reorderCount]="maps().length"
            [class.active]="map.id === activeId()"
            [class.hidden-map]="isGm() && !map.revealed"
            [class.pinged]="pinged().has(map.id)"
            [attr.draggable]="movable(map) ? 'true' : null"
            (dragstart)="dragStart($event, map, i, tab)"
            (dragend)="reorder.end()"
          >
            @if (pinged().get(map.id); as color) {
              <span class="ping" [style.background]="color" title="Someone pinged this map"></span>
            }
            @if (editing() === map.id) {
              <input
                #rename
                class="rename"
                type="text"
                [attr.maxlength]="limits().mapNameLength"
                [value]="map.name"
                [attr.aria-label]="'Name of ' + map.name"
                (keydown.enter)="commitRename(map, rename.value)"
                (keydown.escape)="editing.set(null)"
                (blur)="commitRename(map, rename.value)"
              />
            } @else {
              <button
                type="button"
                class="name ellipsis"
                role="tab"
                [attr.aria-selected]="map.id === activeId()"
                data-reorder-handle
                [title]="
                  isGm()
                    ? map.name + ' — double-click or F2 to rename; drag, or Alt+arrow keys, to move'
                    : map.name
                "
                (click)="selected.emit(map.id)"
                (dblclick)="startRename(map)"
                (keydown.f2)="startRename(map)"
                (keydown)="isGm() && reorder.key($event, i, maps().length)"
              >
                {{ map.name }}
              </button>
              @if (map.kind === 'TRAVEL') {
                <app-icon class="travel" name="hex-flat" [size]="14" title="Travel map" />
              }
            }
            @if (isGm()) {
              <!-- After the name, away from where a click switches maps: a slip here shows players a secret map. -->
              <button
                type="button"
                class="icon reveal"
                [class.off]="!map.revealed"
                [attr.aria-pressed]="map.revealed"
                [attr.aria-label]="'Show ' + map.name + ' to players'"
                [title]="
                  map.revealed
                    ? 'Visible to players: click to hide this map from them'
                    : 'Hidden from players: click to show them this map'
                "
                (click)="revealedChange.emit({ id: map.id, revealed: !map.revealed })"
              >
                <app-icon [name]="map.revealed ? 'eye' : 'eye-off'" [size]="16" />
              </button>
            }
            @if (isGm() && maps().length > 1) {
              <button
                type="button"
                class="trash"
                [attr.aria-label]="'Delete map ' + map.name"
                [title]="'Delete map ' + map.name"
                (click)="removeRequested.emit(map)"
              >
                <app-icon name="trash" [size]="16" />
              </button>
            }
          </div>
        }
      </div>
      @if (isGm()) {
        <app-menu class="add-map" label="Add map" icon="plus" title="Add map" [iconOnly]="true">
          <button appMenuItem (click)="added.emit()">Blank map</button>
          @if (mayTravel()) {
            <button
              appMenuItem
              title="A land of hexes that the whole party travels over as one"
              (click)="asksTravel.set(true)"
            >
              Travel map...
            </button>
          }
          <button
            appMenuItem
            appFileButton
            [accept]="rrpgAccept"
            fileInputName="mapArchive"
            [disabled]="importing()"
            [title]="importing() ? importingTitle : 'A map exported from RemoteRPG (.rrpgmap.zip)'"
            (picked)="onMapFile($event)"
          >
            Import RemoteRPG map...
          </button>
          <button
            appMenuItem
            appFileButton
            [accept]="vttAccept"
            fileInputName="vttFile"
            [disabled]="importing()"
            [title]="
              importing()
                ? importingTitle
                : 'A map in the Universal VTT format: .dd2vtt, .df2vtt, .uvtt, or a zip with one'
            "
            (picked)="onVttFile($event)"
          >
            Import DD2VTT map...
          </button>
        </app-menu>
      }
    </div>
    @if (asksTravel()) {
      <app-new-travel-map-dialog
        (confirmed)="confirmTravel($event)"
        (canceled)="asksTravel.set(false)"
      />
    }
    @if (vttFile(); as file) {
      <app-vtt-import-dialog
        [fileName]="file.name"
        (confirmed)="confirmVtt(file, $event)"
        (canceled)="vttFile.set(null)"
      />
    }
  `,
  styles: `
    :host {
      display: block;
      background: var(--bg);
      padding: var(--space-xs) var(--space-md) 0;
      border-bottom: 1px solid var(--tint);
    }
    .bar {
      display: flex;
      align-items: flex-end;
      gap: var(--space-xs);
    }
    /* Room at the ends for the line that marks where a dragged tab would land, which the scrolling would cut off. */
    .strip {
      flex: 1;
      min-width: 0;
      display: flex;
      align-items: flex-end;
      gap: var(--space-xs);
      padding: 0 2px;
      overflow-x: auto;
    }
    .tab {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      padding: var(--space-xs) var(--space-sm);
      background: var(--panel);
      border: 1px solid var(--tint);
      border-bottom: none;
      border-radius: var(--radius) var(--radius) 0 0;
      color: var(--muted);
      white-space: nowrap;
    }
    /* Underlined with a gradient, as the box shadow marks where a dragged tab would land. */
    .tab.active {
      background: linear-gradient(var(--accent), var(--accent)) bottom / 100% 2px no-repeat
        var(--field);
      color: var(--text);
    }
    /* Someone pinged the map: an edge as strong as a field's, beside the blinking dot in the pinger's color. */
    .tab.pinged {
      border-color: var(--field-border);
    }
    .tab[draggable='true'] {
      cursor: grab;
    }
    .ping {
      width: 0.55rem;
      height: 0.55rem;
      border-radius: 50%;
      animation: ping-blink 0.7s ease-in-out infinite alternate;
    }
    @keyframes ping-blink {
      from {
        opacity: 1;
        transform: scale(1.15);
      }
      to {
        opacity: 0.35;
        transform: scale(0.8);
      }
    }
    .tab.hidden-map .name {
      font-style: italic;
      opacity: 0.7;
    }
    .name,
    .trash {
      background: none;
      border: none;
      padding: var(--space-2xs) var(--space-xs);
    }
    /* A long name is cut short so the tab stays a tab; its tooltip has all of it. */
    .name {
      color: inherit;
      max-width: 14rem;
    }
    /* The + after the tabs, in the middle of their height. */
    .add-map {
      flex: none;
      align-self: center;
    }
    /*
     * Shown to the players is the usual case, a quiet open eye; hidden is the one to notice, a crossed-out eye in the
     * warning color.
     */
    .reveal {
      padding: var(--space-2xs);
      border-color: transparent;
      background: none;
      color: var(--muted);
    }
    .reveal.off {
      color: var(--warning);
    }
    .travel {
      flex: none;
      color: var(--muted);
    }
    .rename {
      padding: var(--space-2xs) var(--space-xs);
      width: 9rem;
    }
  `,
})
export class MapTabs {
  protected readonly limits = inject(LimitsService).limits;
  protected readonly rrpgAccept = RRPG_MAP_ACCEPT;
  protected readonly vttAccept = VTT_MAP_ACCEPT;
  readonly maps = input.required<readonly MapInfo[]>();
  readonly activeId = input<string | null>(null);
  readonly isGm = input(false);
  /** Maps someone pinged lately while another map was shown, with the pinger's color. */
  readonly pinged = input<ReadonlyMap<string, string>>(new Map());
  /** A map file is being imported: the + menu takes no other until it is done. */
  readonly importing = input(false);

  readonly selected = output<string>();
  readonly revealedChange = output<{ id: string; revealed: boolean }>();
  /** GM only: Blank map in the + menu, for a new empty map. */
  readonly added = output<void>();
  /** Whether the campaign has travel maps among its tools, so that the GM may make one. */
  readonly mayTravel = input(false);
  /** GM only: a travel map to make, as asked for in its dialog. */
  readonly travelAdded = output<{ name: string; travel: NewTravelMap }>();
  /** GM only: a map file exported from RemoteRPG, chosen in the + menu, to become a new map. */
  readonly importMap = output<File>();
  /** GM only: a Universal VTT file and how to take it, asked about after the + menu, to become a new map. */
  readonly importVtt = output<{ file: File; options: VttImportOptions }>();
  readonly renamed = output<{ id: string; name: string }>();
  readonly removeRequested = output<MapInfo>();
  /** GM only: the tabs were put in a new order; lists every map id, the leftmost first. */
  readonly reordered = output<string[]>();

  protected readonly editing = signal<string | null>(null);
  /** Whether the dialog for a new travel map is open. */
  protected readonly asksTravel = signal(false);
  protected readonly importingTitle = 'A map is being imported: wait for it first';
  /** The Universal VTT file being asked about, before it is imported. */
  protected readonly vttFile = signal<File | null>(null);
  /** The GM drags the tabs, or moves the focused one with Alt+Left/Right. */
  protected readonly reorder = new RowReorder(
    'application/x-rrpg-map-tab',
    (from, to) =>
      this.reordered.emit(
        moveItem(
          this.maps().map((m) => m.id),
          from,
          to,
        ),
      ),
    'horizontal',
  );
  private readonly renameInput = viewChild<ElementRef<HTMLInputElement>>('rename');

  protected onMapFile(files: File[]): void {
    if (files[0]) this.importMap.emit(files[0]);
  }

  protected onVttFile(files: File[]): void {
    if (files[0]) this.vttFile.set(files[0]);
  }

  protected confirmTravel(wanted: { name: string; travel: NewTravelMap }): void {
    this.asksTravel.set(false);
    this.travelAdded.emit(wanted);
  }

  protected confirmVtt(file: File, options: VttImportOptions): void {
    this.vttFile.set(null);
    this.importVtt.emit({ file, options });
  }

  /** The GM moves a tab, except while renaming it. */
  protected movable(map: MapInfo): boolean {
    return this.isGm() && this.editing() !== map.id;
  }

  protected dragStart(event: DragEvent, map: MapInfo, index: number, tab: HTMLElement): void {
    if (this.movable(map)) {
      this.reorder.start(event, index, tab);
    }
  }

  protected startRename(map: MapInfo): void {
    if (!this.isGm()) {
      return;
    }
    this.editing.set(map.id);
    // The input only exists after the next render.
    setTimeout(() => {
      const input = this.renameInput()?.nativeElement;
      input?.focus();
      input?.select();
    });
  }

  protected commitRename(map: MapInfo, value: string): void {
    if (this.editing() !== map.id) {
      return; // Enter already committed; the blur that follows removing the input is ignored
    }
    this.editing.set(null);
    const name = value.trim();
    if (name && name !== map.name) {
      this.renamed.emit({ id: map.id, name });
    }
  }
}
