import { FileButton } from '../ui/file-button';
import { errorText } from '../core/api-error';
import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { apiError } from '../core/api-error';
import { THUMBNAIL_SIZE } from '../core/api-urls';
import { AdminApiService } from '../core/admin-api.service';
import { ImageInfo, ImageType } from '../core/models';
import { Icon } from '../ui/icon';
import { valueOf } from '../ui/dom-events';
import { RetryingPicture } from '../ui/retrying-picture';

/**
 * Admin: the images of one campaign, as its row on the admin page shows them when opened. Grouped by type
 * (backgrounds, tokens, objects), each group foldable on its own and sorted into its folders; each image with a
 * thumbnail (enlarged while hovered or focused) and its name to change. Token images can be added from a ZIP file.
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
      <ul class="images">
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
            <button type="button" [disabled]="!canSave(image)" (click)="saveName(sessionId, image)">
              Save
            </button>
            @if (renameErrorFor(image); as message) {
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
      list-style: none;
      margin: 0.4rem 0 0;
      padding: 0;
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

  /** The campaign whose images are shown; they are loaded again when it changes. */
  readonly sessionId = input.required<string>();
  /**
   * Called when token images were imported into a campaign, with how many. A callback rather than an output: an import
   * can end after the images were hidden, which destroys this component, and an output of a destroyed component tells
   * nobody.
   */
  readonly imported = input<(sessionId: string, added: number) => void>(() => undefined);

  protected readonly images = signal<readonly ImageInfo[]>([]);
  /** Whether the images are being loaded, as they are first of all. */
  protected readonly imagesLoading = signal(true);
  /** Why the images could not be loaded, shown instead of them. */
  protected readonly imagesError = signal<string | null>(null);
  /** Why the last rename failed, shown beside its image while the list stays. */
  protected readonly renameError = signal<{ imageId: string; message: string } | null>(null);
  /** Edited-but-unsaved names, keyed by image id. */
  private readonly drafts = signal<Record<string, string>>({});
  /** The image shown enlarged while a thumbnail is hovered or focused. */
  protected readonly preview = signal<{ src: string; name: string } | null>(null);
  protected readonly importingImages = signal(false);
  /** The outcome of the last token image import, for the campaign whose images are shown. */
  protected readonly libraryNotice = signal<string | null>(null);
  protected readonly libraryError = signal<string | null>(null);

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
    this.renameError.set(null);
    this.libraryNotice.set(null);
    this.libraryError.set(null);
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
      this.imported()(sessionId, added.length);
      const skipped = result.skipped
        ? `; skipped ${result.skipped} ${result.skipped === 1 ? 'file that is' : 'files that are'} not an image`
        : '';
      this.libraryNotice.set(
        `Imported ${added.length} token ${added.length === 1 ? 'image' : 'images'}${skipped}.`,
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

  /** Why the last rename of this image failed, or null. */
  protected renameErrorFor(image: ImageInfo): string | null {
    const failed = this.renameError();
    return failed?.imageId === image.id ? failed.message : null;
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
    this.renameError.set(null);
    try {
      const updated = await firstValueFrom(this.adminApi.renameImage(sessionId, image.id, name));
      this.images.update((all) => all.map((item) => (item.id === image.id ? updated : item)));
      this.drafts.update((all) => ({ ...all, [image.id]: updated.name }));
    } catch {
      this.renameError.set({ imageId: image.id, message: 'Could not rename the image.' });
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
];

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
