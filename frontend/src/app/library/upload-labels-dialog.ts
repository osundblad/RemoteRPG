import {
  Component,
  computed,
  ElementRef,
  effect,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { listed } from '../core/words';
import { ClickOnce } from '../ui/click-once';
import { Modal, ModalActions } from '../ui/modal';
import { labelKey, OfferedLabel, OfferedLabels } from './offered-labels';
import { picturesText } from './library-selection';

/**
 * Asks, before pictures that came with labels are uploaded, which of the labels to put on them: all of them unless some
 * are unticked. New labels come first, as they are what the library gets more of. Canceling uploads nothing.
 */
@Component({
  selector: 'app-upload-labels-dialog',
  imports: [ClickOnce, Modal, ModalActions],
  template: `
    <app-modal
      heading="Put these labels on the pictures?"
      width="30rem"
      [closeOnBackdrop]="false"
      (canceled)="canceled.emit()"
    >
      <p>
        {{ cameWithLabels() }}
        @if (filterLabels().length) {
          {{ pictures() === 1 ? 'It' : 'All ' + pictures() }} also
          {{ pictures() === 1 ? 'gets' : 'get' }}: {{ listed(filterLabels()) }}.
        }
      </p>
      @if (zipped(); as size) {
        <p>{{ size }}</p>
      }
      @if (labels().offered.length) {
        <div class="all">
          <button type="button" class="small" (click)="tickAll(true)">All</button>
          <button type="button" class="small" (click)="tickAll(false)">None</button>
        </div>
        <div class="lists">
          @for (group of groups(); track group.heading) {
            <fieldset>
              <legend>{{ group.heading }} ({{ group.labels.length }})</legend>
              @for (label of group.labels; track label.name) {
                <label>
                  <input
                    type="checkbox"
                    name="uploadLabel"
                    [checked]="!unticked().has(label.name)"
                    (change)="toggle(label.name)"
                  />
                  <span class="name">{{ label.name }}</span>
                  <span class="count">{{ picturesText(label.pictures) }}</span>
                </label>
              }
            </fieldset>
          }
        </div>
      }
      @if (labels().noRoom.length) {
        <p class="left-out">
          @if (labels().room) {
            The library has room for {{ labels().room }} more label{{
              labels().room === 1 ? '' : 's'
            }};
          } @else {
            The library has no room for more labels;
          }
          left out: {{ named(labels().noRoom) }}.
        </p>
      }
      @if (labels().tooLong.length) {
        <p class="left-out">Too long for a label, left out: {{ named(labels().tooLong) }}.</p>
      }
      <app-modal-actions>
        <button type="button" (click)="canceled.emit()">Cancel</button>
        <!-- Once: Enter still held from choosing the files is no answer. -->
        <button type="button" class="primary" #upload appClickOnce (click)="confirm()">
          Upload {{ picturesText(pictures()) }}
        </button>
      </app-modal-actions>
    </app-modal>
  `,
  styles: `
    p {
      margin: 0 0 var(--space-sm);
      overflow-wrap: anywhere;
    }
    .all {
      display: flex;
      gap: var(--space-xs);
      margin-bottom: var(--space-sm);
    }
    /* The buttons under the lists stay in view, however many labels there are. */
    .lists {
      max-height: 45vh;
      overflow: auto;
    }
    fieldset {
      min-width: 0;
      margin: 0 0 var(--space-sm);
      padding: 0;
      border: none;
    }
    legend {
      padding: 0;
      font-weight: 600;
    }
    label {
      display: flex;
      gap: 0.35rem;
      align-items: center;
      padding: 0.15rem 0;
    }
    .name {
      overflow-wrap: anywhere;
    }
    .count {
      margin-left: auto;
      color: var(--muted);
      font-size: var(--text-sm);
      white-space: nowrap;
    }
    .left-out {
      color: var(--muted);
      font-size: var(--text-sm);
    }
  `,
})
export class UploadLabelsDialog {
  /** How many pictures are uploaded, and how many of them came with labels. */
  readonly pictures = input.required<number>();
  readonly labeled = input.required<number>();
  readonly labels = input.required<OfferedLabels>();
  /** What the ZIP files among the files chosen hold, in a sentence; empty without any. */
  readonly zipped = input('');
  /** The labels chosen in the filter, which every new picture gets. */
  readonly filterLabels = input<readonly string[]>([]);

  /** The labels to put on the pictures that came with them, as {@link labelKey} gives them. */
  readonly confirmed = output<ReadonlySet<string>>();
  readonly canceled = output<void>();

  protected readonly picturesText = picturesText;
  protected readonly listed = listed;
  protected readonly cameWithLabels = computed(() => {
    const [labeled, pictures] = [this.labeled(), this.pictures()];
    const which = labeled < pictures ? `${labeled} of ${pictures}` : `All ${pictures}`;
    return pictures === 1 ? 'The picture came with labels.' : `${which} pictures came with labels.`;
  });
  protected readonly unticked = signal<ReadonlySet<string>>(new Set());
  protected readonly groups = computed(() => {
    const { offered } = this.labels();
    return [
      { heading: 'New labels', labels: offered.filter((l) => l.isNew) },
      { heading: 'Labels you have', labels: offered.filter((l) => !l.isNew) },
    ].filter((group) => group.labels.length);
  });
  private readonly uploadButton = viewChild.required<ElementRef<HTMLButtonElement>>('upload');

  constructor() {
    effect(() => this.uploadButton().nativeElement.focus());
  }

  /** The first of the names, and how many others there are. */
  protected named(names: readonly string[]): string {
    const shown = 10;
    return names.length > shown
      ? `${names.slice(0, shown).join(', ')} and ${names.length - shown} more`
      : listed(names);
  }

  protected toggle(name: string): void {
    this.unticked.update((all) => {
      const next = new Set(all);
      return next.delete(name) ? next : next.add(name);
    });
  }

  protected tickAll(on: boolean): void {
    this.unticked.set(
      on ? new Set() : new Set(this.labels().offered.map((l: OfferedLabel) => l.name)),
    );
  }

  protected confirm(): void {
    const ticked = this.labels().offered.filter((l) => !this.unticked().has(l.name));
    this.confirmed.emit(new Set(ticked.map((l) => labelKey(l.name))));
  }
}
