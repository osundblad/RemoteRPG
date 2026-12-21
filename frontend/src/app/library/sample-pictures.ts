import { Component, inject, input, output, signal } from '@angular/core';
import { LibraryApiService } from '../core/library-api.service';
import { SamplePicture } from '../core/models';
import { readString, write } from '../core/storage';
import { Icon } from '../ui/icon';

/** Where the browser remembers that the samples were folded away. */
export const SAMPLES_FOLDED_KEY = 'rrpg.library.samplesFolded';

/**
 * The sample pictures that come with the app, as a group that folds away (remembered in this browser) above the image
 * library's own pictures. With {@code pick}, clicking one chooses it; otherwise each can be downloaded.
 */
@Component({
  selector: 'app-sample-pictures',
  imports: [Icon],
  template: `
    <details class="samples" [open]="!folded()" (toggle)="toggled($event)">
      <summary>
        Samples <span class="hint">that come with RemoteRPG ({{ samples().length }})</span>
      </summary>
      <ul class="plain-list grid">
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
              <a
                class="download"
                [href]="url(sample)"
                [download]="sample.name"
                [attr.aria-label]="'Download ' + sample.name"
                [title]="'Download ' + sample.name"
              >
                <app-icon name="export" [size]="16" /> Download
              </a>
            }
          </li>
        }
      </ul>
    </details>
  `,
  styles: `
    :host {
      display: block;
      margin-top: var(--space-md);
    }
    summary {
      cursor: pointer;
      font-weight: 600;
    }
    summary .hint {
      font-weight: normal;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr));
      gap: var(--space-md);
      margin: var(--space-sm) 0 0;
    }
    .card {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      min-width: 0;
    }
    .picture {
      display: block;
      width: 100%;
      aspect-ratio: 1;
      object-fit: contain;
      padding: 0;
      background: repeating-conic-gradient(#9a9a9a 0 25%, #d6d6d6 0 50%) 0 0 / 12px 12px;
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
    }
    button.picture {
      cursor: pointer;
    }
    button.picture img {
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
    .download {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      align-self: flex-start;
      color: var(--accent);
      font-size: var(--text-sm);
    }
  `,
})
export class SamplePictures {
  private readonly libraryApi = inject(LibraryApiService);
  /** The samples to show. */
  readonly samples = input.required<readonly SamplePicture[]>();
  /** Choosing a picture: a click on a sample chooses it. */
  readonly pick = input(false);
  /** A sample chosen, when picking. */
  readonly picked = output<SamplePicture>();

  protected readonly folded = signal(readString(SAMPLES_FOLDED_KEY) === 'true');

  protected url(sample: SamplePicture): string {
    return this.libraryApi.samplePictureUrl(sample.key);
  }

  /** Remembers whether the group was folded away, for the next time the library is opened. */
  protected toggled(event: Event): void {
    const folded = !(event.target as HTMLDetailsElement).open;
    this.folded.set(folded);
    write(SAMPLES_FOLDED_KEY, String(folded));
  }
}
