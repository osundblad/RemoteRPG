import { FileButton } from '../ui/file-button';
import { errorText } from '../core/api-error';
import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { apiError } from '../core/api-error';
import { THUMBNAIL_SIZE } from '../core/api-urls';
import { AdminApiService } from '../core/admin-api.service';
import { ImageInfo, ImageType } from '../core/models';
import { ConfirmService } from '../ui/confirm';
import { fileSize } from '../ui/file-size';
import { Icon } from '../ui/icon';
import { valueOf } from '../ui/dom-events';
import { RetryingPicture } from '../ui/retrying-picture';

/**
 * Admin: the images of one campaign, as its row on the admin page shows them when opened. Grouped by type
 * (backgrounds, tokens, objects), each group foldable on its own and sorted into its folders; each image with a
 * thumbnail (enlarged while hovered or focused), its name to change, its size ("shared" when other pictures show the
 * same bytes, which the campaign keeps once), and a trashcan, which the server refuses while anything shows the
 * picture. Token images can be added from a ZIP file, and pictures that are the same picture more than once (the same
 * bytes, name and type) merged into one.
 */
@Component({
  selector: 'app-campaign-images',
  imports: [FileButton, NgTemplateOutlet, Icon, RetryingPicture],
  template: `
    @if (imagesLoading()) {
      <p class="empty" role="status">Loading images...</p>
    } @else if (imagesError(); as message) {
      <p class="problem" role="alert">{{ message }}</p>
    } @else {
      <div class="merge">
        <button
          type="button"
          [disabled]="duplicateCount() === 0 || merging()"
          title="Join the pictures of the same type with the same file and the same name into one; whatever showed them shows the one kept"
          (click)="merge(sessionId())"
        >
          {{ merging() ? 'Merging...' : 'Merge duplicates (' + duplicateCount() + ')' }}
        </button>
        @if (mergeNotice(); as notice) {
          <span class="saved" role="status">{{ notice }}</span>
        }
        @if (mergeError(); as message) {
          <span class="problem" role="alert">{{ message }}</span>
        }
      </div>
      @for (group of groups(); track group.type) {
        <details class="group" open>
          <summary>{{ group.label }} ({{ group.count }})</summary>
          @if (group.type === 'TOKEN') {
            <div class="group-actions">
              <button
                type="button"
                class="with-icon"
                appFileButton
                accept=".zip,application/zip"
                fileInputName="libraryInput"
                [disabled]="importingImages()"
                title="Add every image in a ZIP file as a token image; the folders in the file become image folders"
                (picked)="importLibrary(sessionId(), $event)"
              >
                <app-icon name="import" [size]="16" />
                {{ importingImages() ? 'Importing...' : 'Import token images (zip)' }}
              </button>
              @if (libraryNotice(); as notice) {
                <span class="saved" role="status">{{ notice }}</span>
              }
              @if (libraryError(); as message) {
                <span class="problem" role="alert">{{ message }}</span>
              }
            </div>
          }
          @if (group.count === 0) {
            <p class="empty">No {{ group.label.toLowerCase() }}.</p>
          } @else {
            @for (folder of group.folders; track folder.name) {
              @if (folder.name) {
                <details class="folder">
                  <summary>{{ folder.name }} ({{ folder.images.length }})</summary>
                  <ng-container
                    *ngTemplateOutlet="
                      imageList;
                      context: { $implicit: folder.images, sessionId: sessionId() }
                    "
                  />
                </details>
              } @else {
                <ng-container
                  *ngTemplateOutlet="
                    imageList;
                    context: { $implicit: folder.images, sessionId: sessionId() }
                  "
                />
              }
            }
          }
        </details>
      }
    }

    <ng-template #imageList let-images let-sessionId="sessionId">
      <ul class="plain-list images">
        @for (image of images; track image.id) {
          <li>
            <img
              class="thumb"
              tabindex="0"
              [appPicture]="imageSrc(sessionId, image.id)"
              [alt]="image.name"
              (mouseenter)="showPreview(sessionId, image)"
              (mouseleave)="hidePreview()"
              (focus)="showPreview(sessionId, image)"
              (blur)="hidePreview()"
            />
            <input
              [attr.aria-label]="'Name of ' + image.name"
              [value]="draftFor(image)"
              maxlength="100"
              (input)="setDraft(image.id, $event)"
            />
            <span class="size">{{ sizeOf(image) }}</span>
            <span class="shared" [attr.title]="sharedTitle(image)">{{
              sharedWith(image) ? 'shared' : ''
            }}</span>
            <button type="button" [disabled]="!canSave(image)" (click)="saveName(sessionId, image)">
              Save
            </button>
            @if (!image.builtin) {
              <button
                type="button"
                class="trash"
                [disabled]="deleting() === image.id"
                [attr.aria-label]="'Delete ' + image.name"
                title="Delete the picture; refused while a map, token, object or floor shows it"
                (click)="remove(sessionId, image)"
              >
                <app-icon name="trash" [size]="16" />
              </button>
            }
            @if (errorFor(image); as message) {
              <span class="problem" role="alert">{{ message }}</span>
            }
          </li>
        }
      </ul>
    </ng-template>

    @if (preview(); as p) {
      <div class="preview-overlay floating" aria-hidden="true">
        <img [appPicture]="p.src" [alt]="p.name" />
        <span class="ellipsis">{{ p.name }}</span>
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    p {
      margin: 0;
    }
    .empty {
      color: var(--muted);
    }
    .with-icon {
      display: inline-flex;
      align-items: center;
      gap: var(--space-sm);
    }
    details.group {
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: var(--space-sm);
      margin-bottom: var(--space-sm);
    }
    details.group > summary {
      cursor: pointer;
      font-weight: 600;
      user-select: none;
      padding: var(--space-2xs) 0;
    }
    details.group > summary:hover,
    details.folder > summary:hover {
      color: var(--accent-text);
    }
    .merge,
    .group-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-sm);
      margin: 0.4rem 0;
    }
    details.folder {
      margin: 0.3rem 0 0 var(--space-xs);
      padding-left: var(--space-sm);
      border-left: 1px solid var(--border);
    }
    details.folder > summary {
      cursor: pointer;
      color: var(--muted);
      user-select: none;
    }
    ul.images {
      margin: 0.4rem 0 0;
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    ul.images li {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
    }
    img.thumb {
      width: 2.5rem;
      height: 2.5rem;
      object-fit: cover;
      border-radius: var(--radius-sm);
      background: var(--inset);
      cursor: zoom-in;
      flex: none;
    }
    ul.images input {
      flex: 1;
      max-width: 24rem;
    }
    /* The size and "shared" as columns: as wide in every row, so they line up. */
    .size {
      flex: none;
      width: 4.5rem;
      text-align: right;
      font-variant-numeric: tabular-nums;
      color: var(--muted);
    }
    .shared {
      flex: none;
      width: 3.5rem;
      font-size: var(--text-sm);
      color: var(--muted);
    }
    .preview-overlay {
      position: fixed;
      right: var(--space-xl);
      bottom: var(--space-xl);
      z-index: var(--z-window);
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--space-sm);
      padding: var(--space-sm);
      pointer-events: none;
    }
    .preview-overlay img {
      max-width: min(40vw, 480px);
      max-height: min(60vh, 480px);
      object-fit: contain;
      border-radius: var(--radius);
    }
    .preview-overlay span {
      color: var(--muted);
      font-size: var(--text-sm);
      max-width: 40vw;
    }
  `,
})
export class CampaignImages {
  private readonly adminApi = inject(AdminApiService);
  private readonly confirm = inject(ConfirmService);

