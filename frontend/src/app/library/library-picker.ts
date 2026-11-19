import { Component, output } from '@angular/core';
import { LibraryImage } from '../core/models';
import { Modal } from '../ui/modal';
import { LibraryBrowser } from './library-browser';

/** A dialog for choosing a picture from the image library: the library's search and labels, a click to choose. */
@Component({
  selector: 'app-library-picker',
  imports: [LibraryBrowser, Modal],
  template: `
    <app-modal heading="From the image library" width="52rem" (cancelled)="cancelled.emit()">
      <app-library-browser [pick]="true" (picked)="picked.emit($event)" />
      <div class="buttons">
        <button type="button" (click)="cancelled.emit()">Cancel</button>
      </div>
    </app-modal>
  `,
  styles: `
    .buttons {
      display: flex;
      justify-content: flex-end;
      margin-top: var(--space-md);
    }
  `,
})
export class LibraryPicker {
  /** The picture chosen. */
  readonly picked = output<LibraryImage>();
  /** Closed without choosing. */
  readonly cancelled = output<void>();
}
