import { Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import { LibraryApiService } from '../core/library-api.service';
import { SamplePicture } from '../core/models';
import { readString, write } from '../core/storage';
import { Icon } from '../ui/icon';
import { sizeText, typeName } from './library-selection';
import { LibraryView, PICTURE_LIST_STYLES } from './picture-list-styles';

/** Where the browser remembers that the samples were folded away. */
export const SAMPLES_FOLDED_KEY = 'rrpg.library.samplesFolded';

/**
 * The sample pictures that come with the app, as a group that folds away (remembered in this browser) above the image
 * library's own pictures, shown in the same way as those ({@code view}). With {@code pick}, clicking one chooses it;
 * otherwise each can be downloaded. While a name is searched for ({@code search}) the group is open, so that what matches
 * is seen, without changing what is remembered.
 */
@Component({
  selector: 'app-sample-pictures',
  imports: [Icon],
  template: `
    <details class="samples" [open]="open()" (toggle)="toggled($event)">
      <summary>
        Samples <span class="hint">that come with RemoteRPG ({{ samples().length }})</span>
      </summary>
      <ul
        class="plain-list pictures"
        [class.large]="view() === 'large'"
        [class.small]="view() === 'small'"
        [class.list]="view() === 'list'"
      >
        @for (sample of samples(); track sample.key) {
          <li class="card">
            @if (pick()) {
              <button
                type="button"
                class="picture"
                [attr.aria-label]="'Choose ' + sample.name"
                (click)="picked.emit(sample)"
              >
                <img [src]="url(sample)" alt="" loading="lazy" />
              </button>
            } @else {
              <img class="picture" [src]="url(sample)" [alt]="sample.name" loading="lazy" />
            }
            <span class="name ellipsis" [title]="sample.name">{{ sample.name }}</span>
            @if (!pick()) {
              <span class="meta size">{{ sizeText(sample) }}</span>
              <span class="meta type">{{ typeName(sample.contentType) }}</span>
              <a
                class="download"
                [href]="url(sample)"
                [download]="sample.name"
                [attr.aria-label]="'Download ' + sample.name"
                [title]="'Download ' + sample.name"
              >
                <app-icon name="export" [size]="16" /> <span class="download-text">Download</span>
              </a>
            }
          </li>
        }
      </ul>
    </details>
  `,
  styles: [
    PICTURE_LIST_STYLES,
    `
      /* A line under the samples, so that they and the library's own pictures are told apart in every view. */
      :host {
        display: block;
        margin-bottom: var(--space-md);
        padding-bottom: var(--space-md);
        border-bottom: 1px solid var(--border);
      }
      summary {
        cursor: pointer;
        font-weight: 600;
      }
      summary .hint {
        font-weight: normal;
      }
      .pictures {
        margin: var(--space-sm) 0 0;
      }
      /* Large icons: the download in words, under the picture. */
      .large .download {
        display: inline-flex;
        gap: 0.35rem;
        align-self: flex-start;
        padding: 0;
        font-size: var(--text-sm);
      }
      .small .download-text,
      .list .download-text {
        display: none;
      }
      /* Small icons: the download in the picture's corner, on hover and focus. */
      .small .download {
        display: inline-flex;
        position: absolute;
        top: 0.2rem;
        right: 0.2rem;
        background: var(--panel);
        opacity: 0;
      }
      .small .card:hover .download,
      .small .download:focus-visible {
        opacity: 1;
      }
      @media (hover: none) {
        .small .download {
          opacity: 1;
        }
      }
      /* A list: in the library's columns, without those a sample has nothing for (check box, labels, day added). */
      .list .name {
        grid-column: 3 / 5;
      }
      .list .size {
        grid-column: 5;
      }
      .list .type {
        grid-column: 6;
      }
      .list .download {
        grid-column: 8;
      }
    `,
  ],
})
export class SamplePictures {
  private readonly libraryApi = inject(LibraryApiService);
  /** The samples to show. */
  readonly samples = input.required<readonly SamplePicture[]>();
  /** How the samples are shown, as the library's own pictures are. */
  readonly view = input<LibraryView>('large');
  /** The name searched for, which the samples shown match; empty for none. */
  readonly search = input('');
  /** Choosing a picture: a click on a sample chooses it. */
  readonly pick = input(false);
  /** A sample chosen, when picking. */
  readonly picked = output<SamplePicture>();

  protected readonly sizeText = sizeText;
  protected readonly typeName = typeName;
  /** Folded away, as remembered in this browser. */
  private readonly folded = signal(readString(SAMPLES_FOLDED_KEY) === 'true');
  /** Folded away during this search, until another name is searched for. */
  private readonly foldedInSearch = linkedSignal({
    source: () => this.search(),
    computation: () => false,
  });
  protected readonly open = computed(() =>
    this.search() ? !this.foldedInSearch() : !this.folded(),
  );

  protected url(sample: SamplePicture): string {
    return this.libraryApi.samplePictureUrl(sample.key);
  }

  /**
   * Remembers whether the group was folded away, for the next time the library is opened; during a search only until
   * the next one. The event comes too when a search opens the group, which is nothing to remember.
   */
  protected toggled(event: Event): void {
    const folded = !(event.target as HTMLDetailsElement).open;
    if (folded === !this.open()) {
      return;
    }
    if (this.search()) {
      this.foldedInSearch.set(folded);
      return;
    }
    this.folded.set(folded);
    write(SAMPLES_FOLDED_KEY, String(folded));
  }
}
