import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ConfirmDialog } from '../../board/confirm-dialog';
import { AdminApiService } from '../../core/admin-api.service';
import { apiError, errorText, leavesOpen } from '../../core/api-error';
import { BoardStore } from '../../core/board.store';
import { THUMBNAIL_SIZE } from '../../core/api-urls';
import { CampaignPicture, ImageType } from '../../core/models';
import { cutName } from '../../core/plain-values';
import { readString, write } from '../../core/storage';
import { tellTokensAdded } from '../../core/token-maker-tab';
import { uploadFailure } from '../../core/upload-failure';
import { ConfirmService } from '../../ui/confirm';
import { checkedOf, valueOf } from '../../ui/dom-events';
import { FileButton } from '../../ui/file-button';
import { fileSize } from '../../ui/file-size';
import { Icon } from '../../ui/icon';
import { NoticeService } from '../../ui/notices';
import { BackLink, PageHeader } from '../../ui/page-header';
import { RetryingPicture } from '../../ui/retrying-picture';
import { TabItem, TabPanel, Tabs } from '../../ui/tabs';
import { UnsavedWork } from '../../ui/unsaved-work';
import { PictureUploads, StoredAfterLeaving } from '../../uploads/picture-uploads.service';
import { PictureDetails } from './picture-details';
import {
  byFolder,
  duplicates,
  filterPictures,
  freedBytes,
  isLarge,
  isUnused,
  PICTURE_TYPES,
  PictureSort,
  sameFileAs,
  sortPictures,
  storedBytes,
} from './pictures';
import { SmallerPictures } from './smaller-pictures';

/** The kind of pictures shown last, remembered in this browser. */
const TAB_KEY = 'rrpg.picturesTab';
/** Pixels asked for the large picture in the side pane, which is at most 20rem wide. */
const PREVIEW_SIZE = 512;
/** Pictures shown in the question before deleting the unused ones; the rest are counted. */
const CONFIRM_THUMBNAILS = 24;
/** Files named that could not be added; the rest are counted. */
const NAMED_FILES = 10;

/** Back to the Campaign page, when the page was opened from it. */
const BACK_TO_CAMPAIGN: BackLink = {
  label: 'Campaign',
  route: '/campaign',
  ariaLabel: 'Back to the campaign',
};
/** Back to the All campaigns page, the admins' way in. */
const BACK_TO_ALL_CAMPAIGNS: BackLink = {
  label: 'All campaigns',
  route: '/admin',
  ariaLabel: 'Back to all campaigns',
};

function isImageType(value: string | null): value is ImageType {
  return PICTURE_TYPES.some((t) => t.type === value);
}

/** A file that was not added, as far as is known, and why. */
interface FailedFile {
  readonly name: string;
  readonly why: string;
  /** Whether the server may have added it all the same, as it gave no answer or failed on the way. */
  readonly open: boolean;
}

/**
 * Which files could not be added, the first ones by name, and why when it is the same for all of them. A name is shown
 * without what cannot be seen or turns the text round.
 */
function listed(what: string, failed: readonly FailedFile[], next = ''): string {
  if (failed.length === 0) {
    return '';
  }
  const names = failed
    .slice(0, NAMED_FILES)
    .map((f) => cutName(f.name.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '')));
  const more = failed.length - names.length;
  const why = new Set(failed.map((f) => f.why));
  const reason = why.size === 1 ? ` ${failed[0].why.replace(/\.$/, '')}.` : '';
  return `${what}: ${names.join(', ')}${more > 0 ? ` and ${more} more` : ''}.${reason}${next}`;
}

/**
 * GM (or admin): the pictures of one campaign, for seeing what is there and clearing out what is not needed. A tab for
 * each kind (no tab of all of them, so deleting the unused never reaches into another kind by mistake); a search of
 * names and folders, Unused only, and an order; the pictures as cards in their folders, each with its size and an
 * Unused mark when nothing of the campaign shows it; and beside them the selected picture ({@link PictureDetails}).
 * With Unused only, the unused pictures shown can be deleted at once; the large ones in use can be made smaller. The
 * campaign's GM can add pictures of the tab's kind, several at once. Opened from the Campaign page (Files) or the
 * admins' All campaigns page, and back to where it came from; another campaign is another page.
 */
