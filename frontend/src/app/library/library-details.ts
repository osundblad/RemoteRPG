import { Component, computed, inject, input, output, viewChild } from '@angular/core';
import { LibraryApiService } from '../core/library-api.service';
import { LibraryLabel } from '../core/models';
import { valueOf } from '../ui/dom-events';
import { Icon } from '../ui/icon';
import { RetryingPicture } from '../ui/retrying-picture';
import { LabelPicker } from './label-picker';
import {
  dayText,
  daysLeft,
  labelsOf,
  PartialLabel,
  picturesText,
  sizeText,
  typeName,
} from './library-selection';
import { pictureUrl, ShownPicture, splitSamples } from './shown-picture';
import { LimitsService } from '../core/limits';

/** How many of the selected pictures the panel shows as small pictures; the rest are counted. */
const STRIP_LIMIT = 12;

/**
 * The image library's panel beside the pictures, about those selected: how to select when none is; one picture large,
 * with its type, size and the day it was added; several as a strip of small pictures. Their labels (those on all of
 * them, and those on some, with how many), and what can be done to them: download them (one as its file, several as
 * one archive), and for an admin rename one, put labels on and take them off all of them, and delete them into the
 * trash; in the trash, restore them or delete them for good. Samples among them are labeled and downloaded with the
 * others, but have no name to change and are not deleted. It only shows and asks: the browser does each change.
 */
