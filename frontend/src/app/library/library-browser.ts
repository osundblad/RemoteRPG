import { Component, DestroyRef, effect, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../core/api.service';
import { LibraryImage, LibraryLabel } from '../core/models';
import { ConfirmDialog } from '../board/confirm-dialog';
import { Icon } from '../ui/icon';

/** How long typing in the name search waits before searching, in milliseconds. */
const SEARCH_DELAY = 250;

/**
 * The image library: a name search, the labels to filter by (an image must carry every chosen one), and the matching
 * pictures, newest first, more on request. With {@code pick}, clicking a picture chooses it; with {@code canEdit} (an
 * admin) pictures can be uploaded (with the chosen labels), renamed, labelled and deleted, and labels added, renamed
 * and deleted.
 */
@Component({
  selector: 'app-library-browser',
  imports: [ConfirmDialog, Icon],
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
      <div class="labels" role="group" aria-label="Filter by labels">
        @for (label of labels(); track label.id) {
          <button
            type="button"
            class="chip"
            [class.on]="chosen().has(label.id)"
            [attr.aria-pressed]="chosen().has(label.id)"
            (click)="toggle(label.id)"
          >
            {{ label.name }} <span class="count">{{ label.count }}</span>
          </button>
        }
        @if (chosen().size) {
          <button type="button" class="link" (click)="clearLabels()">Clear labels</button>
        }
      </div>
    </div>

    @if (canEdit() && !pick()) {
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
            Choose labels above to give them to new pictures.
          }
        </span>
        <form class="new-label" (submit)="addLabel($event)">
          <input name="newLabel" aria-label="New label" placeholder="New label" maxlength="50" />
          <button type="submit">Add label</button>
        </form>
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
    }

    @if (error(); as message) {
      <p class="error" role="alert">{{ message }}</p>
    }

    <ul class="grid">
      @for (image of images(); track image.id) {
        <li class="card">
          @if (pick()) {
            <button
              type="button"
              class="picture"
              [attr.aria-label]="'Choose ' + image.name"
              (click)="picked.emit(image)"
            >
              <img [src]="thumbnail(image)" alt="" loading="lazy" />
            </button>
          } @else {
            <img class="picture" [src]="thumbnail(image)" [alt]="image.name" loading="lazy" />
          }
          @if (canEdit() && !pick()) {
            <input
              class="name"
              [attr.aria-label]="'Name of ' + image.name"
              maxlength="100"
              [value]="image.name"
              (change)="rename(image, $event)"
            />
          } @else {
            <span class="name">{{ image.name }}</span>
          }
          <div class="image-labels">
            @for (label of image.labels; track label.id) {
              <span class="tag">
                {{ label.name }}
                @if (canEdit() && !pick()) {
                  <button
                    type="button"
                    class="remove"
                    [attr.aria-label]="'Take ' + label.name + ' off ' + image.name"
                    (click)="removeLabel(image, label.id)"
                  >
                    ×
                  </button>
                }
              </span>
            }
            @if (canEdit() && !pick()) {
              <select
                [attr.aria-label]="'Add a label to ' + image.name"
                (change)="addLabelTo(image, $event)"
              >
                <option value="">+ label</option>
                @for (label of labelsMissing(image); track label.id) {
                  <option [value]="label.id">{{ label.name }}</option>
                }
              </select>
              <button
                type="button"
                class="icon-button"
                [attr.aria-label]="'Delete ' + image.name"
                (click)="imageToDelete.set(image)"
              >
                <app-icon name="trash" [size]="14" />
              </button>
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
    .labels,
    .image-labels {
      display: flex;
      flex-wrap: wrap;
      gap: 0.35rem;
      align-items: center;
    }
    .chip {
      border-radius: 999px;
      padding: 0.15rem 0.6rem;
    }
    .chip.on {
      background: var(--accent);
      color: var(--accent-text, #fff);
    }
    .count {
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .chip.on .count {
      color: inherit;
      opacity: 0.8;
    }
    .link {
      background: none;
      border: none;
      color: var(--muted);
      text-decoration: underline;
      cursor: pointer;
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
    .new-label {
      display: flex;
      gap: 0.35rem;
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
    .remove {
      background: none;
      border: none;
      padding: 0;
      color: var(--muted);
      cursor: pointer;
    }
    .image-labels select {
      font-size: var(--text-sm);
      max-width: 6rem;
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

  protected labelsMissing(image: LibraryImage): LibraryLabel[] {
    return this.labels().filter((l) => !image.labels.some((has) => has.id === l.id));
  }

  protected typed(event: Event): void {
    this.name.set((event.target as HTMLInputElement).value);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.search(), SEARCH_DELAY);
  }

  protected toggle(labelId: string): void {
    const next = new Set(this.chosen());
    if (!next.delete(labelId)) {
      next.add(labelId);
    }
    this.chosen.set(next);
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

  protected async addLabelTo(image: LibraryImage, event: Event): Promise<void> {
    const select = event.target as HTMLSelectElement;
    const labelId = select.value;
    select.value = '';
    if (!labelId) {
      return;
    }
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
      await this.loadLabels();
    }
  }

  protected async addLabel(event: Event): Promise<void> {
    event.preventDefault();
    const input = (event.target as HTMLFormElement).elements.namedItem(
      'newLabel',
    ) as HTMLInputElement;
    const name = input.value.trim();
    if (!name) {
      return;
    }
    if (
      await this.change(`add the label ${name} (is there one by that name?)`, () =>
        firstValueFrom(this.api.createLabel(name)),
      )
    ) {
      input.value = '';
      await this.loadLabels();
    }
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
