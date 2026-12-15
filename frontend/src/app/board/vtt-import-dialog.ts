import { Component, inject, input, linkedSignal, output, signal } from '@angular/core';
import { VttImportOptions } from '../core/models';
import { SettingsService } from '../core/settings.service';
import { checkedOf } from '../ui/dom-events';
import { Modal, ModalActions } from '../ui/modal';
import { ColorPicker } from './color-picker';

/**
 * Asks how to import a Universal VTT file (dd2vtt) before it replaces what is on the map: with or without its obstacles,
 * in which color its walls are drawn, whether the walls and obstacles on the map go, and the same of its lights and floors.
 */
@Component({
  selector: 'app-vtt-import-dialog',
  imports: [ColorPicker, Modal, ModalActions],
  template: `
    <app-modal heading="Import dd2vtt into this map" (cancelled)="cancelled.emit()">
      <p class="file">{{ fileName() }}</p>
      @if (hexes()) {
        <p class="hint">The map keeps its hexes; the file's grid is squares.</p>
      }
      <label class="field check">
        <input
          type="checkbox"
          name="obstacles"
          [checked]="obstacles()"
          (change)="obstacles.set(checkedOf($event))"
        />
        Obstacles
      </label>
      <p class="hint">
        Pillars, furniture and the like become locked objects that block the view. They show nothing
        themselves, as the picture shows them.
      </p>
      @if (hasWalls()) {
        <label class="field check">
          <input
            type="checkbox"
            name="removeWalls"
            [checked]="removeWalls()"
            (change)="removeWalls.set(checkedOf($event))"
          />
          Remove the walls and obstacles on the map
        </label>
        <p class="hint">
          Doors and windows too. Objects with a picture or a color of their own stay, with their
          walls.
        </p>
      }
      <label class="field check">
        <input
          type="checkbox"
          name="lights"
          [checked]="lights()"
          (change)="lights.set(checkedOf($event))"
        />
        Lights
      </label>
      <p class="hint">
        Become objects that shine, and the map as dark as the file says. With fog of war the PCs
        then see only what is lit.
      </p>
      @if (lights() && hasLights()) {
        <label class="field check">
          <input
            type="checkbox"
            name="removeLights"
            [checked]="removeLights()"
            (change)="removeLights.set(checkedOf($event))"
          />
          Remove the lights on the map
        </label>
        <p class="hint">Not objects with a picture or a color of their own.</p>
      }
      @if (hasFloors()) {
        <label class="field check">
          <input
            type="checkbox"
            name="removeFloors"
            [checked]="removeFloors()"
            (change)="removeFloors.set(checkedOf($event))"
          />
          Remove the floors on the map
        </label>
        <p class="hint">They would cover the picture. Undo (Ctrl+Z) brings them back.</p>
      }
      <label class="field"
        >Wall color
        <app-color-picker
          name="vttWallColor"
          [color]="color()"
          [swatches]="settings.wallPaletteColors()"
          (colorChange)="color.set($event)"
        />
      </label>
      <p class="hint">
        The board takes the size of the imported map, and its fog of war starts over.
        @if (hasPicture()) {
          The map's current picture is replaced, but stays among the campaign's backgrounds.
        }
        Tokens, objects, drawings and notes stay where they are. This cannot be undone{{
          hasFloors() && removeFloors() ? ', but for the floors.' : '.'
        }}
      </p>
      <app-modal-actions>
        <button type="button" (click)="cancelled.emit()">Cancel</button>
        <button type="button" class="primary" (click)="confirm()">Import</button>
      </app-modal-actions>
    </app-modal>
  `,
  styles: `
    .file {
      margin: 0 0 var(--space-sm);
      overflow-wrap: anywhere;
    }
    .hint {
      margin: 0 0 var(--space-sm);
    }
  `,
})
export class VttImportDialog {
  protected readonly settings = inject(SettingsService);

  readonly fileName = input.required<string>();
  /** Whether the map has a picture, which the file's replaces. */
  readonly hasPicture = input(false);
  /** Whether the map has hexes, which it keeps: the file knows only squares. */
  readonly hexes = input(false);
  /** Whether the map has walls, doors, windows, or objects that are nothing but obstacles. */
  readonly hasWalls = input(false);

  /** Whether the map has objects that are nothing but a light. */
  readonly hasLights = input(false);

  /** Whether the map has floors. */
  readonly hasFloors = input(false);

  readonly confirmed = output<VttImportOptions>();
  readonly cancelled = output<void>();

  protected readonly obstacles = signal(true);
  protected readonly removeWalls = signal(true);
  protected readonly lights = signal(true);
  protected readonly removeLights = signal(true);
  protected readonly removeFloors = signal(true);
  protected readonly color = linkedSignal(() => this.settings.wallPaletteColors()[0]);
  protected readonly checkedOf = checkedOf;

  protected confirm(): void {
    this.confirmed.emit({
      obstacles: this.obstacles(),
      keepWalls: !this.removeWalls(),
      color: this.color(),
      lights: this.lights(),
      keepLights: !this.removeLights(),
      keepFloors: !this.removeFloors(),
    });
  }
}