@Component({
  selector: 'app-library-details',
  imports: [Icon, LabelPicker, RetryingPicture],
  template: `
    <section class="details" aria-label="Selected pictures">
      @if (!images().length) {
        <p class="hint">
          Click a picture to select it; <kbd>Cmd</kbd>+click (<kbd>Ctrl</kbd>+click) selects more,
          and <kbd>Shift</kbd>+click a run of them. Escape lets go.
        </p>
        @if (shown()) {
          <button type="button" class="small" (click)="selectAll.emit()">
            Select all {{ shown() }} shown
          </button>
        }
      } @else {
        <div class="head">
          <strong>{{ countText() }}</strong>
          <span class="head-actions">
            @if (images().length < shown()) {
              <button type="button" class="small" (click)="selectAll.emit()">
                Select all {{ shown() }} shown
              </button>
            }
            <button type="button" class="small" (click)="selectNone.emit()">Select none</button>
          </span>
        </div>
        @if (more()) {
          <p class="hint">Show more, under the pictures, to select from the rest too.</p>
        }

        @if (one(); as image) {
          <img class="preview" [appPicture]="url(image, 512)" alt="" />
          @if (editing() && !trash() && !image.sampleKey) {
            <input
              class="name-field"
              name="libraryPictureName"
              [attr.aria-label]="'Name of ' + image.name"
              [attr.maxlength]="limits().pictureNameLength"
              [value]="image.name"
              (change)="rename(image, $event)"
            />
          } @else {
            <span class="name">{{ image.name }}</span>
          }
          <dl class="facts">
            <dt>Type</dt>
            <dd>{{ typeName(image.contentType) }}</dd>
            <dt>Size</dt>
            <dd>{{ sizeText(image) }}</dd>
            @if (image.createdAt; as createdAt) {
              <dt>Added</dt>
              <dd>{{ dayText(createdAt) }}</dd>
            } @else {
              <dt>From</dt>
              <dd>RemoteRPG</dd>
            }
            @if (image.trashedAt; as trashedAt) {
              <dt>In the trash</dt>
              <dd>{{ leftText(trashedAt) }}</dd>
            }
          </dl>
        } @else {
          <ul class="plain-list strip">
            @for (image of strip(); track image.id) {
              <li>
                <img [appPicture]="url(image, 128)" [alt]="image.name" [title]="image.name" />
              </li>
            }
            @if (images().length > strip().length) {
              <li class="others">+{{ images().length - strip().length }}</li>
            }
          </ul>
        }

        @if (editing() && !trash()) {
          <app-label-picker
            #picker
            [labels]="labels()"
            [chosen]="spread().common"
            none="No labels on all of them yet."
            searchName="selectionLabelSearch"
            [searchText]="searchText()"
            [removeText]="takeOffAll"
            [create]="create()"
            (added)="labelAdded.emit($event)"
            (removed)="labelRemoved.emit($event)"
          />
        } @else if (spread().common.length) {
          <div class="tags">
            @for (label of spread().common; track label.id) {
              <span class="tag">{{ label.name }}</span>
            }
          </div>
        }
        @if (spread().partial.length) {
          <div class="tags" role="group" aria-label="Labels on some of them">
            @for (label of spread().partial; track label.id) {
              <span class="tag partial">
                {{ label.name }}
                <span class="count">{{ label.count }} of {{ images().length }}</span>
                @if (editing() && !trash()) {
                  <button
                    type="button"
                    class="tag-button"
                    [attr.aria-label]="putOnOthers(label)"
                    [title]="putOnOthers(label)"
                    (click)="labelAdded.emit(label.id)"
                  >
                    <app-icon name="plus" [size]="12" />
                  </button>
                  <button
                    type="button"
                    class="tag-button"
                    [attr.aria-label]="takeOffSome(label)"
                    [title]="takeOffSome(label)"
                    (click)="labelRemoved.emit(label.id)"
                  >
                    <app-icon name="close" [size]="12" />
                  </button>
                }
              </span>
            }
          </div>
        }

        <div class="actions">
          @if (one(); as image) {
            <a class="button" [href]="url(image)" [download]="image.name">
              <app-icon name="export" [size]="16" /> Download
            </a>
          } @else if (!zip()) {
            <button
              type="button"
              disabled
              title="Downloading several at once needs an approved account"
            >
              <app-icon name="export" [size]="16" /> Download {{ countText() }}
            </button>
            <span class="hint">Needs an approved account; download them one at a time.</span>
          } @else if (images().length <= limits().libraryPicturesPerDownload) {
            <a class="button" [href]="zipUrl()" download>
              <app-icon name="export" [size]="16" /> Download {{ countText() }}
            </a>
            <span class="hint">A ZIP file, with their labels.</span>
          } @else {
            <button
              type="button"
              disabled
              [title]="'At most ' + limits().libraryPicturesPerDownload + ' at a time'"
            >
              <app-icon name="export" [size]="16" /> Download {{ countText() }}
            </button>
            <span class="hint">At most {{ limits().libraryPicturesPerDownload }} at a time.</span>
          }
          @if (editing() && !trash() && own()) {
            <button type="button" class="danger" (click)="deleteRequested.emit()">
              <app-icon name="trash" [size]="16" /> Delete {{ deleteText() }}...
            </button>
          }
          @if (editing() && trash()) {
            <button type="button" (click)="restoreRequested.emit()">
              <app-icon name="revert" [size]="16" /> Restore {{ countText() }}
            </button>
            <button type="button" class="danger" (click)="deleteForGoodRequested.emit()">
              <app-icon name="trash" [size]="16" /> Delete for good...
            </button>
          }
        </div>
      }
    </section>
  `,
  styles: `
    :host {
      display: block;
    }
    .details {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      padding: var(--space-sm);
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
    }
    .head {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-sm);
      align-items: center;
      justify-content: space-between;
    }
    .head-actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-xs);
    }
    .preview {
      display: block;
      width: 100%;
      max-height: 16rem;
      aspect-ratio: 1;
      object-fit: contain;
      background: repeating-conic-gradient(#9a9a9a 0 25%, #d6d6d6 0 50%) 0 0 / 12px 12px;
      border-radius: var(--radius-sm);
    }
    .name-field {
      width: 100%;
    }
    .name {
      overflow-wrap: anywhere;
      font-weight: 600;
    }
    .facts {
      display: grid;
      grid-template-columns: auto 1fr;
      gap: 0.15rem var(--space-sm);
      margin: 0;
      font-size: var(--text-sm);
    }
    .facts dt {
      color: var(--muted);
    }
    .facts dd {
      margin: 0;
    }
    .strip {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-xs);
    }
    .strip img,
    .others {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 2.75rem;
      height: 2.75rem;
      object-fit: contain;
      background: repeating-conic-gradient(#9a9a9a 0 25%, #d6d6d6 0 50%) 0 0 / 8px 8px;
      border-radius: var(--radius-sm);
    }
    .others {
      background: var(--tint);
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .tags {
      display: flex;
      flex-wrap: wrap;
      gap: 0.35rem;
    }
    /* On some of the pictures only: dashed, as not quite there. */
    .tag.partial {
      background: transparent;
      border: 1px dashed var(--border-strong);
    }
    .count {
      color: var(--muted);
      font-size: var(--text-xs);
    }
    .tag-button {
      display: inline-flex;
      padding: 0.1rem;
      border: none;
      background: none;
      color: inherit;
      cursor: pointer;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-sm);
      align-items: center;
    }
    .actions .button,
    .actions button {
      display: inline-flex;
      gap: 0.35rem;
      align-items: center;
    }
  `,
})
export class LibraryDetails {
  protected readonly limits = inject(LimitsService).limits;
  private readonly trashDays = inject(LimitsService).trashDays;
  private readonly libraryApi = inject(LibraryApiService);
  /** The pictures selected, in the order shown. */
  readonly images = input.required<readonly ShownPicture[]>();
  /** How many pictures are shown, for Select all. */
  readonly shown = input(0);
  /** Whether there are more pictures to show than those shown. */
  readonly more = input(false);
  /** Every label, for the label search. */
  readonly labels = input<readonly LibraryLabel[]>([]);
  /** Whether the viewer changes the library here (an admin). */
  readonly editing = input(false);
  /** Whether the pictures are those in the trash. */
  readonly trash = input(false);
  /** Whether the viewer may download several pictures at once as one archive (an approved user). */
  readonly zip = input(false);
  /** Creates a label and puts it on the selected pictures, with the label search's +; null for none. */
  readonly create = input<((name: string) => Promise<boolean>) | null>(null);

