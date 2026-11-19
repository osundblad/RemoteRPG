import {
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../core/api.service';
import { LibraryImage, LibraryLabel } from '../core/models';
import { ConfirmDialog } from '../board/confirm-dialog';
import { Icon } from '../ui/icon';
import { LabelPicker } from './label-picker';

/** How long typing in the name search waits before searching, in milliseconds. */
const SEARCH_DELAY = 250;

/**
 * The image library: a name search, the labels to filter by (an image must carry every chosen one), and the matching
 * pictures, newest first, more on request. Labels are chosen with a {@link LabelPicker}. With {@code pick}, clicking a
 * picture chooses it; with {@code canEdit} (an admin) pictures can be uploaded (with the chosen labels), labels created
 * (with the pickers' +), renamed and deleted, and clicking a picture selects it for the one set of tools that renames,
 * labels and deletes it.
 */
@Component({
  selector: 'app-library-browser',
  imports: [ConfirmDialog, Icon, LabelPicker],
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
        <label class="upload">
          <app-icon name="import" [size]="16" /> Upload pictures
          <input
            type="file"
            name="libraryUpload"
            accept="image/png,image/jpeg,image/gif,image/webp"
            multiple
            (change)="upload($event)"
          />
        </label>
        <span class="hint">
          @if (chosen().size) {
            New pictures get the chosen labels.
          } @else {
            Choose labels above, or create one with +, to give them to new pictures.
          }
        </span>
        <details class="manage">
          <summary>Manage labels</summary>
          @for (label of labels(); track label.id) {
            <div class="label-row">
              <input
                [attr.aria-label]="'Name of label ' + label.name"
                maxlength="50"
                [value]="label.name"
                (change)="renameLabel(label, $event)"
              />
              <span class="count">{{ label.count }} pictures</span>
              <button
                type="button"
                class="icon-button"
                [attr.aria-label]="'Delete label ' + label.name"
                (click)="labelToDelete.set(label)"
              >
                <app-icon name="trash" [size]="14" />
              </button>
            </div>
          } @empty {
            <p class="hint">No labels yet.</p>
          }
        </details>
      </div>
      <section class="editor" aria-label="Selected picture">
        @if (selected(); as image) {
          <img class="thumb" [src]="thumbnail(image)" alt="" />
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
                class="icon-button"
                [attr.aria-label]="'Delete ' + image.name"
                (click)="imageToDelete.set(image)"
              >
                <app-icon name="trash" [size]="14" />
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
      <p class="error" role="alert">{{ message }}</p>
    }

    <ul class="grid">
      @for (image of images(); track image.id) {
        <li class="card" [class.selected]="image.id === selectedId()">
          @if (pick()) {
            <button
              type="button"
              class="picture"
              [attr.aria-label]="'Choose ' + image.name"
              (click)="picked.emit(image)"
            >
              <img [src]="thumbnail(image)" alt="" loading="lazy" />
            </button>
          } @else if (editing()) {
            <button
              type="button"
              class="picture"
              [attr.aria-label]="'Select ' + image.name"
              [attr.aria-pressed]="image.id === selectedId()"
              (click)="select(image)"
            >
              <img [src]="thumbnail(image)" alt="" loading="lazy" />
            </button>
          } @else {
            <img class="picture" [src]="thumbnail(image)" [alt]="image.name" loading="lazy" />
          }
          <span class="name">{{ image.name }}</span>
          <div class="image-labels">
            @for (label of image.labels; track label.id) {
              <span class="tag">{{ label.name }}</span>
            }
          </div>
        </li>
      } @empty {
        @if (!loading()) {
          <li class="empty">No pictures match.</li>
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
    <app-confirm-dialog
      [open]="!!labelToDelete()"
      heading="Delete label"
      [message]="
        'Delete the label ' +
        (labelToDelete()?.name ?? '') +
        '? The pictures keep their other labels.'
      "
      confirmLabel="Delete"
      (confirmed)="deleteLabel()"
      (cancelled)="labelToDelete.set(null)"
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
    .count {
      color: var(--muted);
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
      cursor: pointer;
    }
    .upload input {
      display: none;
    }
    .manage {
      flex-basis: 100%;
    }
    .label-row {
      display: flex;
      gap: var(--space-sm);
      align-items: center;
      margin-top: 0.35rem;
    }
    .hint {
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .error {
      color: var(--error);
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr));
      gap: var(--space-md);
      list-style: none;
      margin: var(--space-md) 0 0;
      padding: 0;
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
      background: #00000033;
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
    .name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      width: 100%;
      box-sizing: border-box;
    }
    .tag {
      display: inline-flex;
      gap: 0.2rem;
      align-items: center;
      padding: 0 0.45rem;
      border-radius: 999px;
      background: var(--panel-raised, #ffffff14);
      font-size: var(--text-sm);
    }
    .card.selected .picture {
      border-color: var(--accent);
      outline: 2px solid var(--accent);
    }
    /* Stays in view while scrolling through the pictures, so others can be selected and labelled in turn. */
    .editor {
      position: sticky;
      top: 0;
      z-index: 1;
      display: flex;
      gap: var(--space-md);
      align-items: flex-start;
      margin-top: var(--space-md);
      padding: var(--space-sm);
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
    }
    .editor .hint {
      margin: 0;
    }
    .thumb {
      flex: none;
      width: 6rem;
      aspect-ratio: 1;
      object-fit: contain;
      background: #00000033;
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

    .empty {
      color: var(--muted);
    }
    .more {
      margin-top: var(--space-md);
    }
  `,
})
export class LibraryBrowser {
  private readonly api = inject(ApiService);
  /** Choosing a picture rather than browsing: no admin tools, and a click on a picture chooses it. */
  readonly pick = input(false);
  /** Whether the viewer may change the library (an admin). */
  readonly canEdit = input(false);
  /** A picture chosen, when picking. */
  readonly picked = output<LibraryImage>();

  protected readonly name = signal('');
  protected readonly chosen = signal<ReadonlySet<string>>(new Set());
  protected readonly labels = signal<LibraryLabel[]>([]);
  protected readonly images = signal<LibraryImage[]>([]);
  protected readonly more = signal(false);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly imageToDelete = signal<LibraryImage | null>(null);
  protected readonly labelToDelete = signal<LibraryLabel | null>(null);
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
  private page = 0;
  /** Counts searches, so an answer to an older one is ignored. */
  private searches = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    void this.loadLabels();
    // Search again whenever the labels chosen change; typing searches after a pause (see typed).
    effect(() => {
      this.chosen();
      void this.search();
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  protected thumbnail(image: LibraryImage): string {
    return this.api.libraryImageUrl(image.id, 256);
  }

  /** Selects a picture for the tools, or lets go of it when it is the one selected. */
  protected select(image: LibraryImage): void {
    this.selectedId.set(this.selectedId() === image.id ? null : image.id);
    this.imagePicker()?.reset();
  }

  protected typed(event: Event): void {
    this.name.set((event.target as HTMLInputElement).value);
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
    this.loading.set(true);
    try {
      const found = await firstValueFrom(
        this.api.libraryImages(this.name(), [...this.chosen()], this.page),
      );
      if (search !== this.searches) {
        return;
      }
      this.images.set(append ? [...this.images(), ...found.images] : found.images);
      this.more.set(found.more);
      this.error.set(null);
    } catch {
      if (search === this.searches) {
        this.error.set('Could not load the library.');
      }
    } finally {
      if (search === this.searches) {
        this.loading.set(false);
      }
    }
  }

  private async loadLabels(): Promise<void> {
    try {
      this.labels.set(await firstValueFrom(this.api.libraryLabels()));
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

  protected async upload(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = [...(input.files ?? [])];
    input.value = '';
    const labels = [...this.chosen()];
    for (const file of files) {
      if (
        !(await this.change(`upload ${file.name}`, () =>
          firstValueFrom(this.api.uploadLibraryImage(file, labels)),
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
    const name = (event.target as HTMLInputElement).value.trim();
    if (!name || name === image.name) {
      return;
    }
    await this.change('rename the picture', async () =>
      this.replace(await firstValueFrom(this.api.renameLibraryImage(image.id, name))),
    );
  }

  protected async addLabelTo(image: LibraryImage, labelId: string): Promise<void> {
    await this.change('add the label', async () =>
      this.replace(await firstValueFrom(this.api.addLibraryLabel(image.id, labelId))),
    );
    await this.loadLabels();
  }

  protected async removeLabel(image: LibraryImage, labelId: string): Promise<void> {
    await this.change('take the label off', async () =>
      this.replace(await firstValueFrom(this.api.removeLibraryLabel(image.id, labelId))),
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
        firstValueFrom(this.api.deleteLibraryImage(image.id)),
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
      label = await firstValueFrom(this.api.createLabel(name));
    });
    await this.loadLabels();
    return label;
  }

  protected async renameLabel(label: LibraryLabel, event: Event): Promise<void> {
    const name = (event.target as HTMLInputElement).value.trim();
    if (!name || name === label.name) {
      return;
    }
    if (
      await this.change(`rename the label (is there one called ${name}?)`, () =>
        firstValueFrom(this.api.renameLabel(label.id, name)),
      )
    ) {
      await Promise.all([this.loadLabels(), this.search()]);
    }
  }

  protected async deleteLabel(): Promise<void> {
    const label = this.labelToDelete();
    this.labelToDelete.set(null);
    if (!label) {
      return;
    }
    if (
      await this.change('delete the label', () => firstValueFrom(this.api.deleteLabel(label.id)))
    ) {
      this.chosen.update((ids) => new Set([...ids].filter((id) => id !== label.id)));
      await Promise.all([this.loadLabels(), this.search()]);
    }
  }
}