@Component({
  selector: 'app-campaign-pictures-page',
  imports: [
    ConfirmDialog,
    FileButton,
    Icon,
    NgTemplateOutlet,
    PageHeader,
    PictureDetails,
    RetryingPicture,
    RouterLink,
    TabPanel,
    Tabs,
  ],
  template: `
    <main class="page">
      <app-page-header heading="Pictures" [subtitle]="subtitle()" [back]="back" />

      @if (loading()) {
        <p class="empty" role="status">Loading pictures...</p>
      } @else if (loadError(); as message) {
        <p class="problem" role="alert">{{ message }}</p>
      } @else {
        <app-tabs
          [tabs]="tabs()"
          [selected]="type()"
          label="Kinds of pictures"
          idPrefix="pictures"
          (chosen)="chooseType($event)"
        />
        <div class="panel" appTabPanel="pictures" [tab]="type()">
          <div class="toolbar">
            <input
              type="search"
              class="search"
              placeholder="Search names and folders"
              aria-label="Search names and folders"
              [value]="search()"
              (input)="search.set(valueOf($event))"
            />
            <label class="check">
              <input
                type="checkbox"
                [checked]="unusedOnly()"
                (change)="unusedOnly.set(checkedOf($event))"
              />
              Unused only ({{ unusedOfType() }})
            </label>
            <label class="sort">
              Sort
              <select [value]="sort()" (change)="setSort($event)">
                <option value="name">Name</option>
                <option value="newest">Newest</option>
                <option value="largest">Largest</option>
              </select>
            </label>
            <span class="spacer"></span>
            @if (canAdd()) {
              <button
                type="button"
                class="with-icon"
                appFileButton
                accept="image/*"
                [multiple]="true"
                fileInputName="pictures"
                [disabled]="busy()"
                [title]="
                  'Add pictures from your computer to ' +
                  label() +
                  ', several at once. Large ones are made smaller'
                "
                (picked)="addPictures($event)"
              >
                <app-icon name="image" [size]="16" />
                Add pictures
              </button>
            }
            @if (unusedOnly() && deletable().length > 0) {
              <button
                type="button"
                class="danger"
                [disabled]="deletingUnused()"
                (click)="askDeleteUnused()"
              >
                {{
                  deletingUnused() ? 'Deleting...' : 'Delete ' + deletable().length + ' unused...'
                }}
              </button>
            }
            @if (progress(); as at) {
              <span role="status"
                >{{ adding() ? 'Adding' : 'Making smaller:' }} {{ at.done + 1 }} of
                {{ at.of }}</span
              >
              <button type="button" [disabled]="stopping()" (click)="stopping.set(true)">
                {{ stopping() ? 'Stopping...' : 'Stop' }}
              </button>
            } @else if (large().length > 0) {
              <button
                type="button"
                [disabled]="busy()"
                title="Give the large pictures shown here that are in use smaller files, as new uploads get"
                (click)="makeAllSmaller()"
              >
                Make {{ large().length }} smaller...
              </button>
            }
            @if (duplicateCount() > 0) {
              <button
                type="button"
                [disabled]="merging()"
                title="Join the pictures of the same kind with the same file and the same name into one; whatever showed them shows the one kept"
                (click)="merge()"
              >
                {{ merging() ? 'Merging...' : 'Merge duplicates (' + duplicateCount() + ')' }}
              </button>
            }
            @if (type() === 'TOKEN') {
              <button
                type="button"
                class="with-icon"
                appFileButton
                accept=".zip,application/zip"
                fileInputName="libraryInput"
                [disabled]="importing()"
                title="Add every image in a ZIP file as a token picture; the folders in the file become picture folders"
                (picked)="importZip($event)"
              >
                <app-icon name="import" [size]="16" />
                {{ importing() ? 'Importing...' : 'Import token images (zip)' }}
              </button>
              <a
                class="button"
                routerLink="/tokens"
                title="Cut round tokens with a border out of your own pictures"
                >Token maker</a
              >
            }
            <a
              class="button"
              routerLink="/picture-tool"
              [queryParams]="toolParams()"
              title="Crop a picture or make its file smaller"
              >Picture tool</a
            >
          </div>

          <div class="layout">
            <div class="cards">
              @if (shown().length === 0) {
                <p class="empty">{{ emptyText() }}</p>
              }
              @for (folder of folders(); track folder.name) {
                @if (folder.name) {
                  <details
                    class="folder"
                    [open]="filtering() || openFolders().has(folder.name)"
                    (toggle)="toggleFolder(folder.name, $event)"
                  >
                    <summary>
                      <bdi>{{ folder.name }}</bdi>&ngsp;<span class="count"
                        >({{ folder.count }})</span
                      >
                    </summary>
                    <ng-container *ngTemplateOutlet="grid; context: { $implicit: folder.images }" />
                  </details>
                } @else {
                  <ng-container *ngTemplateOutlet="grid; context: { $implicit: folder.images }" />
                }
              }
            </div>
            <aside class="details" aria-label="The selected picture">
              @if (selected(); as picture) {
                <app-picture-details
                  [picture]="picture"
                  [src]="previewSrc(picture.id)"
                  [sameFile]="sameFile(picture)"
                  [saving]="renaming()"
                  [deleting]="deleting()"
                  [large]="canBeSmaller(picture)"
                  [shrinking]="busy()"
                  [error]="paneError()"
                  (renamed)="rename(picture, $event)"
                  (delete)="remove(picture)"
                  (shrink)="makeSmaller(picture)"
                />
              } @else {
                <p class="hint">Select a picture to see where it is used, rename or delete it.</p>
              }
            </aside>
          </div>
        </div>
      }
    </main>

    <ng-template #grid let-pictures>
      <ul class="plain-list grid">
        @for (picture of asPictures(pictures); track picture.id) {
          <li class="card" [class.selected]="picture.id === selectedId()">
            <button
              type="button"
              class="picture"
              [attr.aria-pressed]="picture.id === selectedId()"
              [attr.aria-label]="picture.name + (isUnused(picture) ? ', unused' : '')"
              (click)="select(picture.id)"
            >
              <img [appPicture]="thumbnailSrc(picture.id)" alt="" loading="lazy" />
              @if (isUnused(picture)) {
                <span
                  class="unused"
                  title="No map, token, object, floor or handout shows it. It stays until you delete it."
                  >Unused</span
                >
              }
            </button>
            <span class="name ellipsis" [title]="picture.name">{{ picture.name }}</span>
            <span class="meta">{{ meta(picture) }}</span>
          </li>
        }
      </ul>
    </ng-template>

    <app-confirm-dialog
      [open]="asking()"
      [heading]="
        'Delete ' +
        going().length +
        ' unused ' +
        (going().length === 1 ? 'picture' : 'pictures') +
        '?'
      "
      [message]="confirmMessage()"
      [confirmLabel]="
        'Delete ' + going().length + (going().length === 1 ? ' picture' : ' pictures')
      "
      (confirmed)="deleteUnused()"
      (canceled)="asking.set(false)"
    >
      <ul class="plain-list going">
        @for (picture of going().slice(0, confirmThumbnails); track picture.id) {
          <li>
            <img
              [appPicture]="thumbnailSrc(picture.id)"
              [alt]="picture.name"
              [title]="picture.name"
            />
          </li>
        }
      </ul>
      @if (going().length > confirmThumbnails) {
        <p class="more">+{{ going().length - confirmThumbnails }} more</p>
      }
    </app-confirm-dialog>
  `,
  styles: `
    main {
      --page-width: 100rem;
    }
    p {
      margin: 0;
    }
    .panel {
      padding: var(--space-md);
      background: var(--panel);
      border: 1px solid var(--border);
      border-top: 0;
      border-radius: 0 0 var(--radius) var(--radius);
    }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-sm) var(--space-md);
    }
    .search {
      width: 16rem;
    }
    .check,
    .sort {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
      white-space: nowrap;
    }
    .spacer {
      flex: 1;
    }
    .with-icon {
      display: inline-flex;
      align-items: center;
      gap: var(--space-sm);
    }
    .problem {
      margin-top: var(--space-sm);
    }
    .layout {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 20rem;
      gap: var(--space-lg);
      align-items: start;
      margin-top: var(--space-md);
    }
    .empty {
      color: var(--muted);
    }
    .details {
      position: sticky;
      top: var(--space-md);
      padding: var(--space-sm);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      background: var(--panel);
    }
    details.folder {
      margin-top: var(--space-md);
    }
    details.folder > summary {
      cursor: pointer;
      font-weight: 600;
      user-select: none;
    }
    details.folder > summary:hover {
      color: var(--accent-text);
    }
    .count {
      font-weight: normal;
      color: var(--muted);
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(8.5rem, 1fr));
      gap: var(--space-md);
      margin: var(--space-sm) 0 0;
    }
    .card {
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs);
      min-width: 0;
    }
    .picture {
      position: relative;
      display: block;
      width: 100%;
      aspect-ratio: 1;
      padding: 0;
      background: var(--inset);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      cursor: pointer;
    }
    /* Laid over the button, so that the button's own square decides the size, whatever the picture's shape. */
    .picture img {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
    .card.selected .picture {
      border-color: var(--accent);
      outline: 2px solid var(--accent);
    }
    /* A quiet mark, not a warning: an unused picture may be waiting for its turn, as a monster in a token pack. */
    .unused {
      position: absolute;
      top: var(--space-xs);
      left: var(--space-xs);
      padding: 0 var(--space-sm);
      border-radius: 999px;
      background: rgb(0 0 0 / 65%);
      color: #fff;
      font-size: var(--text-xs);
      line-height: 1.6;
    }
    .name {
      font-size: var(--text-sm);
    }
    .meta {
      color: var(--muted);
      font-size: var(--text-xs);
      font-variant-numeric: tabular-nums;
    }
    .going {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-xs);
      max-width: 32rem;
      margin-bottom: var(--space-sm);
    }
    .going img {
      width: 3rem;
      height: 3rem;
      object-fit: contain;
      background: var(--inset);
      border-radius: var(--radius-sm);
    }
    .more {
      margin-bottom: 1.25rem;
      color: var(--muted);
    }
  `,
})
export class CampaignPicturesPage {
  private readonly adminApi = inject(AdminApiService);
  private readonly confirm = inject(ConfirmService);
  private readonly route = inject(ActivatedRoute);
  /** What a merge, an import or a deletion of the unused did, or why it failed: told at the top of the page. */
  private readonly notices = inject(NoticeService);
  private readonly smaller = inject(SmallerPictures);
  private readonly store = inject(BoardStore);
  private readonly uploads = inject(PictureUploads);
  private readonly unsaved = inject(UnsavedWork);

