import { DatePipe } from '@angular/common';
import { Component, computed, effect, input, output, signal, inject } from '@angular/core';
import { CampaignPicture } from '../../core/models';
import { valueOf } from '../../ui/dom-events';
import { fileSize } from '../../ui/file-size';
import { Icon } from '../../ui/icon';
import { RetryingPicture } from '../../ui/retrying-picture';
import { fileType, isUnused, PICTURE_TYPES, useGroups, whyKept } from './pictures';
import { LimitsService } from '../../core/limits';

/**
 * The selected picture in the Pictures page's side pane: large, with its name to change (Enter or leaving the field
 * saves it, Escape puts it back), what it is (folder, kind, pixels, file, when it was added, whether other pictures
 * show the same file), everything that shows it map by map, Make smaller when it is large, and Delete when nothing shows
 * it. The page does what they say.
 */
@Component({
  selector: 'app-picture-details',
  imports: [DatePipe, Icon, RetryingPicture],
  template: `
    @let p = picture();
    <img class="preview" [appPicture]="src()" [alt]="p.name" />
    <label class="name">
      <span class="sr-only">Name</span>
      <input
        #field
        [value]="draft()"
        [attr.maxlength]="limits().pictureNameLength"
        (input)="draft.set(valueOf($event))"
        (keydown.enter)="save(field)"
        (keydown.escape)="revert(field)"
        (blur)="save(field)"
      />
    </label>
    @if (error(); as message) {
      <p class="problem" role="alert">{{ message }}</p>
    }
    <dl class="facts">
      @if (p.folder) {
        <dt>Folder</dt>
        <dd>
          <bdi>{{ p.folder }}</bdi>
        </dd>
      }
      <dt>Kind</dt>
      <dd>{{ kind() }}</dd>
      @if (p.width !== null && p.height !== null) {
        <dt>Pixels</dt>
        <dd>{{ p.width }} × {{ p.height }}</dd>
      }
      <dt>File</dt>
      <dd>
        {{ fileType(p.contentType) }}{{ p.size === undefined ? '' : ', ' + fileSize(p.size) }}
        @if (sameFile() > 0) {
          <span class="muted"
            >· Same file as {{ sameFile() }} other
            {{ sameFile() === 1 ? 'picture' : 'pictures' }} (stored once)</span
          >
        }
      </dd>
      @if (p.createdAt) {
        <dt>Added</dt>
        <dd>{{ p.createdAt | date: 'yyyy-MM-dd' }}</dd>
      }
    </dl>

    <h3>Where it is used</h3>
    @if (p.builtin) {
      <p class="muted">Comes with the app: it stays, for the floors that use it.</p>
    }
    @if (groups().length === 0) {
      @if (!p.builtin) {
        <p class="muted">Nowhere: no map, token, object, floor or handout shows it.</p>
      }
    } @else {
      <ul class="plain-list uses">
        @for (group of groups(); track $index) {
          <li>
            <strong>{{ group.title }}</strong>
            @if (group.hidden) {
              <span class="muted" title="The players have not been shown this map"> (hidden)</span>
            }
            @for (line of group.lines; track $index) {
              <div class="use-line">{{ line }}</div>
            }
          </li>
        }
      </ul>
    }

    @if (large()) {
      <button
        type="button"
        [disabled]="shrinking()"
        title="A smaller file of the same picture takes its place everywhere, and the original stays as an unused picture"
        (click)="shrink.emit()"
      >
        {{ shrinking() ? 'Making smaller...' : 'Make smaller' }}
      </button>
    }
    @if (unused()) {
      <button
        type="button"
        class="danger with-icon"
        [disabled]="deleting()"
        (click)="delete.emit()"
      >
        <app-icon name="trash" [size]="16" /> {{ deleting() ? 'Deleting...' : 'Delete picture' }}
      </button>
    } @else if (!p.builtin) {
      <p class="hint">{{ whyKept(p.uses) }}.</p>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      min-width: 0;
    }
    p,
    h3 {
      margin: 0;
    }
    h3 {
      margin-top: var(--space-sm);
      font-size: var(--text-sm);
    }
    .preview {
      width: 100%;
      max-height: 18rem;
      object-fit: contain;
      background: var(--inset);
      border-radius: var(--radius-sm);
    }
    .name input {
      width: 100%;
    }
    .facts {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: var(--space-2xs) var(--space-md);
      margin: 0;
      font-size: var(--text-sm);
    }
    .facts dt {
      color: var(--muted);
    }
    .facts dd {
      margin: 0;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .muted {
      color: var(--muted);
    }
    .uses {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      font-size: var(--text-sm);
    }
    .use-line {
      padding-left: var(--space-md);
      color: var(--muted);
      overflow-wrap: anywhere;
    }
    .with-icon {
      display: inline-flex;
      align-items: center;
      gap: var(--space-sm);
      align-self: flex-start;
      margin-top: var(--space-sm);
    }
  `,
})
export class PictureDetails {
  protected readonly limits = inject(LimitsService).limits;
  /** The picture shown. */
  readonly picture = input.required<CampaignPicture>();
  /** The address of its large preview. */
  readonly src = input.required<string>();
  /** How many other pictures of the campaign show the same file. */
  readonly sameFile = input(0);
  /** Whether its new name is being saved. */
  readonly saving = input(false);
  /** Whether it is being deleted. */
  readonly deleting = input(false);
  /** Whether it is larger than it would be uploaded today, and can be made smaller. */
  readonly large = input(false);
  /** Whether it is being made smaller. */
  readonly shrinking = input(false);
  /** Why the last rename or deletion failed, shown under the name. */
  readonly error = input<string | null>(null);

  /** A new name to save: changed, and not blank. */
  readonly renamed = output<string>();
  /** Delete pressed (the page asks first). */
  readonly delete = output<void>();
  /** Make smaller pressed (the page does it). */
  readonly shrink = output<void>();

  /** The name as it is being typed. */
  protected readonly draft = signal('');
  protected readonly groups = computed(() => useGroups(this.picture().uses));
  protected readonly unused = computed(() => isUnused(this.picture()));
  protected readonly kind = computed(() => {
    const type = PICTURE_TYPES.find((t) => t.type === this.picture().type);
    const word = type?.singular ?? 'picture';
    return word.charAt(0).toUpperCase() + word.slice(1);
  });

  protected readonly valueOf = valueOf;
  protected readonly fileType = fileType;
  protected readonly fileSize = fileSize;
  protected readonly whyKept = whyKept;

  constructor() {
    // Another picture selected, or this one renamed: the field shows its name.
    effect(() => this.draft.set(this.picture().name));
  }

  /**
   * Asks for the typed name to be saved, when it is not blank and not the name it has; not again while a name is
   * being saved (Enter, then leaving the field).
   */
  protected save(field: HTMLInputElement): void {
    if (this.saving()) {
      return;
    }
    const name = this.draft().trim();
    if (name && name !== this.picture().name) {
      this.renamed.emit(name);
    } else if (!name) {
      this.revert(field);
    }
  }

  /**
   * Puts the picture's name back in the field: into the field itself too, as the field shows the name only when it
   * changes, and a name typed and taken back before the page is drawn again would not be one.
   */
  protected revert(field: HTMLInputElement): void {
    this.draft.set(this.picture().name);
    field.value = this.picture().name;
  }
}
