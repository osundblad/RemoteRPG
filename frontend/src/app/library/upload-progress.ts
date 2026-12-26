import { Component, computed, input, output } from '@angular/core';
import { picturesText } from './library-selection';
import { UploadRun } from './library-uploader';

/** How many of the pictures that failed are listed; the rest are counted. */
const LISTED = 20;

/**
 * An upload of library pictures: how far it is, with Stop; or, once it ended with something left, which pictures failed
 * and why, with a button that tries those again and goes on with the rest.
 */
@Component({
  selector: 'app-upload-progress',
  template: `
    @if (run().uploading) {
      <div class="row">
        <span role="status">Uploading {{ at() }} of {{ run().total }}...</span>
        <progress [max]="run().total" [value]="at() - 1" aria-label="Pictures uploaded"></progress>
        <button type="button" class="small" [disabled]="stopping()" (click)="stop.emit()">
          {{ stopping() ? 'Stopping...' : 'Stop' }}
        </button>
      </div>
    } @else {
      <div role="alert">
        <p>
          <strong>{{ run().uploaded }} of {{ picturesText(run().total) }} uploaded.</strong>
          @if (run().stoppedBy; as why) {
            It stopped: {{ why }}
          }
          @if (run().failed.length) {
            {{ run().failed.length }} failed:
          }
        </p>
        @if (run().failed.length) {
          <ul>
            @for (failed of run().failed.slice(0, most); track failed.picture) {
              <li>{{ failed.picture.title }}: {{ failed.reason }}</li>
            }
            @if (run().failed.length > most) {
              <li>and {{ run().failed.length - most }} more</li>
            }
          </ul>
        }
      </div>
      <div class="row">
        <button type="button" (click)="goOn.emit()">
          {{ run().left.length ? 'Continue' : 'Try again' }}
        </button>
        <button type="button" (click)="closed.emit()">Close</button>
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
      margin-top: var(--space-sm);
      padding: var(--space-sm);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-sm);
      align-items: center;
    }
    progress {
      flex: 1 1 8rem;
      max-width: 20rem;
    }
    p,
    ul {
      margin: 0 0 var(--space-sm);
      overflow-wrap: anywhere;
    }
    ul {
      max-height: 12rem;
      overflow: auto;
    }
  `,
})
export class UploadProgress {
  readonly run = input.required<UploadRun>();
  /** Whether it was asked to stop, which it does after the picture under way. */
  readonly stopping = input(false);

  readonly stop = output<void>();
  /** Try those that failed again, and go on with those left. */
  readonly goOn = output<void>();
  readonly closed = output<void>();

  protected readonly most = LISTED;
  protected readonly picturesText = picturesText;
  /** The number of the picture under way. */
  protected readonly at = computed(() =>
    Math.min(this.run().total, this.run().uploaded + this.run().failed.length + 1),
  );
}
