import {
  booleanAttribute,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { THUMBNAIL_SIZE } from '../core/api-urls';
import { BoardStore } from '../core/board.store';
import { CampaignImages } from '../core/commands/campaign-images';
import { ImageInfo, ImageType, ImageUrlBuilder, LibraryImage, SamplePicture } from '../core/models';
import { JustAddedTokens, TokenMakerTabLink } from '../core/token-maker-tab';
import { LibraryPicker } from '../library/library-picker';
import { Icon } from '../ui/icon';
import { ConfirmDialog } from './confirm-dialog';
import { MAP_UPLOAD_ACCEPT, mapFileKind, PICTURE_ACCEPT } from './map-file-kind';
import { valueOf } from '../ui/dom-events';
import { PicturePrompt } from '../uploads/picture-prompt.service';
import { LARGE_BYTES, PictureUploads } from '../uploads/picture-uploads.service';
import { RetryingPicture } from '../ui/retrying-picture';

/**
 * Picks an image by uploading a file, by reusing one already stored for the campaign, or from the server's image
 * library (which copies it into the campaign the first time, and is then reported as a campaign image). The search lists only
 * images of the given {@link imageType} (backgrounds for a map, token pictures for a token) whose folder and name hold every
 * word typed. The parent supplies a
 * loader and a URL builder and decides what to do with the choice; this component only shows the picker and reports
 * what was chosen, keeping the just-picked name visible for the heading until a {@link resetKey} change forgets it.
 */
@Component({
  selector: 'app-image-selector',
  imports: [
    Icon,
    ConfirmDialog,
    LibraryPicker,
    NgTemplateOutlet,
    RetryingPicture,
    TokenMakerTabLink,
  ],
  template: `
    @if (heading(); as h) {
      <p class="hint">{{ h }}</p>
    }
    <div class="file-row">
      <label class="file" [title]="uploadTitle()">
        <span class="file-button"><app-icon name="image" [size]="16" /> Upload...</span>
        <input
          type="file"
          [accept]="accept()"
          class="sr-only"
          [attr.aria-label]="fileLabel()"
          (change)="onFile($event)"
        />
      </label>
      <button
        type="button"
        class="library"
        title="Choose a picture from the image library"
        [disabled]="usingLibrary()"
        (click)="pickingFromLibrary.set(true)"
      >
        Library...
      </button>
      @if (imageType() === 'TOKEN') {
        <a class="button" href="#/tokens" appTokenMakerTab [title]="tokenMakerTitle()"
          >Token maker<span class="sr-only"> (opens in another tab)</span></a
        >
      }
      <!-- A source of pictures of the parent's own, beside these (the map's Generate...). -->
      <ng-content select="[extraButton]" />
      @if (clearable()) {
        <button
          type="button"
          class="trash"
          [attr.aria-label]="clearTexts().label"
          [title]="clearTexts().label"
          (click)="confirmingClear.set(true)"
        >
          <app-icon name="trash" [size]="16" />
        </button>
      }
    </div>
    <input
      type="search"
      class="search"
      [attr.aria-label]="searchLabel()"
      placeholder="Search this campaign"
      [title]="searchLabel() + ': type part of a name or folder'"
      [value]="search()"
      (focus)="ensureLoaded()"
      (input)="search.set(valueOf($event))"
    />
    @if (pickingFromLibrary()) {
      <app-library-picker
        [samples]="imageType()"
        (picked)="fromLibrary($event)"
        (pickedSample)="fromSample($event)"
        (canceled)="pickingFromLibrary.set(false)"
      />
    }
    @if (libraryError()) {
      <p class="problem">Could not use the chosen picture.</p>
    }
    <app-confirm-dialog
      [open]="confirmingClear()"
      [heading]="clearTexts().heading"
      [message]="clearTexts().message"
      [confirmLabel]="clearTexts().label"
      (confirmed)="clear()"
      (canceled)="confirmingClear.set(false)"
    />
    @if (search().trim()) {
      @if (matches().length === 0) {
        <p class="hint">No matching images.</p>
      } @else {
        <ul class="plain-list images">
          @for (image of matches(); track image.id) {
            <ng-container *ngTemplateOutlet="row; context: { $implicit: image }" />
          }
        </ul>
      }
    } @else if (justAdded().length) {
      <p class="hint">Just added</p>
      <ul class="plain-list images" aria-label="Just added">
        @for (image of justAdded(); track image.id) {
          <ng-container *ngTemplateOutlet="row; context: { $implicit: image }" />
        }
      </ul>
    }
    <ng-template #row let-image>
      <li>
        <button
          type="button"
          [title]="image.folder ? image.folder + '/' + image.name : image.name"
          (click)="chooseExisting(image)"
          (dblclick)="search.set('')"
        >
          <img
            [appPicture]="urlFor(image.id)"
            [alt]="image.name"
            width="40"
            height="40"
            loading="lazy"
            decoding="async"
          />
          <span class="ellipsis">{{ image.name }}</span>
        </button>
      </li>
    </ng-template>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    .problem {
      margin: 0;
    }
    /* The buttons wrap rather than run out of a narrow sidebar. */
    .file-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-sm);
    }
    .search {
      width: 100%;
    }
    .library {
      flex: none;
    }
    .file-row .trash {
      margin-left: auto;
    }
    /* Drawn as the button beside it, as it is one: it opens the file picker. */
    .file-button {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
      padding: var(--space-sm) var(--space-md);
      background: var(--field);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      cursor: pointer;
    }
    .file-button:hover {
      border-color: var(--accent);
    }
    /* The file input inside is hidden (but reachable with Tab), so the button it is drawn as shows the focus ring. */
    .file:has(:focus-visible) .file-button {
      outline: 2px solid var(--accent-text);
      outline-offset: 2px;
    }
    ul.images {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      max-height: 14rem;
      overflow-y: auto;
    }
    ul.images button {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      width: 100%;
      padding: var(--space-xs);
      text-align: left;
      cursor: pointer;
    }
    ul.images img {
      width: 2.5rem;
      height: 2.5rem;
      object-fit: cover;
      border-radius: var(--radius-sm);
      flex: none;
    }
  `,
})
export class ImageSelector {
  /** The heading shown above the picker; the chosen image name is appended after a colon. Null hides the heading. */
  readonly title = input<string | null>(null);
  /** Show the heading only once an image is chosen, e.g. "Image: Big Cave", instead of the bare title before that. */
  readonly titleOnlyWithImage = input(false, { transform: booleanAttribute });
  /** Which kind of image the search looks through, used for the search label. */
  readonly imageType = input.required<ImageType>();
  /**
   * What sets this picture apart from another of the same kind beside it (such as "over the tokens"), added to the
   * labels of its controls so each can be told from the other; null for none.
   */
  readonly qualifier = input<string | null>(null);
  /** Loads the campaign's images of this type on demand, for the search. */
  readonly loadImages = input<() => Promise<readonly ImageInfo[]>>(() => Promise.resolve([]));
  /** Builds the URL for an image's bytes, for the search thumbnails. */
  readonly imageUrl = input<ImageUrlBuilder>(() => '');
  /** The id of the image already in use, so its name can show in the heading once the list is loaded. */
  readonly currentImageId = input<string | null>(null);
  /** A picked name is forgotten when this changes to a different value (e.g. a new map, or a reset form). */
  readonly resetKey = input<string | number | null>(null);

  /**
   * Whether Upload... takes a map file too (a RemoteRPG or Universal VTT map), handed on as {@link mapFileChosen}
   * rather than uploaded as the picture: a map's background, where such a file becomes a map of its own.
   */
  readonly acceptMapFiles = input(false, { transform: booleanAttribute });

  /** A file larger than this is made smaller at upload, as its parent uploads it. */
  readonly large = input(LARGE_BYTES);

  /** A file to upload for this image. */
  readonly fileChosen = output<File>();
  /** A map file chosen with Upload..., with {@link acceptMapFiles}. */
  readonly mapFileChosen = output<File>();
  /** An existing image chosen from the search. */
  readonly imageChosen = output<ImageInfo>();
  /** Shows the trashcan, for removing the image currently in use. */
  readonly clearable = input(false);
  /** The user confirmed removing the image currently in use. */
  readonly cleared = output<void>();

  private readonly prompt = inject(PicturePrompt);
  private readonly uploads = inject(PictureUploads);
  /** Set once the component is gone, which may be while the picture tool is open. */
  private gone = false;
  private readonly campaignImages = inject(CampaignImages);
  private readonly store = inject(BoardStore);
  private readonly addedTokens = inject(JustAddedTokens);
  /** The tokens the token maker has just added to the campaign, offered while nothing is searched for. */
  protected readonly justAdded = computed(() =>
    this.imageType() === 'TOKEN' ? this.addedTokens.images() : [],
  );
  /** Only the GM's token maker adds to the campaign; a player's token comes by way of a file. */
  protected readonly tokenMakerTitle = computed(
    () =>
      'Cut a round token out of your own picture, in another tab. ' +
      (this.store.isGm()
        ? 'Add to campaign there brings it back here.'
        : 'Download it there, then choose Upload... here.'),
  );
  protected readonly confirmingClear = signal(false);
  protected readonly pickingFromLibrary = signal(false);
  /** Set while a library picture is being copied into the campaign. */
  protected readonly usingLibrary = signal(false);
  protected readonly libraryError = signal(false);
  protected readonly clearTexts = computed(() => {
    const qualifier = this.qualifier();
    if (qualifier) {
      return {
        label: `Remove image ${qualifier}`,
        heading: `Remove image ${qualifier}?`,
        message: `The image ${qualifier} will be removed.`,
      };
    }
    switch (this.imageType()) {
      case 'BACKGROUND':
        return {
          label: 'Remove background',
          heading: 'Remove background?',
          message: 'The background image will be removed from this map. The board keeps its size.',
        };
      case 'OBJECT':
        return {
          label: 'Remove image',
          heading: 'Remove image?',
          message:
            'The image will be removed from this object, which is then drawn as a plain shape in its color.',
        };
      case 'HANDOUT':
        return {
          label: 'Remove picture',
          heading: 'Remove picture?',
          message: 'The picture will be removed from this handout; its text stays.',
        };
      default:
        return {
          label: 'Remove image',
          heading: 'Remove image?',
          message:
            'The image will be removed from this token, which then shows its color and initials.',
        };
    }
  });

  /** The campaign's images, loaded lazily when the search is first used (or when a current image needs naming). */
  private readonly images = signal<readonly ImageInfo[]>([]);
  private loaded = false;
  /** The image the list was last loaded again for, so each unknown one is looked up once. */
  private reloadedFor: string | null = null;
  protected readonly search = signal('');

  /** The name picked here (an uploaded file or a chosen image); survives the brief resync a save can cause. */
  private readonly chosenName = signal<string | null>(null);
  private lastKey: string | number | null = null;

  /** The search's label and placeholder: it looks through the pictures the campaign already has, not the library. */
  protected readonly searchLabel = computed(() => {
    switch (this.imageType()) {
      case 'BACKGROUND':
        return this.qualified('Search campaign backgrounds');
      case 'OBJECT':
        return this.qualified('Search campaign object pictures');
      case 'HANDOUT':
        return this.qualified('Search campaign handout pictures');
      default:
        return this.qualified('Search campaign token pictures');
    }
  });
  protected readonly accept = computed(() =>
    this.acceptMapFiles() ? MAP_UPLOAD_ACCEPT : PICTURE_ACCEPT,
  );
  protected readonly uploadTitle = computed(() =>
    this.acceptMapFiles()
      ? 'Upload a picture, or a DD2VTT or RemoteRPG map, from your computer'
      : 'Upload a picture from your computer',
  );

  protected readonly fileLabel = computed(() => {
    switch (this.imageType()) {
      case 'BACKGROUND':
        return this.qualified('Choose background image');
      case 'OBJECT':
        return this.qualified('Choose object image');
      case 'HANDOUT':
        return this.qualified('Choose handout picture');
      default:
        return this.qualified('Choose token image');
    }
  });

  /** The label with the {@link qualifier} after it, if any. */
  private qualified(label: string): string {
    const qualifier = this.qualifier();
    return qualifier ? `${label} ${qualifier}` : label;
  }

  /** The images whose folder and name hold every word typed, in any case. */
  protected readonly matches = computed(() => {
    const words = this.search().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) {
      return [];
    }
    return this.images().filter((image) => {
      const path = (image.folder ? `${image.folder}/${image.name}` : image.name).toLowerCase();
      return words.every((word) => path.includes(word));
    });
  });

  /**
   * The name of the image in use: from the loaded list, or, for one picked here that the list does not hold yet (an
   * upload), the name it was picked by. The list goes first, so an image put back by an Undo shows its own name, not
   * that of the one picked last. Null while unknown; for a parent that shows the image itself (the Map panel).
   */
  readonly currentName = computed(() => {
    const id = this.currentImageId();
    const listed = id ? this.images().find((image) => image.id === id)?.name : undefined;
    return listed ?? this.chosenName();
  });

  /** The heading, e.g. "Image" or "Image: Big Cave" once the name is known. */
  protected readonly heading = computed(() => {
    const title = this.title();
    if (!title) {
      return null;
    }
    const name = this.currentName();
    if (name) {
      return `${title}: ${name}`;
    }
    return this.titleOnlyWithImage() ? null : title;
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.gone = true));
    // Load the list once a current image is set, so its name can show in the heading right away; and again, once, for
    // an image the loaded list does not hold (uploaded meanwhile, here or by someone else).
    effect(() => {
      const id = this.currentImageId();
      if (!id) {
        return;
      }
      if (!this.loaded) {
        void this.ensureLoaded();
      } else if (id !== this.reloadedFor && !this.images().some((image) => image.id === id)) {
        this.reloadedFor = id;
        untracked(() => void this.reload());
      }
    });
    // Pictures added in another tab, by the token maker or the picture tool, are found by the search too.
    effect(() => {
      if (this.addedTokens.times()) {
        untracked(() => {
          if (this.loaded) {
            void this.reload();
          }
        });
      }
    });
    // Forget a name picked here only when the context actually changes (a new map, a reset form). A momentary null
    // key (the resync after a save) keeps the previous key, so the just-picked name survives.
    effect(() => {
      const key = this.resetKey();
      if (key !== null && key !== this.lastKey) {
        if (this.lastKey !== null) {
          this.chosenName.set(null);
        }
        this.lastKey = key;
      }
    });
  }

  protected readonly valueOf = valueOf;

  /** Loads the image list once, the first time the search field is used (or a current image needs naming). */
  protected async ensureLoaded(): Promise<void> {
    if (this.loaded) {
      return;
    }
    this.loaded = true;
    try {
      this.images.set(await this.loadImages()());
    } catch {
      this.loaded = false; // let a later focus try again
    }
  }

  /** Loads the image list again, keeping the one loaded when that fails. */
  private async reload(): Promise<void> {
    try {
      this.images.set(await this.loadImages()());
    } catch {
      // the name stays unknown, or the one picked here
    }
  }

  protected urlFor(imageId: string): string {
    return this.imageUrl()(imageId, THUMBNAIL_SIZE);
  }

  /**
   * Uses a picture from the image library: the campaign gets its copy (made the first time), which is then chosen as
   * any campaign image would be.
   */
  protected fromLibrary(picture: LibraryImage): Promise<void> {
    return this.useCopy(() => this.campaignImages.useLibraryImage(picture, this.imageType()));
  }

  /** A sample picture that comes with the app chosen in the library: used as {@link fromLibrary} uses a library one. */
  protected fromSample(sample: SamplePicture): Promise<void> {
    return this.useCopy(() => this.campaignImages.useSamplePicture(sample, this.imageType()));
  }

  /** Makes the campaign's copy of a picture chosen in the library ({@code copy}) and chooses it. */
  private async useCopy(copy: () => Promise<ImageInfo>): Promise<void> {
    this.pickingFromLibrary.set(false);
    this.usingLibrary.set(true);
    this.libraryError.set(false);
    // What it was picked for (a map, a form): when that changes while the copy is made, it is not chosen for the new one.
    const context = this.resetKey() ?? this.lastKey;
    try {
      const image = await copy();
      if (this.loaded && !this.images().some((i) => i.id === image.id)) {
        this.images.update((all) => [image, ...all]);
      }
      if ((this.resetKey() ?? this.lastKey) !== context) {
        return;
      }
      this.chooseExisting(image);
    } catch {
      this.libraryError.set(true);
    } finally {
      this.usingLibrary.set(false);
    }
  }

  /** Reuse an existing image, remembering its name for the heading. */
  protected chooseExisting(image: ImageInfo): void {
    this.chosenName.set(image.name);
    this.imageChosen.emit(image);
  }

  protected clear(): void {
    this.confirmingClear.set(false);
    this.chosenName.set(null);
    this.cleared.emit();
  }

  protected onFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // so choosing the same file again asks again
    if (file && this.acceptMapFiles() && mapFileKind(file) !== 'picture') {
      this.mapFileChosen.emit(file);
    } else if (file && this.prompt.shows()) {
      void this.askAbout(file);
    } else if (file) {
      this.use(file);
    }
  }

  /** Shows the picture tool for the file first; what it is for may be another thing by the time that is answered. */
  private async askAbout(file: File): Promise<void> {
    const key = this.resetKey();
    const chosen = await this.prompt.choose(file, this.imageType(), {
      large: this.large(),
      isMap: this.acceptMapFiles(),
    });
    if (chosen && !this.gone && this.resetKey() === key) {
      this.use(chosen);
    } else if (chosen) {
      this.uploads.tellGivenUp(file);
    }
  }

  private use(file: File): void {
    // Show the name the server will store (the filename without its path or extension), not the raw filename.
    this.chosenName.set(imageNameFromFilename(file.name));
    this.fileChosen.emit(file);
  }
}

/** The name the server derives from an upload: the filename without its path or extension. Mirrors the backend. */
function imageNameFromFilename(filename: string): string {
  let base = filename.substring(filename.lastIndexOf('/') + 1);
  base = base.substring(base.lastIndexOf('\\') + 1);
  const dot = base.lastIndexOf('.');
  if (dot > 0) {
    base = base.substring(0, dot);
  }
  base = base.trim();
  if (!base) {
    return 'image';
  }
  return base.length > 100 ? base.substring(0, 100) : base;
}