  /** The campaign whose images are shown; they are loaded again when it changes. */
  readonly sessionId = input.required<string>();
  /**
   * Called when a campaign's pictures grew or shrank in number, with by how many: token images imported (more),
   * pictures deleted or merged (fewer). A callback rather than an output: an import can end after the images were
   * hidden, which destroys this component, and an output of a destroyed component tells nobody.
   */
  readonly countChanged = input<(sessionId: string, change: number) => void>(() => undefined);

  protected readonly images = signal<readonly ImageInfo[]>([]);
  /** Whether the images are being loaded, as they are first of all. */
  protected readonly imagesLoading = signal(true);
  /** Why the images could not be loaded, shown instead of them. */
  protected readonly imagesError = signal<string | null>(null);
  /** Why the last rename or deletion failed, shown beside its image while the list stays. */
  protected readonly rowError = signal<{ imageId: string; message: string } | null>(null);
  /** Edited-but-unsaved names, keyed by image id. */
  private readonly drafts = signal<Record<string, string>>({});
  /** The image shown enlarged while a thumbnail is hovered or focused. */
  protected readonly preview = signal<{ src: string; name: string } | null>(null);
  protected readonly importingImages = signal(false);
  /** The outcome of the last token image import, for the campaign whose images are shown. */
  protected readonly libraryNotice = signal<string | null>(null);
  protected readonly libraryError = signal<string | null>(null);
  /** The picture being deleted, if one is. */
  protected readonly deleting = signal<string | null>(null);
  protected readonly merging = signal(false);
  /** The outcome of the last merge of duplicates. */
  protected readonly mergeNotice = signal<string | null>(null);
  protected readonly mergeError = signal<string | null>(null);

