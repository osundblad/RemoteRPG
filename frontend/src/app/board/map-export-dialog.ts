import { Component, computed, input, linkedSignal, output, signal } from '@angular/core';
import { isHexes } from '../core/hexes';
import { GridShape, MapExportOptions, MapFileFormat, MapKind } from '../core/models';
import { checkedOf, valueOf } from '../ui/dom-events';
import { Modal, ModalActions } from '../ui/modal';
import { boardSquares, pictureResolutions } from './map-picture';

/** Asks how to export a map: in which format, and with what. */
@Component({
  selector: 'app-map-export-dialog',
  imports: [Modal, ModalActions],
  template: `
    <app-modal [heading]="'Export ' + map().name" (canceled)="canceled.emit()">
      <label class="field"
        >Format
        <select name="format" [value]="format()" (change)="onFormat($event)">
          <option value="rrpg">RemoteRPG (.rrpgmap.zip)</option>
          @if (!travel()) {
            <option value="vtt">Universal VTT (.dd2vtt)</option>
          }
        </select>
      </label>
      @if (travel()) {
        <p class="hint">
          The whole land, to import in another campaign or server. Not which hexes the players have
          explored.
        </p>
      } @else if (format() === 'rrpg') {
        <p class="hint">
          Everything on the map, to import in another campaign or server: also what is hidden,
          secret doors and the notes' GM text. Not the fog the players have explored.
        </p>
        <label class="field check">
          <input type="checkbox" name="npcs" [checked]="npcs()" (change)="npcs.set(on($event))" />
          NPC tokens
        </label>
        <label class="field check">
          <input type="checkbox" name="pcs" [checked]="pcs()" (change)="pcs.set(on($event))" />
          PC tokens
        </label>
        @if (npcs() || pcs()) {
          <p class="hint">Without their character sheets and owners.</p>
        }
      } @else {
        <p class="hint">
          A picture with walls, doors and windows, for other virtual tabletops. Objects become part
          of the picture. Not in the file: tokens, notes, darkness, and which doors are secret or
          open.
        </p>
        @if (hexes()) {
          <p class="hint">Hex maps are written as squares; the format has no hexes.</p>
        }
        <label class="field check">
          <input
            type="checkbox"
            name="hidden"
            [checked]="hidden()"
            (change)="hidden.set(on($event))"
          />
          Hidden objects
        </label>
        <label class="field check">
          <input
            type="checkbox"
            name="roofs"
            [checked]="roofs()"
            (change)="roofs.set(on($event))"
          />
          Roofs and treetops
        </label>
        <label class="field check">
          <input
            type="checkbox"
            name="drawings"
            [checked]="drawings()"
            (change)="drawings.set(on($event))"
          />
          Drawings
        </label>
        <label class="field"
          >Pixels per square
          <select name="pixels" (change)="pixels.set(+value($event))">
            @for (choice of resolutions(); track choice) {
              <option [value]="choice" [selected]="choice === pixels()">{{ choice }}</option>
            }
          </select>
        </label>
        <p class="hint">{{ size() }}</p>
        <label class="field"
          >Picture
          <select name="picture" [value]="picture()" (change)="onPicture($event)">
            <option value="image/png">PNG</option>
            <option value="image/jpeg">JPEG (smaller)</option>
          </select>
        </label>
      }
      <app-modal-actions>
        <button type="button" (click)="canceled.emit()">Cancel</button>
        <button type="button" class="primary" (click)="confirm()">Export</button>
      </app-modal-actions>
    </app-modal>
  `,
  styles: `
    .hint {
      margin: 0 0 var(--space-sm);
    }
  `,
})
export class MapExportDialog {
  readonly map = input.required<{
    name: string;
    worldWidth: number;
    worldHeight: number;
    gridShape?: GridShape | null;
    kind?: MapKind;
  }>();
  /** Whether it is a travel map, which only our own format holds. */
  protected readonly travel = computed(() => this.map().kind === 'TRAVEL');
  /** Whether the map has hexes, which the Universal VTT format cannot hold. */
  protected readonly hexes = computed(() => isHexes(this.map().gridShape));

  readonly confirmed = output<MapExportOptions>();
  readonly canceled = output<void>();

  protected readonly format = signal<MapFileFormat>('rrpg');
  protected readonly npcs = signal(false);
  protected readonly pcs = signal(false);
  protected readonly hidden = signal(false);
  protected readonly roofs = signal(false);
  protected readonly drawings = signal(false);
  protected readonly picture = signal<MapExportOptions['picture']>('image/png');
  /** The same list while other things on the map change, so what is chosen stays. */
  protected readonly resolutions = computed(() => pictureResolutions(this.map()), {
    equal: (a, b) => a.join() === b.join(),
  });
  protected readonly pixels = linkedSignal(() => this.resolutions()[0]);
  /** The size of the picture, in words. */
  protected readonly size = computed(() => {
    const { columns, rows } = boardSquares(this.map());
    return `${columns * this.pixels()} × ${rows * this.pixels()} pixels`;
  });
  protected readonly on = checkedOf;

  protected readonly value = valueOf;

  protected onFormat(event: Event): void {
    this.format.set(this.value(event) as MapFileFormat);
  }

  protected onPicture(event: Event): void {
    this.picture.set(this.value(event) as MapExportOptions['picture']);
  }

  protected confirm(): void {
    this.confirmed.emit({
      format: this.format(),
      npcs: this.npcs(),
      pcs: this.pcs(),
      hidden: this.hidden(),
      roofs: this.roofs(),
      drawings: this.drawings(),
      pixelsPerSquare: this.pixels(),
      picture: this.picture(),
    });
  }
}
