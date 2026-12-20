import { Component, inject, input, linkedSignal, output, signal } from '@angular/core';
import { VttImportOptions } from '../core/models';
import { SettingsService } from '../core/settings.service';
import { checkedOf } from '../ui/dom-events';
import { Modal, ModalActions } from '../ui/modal';
import { ColorPicker } from './color-picker';

/**
 * Asks what to include from a Universal VTT file before creating a new map from it.
 */
@Component({
  selector: 'app-vtt-import-dialog',
  imports: [ColorPicker, Modal, ModalActions],
  template: `
    <app-modal heading="Import DD2VTT as a new map" (cancelled)="cancelled.emit()">
      <p class="file">{{ fileName() }}</p>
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
        @if (replacesBlank()) {
          This creates a new map, which takes the place of this empty one; your other maps stay as
          they are.
        } @else {
          This creates a new map and leaves your existing maps untouched.
        }
        Its size, picture, walls, doors and windows come from the file; fog of war starts over.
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
  /** Whether the new map takes the place of the empty map shown (a file uploaded for it), which is then removed. */
  readonly replacesBlank = input(false);
  readonly confirmed = output<VttImportOptions>();
  readonly cancelled = output<void>();

  protected readonly obstacles = signal(true);
  protected readonly lights = signal(true);
  protected readonly color = linkedSignal(() => this.settings.wallPaletteColors()[0]);
  protected readonly checkedOf = checkedOf;

  protected confirm(): void {
    this.confirmed.emit({
      obstacles: this.obstacles(),
      color: this.color(),
      lights: this.lights(),
    });
  }
}