  /** A new name for the one picture selected. */
  readonly renamed = output<{ image: ShownPicture; name: string }>();
  /** A label to put on every selected picture that lacks it. */
  readonly labelAdded = output<string>();
  /** A label to take off every selected picture that carries it. */
  readonly labelRemoved = output<string>();
  readonly selectAll = output<void>();
  readonly selectNone = output<void>();
  /** Delete the selected pictures (into the trash), once asked. */
  readonly deleteRequested = output<void>();
  /** Put the selected pictures in the trash back in the library. */
  readonly restoreRequested = output<void>();
  /** Delete the selected pictures in the trash for good, once asked. */
  readonly deleteForGoodRequested = output<void>();

  protected readonly typeName = typeName;
  protected readonly sizeText = sizeText;
  protected readonly dayText = dayText;
  private readonly picker = viewChild<LabelPicker>('picker');

  /** The one picture selected, if just one is. */
  protected readonly one = computed(() => (this.images().length === 1 ? this.images()[0] : null));
  protected readonly countText = computed(() => picturesText(this.images().length));
  protected readonly strip = computed(() => this.images().slice(0, STRIP_LIMIT));
  protected readonly spread = computed(() => labelsOf(this.images()));
  /** How many of them are the library's own; the samples cannot be deleted. */
  protected readonly own = computed(() => splitSamples(this.images()).imageIds.length);
  /** What Delete deletes: "5 pictures", or "3 of 5 pictures" when the others are samples. */
  protected readonly deleteText = computed(() =>
    this.own() < this.images().length ? `${this.own()} of ${this.countText()}` : this.countText(),
  );
  protected readonly zipUrl = computed(() => {
    const { imageIds, sampleKeys } = splitSamples(this.images());
    return this.libraryApi.libraryDownloadUrl(imageIds, sampleKeys);
  });
  protected readonly searchText = computed(() => {
    const one = this.one();
    return one ? `Find a label for ${one.name}` : `Find a label for the ${this.countText()}`;
  });
  /** What a label's × on all of them does, to screen readers. */
  protected readonly takeOffAll = (name: string) => {
    const one = this.one();
    return `Take ${name} off ${one ? one.name : this.countText()}`;
  };

  /** Puts the focus in the label search, to label the selected pictures at once. */
  focusLabels(): void {
    this.picker()?.focusSearch();
  }

  /** Empties the label search, as when other pictures are selected. */
  resetLabels(): void {
    this.picker()?.reset();
  }

  protected url(image: ShownPicture, size?: number): string {
    return pictureUrl(this.libraryApi, image, size);
  }

  protected putOnOthers(label: PartialLabel): string {
    return `Put ${label.name} on the other ${picturesText(this.images().length - label.count)}`;
  }

  protected takeOffSome(label: PartialLabel): string {
    return `Take ${label.name} off ${picturesText(label.count)}`;
  }

  protected leftText(trashedAt: string): string {
    const days = daysLeft(trashedAt, Date.now(), this.trashDays().libraryTrashDays);
    return `deleted for good in ${days} day${days === 1 ? '' : 's'}`;
  }

  protected rename(image: ShownPicture, event: Event): void {
    const name = valueOf(event).trim();
    if (name && name !== image.name) {
      this.renamed.emit({ image, name });
    }
  }
}
