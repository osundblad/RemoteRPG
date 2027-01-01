import { FileButton } from '../ui/file-button';
import { errorText } from '../core/api-error';
import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { LibraryApiService } from '../core/library-api.service';
import { ImageType, LibraryImage, LibraryLabel, SamplePicture } from '../core/models';
import { readString, write } from '../core/storage';
import { ConfirmDialog } from '../board/confirm-dialog';
import { Icon } from '../ui/icon';
import { NoticeService } from '../ui/notices';
import { SegmentedControl, SegmentOption } from '../ui/segmented-control';
import { LabelManager } from './label-manager';
import { LabelPicker } from './label-picker';
import { LibraryDetails } from './library-details';
import {
  clickOnCheckBox,
  clickOnPicture,
  keepShown,
  LibrarySelection,
  NOTHING_SELECTED,
  picturesText,
  selectPicture,
} from './library-selection';
import { valueOf } from '../ui/dom-events';
import { LibraryExport } from './library-export';
import { LibraryPictures, LibraryView } from './library-pictures';
import { LibraryUploader, UploadResult, uploadedText } from './library-uploader';
import { OfferedLabels, offeredLabels } from './offered-labels';
import { SamplePictures } from './sample-pictures';
import { sampleAsShown, ShownPicture, splitSamples } from './shown-picture';
import { listed } from '../core/words';
import { ConfirmService } from '../ui/confirm';
import { fileSize } from '../ui/file-size';
import { anyModalOpen } from '../ui/modal';
import { UnsavedDrafts } from '../ui/unsaved-drafts';
import { readUploadFiles, UPLOAD_ACCEPT, UploadFiles } from './upload-files';
import { UploadLabelsDialog } from './upload-labels-dialog';
import { UploadProgress } from './upload-progress';
import { daysText, LimitsService } from '../core/limits';

/**
 * What to say when a search of the library finds nothing: what was searched for, by name ({@code name}, trimmed) and by
 * labels ({@code labels}, their names), or for pictures with no label ({@code unlabeled}), so the reader sees which part
 * of it to change. When it found samples ({@code samples}), only the uploaded pictures are said to be missing.
 */
export function noMatch(
  name: string,
  labels: readonly string[],
  unlabeled = false,
  samples = false,
): string {
  const no = samples ? 'No uploaded pictures' : 'No pictures';
  const end = samples ? '; see the samples above.' : '.';
  if (unlabeled) {
    if (name) {
      return `${no} with no label match “${name}”${end}`;
    }
    return samples
      ? 'Every uploaded picture has a label; the samples above have none.'
      : 'Every picture has a label.';
  }
  const withLabels = labels.length
    ? `the label${labels.length > 1 ? 's' : ''} ${listed(labels)}`
    : '';
  if (name && withLabels) {
    return `${no} match “${name}” with ${withLabels}${end}`;
  }
  return name ? `${no} match “${name}”${end}` : `${no} have ${withLabels}${end}`;
}

/** Which sample pictures a library browser shows: all of them, those for one use, or none. */
export type SampleChoice = ImageType | 'all' | 'none';

/**
 * Where the browser remembers whether the samples were folded away ("folded") or unfolded ("open") by hand. (Not
 * {@code rrpg.library.samplesFolded}, from before, which was written without anybody's choice too.)
 */
export const SAMPLES_KEY = 'rrpg.library.samples';

/** What the pictures shown were searched for. */
interface Search {
  /** Trimmed. */
  readonly name: string;
  readonly labels: readonly string[];
  readonly unlabeled: boolean;
}

/** The search that finds everything. */
const NO_SEARCH: Search = { name: '', labels: [], unlabeled: false };

/** Whether the search finds the sample, as the server decides for the library's own pictures. */
function finds(search: Search, sample: SamplePicture): boolean {
  return (
    sample.name.toLowerCase().includes(search.name.toLowerCase()) &&
    (!search.unlabeled || !sample.labels.length) &&
    search.labels.every((id) => sample.labels.some((l) => l.id === id))
  );
}

/** Where the browser remembers how the pictures are shown. */
export const LIBRARY_VIEW_KEY = 'rrpg.library.view';

/** How long typing in the name search waits before searching, in milliseconds. */
const SEARCH_DELAY = 250;

/** The ways of showing the pictures, for the switch above them. */
const VIEWS: readonly SegmentOption<LibraryView>[] = [
  { value: 'large', label: 'Large icons', title: 'Large icons', icon: 'view-large' },
  { value: 'small', label: 'Small icons', title: 'Small icons', icon: 'view-small' },
  { value: 'list', label: 'List', title: 'List', icon: 'view-list' },
];

/** Whether the samples were last folded away or unfolded by hand in this browser; null for neither. */
function rememberedFold(): boolean | null {
  const kept = readString(SAMPLES_KEY);
  return kept === 'folded' ? true : kept === 'open' ? false : null;
}

/** How the pictures were last shown in this browser: large icons unless another way was chosen. */
function rememberedView(): LibraryView {
  const kept = readString(LIBRARY_VIEW_KEY);
  return kept === 'small' || kept === 'list' ? kept : 'large';
}

/** Whether a key pressed there is typing: in a text field, not on a check box or a button. */
function typingIn(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target.isContentEditable || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') {
    return true;
  }
  return (
    target instanceof HTMLInputElement &&
    !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file'].includes(
      target.type,
    )
  );
}

/** Pictures to upload, how many of them came with labels, and those labels. */
interface Offer {
  readonly files: UploadFiles;
  readonly labeled: number;
  readonly labels: OfferedLabels;
}