  /** How many of the campaign's pictures show each of its stored bytes, by the bytes' id. */
  private readonly showing = computed(() => {
    const counts = new Map<string, number>();
    for (const image of this.images()) {
      if (image.dataId) {
        counts.set(image.dataId, (counts.get(image.dataId) ?? 0) + 1);
      }
    }
    return counts;
  });
  /** How many pictures a merge of duplicates would take away. */
  protected readonly duplicateCount = computed(() => duplicates(this.images()));

  /** The images split into independently foldable groups, backgrounds first, each sorted into folders. */
  protected readonly groups = computed(() => {
    const all = this.images();
    return IMAGE_GROUPS.map(({ type, label }) => {
      const images = all.filter((i) => i.type === type);
      return { type, label, count: images.length, folders: byFolder(images) };
    });
  });

  constructor() {
    effect(() => {
      const sessionId = this.sessionId();
      untracked(() => void this.load(sessionId));
    });
  }

  private async load(sessionId: string): Promise<void> {
    this.images.set([]);
    this.drafts.set({});
    this.imagesError.set(null);
    this.rowError.set(null);
    this.libraryNotice.set(null);
    this.libraryError.set(null);
    this.mergeNotice.set(null);
    this.mergeError.set(null);
    this.imagesLoading.set(true);
    // Another campaign may be shown while this one's images load: then its answer is not shown.
    const stillOpen = () => this.sessionId() === sessionId;
    try {
      const loaded = await firstValueFrom(this.adminApi.adminSessionImages(sessionId));
      if (stillOpen()) {
        this.images.set(loaded);
        this.drafts.set(Object.fromEntries(loaded.map((image) => [image.id, image.name])));
      }
    } catch (e) {
      if (stillOpen()) {
        this.imagesError.set(errorText(e, 'Could not load the images.'));
      }
    } finally {
      if (stillOpen()) {
        this.imagesLoading.set(false);
      }
    }
  }

  /** Adds the images in a ZIP file to the campaign as token images, each in the folder it has in the file. */
  protected async importLibrary(sessionId: string, files: File[]): Promise<void> {
    const [file] = files;
    if (!file || this.importingImages()) {
      return;
    }
    this.importingImages.set(true);
    this.libraryNotice.set(null);
    this.libraryError.set(null);
    try {
      const result = await firstValueFrom(this.adminApi.importImages(sessionId, file));
      const added = result.images;
      if (this.sessionId() === sessionId) {
        this.images.update((all) => [...added, ...all]);
        this.drafts.update((all) => ({
          ...all,
          ...Object.fromEntries(added.map((image) => [image.id, image.name])),
        }));
      }
      this.countChanged()(sessionId, added.length);
      const existing = result.existing
        ? `; ${result.existing} ${result.existing === 1 ? 'was' : 'were'} already there`
        : '';
      const skipped = result.skipped
        ? `; skipped ${result.skipped} ${result.skipped === 1 ? 'file that is' : 'files that are'} not an image`
        : '';
      this.libraryNotice.set(
        `Imported ${added.length} token ${added.length === 1 ? 'image' : 'images'}${existing}${skipped}.`,
      );
    } catch (e) {
      this.libraryError.set(
        apiError(e)?.tooLarge
          ? 'The file is too large to import; the limit is 100 MB.'
          : 'Could not import the images. Choose a ZIP file with PNG, JPEG, GIF or WebP images.',
      );
    } finally {
      this.importingImages.set(false);
    }
  }

  protected imageSrc(sessionId: string, imageId: string): string {
    return this.adminApi.adminImageUrl(sessionId, imageId, THUMBNAIL_SIZE);
  }

  protected showPreview(sessionId: string, image: ImageInfo): void {
    this.preview.set({
      src: this.adminApi.adminImageUrl(sessionId, image.id, PREVIEW_SIZE),
      name: image.name,
    });
  }

  protected hidePreview(): void {
    this.preview.set(null);
  }

  protected draftFor(image: ImageInfo): string {
    return this.drafts()[image.id] ?? image.name;
  }

  protected setDraft(imageId: string, event: Event): void {
    const value = valueOf(event);
    this.drafts.update((all) => ({ ...all, [imageId]: value }));
  }

  /** Why the last rename or deletion of this image failed, or null. */
  protected errorFor(image: ImageInfo): string | null {
    const failed = this.rowError();
    return failed?.imageId === image.id ? failed.message : null;
  }

  /** The size of the bytes the picture shows; nothing when it is not known. */
  protected sizeOf(image: ImageInfo): string {
    return image.size === undefined ? '' : fileSize(image.size);
  }

