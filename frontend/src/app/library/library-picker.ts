import { Component, output } from '@angular/core';
import { LibraryImage } from '../core/models';
import { Modal, ModalActions } from '../ui/modal';
import { LibraryBrowser } from './library-browser';

/** A dialog for choosing a picture from the image library: the library's search and labels, a click to choose. */
@Component({
  selector: 'app-library-picker',
  imports: [LibraryBrowser, Modal, ModalActions],
  template: `
    <app-modal heading="From the image library" width="52rem" (cancelled)="cancelled.emit()">
      <app-library-browser [pick]="true" (picked)="picked.emit($event)" />
      <app-modal-actions>
        <button type="button" (click)="cancelled.emit()">Cancel</button>
      </app-modal-actions>
    </app-modal>
  `,
})
export class LibraryPicker {
  /** The picture chosen. */
  readonly picked = output<LibraryImage>();
  /** Closed without choosing. */
  readonly cancelled = output<void>();
}