/** From how much in ZIP files it is asked before the upload: more than one file of a whole library's download holds. */
const ASKED_FROM = { pictures: 50, bytes: 200 * 1024 * 1024 };

/** What the ZIP files chosen hold, in a sentence; empty without any. Those too large to upload have no size. */
function zippedText({ zipped }: Pick<UploadFiles, 'zipped'>): string {
  const size = zipped.bytes ? `, ${fileSize(zipped.bytes)} unpacked` : '';
  return zipped.pictures
    ? `The ZIP files you chose hold ${picturesText(zipped.pictures)}${size}.`
    : '';
}

/** The most pictures just uploaded that are selected together: a page of them, as more are not shown. */
const SELECTED_AFTER_UPLOAD = 60;

/** The pictures about to be deleted, once the confirmation is answered: into the trash, or for good. */
interface Deleting {
  readonly forGood: boolean;
  readonly images: readonly LibraryImage[];
  /** How many samples are selected with them, which stay. */
  readonly samples: number;
}

/**
 * The image library: a name search, the labels to filter by (an image must carry every chosen one), and the matching
 * pictures, newest first, more on request. Labels are chosen with a {@link LabelPicker}. With {@code pick}, clicking a
 * picture chooses it, and nothing else is offered. Otherwise pictures are selected as in a file manager (a click selects
 * one, Ctrl/Cmd+click adds or takes away, Shift+click a run, a check box on each, Escape lets go) and shown as large or
 * small icons or as a list; the {@link LibraryDetails} panel beside them is about those selected, and downloads them.
 * With {@code canEdit} (an admin) pictures can be uploaded (with the chosen labels, and selected after), labels created
 * (with the pickers' +), renamed and deleted, the selected pictures renamed (one), labeled and deleted together, into the
 * trash, which is shown instead of the library to restore them or delete them for good; and only pictures with no label
 * can be shown, to label them. ZIP files are uploaded too, and pictures that came with labels from another library get
 * those of them that are ticked first ({@link UploadLabelsDialog}). Above the library's own pictures are the sample pictures that come with the app (all,
 * those for one use, or none: {@code samples}), in a group that folds away: searched, selected, labeled and downloaded
 * as the library's own, but never renamed or deleted.
 */