  /** The campaign whose pictures these are, from the address: another campaign is another page. */
  protected readonly campaignId = this.route.snapshot.paramMap.get('campaignId') ?? '';
  /** Back to where the page was opened from: the Campaign page, or else the All campaigns page. */
  protected readonly back =
    this.route.snapshot.queryParamMap.get('from') === 'campaign'
      ? BACK_TO_CAMPAIGN
      : BACK_TO_ALL_CAMPAIGNS;

  /** What the picture tool is opened with: which campaign and kind its pictures are for, and the way back here. */
  protected readonly toolParams = computed(() => ({
    for: this.campaignId,
    kind: this.type(),
    from: this.route.snapshot.queryParamMap.get('from'),
  }));

  protected readonly campaignName = signal('');
  protected readonly pictures = signal<readonly CampaignPicture[]>([]);
  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);

  /** The kind of pictures shown: the tab. */
  protected readonly type = signal<ImageType>('BACKGROUND');
  protected readonly search = signal('');
  protected readonly unusedOnly = signal(false);
  protected readonly sort = signal<PictureSort>('name');
  protected readonly selectedId = signal<string | null>(null);
  /** The folders opened by hand (they start closed), by name; every folder is open while the pictures are filtered. */
  protected readonly openFolders = signal<ReadonlySet<string>>(new Set());

  /** Whether the question before deleting the unused pictures shown is open. */
  protected readonly asking = signal(false);
  /** The pictures it is about: those shown when it was opened, also when others have been added since. */
  protected readonly going = signal<readonly CampaignPicture[]>([]);
  protected readonly merging = signal(false);
  protected readonly importing = signal(false);
  protected readonly renaming = signal(false);
  protected readonly deleting = signal(false);
  /** Whether the unused pictures shown are being deleted. */
  protected readonly deletingUnused = signal(false);
  /** Why the last rename or deletion of the selected picture failed, shown in the side pane. */
  protected readonly paneError = signal<string | null>(null);

  /** Whether pictures are being made smaller, one or many. */
  protected readonly shrinking = signal(false);
  /** Whether pictures are being added. */
  protected readonly adding = signal(false);
  /** Whether one or the other is, each of which takes the browser's memory and the campaign's turn. */
  protected readonly busy = computed(() => this.shrinking() || this.adding());
  /** How far adding pictures or making many smaller has come; null when neither is under way. */
  protected readonly progress = signal<{ done: number; of: number } | null>(null);
  /** Whether that is to end with the one under way: Stop was pressed, or the page left. */
  protected readonly stopping = signal(false);
  private readonly tokenSize = signal(0);
  /** The pictures that would hardly get smaller, or cannot be read: not offered again while the page is open. */
  private readonly asSmallAsCanBe = signal<ReadonlySet<string>>(new Set());

  /** Whether pictures can be added: an admin who is not the GM of the campaign, in this tab, only tidies up. */
  protected readonly canAdd = computed(() => {
    const me = this.store.me();
    return me?.role === 'GM' && me.sessionId === this.campaignId;
  });
  /** What the tab shown is called. */
  protected readonly label = computed(
    () => PICTURE_TYPES.find((t) => t.type === this.type())?.label ?? 'the campaign',
  );

  protected readonly confirmThumbnails = CONFIRM_THUMBNAILS;
  protected readonly valueOf = valueOf;
  protected readonly checkedOf = checkedOf;
  protected readonly isUnused = isUnused;

  protected readonly subtitle = computed(() => {
    const all = this.pictures();
    if (this.loading() || this.loadError()) {
      return '';
    }
    const unused = all.filter(isUnused).length;
    return `${this.campaignName()}: ${all.length} ${all.length === 1 ? 'picture' : 'pictures'}, ${unused} unused, ${fileSize(storedBytes(all))}.`;
  });

  /** The tabs, each with how many pictures of its kind there are (how many unused, while only those are shown). */
  protected readonly tabs = computed((): TabItem<ImageType>[] => {
    const all = this.pictures();
    const unusedOnly = this.unusedOnly();
    return PICTURE_TYPES.map(({ type, label }) => {
      const ofType = all.filter((p) => p.type === type);
      const count = unusedOnly ? `${ofType.filter(isUnused).length} unused` : String(ofType.length);
      return { id: type, label: `${label} (${count})` };
    });
  });

  protected readonly unusedOfType = computed(
    () => this.pictures().filter((p) => p.type === this.type() && isUnused(p)).length,
  );

  /** The pictures shown: of the tab's kind, through the search and Unused only, in the order chosen. */
  protected readonly shown = computed(() =>
    sortPictures(
      filterPictures(this.pictures(), this.type(), this.search(), this.unusedOnly()),
      this.sort(),
    ),
  );

  /** Whether the pictures are filtered, which opens every folder so nothing found is hidden in a closed one. */
  protected readonly filtering = computed(() => this.unusedOnly() || this.search().trim() !== '');

  /** The pictures shown in their folders, each folder with how many it shows and how many of them are unused. */
  protected readonly folders = computed(() =>
    byFolder(this.shown()).map((folder) => {
      const unused = folder.images.filter(isUnused).length;
      const count =
        this.unusedOnly() || unused === 0
          ? String(folder.images.length)
          : `${folder.images.length} · ${unused} unused`;
      return { ...folder, count };
    }),
  );

  /** The unused pictures shown, which Delete unused deletes. */
  protected readonly deletable = computed(() => this.shown().filter(isUnused));

  /** The large pictures shown that something uses: an unused one is rather deleted, or the original of a smaller one. */
  protected readonly large = computed(() =>
    this.shown().filter((p) => !isUnused(p) && this.canBeSmaller(p)),
  );

  protected readonly duplicateCount = computed(() => duplicates(this.pictures()));

  protected readonly selected = computed(
    () => this.pictures().find((p) => p.id === this.selectedId()) ?? null,
  );

  /** What the question before deleting the unused pictures says: how many of what, the bytes freed, the way back. */
  protected readonly confirmMessage = computed(() => {
    const going = this.going();
    const kind = PICTURE_TYPES.find((t) => t.type === this.type());
    const what = going.length === 1 ? kind?.singular : kind?.plural;
    return (
      `${going.length} ${what ?? 'pictures'} will be deleted, freeing ${fileSize(freedBytes(going, this.pictures()))}. ` +
      'This cannot be undone. Download campaign on the Campaign page keeps a copy of everything.'
    );
  });

  /** What the cards say when none are shown. */
  protected readonly emptyText = computed(() => {
    const kind = PICTURE_TYPES.find((t) => t.type === this.type());
    const plural = kind?.plural ?? 'pictures';
    if (!this.pictures().some((p) => p.type === this.type())) {
      return `No ${plural} yet.`;
    }
    return this.unusedOnly() ? `No unused ${plural} match.` : `No ${plural} match.`;
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopping.set(true));
    void this.load(true);
  }

  /** Loads the pictures; the first time, opens the tab shown last, or else the first kind there are pictures of. */
  private async load(first = false): Promise<void> {
    try {
      const loaded = await firstValueFrom(this.adminApi.campaignPictures(this.campaignId));
      this.campaignName.set(loaded.campaignName);
      this.tokenSize.set(loaded.tokenPictureSize);
      this.pictures.set(loaded.pictures);
      if (first) {
        const stored = readString(TAB_KEY);
        const firstFilled = PICTURE_TYPES.find((t) =>
          loaded.pictures.some((p) => p.type === t.type),
        );
        this.type.set(isImageType(stored) ? stored : (firstFilled?.type ?? 'BACKGROUND'));
        this.showAsked();
      }
    } catch (e) {
      if (first) {
        this.loadError.set(errorText(e, 'Could not load the pictures.'));
      } else {
        this.notices.error(errorText(e, 'Could not load the pictures again.'));
      }
    } finally {
      this.loading.set(false);
    }
  }

  /** Selects the picture the page was opened with, as the picture tool does with the one it added last. */
  private showAsked(): void {
    const id = this.route.snapshot.queryParamMap.get('picture');
    const asked = this.pictures().find((p) => p.id === id);
    if (asked) {
      this.type.set(asked.type);
      this.selectedId.set(asked.id);
    }
  }

  protected setSort(event: Event): void {
    const value = valueOf(event);
    this.sort.set(value === 'newest' || value === 'largest' ? value : 'name');
  }

  protected chooseType(type: ImageType): void {
    this.type.set(type);
    this.selectedId.set(null);
    this.paneError.set(null);
    write(TAB_KEY, type);
  }

  protected select(id: string): void {
    this.selectedId.set(id);
    this.paneError.set(null);
  }

  /**
   * Remembers a folder opened or closed by hand. Not while filtering: then the page opens every folder itself, and a
   * folder fires its toggle event for that too, which would keep them all open once the filter is gone.
   */
  protected toggleFolder(name: string, event: Event): void {
    if (this.filtering()) {
      return;
    }
    const open = (event.target as HTMLDetailsElement).open;
    this.openFolders.update((all) => {
      const next = new Set(all);
      if (open) {
        next.add(name);
      } else {
        next.delete(name);
      }
      return next;
    });
  }

  /** The template's list, typed: a template's context is not. */
  protected asPictures(pictures: unknown): CampaignPicture[] {
    return pictures as CampaignPicture[];
  }

  protected thumbnailSrc(id: string): string {
    return this.adminApi.adminImageUrl(this.campaignId, id, THUMBNAIL_SIZE);
  }

  protected previewSrc(id: string): string {
    return this.adminApi.adminImageUrl(this.campaignId, id, PREVIEW_SIZE);
  }

  /** "1024 × 768 · 1.2 MB", or as much of it as is known. */
  protected meta(picture: CampaignPicture): string {
    const parts: string[] = [];
    if (picture.width !== null && picture.height !== null) {
      parts.push(`${picture.width} × ${picture.height}`);
    }
    if (picture.size !== undefined) {
      parts.push(fileSize(picture.size));
    }
    return parts.join(' · ');
  }

  protected sameFile(picture: CampaignPicture): number {
    return sameFileAs(picture, this.pictures());
  }

  protected async rename(picture: CampaignPicture, name: string): Promise<void> {
    if (this.renaming()) {
      return;
    }
    this.renaming.set(true);
    this.paneError.set(null);
    try {
      const updated = await firstValueFrom(
        this.adminApi.renameImage(this.campaignId, picture.id, name),
      );
      this.pictures.update((all) =>
        all.map((p) => (p.id === picture.id ? { ...p, name: updated.name } : p)),
      );
    } catch (e) {
      this.paneError.set(errorText(e, 'Could not rename the picture.'));
    } finally {
      this.renaming.set(false);
    }
  }

  /** Deletes the selected picture once asked; when something shows it by now, says what and shows it as it is. */
  protected async remove(picture: CampaignPicture): Promise<void> {
    const confirmed = await this.confirm.ask({
      heading: 'Delete picture?',
      message: this.sameFile(picture)
        ? `${picture.name} will be deleted. Its file stays, as other pictures show it.`
        : `${picture.name} will be deleted. This cannot be undone.`,
      confirmLabel: 'Delete',
    });
    if (!confirmed) {
      return;
    }
    this.deleting.set(true);
    this.paneError.set(null);
    try {
      await firstValueFrom(this.adminApi.deleteImage(this.campaignId, picture.id));
      this.pictures.update((all) => all.filter((p) => p.id !== picture.id));
      this.selectedId.set(null);
    } catch (e) {
      this.paneError.set(errorText(e, 'Could not delete the picture.'));
      await this.load();
    } finally {
      this.deleting.set(false);
    }
  }

  protected askDeleteUnused(): void {
    this.going.set(this.deletable());
    this.asking.set(true);
  }

  /** Deletes the unused pictures asked about, and says how many went and how many something shows by now. */
  protected async deleteUnused(): Promise<void> {
    this.asking.set(false);
    const ids = this.going().map((p) => p.id);
    if (ids.length === 0 || this.deletingUnused()) {
      return;
    }
    this.deletingUnused.set(true);
    try {
      const { deleted, kept } = await firstValueFrom(
        this.adminApi.deleteUnusedImages(this.campaignId, ids),
      );
      const gone = new Set(deleted);
      this.pictures.update((all) => all.filter((p) => !gone.has(p.id)));
      if (this.selectedId() !== null && gone.has(this.selectedId()!)) {
        this.selectedId.set(null);
      }
      const what = `Deleted ${deleted.length} ${deleted.length === 1 ? 'picture' : 'pictures'}`;
      if (kept.length > 0) {
        this.notices.warning(
          `${what}. ${kept.length} ${kept.length === 1 ? 'is' : 'are'} now used and ${kept.length === 1 ? 'was' : 'were'} kept.`,
        );
        await this.load();
      } else {
        this.notices.success(`${what}.`);
      }
    } catch (e) {
      this.notices.error(errorText(e, 'Could not delete the pictures.'));
    } finally {
      this.deletingUnused.set(false);
    }
  }

  /** Whether the picture is larger than it would be uploaded today, and not found to be as small as it can be. */
  protected canBeSmaller(picture: CampaignPicture): boolean {
    return isLarge(picture, this.tokenSize()) && !this.asSmallAsCanBe().has(picture.id);
  }

  /** Gives the selected picture a smaller file, and offers to take that back. */
  protected async makeSmaller(picture: CampaignPicture): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.shrinking.set(true);
    this.paneError.set(null);
    try {
      const made = await this.smaller.make(this.campaignId, picture, this.tokenSize());
      if (!made) {
        this.leaveAsItIs(picture);
        this.notices.info(`${picture.name} would hardly get smaller, so it was left as it is.`);
        return;
      }
      await this.load();
      if (this.selectedId() === picture.id) {
        this.selectedId.set(made.imageId);
      }
      this.notices.info(
        `${picture.name} made smaller: ${fileSize(made.before)} to ${fileSize(made.after)}. The original is kept as an unused picture.`,
        { label: 'Undo', run: () => void this.putOriginalBack(picture, made.imageId) },
      );
    } catch (e) {
      this.paneError.set(errorText(e, 'Could not make the picture smaller.'));
    } finally {
      this.shrinking.set(false);
    }
  }

  private leaveAsItIs(picture: CampaignPicture): void {
    this.asSmallAsCanBe.update((ids) => new Set(ids).add(picture.id));
  }

  /** Puts the original of a picture back in the place of the smaller one ({@code imageId}). */
  private async putOriginalBack(original: CampaignPicture, imageId: string): Promise<void> {
    try {
      await firstValueFrom(
        this.adminApi.putOriginalImageBack(this.campaignId, imageId, original.id),
      );
      await this.load();
      if (this.selectedId() === imageId) {
        this.selectedId.set(original.id);
      }
      this.notices.success(`${original.name} is the original again.`);
    } catch (e) {
      this.notices.error(errorText(e, 'Could not put the original back.'));
    }
  }

  /**
   * Gives the large pictures shown smaller files once asked, one after the other: each is in its place as soon as it is
   * ready, so what is done stays done when this is stopped or the page left.
   */
  protected async makeAllSmaller(): Promise<void> {
    const going = this.large();
    const one = going.length === 1;
    const confirmed = await this.confirm.ask({
      heading: `Make ${going.length} ${one ? 'picture' : 'pictures'} smaller?`,
      message:
        `${one ? 'It takes' : 'They take'} ${fileSize(storedBytes(going))} now. ${one ? 'It gets a smaller file' : 'Each gets a smaller file'}, as new uploads do, ` +
        'and open boards load it at once. ' +
        `${one ? 'The original is' : 'The originals are'} kept as unused pictures until you delete them.`,
      confirmLabel: `Make ${going.length} smaller`,
    });
    if (!confirmed || this.busy()) {
      return;
    }
    this.shrinking.set(true);
    this.stopping.set(false);
    let [made, left, refused, failed, failedInARow, before, after] = [0, 0, 0, 0, 0, 0, 0];
    for (const [done, picture] of going.entries()) {
      // Several in a row: the server is away, or the login has ended
      if (this.stopping() || failedInARow === 3) {
        break;
      }
      this.progress.set({ done, of: going.length });
      try {
        const small = await this.smaller.make(this.campaignId, picture, this.tokenSize());
        if (small) {
          made++;
          before += small.before;
          after += small.after;
        } else {
          left++;
          this.leaveAsItIs(picture);
        }
        failedInARow = 0;
      } catch (e) {
        // The server's word on this picture, which it will not change soon
        if ([400, 409].includes(apiError(e)?.status ?? 0)) {
          refused++;
          failedInARow = 0;
          this.leaveAsItIs(picture);
        } else {
          failed++;
          failedInARow++;
        }
      }
    }
    await this.load();
    this.progress.set(null);
    this.shrinking.set(false);
    const text = [
      made > 0
        ? `Made ${made} ${made === 1 ? 'picture' : 'pictures'} smaller: ${fileSize(before)} to ${fileSize(after)}. Delete the unused originals to free their room.`
        : 'No picture was made smaller.',
      left > 0 ? `${left} would hardly get smaller.` : '',
      refused > 0 ? `${refused} must stay as ${refused === 1 ? 'it is' : 'they are'} for now.` : '',
      failed > 0 ? `${failed} could not be made smaller: try again.` : '',
    ]
      .filter(Boolean)
      .join(' ');
    if (failed > 0) {
      this.notices.warning(text);
    } else {
      this.notices.info(text);
    }
  }

  /**
   * Adds the files as pictures of the kind shown, one after the other, each made smaller first as any upload is: what
   * has been added stays so when this is stopped or the page left.
   */
  protected async addPictures(files: readonly File[]): Promise<void> {
    if (!this.canAdd() || this.busy()) {
      return;
    }
    const [type, to] = [this.type(), this.label()];
    const had = new Set(this.pictures().map((p) => p.id));
    const added = new Set<string>();
    const failed: FailedFile[] = [];
    let [there, tried, failedInARow, shrunk, before, after] = [0, 0, 0, 0, 0, 0];
    let gone = false;
    this.adding.set(true);
    // The files are kept nowhere but here: until the end, also once the page is left, no new version loads by itself
    const untrack = this.unsaved.trackOpen(this.adding);
    this.stopping.set(false);
    for (const file of files) {
      // Several in a row: the server is away, or the login has ended. A GM made a player meanwhile adds no more: a
      // player may only upload pictures for tokens
      if (this.stopping() || !this.canAdd() || failedInARow === 3) {
        break;
      }
      this.progress.set({ done: tried++, of: files.length });
      try {
        const { imageId, bytes } = await this.uploads
          .uploadQuietly(file, this.campaignId, type, this.tokenSize())
          .catch((e: unknown) => {
            if (e instanceof StoredAfterLeaving) {
              gone = true;
              return { imageId: e.imageId, bytes: null };
            }
            throw e;
          });
        failedInARow = 0;
        // The server gives the picture the campaign has when it is the same one under the same name
        if (had.has(imageId) || added.has(imageId)) {
          there++;
          continue;
        }
        added.add(imageId);
        if (bytes !== null) {
          shrunk++;
          before += file.size;
          after += bytes;
        }
      } catch (e) {
        failed.push({ name: file.name, why: uploadFailure('picture', e), open: leavesOpen(e) });
        // The server's word on this file says nothing of the next one
        failedInARow = [400, 413, 415].includes(apiError(e)?.status ?? 0) ? 0 : failedInARow + 1;
      }
    }
    if (this.canAdd()) {
      await this.load(); // else the server would refuse it
    }
    this.progress.set(null);
    this.adding.set(false);
    untrack();
    const unsure = failed.filter((f) => f.open);
    if (added.size + unsure.length > 0) {
      // None of them when they could not be loaded: the other tabs then only hear that there are new ones
      const fresh = this.pictures().filter((p) => added.has(p.id));
      tellTokensAdded(
        this.campaignId,
        fresh.map(({ id, name, folder, type, contentType, createdAt }) => ({
          id,
          name,
          folder,
          type,
          contentType,
          createdAt,
        })),
      );
    }
    const count = added.size;
    const left = files.length - tried;
    const text = [
      count === 0
        ? unsure.length > 0
          ? ''
          : 'No picture was added.'
        : count < files.length
          ? `Added ${count} of ${files.length} pictures to ${to}.`
          : `Added ${count} ${count === 1 ? 'picture' : 'pictures'} to ${to}.`,
      shrunk > 0
        ? `${shrunk} ${shrunk === 1 ? 'was' : 'were'} made smaller: ${fileSize(before)} to ${fileSize(after)}.`
        : '',
      there > 0 ? `${there} ${there === 1 ? 'was' : 'were'} there already.` : '',
      listed(
        'Not added',
        failed.filter((f) => !f.open),
      ),
      listed(
        'Perhaps not added',
        unsure,
        ' Choose them again to be sure: one that is there already is not added twice.',
      ),
      gone ? 'The campaign is no longer open in this tab.' : '',
      left > 0 ? `${left} ${left === 1 ? 'was' : 'were'} not tried.` : '',
    ]
      .filter(Boolean)
      .join(' ');
    if (failed.length > 0 || gone) {
      this.notices.warning(text);
    } else if (count > 0) {
      this.notices.success(text);
    } else {
      this.notices.info(text);
    }
  }

  /** Merges the duplicates, then shows the pictures as they are now. */
  protected async merge(): Promise<void> {
    if (this.merging()) {
      return;
    }
    this.merging.set(true);
    try {
      const { merged } = await firstValueFrom(this.adminApi.mergeDuplicateImages(this.campaignId));
      await this.load();
      this.notices.success(`Merged ${merged} duplicate ${merged === 1 ? 'picture' : 'pictures'}.`);
    } catch (e) {
      this.notices.error(errorText(e, 'Could not merge the duplicates.'));
    } finally {
      this.merging.set(false);
    }
  }

  /** Adds the images in a ZIP file as token pictures, each in the folder it has in the file. */
  protected async importZip(files: File[]): Promise<void> {
    const [file] = files;
    if (!file || this.importing()) {
      return;
    }
    this.importing.set(true);
    try {
      const result = await firstValueFrom(this.adminApi.importImages(this.campaignId, file));
      const added = result.images.length;
      const existing = result.existing
        ? `; ${result.existing} ${result.existing === 1 ? 'was' : 'were'} already there`
        : '';
      const skipped = result.skipped
        ? `; skipped ${result.skipped} ${result.skipped === 1 ? 'file that is' : 'files that are'} not an image, or not one that can be used`
        : '';
      await this.load();
      this.notices.success(
        `Imported ${added} token ${added === 1 ? 'picture' : 'pictures'}${existing}${skipped}.`,
      );
    } catch (e) {
      this.notices.error(
        apiError(e)?.tooLarge
          ? `The file is too large to import. ${errorText(e, '')}`.trim()
          : 'Could not import the images. Choose a ZIP file with PNG, JPEG, GIF or WebP images.',
      );
    } finally {
      this.importing.set(false);
    }
  }
}