  /** How many other pictures of the campaign show the same bytes. */
  protected sharedWith(image: ImageInfo): number {
    return image.dataId ? (this.showing().get(image.dataId) ?? 1) - 1 : 0;
  }

  protected sharedTitle(image: ImageInfo): string | null {
    const others = this.sharedWith(image);
    return others
      ? `Its file is stored once, for this picture and ${others} ${others === 1 ? 'other' : 'others'}`
      : null;
  }

  /** Deletes the picture once asked; the server refuses while anything of the campaign shows it, saying what. */
  protected async remove(sessionId: string, image: ImageInfo): Promise<void> {
    const confirmed = await this.confirm.ask({
      heading: 'Delete picture?',
      message: this.sharedWith(image)
        ? `${image.name} will be deleted. Its file stays, as other pictures show it.`
        : `${image.name} will be deleted. This cannot be undone.`,
      confirmLabel: 'Delete',
    });
    if (!confirmed) {
      return;
    }
    this.deleting.set(image.id);
    this.rowError.set(null);
    try {
      await firstValueFrom(this.adminApi.deleteImage(sessionId, image.id));
      if (this.sessionId() === sessionId) {
        this.images.update((all) => all.filter((item) => item.id !== image.id));
      }
      this.countChanged()(sessionId, -1);
    } catch (e) {
      this.rowError.set({
        imageId: image.id,
        message: errorText(e, 'Could not delete the picture.'),
      });
    } finally {
      this.deleting.set(null);
    }
  }

  /** Merges the duplicates, then shows the pictures as they are now. */
  protected async merge(sessionId: string): Promise<void> {
    if (this.merging()) {
      return;
    }
    this.merging.set(true);
    this.mergeNotice.set(null);
    this.mergeError.set(null);
    try {
      const { merged } = await firstValueFrom(this.adminApi.mergeDuplicateImages(sessionId));
      this.countChanged()(sessionId, -merged);
      const loaded = await firstValueFrom(this.adminApi.adminSessionImages(sessionId));
      if (this.sessionId() === sessionId) {
        this.images.set(loaded);
        this.drafts.set(Object.fromEntries(loaded.map((image) => [image.id, image.name])));
        this.mergeNotice.set(
          `Merged ${merged} duplicate ${merged === 1 ? 'picture' : 'pictures'}.`,
        );
      }
    } catch (e) {
      this.mergeError.set(errorText(e, 'Could not merge the duplicates.'));
    } finally {
      this.merging.set(false);
    }
  }

  /** A name may be saved when it is non-blank and differs from the stored one. */
  protected canSave(image: ImageInfo): boolean {
    const draft = this.draftFor(image).trim();
    return draft.length > 0 && draft !== image.name;
  }

  protected async saveName(sessionId: string, image: ImageInfo): Promise<void> {
    if (!this.canSave(image)) {
      return;
    }
    const name = this.draftFor(image).trim();
    this.rowError.set(null);
    try {
      const updated = await firstValueFrom(this.adminApi.renameImage(sessionId, image.id, name));
      this.images.update((all) => all.map((item) => (item.id === image.id ? updated : item)));
      this.drafts.update((all) => ({ ...all, [image.id]: updated.name }));
    } catch {
      this.rowError.set({ imageId: image.id, message: 'Could not rename the image.' });
    }
  }
}

/** Pixels asked for the hover preview, which is shown at most 480 CSS pixels wide. */
const PREVIEW_SIZE = 512;

const IMAGE_GROUPS: readonly { type: ImageType; label: string }[] = [
  { type: 'BACKGROUND', label: 'Backgrounds' },
  { type: 'TOKEN', label: 'Tokens' },
  { type: 'OBJECT', label: 'Objects' },
  { type: 'FLOOR', label: 'Floors' },
  { type: 'HANDOUT', label: 'Handouts' },
];

/**
 * How many pictures a merge of duplicates takes away: of each set that is the same picture more than once (the same
 * bytes, name and type, as the server merges them), all but one.
 */
export function duplicates(images: readonly ImageInfo[]): number {
  const sets = new Set<string>();
  let known = 0;
  for (const image of images) {
    if (image.dataId) {
      known++;
      sets.add(JSON.stringify([image.dataId, image.name, image.type]));
    }
  }
  return known - sets.size;
}

/** The images by folder, the images in no folder first and the folders in alphabetical order. */
export function byFolder(images: readonly ImageInfo[]): { name: string; images: ImageInfo[] }[] {
  const folders = new Map<string, ImageInfo[]>();
  for (const image of images) {
    const name = image.folder ?? '';
    const list = folders.get(name);
    if (list) {
      list.push(image);
    } else {
      folders.set(name, [image]);
    }
  }
  return [...folders]
    .map(([name, list]) => ({ name, images: list }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