@Component({
  selector: 'app-library-browser',
  imports: [
    FileButton,
    ConfirmDialog,
    Icon,
    LabelManager,
    LabelPicker,
    LibraryDetails,
    LibraryExport,
    LibraryPictures,
    SamplePictures,
    SegmentedControl,
    UploadLabelsDialog,
    UploadProgress,
  ],
  providers: [LibraryUploader, UnsavedDrafts],
  host: { '(document:keydown)': 'key($event)', '(click)': 'clickedBeside($event)' },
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
      @if (editing()) {
        <label class="unlabeled">
          <input
            type="checkbox"
            name="libraryUnlabeled"
            [checked]="unlabeled()"
            (change)="showUnlabeled($event)"
          />
          Only pictures with no label
        </label>
      }
    </div>

    @if (editing()) {
      <div class="admin">
        @if (trash()) {
          <span class="hint">
            Deleted pictures wait here for {{ trashTime() }}, where they can be restored; then they
            are deleted for good.
          </span>
        } @else {
          <!-- A button, so the upload is reached and used from the keyboard as every other one is. -->
          <button
            type="button"
            class="upload"
            appFileButton
            [accept]="uploadAccept"
            [disabled]="reading() || !!uploads.run()?.uploading"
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
            ZIP files work too, with the labels of a library download.
          </span>
          @if (canDownloadSeveral()) {
            <app-library-export />
          }
        }
        <button
          type="button"
          class="trash-switch"
          [attr.aria-pressed]="trash()"
          (click)="showTrash(!trash())"
        >
          <app-icon name="trash" [size]="16" /> {{ trash() ? 'Back to the library' : 'Trash' }}
        </button>
        @if (!trash()) {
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
        }
      </div>
    }

    @if (reading()) {
      <p class="hint" role="status">Reading pictures...</p>
    }
    @if (uploads.run(); as run) {
      <app-upload-progress
        [run]="run"
        [stopping]="stopping()"
        (stop)="stopUpload()"
        (goOn)="goOnUploading()"
        (closed)="uploads.forget()"
      />
    }
    @if (error(); as message) {
      <p class="problem" role="alert">{{ message }}</p>
    }

    <div class="body" [class.with-details]="!pick()">
      <div class="main">
        @if (!pick()) {
          <div class="view-row">
            @if (trash()) {
              <h2 class="view-heading">Trash</h2>
            }
            <app-segmented-control
              class="views"
              label="Show pictures as"
              [options]="views"
              [value]="view()"
              (picked)="setView($event)"
            />
          </div>
          <p class="sr-only" role="status">{{ selectionStatus() }}</p>
        }

        @if (shownSamples().length) {
          <app-sample-pictures
            [shown]="shownSamples().length"
            [total]="samplesForUse().length"
            [open]="samplesOpen()"
            (openChange)="foldSamples(!$event)"
          >
            <app-library-pictures
              label="Samples"
              [pictures]="shownSamples()"
              [view]="shownView()"
              [pick]="pick()"
              [selected]="selection().ids"
              (picked)="chooseSample($event)"
              (clicked)="clickedPicture($event.event, $event.picture)"
              (checked)="clickedCheckBox($event.event, $event.picture)"
            />
          </app-sample-pictures>
          <h2 class="view-heading uploaded">Uploaded pictures</h2>
        }

        <app-library-pictures
          [label]="trash() ? 'Trash' : 'Uploaded pictures'"
          [pictures]="images()"
          [view]="shownView()"
          [pick]="pick()"
          [selected]="selection().ids"
          [trash]="trash()"
          (picked)="choose($event)"
          (clicked)="clickedPicture($event.event, $event.picture)"
          (checked)="clickedCheckBox($event.event, $event.picture)"
        >
          @if (!images().length) {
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
              } @else if (trash()) {
                <li class="empty">The trash is empty.</li>
              } @else if (editing()) {
                <li class="empty">
                  The library has no pictures {{ samplesShown() ? 'of its own ' : '' }}yet.
                  <strong>Upload pictures</strong> above to start it; the labels you choose first
                  are given to them.
                </li>
              } @else if (pick() && samplesShown()) {
                <li class="empty">
                  The library has no other pictures yet. Choose a sample above, or close this and
                  upload a picture of your own.
                </li>
              } @else if (pick()) {
                <li class="empty">
                  The library has no pictures yet. Close this and upload a picture of your own
                  instead.
                </li>
              } @else {
                <li class="empty">
                  The library has no {{ samplesShown() ? 'other ' : '' }}pictures yet: an admin adds
                  them.
                </li>
              }
            }
          }
        </app-library-pictures>
        @if (more()) {
          <button type="button" class="more" [disabled]="loading()" (click)="loadMore()">
            Show more
          </button>
        }
      </div>

      @if (!pick()) {
        <app-library-details
          class="side"
          [images]="selectedImages()"
          [shown]="shownPictures().length"
          [more]="more()"
          [labels]="labels()"
          [editing]="editing()"
          [trash]="trash()"
          [zip]="canDownloadSeveral()"
          [create]="createSelectionLabel"
          (renamed)="rename($event.image, $event.name)"
          (labelAdded)="addLabel($event)"
          (labelRemoved)="removeLabel($event)"
          (selectAll)="selectAll()"
          (selectNone)="selectNone()"
          (deleteRequested)="askToDelete(false)"
          (restoreRequested)="restoreSelected()"
          (deleteForGoodRequested)="askToDelete(true)"
        />
      }
    </div>

    <app-confirm-dialog
      [open]="!!deleting()"
      [heading]="deleting()?.forGood ? 'Delete for good' : 'Delete pictures'"
      [message]="deleteQuestion()"
      [confirmLabel]="deleting()?.forGood ? 'Delete for good' : 'Delete'"
      (confirmed)="deleteConfirmed()"
      (canceled)="deleting.set(null)"
    />
    @if (offering(); as offer) {
      <app-upload-labels-dialog
        [pictures]="offer.files.pictures.length"
        [labeled]="offer.labeled"
        [labels]="offer.labels"
        [filterLabels]="chosenNames()"
        [zipped]="zippedText(offer.files)"
        (confirmed)="startUpload(offer.files, $event)"
        (canceled)="offering.set(null)"
      />
    }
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
    .unlabeled {
      display: inline-flex;
      gap: 0.35rem;
      align-items: center;
      align-self: flex-start;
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
    .upload,
    .trash-switch {
      display: inline-flex;
      gap: 0.35rem;
      align-items: center;
    }
    .trash-switch {
      margin-left: auto;
    }
    .manage {
      flex-basis: 100%;
    }

    /* The pictures, and beside them the panel about those selected, which stays in view while scrolling. */
    .body {
      margin-top: var(--space-md);
    }
    .body.with-details {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 19rem;
      gap: var(--space-md);
      align-items: start;
    }
    .side {
      position: sticky;
      top: 0;
      z-index: var(--z-raised);
    }
    /* A narrow window: the panel above the pictures, under the filter. */
    @media (max-width: 52rem) {
      .body.with-details {
        grid-template-columns: minmax(0, 1fr);
      }
      .side {
        position: static;
        order: -1;
      }
    }
    .view-row {
      display: flex;
      gap: var(--space-sm);
      align-items: center;
      justify-content: flex-end;
      margin-bottom: var(--space-sm);
    }
    .view-heading {
      margin: 0 auto 0 0;
      font-size: var(--text-md);
    }
    .uploaded {
      margin-bottom: var(--space-sm);
    }
    .views {
      width: 7.5rem;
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
  private readonly limits = inject(LimitsService).limits;
  private readonly trashDays = inject(LimitsService).trashDays;
  /** How long a deleted picture can be restored: "7 days". */
  protected readonly trashTime = computed(() => daysText(this.trashDays().libraryTrashDays));
  private readonly libraryApi = inject(LibraryApiService);
  private readonly notices = inject(NoticeService);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** Choosing a picture rather than browsing: no admin tools, and a click on a picture chooses it. */
  readonly pick = input(false);
  /** Whether the viewer may change the library (an admin). */
  readonly canEdit = input(false);
  /** Whether the viewer may download several pictures at once as one archive (an approved user). */
  readonly canDownloadSeveral = input(false);
  /** A picture chosen, when picking. */
  readonly picked = output<LibraryImage>();
  /** Which sample pictures to show: all of them, those for one use, or none. */
  readonly samples = input<SampleChoice>('all');
  /** A sample picture chosen, when picking. */
  readonly pickedSample = output<SamplePicture>();

  protected readonly views = VIEWS;
  protected readonly name = signal('');
  protected readonly chosen = signal<ReadonlySet<string>>(new Set());
  /** Only the pictures with no label (an admin's filter, to label them). */
  protected readonly unlabeled = signal(false);
  /** The trash shown instead of the library (an admin's). */
  protected readonly trash = signal(false);
  /** Every label, counted on all the pictures and samples there are. */
  private readonly allLabels = signal<LibraryLabel[]>([]);
  protected readonly images = signal<LibraryImage[]>([]);
  /** How the pictures are shown, as last chosen in this browser. */
  protected readonly view = signal<LibraryView>(rememberedView());
  /** How the pictures are shown now: while picking, always as large icons. */
  protected readonly shownView = computed<LibraryView>(() => (this.pick() ? 'large' : this.view()));
  /** The sample pictures that come with the app, all of them. */
  private readonly allSamples = signal<readonly SamplePicture[]>([]);
  /** The samples for the use asked for, whatever the search. */
  protected readonly samplesForUse = computed(() => {
    const choice = this.samples();
    return choice === 'none'
      ? []
      : this.allSamples().filter((s) => choice === 'all' || s.type === choice);
  });
  /** The labels, counted on what is offered here: without the samples that are for another use. */
  protected readonly labels = computed<LibraryLabel[]>(() => {
    const offered = new Set(this.samplesForUse());
    const others = this.allSamples().filter((s) => !offered.has(s));
    return this.allLabels().map((label) => ({
      ...label,
      count: label.count - others.filter((s) => s.labels.some((l) => l.id === label.id)).length,
    }));
  });
  /** What the pictures shown were searched for, not what is still being typed. */
  private readonly searched = signal<Search>(NO_SEARCH);
  /** Whether anything is searched for: a text that differs for another search, empty for none. */
  private readonly searchedFor = computed(() => {
    const { name, labels, unlabeled } = this.searched();
    return name || labels.length || unlabeled ? JSON.stringify([name, labels, unlabeled]) : '';
  });
  /**
   * The keys of the samples the search shown found. Decided when it was made, as for the library's own pictures, so that
   * a sample stays shown while its labels are changed.
   */
  private readonly foundSamples = signal<ReadonlySet<string>>(new Set());
  /** Whether the library has pictures of its own, once known (or not to be known, when it could not be loaded). */
  private readonly hasOwn = signal<boolean | null>(null);
  /**
   * The samples shown: those for the use asked for that the search found; none in the trash, nor before it is known
   * whether they start folded.
   */
  protected readonly shownSamples = computed<ShownPicture[]>(() =>
    this.trash() || this.hasOwn() === null
      ? []
      : this.samplesForUse()
          .filter((s) => this.foundSamples().has(s.key))
          .map(sampleAsShown),
  );
  /** Whether the samples were folded away by hand, as this browser remembers it; null when they never were. */
  private readonly samplesFolded = signal(rememberedFold());
  /** Folded away by hand during this search, until the next one. */
  private readonly foldedInSearch = linkedSignal({
    source: this.searchedFor,
    computation: () => false,
  });
  /**
   * Whether the samples are unfolded: while something is searched for, so that what it found is seen; else as last
   * chosen in this browser, or, before any choice, only while the library has no pictures of its own.
   */
  protected readonly samplesOpen = computed(() =>
    this.searchedFor() ? !this.foldedInSearch() : !(this.samplesFolded() ?? this.hasOwn()),
  );
  /** Every picture on the page, in its order: the samples, unless folded away, and the library's own. */
  protected readonly shownPictures = computed<ShownPicture[]>(() => [
    ...(this.samplesOpen() ? this.shownSamples() : []),
    ...this.images(),
  ]);
  /** Whether there are samples for this use at all, whatever the search: the library is not all there is. */
  protected readonly samplesShown = computed(() => this.samplesForUse().length > 0);
  protected readonly more = signal(false);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  /** The pictures about to be deleted, while the confirmation is open. */
  protected readonly deleting = signal<Deleting | null>(null);
  /** The upload under way, or what is left of one. */
  protected readonly uploads = inject(LibraryUploader);
  private readonly confirm = inject(ConfirmService);
  protected readonly uploadAccept = UPLOAD_ACCEPT;
  protected readonly zippedText = zippedText;
  /** Whether the files just chosen are being looked at. */
  protected readonly reading = signal(false);
  /** Whether the upload under way was asked to stop. */
  protected readonly stopping = signal(false);
  /** The pictures to upload and the labels they came with, while it is asked which of those to put on them. */
  protected readonly offering = signal<Offer | null>(null);
  protected readonly chosenNames = computed(() => this.chosenLabels().map((l) => l.name));
  private destroyed = false;
  /** Changing the library here: an admin browsing, not picking. */
  protected readonly editing = computed(() => this.canEdit() && !this.pick());
  /** The pictures selected, and the one clicked last. */
  protected readonly selection = signal<LibrarySelection>(NOTHING_SELECTED);
  /** The selected pictures, in the order shown. */
  protected readonly selectedImages = computed(() => {
    const ids = this.selection().ids;
    return this.shownPictures().filter((i) => ids.has(i.id));
  });
  /** Those of them that are the library's own, which can be deleted. */
  private readonly selectedOwn = computed(() => {
    const ids = this.selection().ids;
    return this.images().filter((i) => ids.has(i.id));
  });
  /** How many are selected, for screen readers. */
  protected readonly selectionStatus = computed(() => {
    const count = this.selectedImages().length;
    return count ? `${picturesText(count)} selected` : '';
  });
  /** What the confirmation asks before deleting. */
  protected readonly deleteQuestion = computed(() => {
    const deleting = this.deleting();
    if (!deleting) {
      return '';
    }
    const one = deleting.images.length === 1;
    const what = one ? deleting.images[0].name : picturesText(deleting.images.length);
    const them = one ? 'it' : 'them';
    const stay = !deleting.samples
      ? ''
      : deleting.samples === 1
        ? ' The sample comes with RemoteRPG and stays.'
        : ` The ${deleting.samples} samples come with RemoteRPG and stay.`;
    return deleting.forGood
      ? `Delete ${what} for good? This cannot be undone. Campaigns that use ${them} keep their copies.`
      : `Delete ${what}? ${one ? 'It waits' : 'They wait'} in the trash for ${this.trashTime()}, where ${them} can be restored. Campaigns that use ${them} keep their copies.${stay}`;
  });
  /** The labels filtered by, in the order of all the labels. */
  protected readonly chosenLabels = computed(() =>
    this.labels().filter((l) => this.chosen().has(l.id)),
  );
  /** The panel about the selected pictures. */
  private readonly details = viewChild(LibraryDetails);
  /** What a filter label's × does, to screen readers. */
  protected readonly stopFilteringBy = (name: string) => `Stop filtering by ${name}`;
  /** Creates a label from the filter and filters by it, so new pictures get it. */
  protected readonly createFilterLabel = async (name: string): Promise<boolean> => {
    const label = await this.createLabel(name);
    if (label) {
      this.chooseLabel(label.id);
    }
    return !!label;
  };
  /** Creates a label from the panel and puts it on the selected pictures. */
  protected readonly createSelectionLabel = async (name: string): Promise<boolean> => {
    const label = await this.createLabel(name);
    if (label) {
      await this.addLabel(label.id);
    }
    return !!label;
  };
  /** What the search shown looked for, when it looked for something and found nothing; null for no filter. */
  protected readonly noMatchText = computed(() => {
    const { name, labels, unlabeled } = this.searched();
    if (!name && !labels.length && !unlabeled) {
      return null;
    }
    const names = this.labels()
      .filter((l) => labels.includes(l.id))
      .map((l) => l.name);
    return noMatch(name, names, unlabeled, this.shownSamples().length > 0);
  });
  private page = 0;
  /** Counts searches, so an answer to an older one is ignored. */
  private searches = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    void this.loadLabels();
    void this.loadSamples();
    // Search again whenever the labels chosen, the pictures with no label or the trash are asked for; typing searches
    // after a pause (see typed). The name is not read here: it would otherwise search at every key typed.
    effect(() => {
      this.chosen();
      this.unlabeled();
      this.trash();
      untracked(() => void this.search());
    });
    const untrack = inject(UnsavedDrafts).track(computed(() => !!this.uploads.run()?.uploading));
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      untrack();
      if (this.offered !== null) {
        this.notices.dismiss(this.offered); // its button would load what nobody sees
      }
      clearTimeout(this.timer);
    });
  }

  protected setView(view: LibraryView): void {
    this.view.set(view);
    write(LIBRARY_VIEW_KEY, view);
  }

  /** One of the library's own pictures chosen, when picking. */
  protected choose(picture: ShownPicture): void {
    const image = this.images().find((i) => i.id === picture.id);
    if (image) {
      this.picked.emit(image);
    }
  }

  /** A sample chosen, when picking. */
  protected chooseSample(picture: ShownPicture): void {
    const sample = this.allSamples().find((s) => s.key === picture.sampleKey);
    if (sample) {
      this.pickedSample.emit(sample);
    }
  }

  /**
   * Folds the samples away or unfolds them, by hand: remembered in this browser, but during a search only until the next
   * one. Folded away they are no longer shown, so those selected are let go.
   */
  protected foldSamples(folded: boolean): void {
    if (this.searchedFor()) {
      this.foldedInSearch.set(folded);
    } else {
      this.samplesFolded.set(folded);
      write(SAMPLES_KEY, folded ? 'folded' : 'open');
    }
    this.keepSelectedShown();
  }

  // ---- Selecting --------------------------------------------------------------------------------------------------

  /** A click on a picture: selects just it, or with Ctrl/Cmd adds it or takes it away, or with Shift a run. */
  protected clickedPicture(event: MouseEvent, image: ShownPicture): void {
    const click = clickOnPicture(event);
    this.selectWith(image, click);
    if (click === 'only') {
      this.details()?.resetLabels();
    }
  }

  /** A click on a picture's check box: adds it or takes it away, or with Shift selects a run. */
  protected clickedCheckBox(event: MouseEvent, image: ShownPicture): void {
    this.selectWith(image, clickOnCheckBox(event));
    // The box shows what is selected, which after a run may not be what a click on it alone would make it.
    (event.target as HTMLInputElement).checked = this.selection().ids.has(image.id);
  }

  private selectWith(image: ShownPicture, click: ReturnType<typeof clickOnPicture>): void {
    const shown = this.shownPictures().map((i) => i.id);
    this.selection.set(selectPicture(this.selection(), shown, image.id, click));
  }

  /**
   * A click on the space between the pictures lets go of them, as in a file manager (Escape does the same from the
   * keyboard).
   */
  protected clickedBeside(event: MouseEvent): void {
    if (event.target instanceof Element && event.target.classList.contains('pictures')) {
      this.selectNone();
    }
  }

  protected selectAll(): void {
    const ids = this.shownPictures().map((i) => i.id);
    this.selection.set({ ids: new Set(ids), anchor: ids[0] ?? null });
  }

  protected selectNone(): void {
    this.selection.set(NOTHING_SELECTED);
    this.details()?.resetLabels();
  }

  /**
   * The keys of a file manager, away from text fields and while nothing asks: Escape lets go of the pictures,
   * Ctrl/Cmd+A selects all those shown, and for an admin Delete (or Backspace) asks to delete those selected.
   */
  protected key(event: KeyboardEvent): void {
    if (this.pick() || anyModalOpen() || event.defaultPrevented || typingIn(event.target)) {
      return;
    }
    if (event.key === 'Escape' && this.selection().ids.size) {
      this.selectNone();
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
      event.preventDefault();
      this.selectAll();
    } else if (
      (event.key === 'Delete' || event.key === 'Backspace') &&
      this.editing() &&
      this.selectedImages().length
    ) {
      event.preventDefault();
      this.askToDelete(this.trash());
    }
  }

  // ---- Searching --------------------------------------------------------------------------------------------------

  protected typed(event: Event): void {
    this.name.set(valueOf(event));
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.search(), SEARCH_DELAY);
  }

  protected chooseLabel(labelId: string): void {
    this.unlabeled.set(false);
    this.chosen.set(new Set([...this.chosen(), labelId]));
  }

  protected unchooseLabel(labelId: string): void {
    this.chosen.set(new Set([...this.chosen()].filter((id) => id !== labelId)));
  }

  protected clearLabels(): void {
    this.chosen.set(new Set());
  }

  /** Shows only the pictures with no label, or all again; the labels chosen go, as no such picture has them. */
  protected showUnlabeled(event: Event): void {
    const on = (event.target as HTMLInputElement).checked;
    if (on) {
      this.chosen.set(new Set());
    }
    this.unlabeled.set(on);
  }

  /** Shows the trash instead of the library, or the library again; nothing stays selected. */
  protected showTrash(on: boolean): void {
    this.selection.set(NOTHING_SELECTED);
    this.trash.set(on);
  }

  /** Shows the whole library again: no name, no labels. */
  protected clearFilters(): void {
    clearTimeout(this.timer);
    this.name.set('');
    if (this.chosen().size || this.unlabeled()) {
      this.unlabeled.set(false);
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
    const unlabeled = this.unlabeled();
    const trash = this.trash();
    const filtered = !!name.trim() || labels.length > 0 || unlabeled || trash;
    this.loading.set(true);
    try {
      const found = await firstValueFrom(
        this.libraryApi.libraryImages(name, labels, this.page, {
          unlabeled,
          trash,
        }),
      );
      if (this.hasOwn() === null && (!filtered || (!trash && found.images.length))) {
        this.hasOwn.set(found.images.length > 0);
      }
      if (search !== this.searches) {
        return;
      }
      if (!append) {
        this.searched.set({ name: name.trim(), labels, unlabeled });
        this.findSamples();
      }
      this.images.set(append ? [...this.images(), ...found.images] : found.images);
      this.more.set(found.more);
      this.error.set(null);
      if (!append) {
        this.keepSelectedShown();
      }
    } catch (e) {
      // Also when a newer search took its place: that one may never tell whether the library has pictures of its own.
      if (!filtered || search === this.searches) {
        this.hasOwn.update((known) => known ?? false);
      }
      if (search === this.searches) {
        this.error.set(errorText(e, 'Could not load the library.'));
      }
    } finally {
      if (search === this.searches) {
        this.loading.set(false);
      }
    }
  }

  /** After another search, or the samples folded away: keeps the selected pictures still shown, and says how many others were let go. */
  private keepSelectedShown(): void {
    const { selection, dropped } = keepShown(
      this.selection(),
      this.shownPictures().map((i) => i.id),
    );
    this.selection.set(selection);
    if (dropped) {
      this.notices.info(
        dropped === 1
          ? '1 selected picture is no longer shown and was let go.'
          : `${dropped} selected pictures are no longer shown and were let go.`,
      );
    }
  }

  /** The sample pictures with their labels; without them the library is shown as it is, so a failure says nothing. */
  private async loadSamples(): Promise<void> {
    try {
      this.allSamples.set(await firstValueFrom(this.libraryApi.samplePictures()));
    } catch {
      this.allSamples.set([]);
    }
    this.findSamples();
  }

  /** Finds the samples that match the search shown. */
  private findSamples(): void {
    const search = this.searched();
    this.foundSamples.set(
      new Set(
        this.allSamples()
          .filter((s) => finds(search, s))
          .map((s) => s.key),
      ),
    );
  }

  private async loadLabels(): Promise<void> {
    try {
      this.allLabels.set(await firstValueFrom(this.libraryApi.libraryLabels()));
    } catch {
      this.error.set('Could not load the labels.');
    }
  }

  // ---- Changing the library ---------------------------------------------------------------------------------------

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

  /**
   * Uploads the pictures chosen, those in ZIP files too, with the labels chosen in the filter. When some came with
   * labels, as those of a library download do, it is asked first which of those to put on them. Without labels it is
   * asked too when ZIP files hold much, which their own size need not show.
   */
  protected async upload(files: File[]): Promise<void> {
    this.uploads.forget();
    this.error.set(null);
    this.reading.set(true);
    const [read] = await Promise.all([
      readUploadFiles(files, this.limits().libraryPictureBytes),
      this.loadLabels(),
    ]);
    this.reading.set(false);
    if (this.destroyed) {
      return;
    }
    if (read.problems.length || !read.pictures.length) {
      this.error.set(read.problems.join(' ') || 'There are no pictures in those files.');
    }
    if (!read.pictures.length) {
      return;
    }
    const labels = offeredLabels(read.pictures, this.allLabels(), this.limits());
    if (labels.offered.length || labels.noRoom.length || labels.tooLong.length) {
      const labeled = read.pictures.filter((p) => p.labels.length).length;
      this.offering.set({ files: read, labeled, labels });
    } else if (await this.wantsAll(read)) {
      await this.startUpload(read, new Set());
    }
  }

  /** Whether to upload what the ZIP files hold: asked only when it is much. */
  private async wantsAll({ pictures, zipped }: UploadFiles): Promise<boolean> {
    if (zipped.pictures <= ASKED_FROM.pictures && zipped.bytes <= ASKED_FROM.bytes) {
      return true;
    }
    const upload = `Upload ${picturesText(pictures.length)}`;
    return this.confirm.ask({
      heading: `${upload}?`,
      message: zippedText({ zipped }),
      confirmLabel: upload,
    });
  }

  /** Uploads the pictures, those that came with labels with the ones among them that are ticked. */
  protected async startUpload(files: UploadFiles, ticked: ReadonlySet<string>): Promise<void> {
    this.offering.set(null);
    this.stopping.set(false);
    const done = await this.uploads.start(files.pictures, {
      forAll: [...this.chosen()],
      ticked,
      existing: this.allLabels(),
    });
    await this.uploaded(done, files.others);
  }

  /** Tries the pictures that failed again, and goes on with those left. */
  protected async goOnUploading(): Promise<void> {
    this.stopping.set(false);
    await this.uploaded(await this.uploads.goOn());
  }

  protected stopUpload(): void {
    this.stopping.set(true);
    this.uploads.stop();
  }

  /**
   * After an upload: says what it did, with Undo, and selects the new pictures that are shown, with the focus in the
   * panel's label search, to label them at once. More than a page of them are not selected: only some would be shown.
   * Nor are any while some failed or are left, which are listed at the top.
   */
  private async uploaded(done: UploadResult, others = 0): Promise<void> {
    if (this.destroyed) {
      const left = this.uploads.run();
      this.notices.info(
        left
          ? `The upload stopped as you left the library: ${left.uploaded} of ${left.total} pictures were uploaded.`
          : uploadedText(done),
      );
      return;
    }
    this.selection.set(NOTHING_SELECTED);
    await this.reload();
    const text = [
      uploadedText(done),
      others
        ? `${others} ${others === 1 ? 'file that is no picture was' : 'files that are no pictures were'} left out.`
        : '',
    ]
      .filter(Boolean)
      .join(' ');
    if (done.added.length || done.known.some((k) => k.labels.length)) {
      this.notices.info(text, { label: 'Undo', run: () => void this.undoUpload(done) });
    } else if (text) {
      this.notices.info(text);
    }
    const shown = new Set(this.images().map((i) => i.id));
    // With some left, the list of them stays in view instead.
    const selected =
      done.added.length > SELECTED_AFTER_UPLOAD || this.uploads.run()
        ? []
        : done.added.filter((id) => shown.has(id));
    if (selected.length) {
      this.selection.set({ ids: new Set(selected), anchor: selected[0] });
      afterNextRender(
        () => {
          this.details()?.focusLabels();
          // Below the samples, they may be out of view.
          this.host.nativeElement
            .querySelector('.card.selected')
            ?.scrollIntoView?.({ block: 'nearest' });
        },
        { injector: this.injector },
      );
    }
  }

  private async undoUpload(done: UploadResult): Promise<void> {
    if (await this.change('undo the upload', () => this.uploads.undo(done))) {
      this.dropShown(done.added);
    }
    await this.reload();
  }

  /** The notice that offers another tab's pictures, null before there is one. */
  private offered: number | null = null;

  /**
   * Another tab added pictures: they are shown at once, or offered while loading again would let go of what is selected
   * or shown beyond the first page. An upload under way here loads everything again when it ends.
   */
  addedElsewhere(): void {
    if (this.uploads.run()?.uploading) {
      return;
    }
    if (this.page === 0 && !this.selection().ids.size) {
      void this.reload();
      return;
    }
    this.offered = this.notices.info('Pictures were added to the library in another tab.', {
      label: 'Show them',
      run: () => void this.reload(),
    });
  }

  /** The labels, the samples with theirs, and the pictures searched for, as they are on the server now. */
  private async reload(): Promise<void> {
    await Promise.all([this.loadLabels(), this.loadSamples(), this.search()]);
  }

  /** Puts the server's answer for images, and samples, in place of those shown. */
  private replace(changed: readonly LibraryImage[], samples: readonly SamplePicture[] = []): void {
    const byId = new Map(changed.map((i) => [i.id, i]));
    this.images.update((all) => all.map((i) => byId.get(i.id) ?? i));
    if (samples.length) {
      const byKey = new Map(samples.map((s) => [s.key, s]));
      this.allSamples.update((all) => all.map((s) => byKey.get(s.key) ?? s));
    }
  }

  protected async rename(image: ShownPicture, name: string): Promise<void> {
    await this.change('rename the picture', async () =>
      this.replace([await firstValueFrom(this.libraryApi.renameLibraryImage(image.id, name))]),
    );
  }

  private labelName(labelId: string): string {
    return this.labels().find((l) => l.id === labelId)?.name ?? 'the label';
  }

  /** Puts a label on every selected picture that lacks it; for several, with Undo. */
  protected async addLabel(labelId: string): Promise<void> {
    const lacking = this.selectedImages().filter((i) => !i.labels.some((l) => l.id === labelId));
    if (lacking.length) {
      await this.changeLabels(
        lacking,
        [labelId],
        [],
        `Put ${this.labelName(labelId)} on ${picturesText(lacking.length)}.`,
      );
    }
  }

  /** Takes a label off every selected picture that carries it; for several, with Undo. */
  protected async removeLabel(labelId: string): Promise<void> {
    const carrying = this.selectedImages().filter((i) => i.labels.some((l) => l.id === labelId));
    if (carrying.length) {
      await this.changeLabels(
        carrying,
        [],
        [labelId],
        `Took ${this.labelName(labelId)} off ${picturesText(carrying.length)}.`,
      );
    }
  }

  /**
   * Puts labels on pictures and takes others off, in one change. The pictures stay shown even when they no longer
   * match the search, so none vanishes while it is being labeled; the next search tidies up. A change to several says
   * so ({@code done}), with Undo, which makes the opposite change to the same pictures.
   */
  private async changeLabels(
    pictures: readonly ShownPicture[],
    add: readonly string[],
    remove: readonly string[],
    done: string | null,
  ): Promise<void> {
    const { imageIds, sampleKeys } = splitSamples(pictures);
    const changed = await this.change(
      add.length ? 'put the label on' : 'take the label off',
      async () => {
        const { images, samples } = await firstValueFrom(
          this.libraryApi.changeLibraryLabels(imageIds, sampleKeys, add, remove),
        );
        this.replace(images, samples);
      },
    );
    await this.loadLabels();
    if (changed && done && pictures.length > 1) {
      this.notices.info(done, {
        label: 'Undo',
        run: () => void this.changeLabels(pictures, remove, add, null),
      });
    }
  }

  /**
   * Asks before deleting the selected pictures: into the trash, or, in the trash, for good. Samples come with the app
   * and stay; with nothing else selected, that is said.
   */
  protected askToDelete(forGood: boolean): void {
    const images = this.selectedOwn();
    if (images.length) {
      this.deleting.set({ forGood, images, samples: this.selectedImages().length - images.length });
    } else if (this.selectedImages().length) {
      this.notices.info('Samples come with RemoteRPG and cannot be deleted.');
    }
  }

  protected async deleteConfirmed(): Promise<void> {
    const deleting = this.deleting();
    this.deleting.set(null);
    if (!deleting) {
      return;
    }
    const ids = deleting.images.map((i) => i.id);
    const what =
      deleting.images.length === 1 ? deleting.images[0].name : picturesText(deleting.images.length);
    if (deleting.forGood) {
      if (
        await this.change('delete the pictures for good', () =>
          firstValueFrom(this.libraryApi.deleteLibraryImagesForGood(ids)),
        )
      ) {
        this.dropShown(ids);
        this.notices.success(`Deleted ${what} for good.`);
      }
    } else if (
      await this.change('delete the pictures', () =>
        firstValueFrom(this.libraryApi.trashLibraryImages(ids)),
      )
    ) {
      this.dropShown(ids);
      await this.loadLabels();
      this.notices.info(`Moved ${what} to the trash.`, {
        label: 'Undo',
        run: () => void this.restore(ids),
      });
    }
  }

  /** Restores the selected pictures in the trash. */
  protected async restoreSelected(): Promise<void> {
    const images = this.selectedOwn();
    if (images.length && (await this.restore(images.map((i) => i.id))) && this.trash()) {
      this.notices.success(
        `Restored ${images.length === 1 ? images[0].name : picturesText(images.length)}.`,
      );
    }
  }

  /**
   * Puts pictures in the trash back in the library. In the trash they leave it; in the library (an Undo) they come
   * back where they were, selected again.
   */
  private async restore(ids: readonly string[]): Promise<boolean> {
    const restored = await this.change('restore the pictures', () =>
      firstValueFrom(this.libraryApi.restoreLibraryImages(ids)),
    );
    if (!restored) {
      return false;
    }
    if (this.trash()) {
      this.dropShown(ids);
    } else {
      await this.search();
      const shown = new Set(this.images().map((i) => i.id));
      const back = ids.filter((id) => shown.has(id));
      this.selection.set({ ids: new Set(back), anchor: back[0] ?? null });
    }
    await this.loadLabels();
    return true;
  }

  /** Takes pictures out of those shown and out of the selection. */
  private dropShown(ids: readonly string[]): void {
    const gone = new Set(ids);
    this.images.update((all) => all.filter((i) => !gone.has(i.id)));
    const left = [...this.selection().ids].filter((id) => !gone.has(id));
    this.selection.set({ ids: new Set(left), anchor: left[0] ?? null });
  }

  /** Creates a label, or says why not and answers null. */
  private async createLabel(name: string): Promise<LibraryLabel | null> {
    let label: LibraryLabel | null = null;
    try {
      label = await firstValueFrom(this.libraryApi.createLabel(name));
      this.error.set(null);
    } catch (e) {
      // The server says why: there is one by that name, or the library has as many as it can.
      this.error.set(errorText(e, `Could not add the label ${name}.`));
    }
    await this.loadLabels();
    return label;
  }

  /** Renames a label from Manage labels; the pictures shown carry the new name. */
  protected readonly renameLabel = async (label: LibraryLabel, name: string): Promise<boolean> => {
    const renamed = await this.change(`rename the label (is there one called ${name}?)`, () =>
      firstValueFrom(this.libraryApi.renameLabel(label.id, name)),
    );
    if (renamed) {
      await Promise.all([this.loadLabels(), this.loadSamples(), this.search()]);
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
      await Promise.all([this.loadLabels(), this.loadSamples(), this.search()]);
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
    this.unlabeled.set(false);
    this.chosen.set(new Set([labelId]));
  }
}
