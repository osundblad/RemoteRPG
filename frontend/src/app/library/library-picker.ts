import { Component, input, output } from '@angular/core';
import { LibraryImage, SamplePicture } from '../core/models';
import { Modal, ModalActions } from '../ui/modal';
import { LibraryBrowser, SampleChoice } from './library-browser';

/**
 * A dialog for choosing a picture from the image library: the library's search and labels, a click to choose; the
 * sample pictures that come with the app for this use ({@code samples}, none unless asked for) above them.
 */
@Component({
  selector: 'app-library-picker',
  imports: [LibraryBrowser, Modal, ModalActions],
  template: `
    <app-modal heading="From the image library" width="52rem" (cancelled)="cancelled.emit()">
      <app-library-browser
        [pick]="true"
        [samples]="samples()"
        (picked)="picked.emit($event)"
        (pickedSample)="pickedSample.emit($event)"
      />
      <app-modal-actions>
        <button type="button" (click)="cancelled.emit()">Cancel</button>
      </app-modal-actions>
    </app-modal>
  `,
})
export class LibraryPicker {
  /** Which sample pictures to offer: none, unless the user of the picture can take one. */
  readonly samples = input<SampleChoice>('none');
  /** The picture chosen. */
  readonly picked = output<LibraryImage>();
  /** The sample picture chosen. */
  readonly pickedSample = output<SamplePicture>();
  /** Closed without choosing. */
  readonly cancelled = output<void>();
}
