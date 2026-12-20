import { FileButton } from '../ui/file-button';
import { errorText } from '../core/api-error';
import {
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { LibraryApiService } from '../core/library-api.service';
import { ImageType, LibraryImage, LibraryLabel, SamplePicture } from '../core/models';
import { ConfirmDialog } from '../board/confirm-dialog';
import { Icon } from '../ui/icon';
import { LabelManager } from './label-manager';
import { LabelPicker } from './label-picker';
import { valueOf } from '../ui/dom-events';
import { RetryingPicture } from '../ui/retrying-picture';
import { SamplePictures } from './sample-pictures';

/** A list read out: "a", "a and b", "a, b and c". */
function listed(words: readonly string[]): string {
  return words.length < 2
    ? (words[0] ?? '')
    : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

/**
 * What to say when a search of the library finds nothing: what was searched for, by name ({@code name}, trimmed) and by
 * labels ({@code labels}, their names), so the reader sees which part of it to change.
 */
export function noMatch(name: string, labels: readonly string[]): string {
  const withLabels = labels.length
    ? `the label${labels.length > 1 ? 's' : ''} ${listed(labels)}`
    : '';
  if (name && withLabels) {
    return `No pictures match “${name}” with ${withLabels}.`;
  }
  return name ? `No pictures match “${name}”.` : `No pictures have ${withLabels}.`;
}

/** Which sample pictures a library browser shows: all of them, those for one use, or none. */
export type SampleChoice = ImageType | 'all' | 'none';

/** How long typing in the name search waits before searching, in milliseconds. */
const SEARCH_DELAY = 250;

/**
 * The image library: a name search, the labels to filter by (an image must carry every chosen one), and the matching
 * pictures, newest first, more on request. Labels are chosen with a {@link LabelPicker}. With {@code pick}, clicking a
 * picture chooses it; with {@code canEdit} (an admin) pictures can be uploaded (with the chosen labels), labels created
 * (with the pickers' +), renamed and deleted, and clicking a picture selects it for the one set of tools that renames,
 * labels and deletes it. Above the library's own pictures are the sample pictures that come with the app (all, those
 * for one use, or none: {@code samples}), while no label is chosen, filtered by the name too.
 */
@Component({
  selector: 'app-library-browser',
  imports: [
    FileButton,
    ConfirmDialog,
    Icon,
    LabelManager,
    LabelPicker,
    RetryingPicture,
    SamplePictures,
  ],
  template: `
    <div class="filters">
      <input
        type="search"
        name="libraryName"
        aria-label="Search by name"
        placeholder="Search by name"
        [value]="name()"
        (input)="typed($event)"
      />
      <app-label-picker
        role="group"
        aria-label="Filter by labels"
        [labels]="labels()"
        [chosen]="chosenLabels()"
        [showCounts]="true"
        [clearable]="true"
        searchName="filterLabelSearch"
        searchText="Find a label to filter by"
        [removeText]="stopFilteringBy"
        [create]="editing() ? createFilterLabel : null"
        (added)="chooseLabel($event)"
        (removed)="unchooseLabel($event)"
        (cleared)="clearLabels()"
      />
    </div>

    @if (editing()) {
      <div class="admin">
        <!-- A button, so the upload is reached and used from the keyboard as every other one is. -->
        <button
          type="button"
          class="upload"
          appFileButton
          accept="image/png,image/jpeg,image/gif,image/webp"
          [multiple]="true"
          fileInputName="libraryUpload"
          (picked)="upload($event)"
        >
          <app-icon name="import" [size]="16" /> Upload pictures
        </button>
        <span class="hint">
          @if (chosen().size) {
            New pictures get the chosen labels.
          } @else {
            Choose labels above, or create one with +, to give them to new pictures.
          }
        </span>
        <details class="manage">
          <summary>Manage labels</summary>
          <app-label-manager
            [labels]="labels()"
            [rename]="renameLabel"
            [remove]="deleteLabel"
            [removeUnused]="deleteUnusedLabels"
            (show)="showLabel($event)"
          />
        </details>
      </div>
      <section class="editor" aria-label="Selected picture">
        @if (selected(); as image) {
          <img class="thumb" [appPicture]="thumbnail(image)" alt="" />
          <div class="editor-fields">
            <div class="editor-row">
              <input
                class="editor-name"
                [attr.aria-label]="'Name of ' + image.name"
                maxlength="100"
                [value]="image.name"
                (change)="rename(image, $event)"
              />
              <button
                type="button"
                class="trash"
                [attr.aria-label]="'Delete ' + image.name"
                [title]="'Delete ' + image.name"
                (click)="imageToDelete.set(image)"
              >
                <app-icon name="trash" [size]="16" />
              </button>
            </div>
            <app-label-picker
              #imagePicker
              [labels]="labels()"
              [chosen]="image.labels"
              none="No labels yet."
              [searchText]="'Find a label for ' + image.name"
              [removeText]="takeOff"
              [create]="createImageLabel"
              (added)="addLabelTo(image, $event)"
              (removed)="removeLabel(image, $event)"
            />
          </div>
        } @else {
          <p class="hint">Select a picture to rename, label or delete it.</p>
        }
      </section>
    }

    @if (error(); as message) {
      <p class="problem" role="alert">{{ message }}</p>
    }

    @if (shownSamples().length) {
      <app-sample-pictures
        [samples]="shownSamples()"
        [pick]="pick()"
        (picked)="pickedSample.emit($event)"
      />
    }

    <ul class="plain-list grid">
      @for (image of images(); track image.id) {
        <li class="card" [class.selected]="image.id === selectedId()">
          @if (pick()) {
            <button
              type="button"
              class="picture"
              [attr.aria-label]="'Choose ' + image.name"
              (click)="picked.emit(image)"
            >
              <img [appPicture]="thumbnail(image)" alt="" loading="lazy" />
            </button>
          } @else if (editing()) {
            <button
              type="button"
              class="picture"
              [attr.aria-label]="'Select ' + image.name"
              [attr.aria-pressed]="image.id === selectedId()"
              (click)="select(image)"
            >
              <img [appPicture]="thumbnail(image)" alt="" loading="lazy" />
            </button>
          } @else {
            <img
              class="picture"
              [appPicture]="thumbnail(image)"
              [alt]="image.name"
              loading="lazy"
            />
          }
          <span class="name ellipsis" [title]="image.name">{{ image.name }}</span>
          <div class="image-labels">
            @for (label of image.labels; track label.id) {
              <span class="tag">{{ label.name }}</span>
            }
          </div>
          <!-- Browsing only: while choosing a picture for a campaign, a click on it is the choice. -->
          @if (!pick()) {
            <a
              class="download"
              [href]="downloadUrl(image)"
              [download]="image.name"
              [attr.aria-label]="'Download ' + image.name"
              [title]="'Download ' + image.name"
            >
              <app-icon name="export" [size]="16" /> Download
            </a>
          }
        </li>
      } @empty {
        <!-- Still loading; then nothing passes the filter, or there is nothing at all: each says how to go on. -->
        @if (loading()) {
          <li class="empty" role="status">Loading the library...</li>
        } @else if (!error()) {
          @if (noMatchText(); as text) {
            <li class="empty">
              {{ text }}
              <button type="button" class="small" (click)="clearFilters()">
                Clear search and labels
              </button>
            </li>
          } @else if (editing()) {
            <li class="empty">
              The library has no pictures {{ samplesShown() ? 'of its own ' : '' }}yet.
              <strong>Upload pictures</strong> above to start it; the labels you choose first are
              given to them.
            </li>
          } @else if (pick() && samplesShown()) {
            <li class="empty">
              The library has no other pictures yet. Choose a sample above, or close this and upload
              a picture of your own.
            </li>
          } @else if (pick()) {
            <li class="empty">
              The library has no pictures yet. Close this and upload a picture of your own instead.
            </li>
          } @else {
            <li class="empty">
              The library has no {{ samplesShown() ? 'other ' : '' }}pictures yet: an admin adds
              them.
            </li>
          }
        }
      }
    </ul>
    @if (more()) {
      <button type="button" class="more" [disabled]="loading()" (click)="loadMore()">
        Show more
      </button>
    }

    <app-confirm-dialog
      [open]="!!imageToDelete()"
      heading="Delete picture"
      [message]="
        'Delete ' +
        (imageToDelete()?.name ?? '') +
        ' from the library? Campaigns that use it keep their copies.'
      "
      confirmLabel="Delete"
      (confirmed)="deleteImage()"
      (cancelled)="imageToDelete.set(null)"
    />
  `,
  styles: `
    :host {
      display: block;
    }
    .filters {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    .image-labels {
      display: flex;
      flex-wrap: wrap;
      gap: 0.35rem;
      align-items: center;
    }
    .download {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      align-self: flex-start;
      color: var(--accent);
      font-size: var(--text-sm);
    }
    .admin {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-sm);
      align-items: center;
      margin-top: var(--space-md);
      padding: var(--space-sm);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
    }
    .upload {
      display: inline-flex;
      gap: 0.35rem;
      align-items: center;
    }
    .manage {
      flex-basis: 100%;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr));
      gap: var(--space-md);
      margin: var(--space-md) 0 0;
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
    .card.selected .picture {
      border-color: var(--accent);
      outline: 2px solid var(--accent);
    }
    /* Stays in view while scrolling through the pictures, so others can be selected and labelled in turn. */
    .editor {
      position: sticky;
      top: 0;
      z-index: var(--z-raised);
      display: flex;
      gap: var(--space-md);
      align-items: flex-start;
      margin-top: var(--space-md);
      padding: var(--space-sm);
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
    }
    .thumb {
      flex: none;
      width: 6rem;
      aspect-ratio: 1;
      object-fit: contain;
      background: repeating-conic-gradient(#9a9a9a 0 25%, #d6d6d6 0 50%) 0 0 / 12px 12px;
      border-radius: var(--radius-sm);
    }
    .editor-fields {
      display: flex;
      flex: 1;
      flex-direction: column;
      gap: 0.35rem;
      min-width: 0;
    }
    .editor-row {
      display: flex;
      gap: var(--space-sm);
      align-items: center;
    }
    .editor-name {
      flex: 1;
      min-width: 0;
    }

    /* Across the whole grid, the button that clears the filter after the words. */
    .empty {
      grid-column: 1 / -1;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-sm);
      color: var(--muted);
    }
    .more {
      margin-top: var(--space-md);
    }
  `,
})
export class LibraryBrowser {
  private readonly libraryApi = inject(LibraryApiService);
  /** Choosing a picture rather than browsing: no admin tools, and a click on a picture chooses it. */
  readonly pick = input(false);
  /** Whether the viewer may change the library (an admin). */
  readonly canEdit = input(false);
  /** A picture chosen, when picking. */
  readonly picked = output<LibraryImage>();
  /** Which sample pictures to show: all of them, those for one use, or none. */
  readonly samples = input<SampleChoice>('all');
  /** A sample picture chosen, when picking. */
  readonly pickedSample = output<SamplePicture>();

  protected readonly name = signal('');
  protected readonly chosen = signal<ReadonlySet<string>>(new Set());
  protected readonly labels = signal<LibraryLabel[]>([]);
  protected readonly images = signal<LibraryImage[]>([]);
  /** The sample pictures that come with the app, all of them. */
  private readonly allSamples = signal<readonly SamplePicture[]>([]);
  /** The samples for the use asked for, whatever the search. */
  private readonly samplesForUse = computed(() => {
    const choice = this.samples();
    return choice === 'none'
      ? []
      : this.allSamples().filter((s) => choice === 'all' || s.type === choice);
  });
  /**
   * The samples shown: those for the use asked for, whose name holds what is typed, while no label is chosen (the
   * samples carry none).
   */
  protected readonly shownSamples = computed(() => {
    const name = this.name().trim().toLowerCase();
    return this.chosen().size
      ? []
      : this.samplesForUse().filter((s) => s.name.toLowerCase().includes(name));
  });
  /** Whether there are samples for this use at all, whatever the search: the library is not all there is. */
  protected readonly samplesShown = computed(() => this.samplesForUse().length > 0);
  protected readonly more = signal(false);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly imageToDelete = signal<LibraryImage | null>(null);
  /** Changing the library here: an admin browsing, not picking. */
  protected readonly editing = computed(() => this.canEdit() && !this.pick());
  /** The id of the picture the tools apply to, if any. */
  protected readonly selectedId = signal<string | null>(null);
  /** The selected picture, while it is among those shown. */
  protected readonly selected = computed(
    () => this.images().find((i) => i.id === this.selectedId()) ?? null,
  );
  /** The labels filtered by, in the order of all the labels. */
  protected readonly chosenLabels = computed(() =>
    this.labels().filter((l) => this.chosen().has(l.id)),
  );
  /** The label picker of the selected picture. */
  private readonly imagePicker = viewChild<LabelPicker>('imagePicker');
  /** What a filter label's × does, to screen readers. */
  protected readonly stopFilteringBy = (name: string) => `Stop filtering by ${name}`;
  /** What a selected picture's label's × does, to screen readers. */
  protected readonly takeOff = (name: string) => `Take ${name} off ${this.selected()?.name ?? ''}`;
  /** Creates a label from the filter and filters by it, so new pictures get it. */
  protected readonly createFilterLabel = async (name: string): Promise<boolean> => {
    const label = await this.createLabel(name);
    if (label) {
      this.chooseLabel(label.id);
    }
    return !!label;
  };
  /** Creates a label from the selected picture's tools and puts it on the picture. */
  protected readonly createImageLabel = async (name: string): Promise<boolean> => {
    const image = this.selected();
    const label = await this.createLabel(name);
    if (label && image) {
      await this.addLabelTo(image, label.id);
    }
    return !!label;
  };
  /** The name and labels of the search shown, not of what is still being typed. */
  private readonly searched = signal<{ name: string; labels: readonly string[] }>({
    name: '',
    labels: [],
  });
  /** What the search shown looked for, when it looked for something and found nothing; null for no filter. */
  protected readonly noMatchText = computed(() => {
    const { name, labels } = this.searched();
    if (!name && !labels.length) {
      return null;
    }
    const names = this.labels()
      .filter((l) => labels.includes(l.id))
      .map((l) => l.name);
    return noMatch(name, names);
  });
  private page = 0;
  /** Counts searches, so an answer to an older one is ignored. */
  private searches = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    void this.loadLabels();
    void this.loadSamples();
    // Search again whenever the labels chosen change; typing searches after a pause (see typed). Only the labels are
    // read here: the search reads the name too, which would otherwise search at every key typed.
    effect(() => {
      this.chosen();
      untracked(() => void this.search());
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  protected thumbnail(image: LibraryImage): string {
    return this.libraryApi.libraryImageUrl(image.id, 256);
  }

  /** The original library image, rather than the smaller preview, for downloading. */
  protected downloadUrl(image: LibraryImage): string {
    return this.libraryApi.libraryImageUrl(image.id);
  }

  /** Selects a picture for the tools, or lets go of it when it is the one selected. */
  protected select(image: LibraryImage): void {
    this.selectedId.set(this.selectedId() === image.id ? null : image.id);
    this.imagePicker()?.reset();
  }

  protected typed(event: Event): void {
    this.name.set(valueOf(event));
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.search(), SEARCH_DELAY);
  }

  protected chooseLabel(labelId: string): void {
    this.chosen.set(new Set([...this.chosen(), labelId]));
  }

  protected unchooseLabel(labelId: string): void {
    this.chosen.set(new Set([...this.chosen()].filter((id) => id !== labelId)));
  }

  protected clearLabels(): void {
    this.chosen.set(new Set());
  }

  /** Shows the whole library again: no name, no labels. */
  protected clearFilters(): void {
    clearTimeout(this.timer);
    this.name.set('');
    if (this.chosen().size) {
      this.clearLabels(); // which searches again
    } else {
      void this.search();
    }
  }

  /** The first page of what matches the name and labels now. */
  async search(): Promise<void> {
    this.page = 0;
    await this.load(false);
  }

  protected async loadMore(): Promise<void> {
    this.page++;
    await this.load(true);
  }

  private async load(append: boolean): Promise<void> {
    const search = ++this.searches;
    const name = this.name();
    const labels = [...this.chosen()];
    this.loading.set(true);
    try {
      const found = await firstValueFrom(this.libraryApi.libraryImages(name, labels, this.page));
      if (search !== this.searches) {
        return;
      }
      if (!append) {
        this.searched.set({ name: name.trim(), labels });
      }
      this.images.set(append ? [...this.images(), ...found.images] : found.images);
      this.more.set(found.more);
      this.error.set(null);
    } catch (e) {
      if (search === this.searches) {
        this.error.set(errorText(e, 'Could not load the library.'));
      }
    } finally {
      if (search === this.searches) {
        this.loading.set(false);
      }
    }
  }

  /** The sample pictures; without them the library is shown as it is, so a failure says nothing. */
  private async loadSamples(): Promise<void> {
    try {
      this.allSamples.set(await firstValueFrom(this.libraryApi.samplePictures()));
    } catch {
      this.allSamples.set([]);
    }
  }

  private async loadLabels(): Promise<void> {
    try {
      this.labels.set(await firstValueFrom(this.libraryApi.libraryLabels()));
    } catch {
      this.error.set('Could not load the labels.');
    }
  }

  /** Runs a change and tells why when it fails. */
  private async change(what: string, action: () => Promise<unknown>): Promise<boolean> {
    try {
      await action();
      this.error.set(null);
      return true;
    } catch {
      this.error.set(`Could not ${what}.`);
      return false;
    }
  }

  protected async upload(files: File[]): Promise<void> {
    const labels = [...this.chosen()];
    for (const file of files) {
      if (
        !(await this.change(`upload ${file.name}`, () =>
          firstValueFrom(this.libraryApi.uploadLibraryImage(file, labels)),
        ))
      ) {
        break;
      }
    }
    await Promise.all([this.loadLabels(), this.search()]);
  }

  /** Puts the server's answer for one image in place of the one shown. */
  private replace(image: LibraryImage): void {
    this.images.update((all) => all.map((i) => (i.id === image.id ? image : i)));
  }

  protected async rename(image: LibraryImage, event: Event): Promise<void> {
    const name = valueOf(event).trim();
    if (!name || name === image.name) {
      return;
    }
    await this.change('rename the picture', async () =>
      this.replace(await firstValueFrom(this.libraryApi.renameLibraryImage(image.id, name))),
    );
  }

  protected async addLabelTo(image: LibraryImage, labelId: string): Promise<void> {
    await this.change('add the label', async () =>
      this.replace(await firstValueFrom(this.libraryApi.addLibraryLabel(image.id, labelId))),
    );
    await this.loadLabels();
  }

  protected async removeLabel(image: LibraryImage, labelId: string): Promise<void> {
    await this.change('take the label off', async () =>
      this.replace(await firstValueFrom(this.libraryApi.removeLibraryLabel(image.id, labelId))),
    );
    await this.loadLabels();
  }

  protected async deleteImage(): Promise<void> {
    const image = this.imageToDelete();
    this.imageToDelete.set(null);
    if (!image) {
      return;
    }
    if (
      await this.change('delete the picture', () =>
        firstValueFrom(this.libraryApi.deleteLibraryImage(image.id)),
      )
    ) {
      this.images.update((all) => all.filter((i) => i.id !== image.id));
      if (this.selectedId() === image.id) {
        this.selectedId.set(null);
      }
      await this.loadLabels();
    }
  }

  /** Creates a label, or says why not and answers null. */
  private async createLabel(name: string): Promise<LibraryLabel | null> {
    let label: LibraryLabel | null = null;
    await this.change(`add the label ${name} (is there one by that name?)`, async () => {
      label = await firstValueFrom(this.libraryApi.createLabel(name));
    });
    await this.loadLabels();
    return label;
  }

  /** Renames a label from Manage labels; the pictures shown carry the new name. */
  protected readonly renameLabel = async (label: LibraryLabel, name: string): Promise<boolean> => {
    const renamed = await this.change(`rename the label (is there one called ${name}?)`, () =>
      firstValueFrom(this.libraryApi.renameLabel(label.id, name)),
    );
    if (renamed) {
      await Promise.all([this.loadLabels(), this.search()]);
    }
    return renamed;
  };

  /** Deletes a label from Manage labels, and stops filtering by it. */
  protected readonly deleteLabel = async (label: LibraryLabel): Promise<boolean> => {
    const deleted = await this.change('delete the label', () =>
      firstValueFrom(this.libraryApi.deleteLabel(label.id)),
    );
    if (deleted) {
      this.unchooseLabel(label.id);
      await Promise.all([this.loadLabels(), this.search()]);
    }
    return deleted;
  };

  /** Deletes every label on no picture, and stops filtering by those. */
  protected readonly deleteUnusedLabels = async (): Promise<boolean> => {
    const deleted = await this.change('delete the unused labels', () =>
      firstValueFrom(this.libraryApi.deleteUnusedLabels()),
    );
    if (deleted) {
      await this.loadLabels();
      const left = new Set(this.labels().map((l) => l.id));
      this.chosen.set(new Set([...this.chosen()].filter((id) => left.has(id))));
    }
    return deleted;
  };

  /** Filters the pictures by just this label, to see which carry it. */
  protected showLabel(labelId: string): void {
    this.chosen.set(new Set([labelId]));
  }
}
