import { Component, inject, input, output } from '@angular/core';
import { LibraryApiService } from '../core/library-api.service';
import { Icon } from '../ui/icon';
import { RetryingPicture } from '../ui/retrying-picture';
import { LimitsService } from '../core/limits';
import { dayText, daysLeft, sizeText, typeName } from './library-selection';
import { pictureUrl, ShownPicture } from './shown-picture';

/** How the pictures are shown: as large icons, as small ones (more at once), or as a list, one line each. */
export type LibraryView = 'large' | 'small' | 'list';

/** A click on a picture, or on its check box. */
export interface PictureClick {
  readonly event: MouseEvent;
  readonly picture: ShownPicture;
}

/**
 * A list of pictures in the image library, its own or the samples, as large or small icons or a line each. With
 * {@code pick} a click on one chooses it; otherwise each has a check box, its facts and a download, and the clicks are
 * told, for what they select. What stands in the list's place when it is empty is given as its content.
 */
@Component({
  selector: 'app-library-pictures',
  imports: [Icon, RetryingPicture],
  template: `
    <ul
      class="plain-list pictures"
      [attr.aria-label]="label()"
      [class.large]="view() === 'large'"
      [class.small]="view() === 'small'"
      [class.list]="view() === 'list'"
      [class.selecting]="selected().size > 0"
      [class.in-trash]="trash()"
    >
      @for (image of pictures(); track image.id) {
        <li class="card" [class.selected]="selected().has(image.id)">
          @if (pick()) {
            <button
              type="button"
              class="picture"
              [attr.aria-label]="'Choose ' + image.name"
              (click)="picked.emit(image)"
            >
              <img [appPicture]="thumbnail(image)" alt="" loading="lazy" />
            </button>
          } @else {
            <button
              type="button"
              class="picture"
              [attr.aria-label]="image.name"
              [attr.aria-pressed]="selected().has(image.id)"
              [title]="image.name"
              (click)="clicked.emit({ event: $event, picture: image })"
            >
              <img [appPicture]="thumbnail(image)" alt="" loading="lazy" />
            </button>
            <input
              type="checkbox"
              class="check"
              [attr.aria-label]="'Select ' + image.name"
              [checked]="selected().has(image.id)"
              (click)="checked.emit({ event: $event, picture: image })"
            />
          }
          <span class="name ellipsis" [title]="image.name">{{ image.name }}</span>
          <div class="image-labels">
            @for (label of image.labels; track label.id) {
              <span class="tag">{{ label.name }}</span>
            }
          </div>
          @if (!pick()) {
            <span class="meta size">{{ sizeText(image) }}</span>
            <span class="meta type">{{ typeName(image.contentType) }}</span>
            <span class="meta added">
              @if (image.trashedAt; as trashedAt) {
                {{ leftText(trashedAt) }}
              } @else if (image.createdAt; as createdAt) {
                {{ dayText(createdAt) }}
              } @else {
                Sample
              }
            </span>
            <!-- Browsing only: while choosing a picture for a campaign, a click on it is the choice. -->
            <a
              class="download"
              [href]="downloadUrl(image)"
              [download]="image.name"
              [attr.aria-label]="'Download ' + image.name"
              [title]="'Download ' + image.name"
            >
              <app-icon name="export" [size]="16" />
            </a>
          }
        </li>
      }
      <ng-content />
    </ul>
  `,
  styles: `
    :host {
      display: block;
    }
    .image-labels {
      display: flex;
      flex-wrap: wrap;
      gap: 0.35rem;
      align-items: center;
    }
    .pictures.large,
    .pictures.small {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr));
      gap: var(--space-md);
    }
    .pictures.small {
      grid-template-columns: repeat(auto-fill, minmax(5.5rem, 1fr));
      gap: var(--space-sm);
    }
    .card {
      position: relative;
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
    .meta {
      display: none;
      color: var(--muted);
      font-size: var(--text-sm);
      white-space: nowrap;
    }
    .download {
      display: none;
      align-items: center;
      justify-content: center;
      padding: 0.2rem;
      color: var(--accent);
      border-radius: var(--radius-sm);
    }
    /* Small icons: just the pictures and their names; what else there is to them is in the panel. */
    .small .name {
      font-size: var(--text-sm);
    }
    /* A list: one line each, the picture small and first, then its check box, name, labels and facts. */
    .pictures.list {
      display: flex;
      flex-direction: column;
    }
    .list .card {
      display: grid;
      grid-template-columns:
        2.5rem 1.1rem minmax(8rem, 2fr) minmax(0, 3fr)
        6.5rem 3.5rem 8.5rem 1.75rem;
      gap: var(--space-sm);
      align-items: center;
      padding: 0.2rem 0.35rem;
      border-bottom: 1px solid var(--border);
    }
    .list .picture {
      width: 2.5rem;
      height: 2.5rem;
    }
    .list .meta,
    .list .download {
      display: inline-flex;
    }
    /* Shift+click selects a run of pictures, not the words between them. */
    .pictures {
      user-select: none;
    }
    .card.selected .picture {
      border-color: var(--accent);
      outline: 2px solid var(--accent);
    }
    /*
     * A check box over the picture's corner: shown on hover and focus, and on every picture once one is selected, so
     * that it is found without taking room; always on a screen without hover.
     */
    .check {
      position: absolute;
      top: 0.35rem;
      left: 0.35rem;
      width: 1.1rem;
      height: 1.1rem;
      margin: 0;
      opacity: 0;
      cursor: pointer;
    }
    .card:hover .check,
    .check:focus-visible,
    .pictures.selecting .check {
      opacity: 1;
    }
    @media (hover: none) {
      .check {
        opacity: 1;
      }
    }
    /* Large icons: the download in the corner, on hover and focus. */
    .large .download {
      display: inline-flex;
      position: absolute;
      top: 0.35rem;
      right: 0.35rem;
      background: var(--panel);
      opacity: 0;
    }
    .large .card:hover .download,
    .large .download:focus-visible {
      opacity: 1;
    }
    @media (hover: none) {
      .large .download {
        opacity: 1;
      }
    }
    /* Small icons: the labels are in the panel. */
    .small .image-labels {
      display: none;
    }
    /* In the trash, how long each has left, under it. */
    .in-trash.large .added,
    .in-trash.small .added {
      display: block;
    }
    .list .card.selected {
      background: var(--tint);
    }
    .list .card.selected .picture {
      outline-width: 1px;
    }
    .list .check {
      position: static;
      opacity: 1;
    }
    .list .image-labels {
      flex-wrap: nowrap;
      overflow: hidden;
    }
  `,
})
export class LibraryPictures {
  private readonly libraryApi = inject(LibraryApiService);
  readonly pictures = input.required<readonly ShownPicture[]>();
  /** What the list is called, to screen readers. */
  readonly label = input.required<string>();
  readonly view = input<LibraryView>('large');
  /** Choosing a picture rather than browsing: a click on one chooses it, and nothing else is offered. */
  readonly pick = input(false);
  /** The ids of the pictures selected, here or in another list. */
  readonly selected = input<ReadonlySet<string>>(new Set<string>());
  /** Whether the pictures are those in the trash, which show how long each has left. */
  readonly trash = input(false);
  /** A picture chosen, when picking. */
  readonly picked = output<ShownPicture>();
  /** A click on a picture, when browsing. */
  readonly clicked = output<PictureClick>();
  /** A click on a picture's check box. */
  readonly checked = output<PictureClick>();

  protected readonly typeName = typeName;
  private readonly trashDays = inject(LimitsService).trashDays;
  protected readonly sizeText = sizeText;
  protected readonly dayText = dayText;

  protected thumbnail(image: ShownPicture): string {
    return pictureUrl(this.libraryApi, image, this.view() === 'list' ? 96 : 256);
  }

  /** The original picture, rather than the smaller preview, for downloading. */
  protected downloadUrl(image: ShownPicture): string {
    return pictureUrl(this.libraryApi, image);
  }

  protected leftText(trashedAt: string): string {
    const days = daysLeft(trashedAt, Date.now(), this.trashDays().libraryTrashDays);
    return `${days} day${days === 1 ? '' : 's'} left`;
  }
}
