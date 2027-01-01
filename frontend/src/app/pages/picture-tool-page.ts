import {
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { BoardStore } from '../core/board.store';
import { CampaignApiService } from '../core/campaign-api.service';
import { downloadBlob } from '../core/download';
import { LimitsService } from '../core/limits';
import { ImageType } from '../core/models';
import { isRecord } from '../core/plain-values';
import { readJson, writeJson } from '../core/storage';
import { tabParticipant } from '../core/tab-login';
import { tellTokensAdded } from '../core/token-maker-tab';
import { failure } from '../core/upload-failure';
import { CropShape } from '../pictures/crop';
import { PictureCropper } from '../pictures/picture-cropper';
import { CropFields, FormatFields, SCALES } from '../pictures/picture-fields';
import { PictureMaker, SAVE_FORMATS, SaveFormat } from '../pictures/picture-maker.service';
import { DEFAULT_QUALITY, PictureWork, Wanted } from '../pictures/picture-work';
import { cutTo, nextName, PICTURE_USES } from '../pictures/picture-uses';
import { tokenPictureSize } from '../tokens/shrink-picture';
import { PictureUploads } from '../uploads/picture-uploads.service';
import { ClickOnce } from '../ui/click-once';
import { ConfirmService } from '../ui/confirm';
import { valueOf } from '../ui/dom-events';
import { FeedbackLink } from '../ui/feedback-link';
import { FileButton } from '../ui/file-button';
import { fileSize } from '../ui/file-size';
import { Icon } from '../ui/icon';
import { NoticeService } from '../ui/notices';
import { BackLink, PageHeader } from '../ui/page-header';
import { SegmentedControl, SegmentOption } from '../ui/segmented-control';
import { HasUnsavedChanges, UnsavedDrafts } from '../ui/unsaved-drafts';
import { UnsavedWork } from '../ui/unsaved-work';
import { SECTION_HEADING_STYLES } from './page-styles';

/** Where the page keeps how pictures are saved, in this browser only; the pictures are not kept. */
export const PICTURE_TOOL_KEY = 'rrpg.pictureTool';
const FORMAT_NAMES: Record<string, string> = {
  'image/webp': 'WebP',
  'image/jpeg': 'JPEG',
  'image/png': 'PNG',
};

/** Said when what was to be added is no longer what is shown. */
const CHANGED_MEANWHILE = 'The picture was changed meanwhile, so it was not added. Add it again.';

/** How pictures are saved, as kept in this browser; the default for whatever of it is missing or cannot be used. */
export function storedSaving(): { format: SaveFormat; quality: number; shape: CropShape } {
  const kept = readJson(PICTURE_TOOL_KEY, isRecord, {});
  const quality = kept['quality'];
  return {
    format: SAVE_FORMATS.find((f) => f === kept['format']) ?? 'auto',
    quality:
      typeof quality === 'number' && quality >= 0.1 && quality <= 1 ? quality : DEFAULT_QUALITY,
    shape: kept['shape'] === 'square' ? 'square' : 'free',
  };
}

/**
 * The picture tool: crops a picture and makes its file smaller, by fewer pixels, another format or less quality, and
 * shows what comes of it before it is downloaded. Open to everybody, as the token maker is: it all happens in the
 * browser. Only what a GM adds to the campaign their tab is in reaches the server.
 */
@Component({
  selector: 'app-picture-tool-page',
  imports: [
    ClickOnce,
    CropFields,
    FormatFields,
    FeedbackLink,
    FileButton,
    Icon,
    PageHeader,
    PictureCropper,
    RouterLink,
    SegmentedControl,
  ],
  providers: [PictureWork, UnsavedDrafts],
  host: {
    '(dragover)': 'dragOver($event)',
    '(dragleave)': 'dropping.set(false)',
    '(drop)': 'drop($event)',
  },
  template: `
    <main class="page">
      <app-page-header
        heading="Picture tool"
        [subtitle]="
          canAdd()
            ? 'Crop a picture or make its file smaller. Nothing leaves your browser until you add it to the campaign.'
            : 'Crop a picture or make its file smaller. All is done locally in your browser.'
        "
        [back]="back()"
      >
        <a
          class="button"
          routerLink="/tokens"
          target="_blank"
          title="Cut round tokens with a border out of your own pictures"
          >Token maker<span class="sr-only"> (opens in another tab)</span></a
        >
        <app-feedback-link newTab />
      </app-page-header>
      <div class="adding" [class.dropping]="dropping()">
        <button
          type="button"
          class="with-icon"
          appFileButton
          accept="image/*"
          fileInputName="picture"
          [class.primary]="!work.picture()"
          [disabled]="opening()"
          (picked)="add($event)"
        >
          <app-icon name="image" [size]="16" />
          {{
            opening()
              ? 'Reading the picture...'
              : work.picture()
                ? 'Another picture'
                : 'Add a picture'
          }}
        </button>
        <span class="hint">or drop one anywhere on the page</span>
      </div>
      @if (message(); as text) {
        <p class="banner warning message" role="status">{{ text }}</p>
      }
      @if (work.picture(); as shown) {
        <div class="layout">
          <section class="view" aria-label="The picture">
            <div class="row">
              <app-segmented-control
                label="What is shown"
                [options]="views"
                [value]="view()"
                (picked)="view.set($event)"
              />
              @if (view() === 'result') {
                <button
                  type="button"
                  title="The same part before it is written as a file, to see what the quality costs"
                  [class.active]="comparing()"
                  [attr.aria-pressed]="comparing()"
                  (click)="comparing.set(!comparing())"
                >
                  Show the original
                </button>
              }
            </div>
            @if (view() === 'crop') {
              <app-picture-cropper
                [image]="shown.source.image"
                [size]="shown.source"
                [crop]="work.crop()"
                [shape]="work.shape()"
                (cropChange)="work.crop.set($event)"
              />
            } @else {
              <!-- At its own size, a pixel for a pixel, so that what the quality costs is seen. -->
              <div class="result" role="group" tabindex="0" aria-label="The picture as it is saved">
                <div class="pixels">
                  @if (work.written(); as file) {
                    <img [src]="file.url" alt="The picture as it is saved" [hidden]="comparing()" />
                  }
                  <div #original [hidden]="!comparing()"></div>
                </div>
              </div>
            }
          </section>

          <section class="settings" aria-label="How the picture is saved">
            <h2>Crop</h2>
            <app-crop-fields />

            <h2>Save as</h2>
            <div class="numbers">
              <label class="field"
                >Width, pixels
                <input
                  type="number"
                  name="saveWidth"
                  min="1"
                  [max]="work.crop().width"
                  [value]="work.size().width"
                  title="No larger than the crop; the height follows"
                  (change)="work.setSaved('width', $event)"
                />
              </label>
              <label class="field"
                >Height, pixels
                <input
                  type="number"
                  name="saveHeight"
                  min="1"
                  [max]="work.crop().height"
                  [value]="work.size().height"
                  title="No larger than the crop; the width follows"
                  (change)="work.setSaved('height', $event)"
                />
              </label>
            </div>
            <app-segmented-control
              label="Size, in percent of the crop"
              [options]="scales"
              [value]="work.share()"
              (picked)="work.setScale($event)"
            />
            @if (work.share() < 1 && (!canAdd() || kind() === 'BACKGROUND')) {
              <p class="hint">
                For a map: fewer pixels cover fewer squares. Set Width in squares once it is
                uploaded.
              </p>
            }
            <app-format-fields />

            <h2>Result</h2>
            <p class="sizes">
              <span class="hint">Before</span>
              <span>{{ fileSize(shown.file.size) }}</span>
              <span>{{ shown.source.width }} × {{ shown.source.height }}</span>
              <span class="hint">After</span>
              @if (work.written(); as file) {
                <strong>{{ fileSize(file.blob.size) }}</strong>
                <span>{{ file.of.size.width }} × {{ file.of.size.height }}</span>
              } @else {
                <span class="working">Working...</span>
              }
            </p>
            @if (work.problem(); as text) {
              <p class="banner error" role="alert">{{ text }}</p>
            }
            @for (note of notes(); track note) {
              <p class="hint">{{ note }}</p>
            }
            <p class="sr-only" role="status">{{ told() }}</p>
            @if (canAdd()) {
              <h2>Add to the campaign</h2>
              <label class="field"
                >Use it as
                <select
                  #kindField
                  name="kind"
                  [disabled]="adding()"
                  [value]="kind() ?? ''"
                  (change)="setKind($event)"
                >
                  <option value="" disabled>Choose...</option>
                  @for (use of uses; track use.type) {
                    <option [value]="use.type" [selected]="use.type === kind()">
                      {{ use.label }}
                    </option>
                  }
                </select>
              </label>
              <label class="field"
                >Name
                <input
                  type="text"
                  name="pictureName"
                  autocomplete="off"
                  title="What you search for in the campaign"
                  [maxLength]="limits.limits().pictureNameLength"
                  [value]="name()"
                  (input)="name.set(valueOf($event))"
                />
              </label>
            }
            <div class="saving">
              @if (addProblem(); as text) {
                <p class="banner error" role="alert">{{ text }}</p>
              }
              @if (canAdd()) {
                <button
                  type="button"
                  class="primary add"
                  appClickOnce
                  [disabled]="adding()"
                  (click)="addToCampaign()"
                >
                  {{ adding() ? 'Adding...' : 'Add to ' + campaign() }}
                </button>
              }
              <button
                type="button"
                [class.primary]="!canAdd()"
                title="Save the picture as a file"
                (click)="download()"
              >
                Download
              </button>
            </div>
            @if (!canAdd()) {
              <p class="hint">
                To use it in a campaign, choose <strong>Upload...</strong> where the picture is
                picked.
              </p>
            }
          </section>
        </div>
      } @else {
        <div class="empty" [class.dropping]="dropping()">
          <p>Add a map, a portrait or any other picture, and cut out the part you want.</p>
          <p class="hint">
            A smaller file loads faster for everybody at the table. For round tokens with a border,
            use the <a routerLink="/tokens">Token maker</a>.
          </p>
        </div>
      }
    </main>
  `,
  styles: [
    SECTION_HEADING_STYLES,
    `
      :host {
        display: block;
        min-height: 100vh;
      }
      main {
        --page-width: 90rem;
      }
      .adding,
      .row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-sm);
      }
      .with-icon {
        display: inline-flex;
        align-items: center;
        gap: var(--space-sm);
      }
      .message {
        margin: var(--space-md) 0 0;
        overflow-wrap: anywhere;
      }
      .layout {
        display: grid;
        grid-template-columns: minmax(0, 1fr) 19rem;
        gap: var(--space-lg);
        align-items: start;
        margin: var(--space-md) 0;
      }
      .view,
      .settings {
        display: flex;
        flex-direction: column;
        gap: var(--space-sm);
        min-width: 0;
      }
      .row {
        min-height: 2.25rem;
      }
      .row app-segmented-control {
        width: 14rem;
      }
      .settings h2 {
        margin: var(--space-sm) 0 0;
      }
      .settings h2:first-child {
        margin-top: 0;
      }
      .settings p {
        margin: 0;
      }
      .numbers {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-sm);
      }
      .numbers input {
        width: 100%;
      }
      .sizes {
        display: grid;
        grid-template-columns: auto 1fr 1fr;
        gap: var(--space-2xs) var(--space-md);
      }
      /* In sight on a low window too. */
      .saving {
        position: sticky;
        bottom: 0;
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-sm);
        padding: var(--space-sm) 0;
        background: var(--bg);
      }
      .saving p {
        flex-basis: 100%;
      }
      .saving button {
        flex: 1 1 auto;
      }
      .saving .add {
        flex: 100 1 10rem;
        overflow-wrap: anywhere;
        white-space: normal;
      }
      /* Focused, it is not behind the buttons. */
      select {
        scroll-margin-bottom: 10rem;
      }
      .working {
        grid-column: span 2;
        color: var(--muted);
      }
      .result {
        overflow: auto;
        max-height: 70vh;
        border: 1px solid var(--border);
      }
      /* Behind the picture alone, where it is see-through. */
      .pixels {
        width: fit-content;
        background: repeating-conic-gradient(#8a8a8a 0 25%, #b5b5b5 0 50%) 0 0 / 16px 16px;
      }
      .result img {
        display: block;
        max-width: none;
      }
      .result [hidden] {
        display: none;
      }
      .result ::ng-deep canvas {
        display: block;
      }
      .empty {
        margin-top: var(--space-lg);
        padding: var(--space-2xl);
        border: 2px dashed var(--border-strong);
        border-radius: var(--radius-lg);
        text-align: center;
      }
      .dropping {
        border-color: var(--accent);
      }
      .adding.dropping {
        outline: 2px dashed var(--accent);
        outline-offset: var(--space-xs);
      }
      @media (max-width: 800px) {
        .layout {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ],
})
export class PictureToolPage implements HasUnsavedChanges {
  private readonly maker = inject(PictureMaker);
  protected readonly work = inject(PictureWork, { self: true });
  private readonly confirm = inject(ConfirmService);
  private readonly drafts = inject(UnsavedDrafts, { self: true });
  private readonly store = inject(BoardStore);
  private readonly uploads = inject(PictureUploads);
  private readonly campaignApi = inject(CampaignApiService);
  private readonly notices = inject(NoticeService);
  protected readonly limits = inject(LimitsService);
  private readonly route = inject(ActivatedRoute).snapshot;

  protected readonly opening = signal(false);
  protected readonly message = signal<string | null>(null);
  protected readonly dropping = signal(false);

  /** What was downloaded or added last: as long as nothing has changed since, there is nothing to lose. */
  private readonly saved = signal<Wanted | null>(null);

  /** The campaign the page was opened from the pictures of, which an admin need not be in. */
  private readonly openedFor = this.route.queryParamMap.get('for');
  /** Whether pictures can be added: this is a GM, in the campaign they are for. */
  protected readonly canAdd = computed(() => {
    const me = this.store.me();
    return me?.role === 'GM' && (!this.openedFor || this.openedFor === me.sessionId);
  });
  protected readonly campaign = computed(() => this.store.me()?.sessionName ?? 'the campaign');
  /** What the picture is for; null until the user has said. */
  protected readonly kind = signal<ImageType | null>(
    PICTURE_USES.find((use) => use.type === this.route.queryParamMap.get('kind'))?.type ?? null,
  );
  protected readonly name = signal('');
  protected readonly adding = signal(false);
  /** Why the picture was not added; gone with the next try, or a change of the picture or of what it is for. */
  protected readonly addProblem = linkedSignal<unknown, string | null>({
    source: () => [this.work.wanted(), this.kind()],
    computation: () => null,
  });
  /** What was added last, and the name suggested for the next one. */
  private readonly lastAdded = signal<{
    of: Wanted;
    kind: ImageType;
    name: string;
    next: string;
    id: string;
  } | null>(null);
  /** The size the campaign has for tokens, asked for once. */
  private tokenSize: Promise<number> | null = null;
  /** The end of giving the picture the size for its kind. */
  private sizing: Promise<void> = Promise.resolve();
  private readonly kindField = viewChild<ElementRef<HTMLSelectElement>>('kindField');

  /** Back to the campaign's pictures, with the one added last selected, when the page was opened from them. */
  protected readonly back = computed<BackLink | undefined>(() =>
    this.openedFor
      ? {
          label: 'Pictures',
          route: `/admin/pictures/${this.openedFor}`,
          ariaLabel: "Back to the campaign's pictures",
          queryParams: {
            from: this.route.queryParamMap.get('from'),
            picture: this.lastAdded()?.id ?? null,
          },
        }
      : undefined,
  );
  private readonly dirty = computed(() => {
    const wanted = this.work.wanted();
    const changed = !this.work.isWhole() || this.work.share() < 1;
    // Left while it is being added, it might not be.
    return this.adding() || (!!wanted && wanted !== this.saved() && changed);
  });

  /** What there is to say of the file beside its size. */
  protected readonly notes = computed(() => {
    const file = this.work.written();
    if (!file) {
      return [];
    }
    const { of, blob, drawn } = file;
    const saved = FORMAT_NAMES[blob.type];
    const notes = [
      of.format === 'auto'
        ? `Automatic saves it as ${saved}${drawn.opaque ? '' : ', as parts of it are see-through'}.`
        : of.format === 'jpeg' && !drawn.opaque
          ? `A JPEG cannot be see-through, as parts of this are, so it is saved as ${saved}.`
          : null,
      blob.size >= of.picture.file.size
        ? 'Not smaller than the file you added. Lower the quality or the size, or use that file as it is.'
        : null,
      of.picture.moves ? 'If this picture moves, what is saved of it stands still.' : null,
    ];
    return notes.filter((note) => note !== null);
  });
  /** The size as a screen reader is told it, once a file is written: not at every step of a drag. */
  protected readonly told = computed(() => {
    const file = this.work.written();
    if (!file) {
      return '';
    }
    const { crop, size } = file.of;
    return `Crop ${crop.width} by ${crop.height}. Saved as ${size.width} by ${size.height}, ${fileSize(file.blob.size)}.`;
  });

  protected readonly view = signal<'crop' | 'result'>('crop');
  protected readonly comparing = signal(false);
  private readonly original = viewChild<ElementRef<HTMLElement>>('original');

  protected readonly views: SegmentOption<'crop' | 'result'>[] = [
    { value: 'crop', label: 'Crop', text: 'Crop', title: 'Choose the part that is kept' },
    {
      value: 'result',
      label: 'Result',
      text: 'Result',
      title: 'The picture as it is saved, at its own size',
    },
  ];
  protected readonly uses = PICTURE_USES;
  protected readonly valueOf = valueOf;
  protected readonly scales = SCALES;
  protected readonly fileSize = fileSize;

  private left = false;

  constructor() {
    const { format, quality, shape } = storedSaving();
    this.work.format.set(format);
    this.work.quality.set(quality);
    this.work.shape.set(shape);
    this.drafts.track(this.dirty);
    // A picture added is kept nowhere but here, so no new version may load by itself over it.
    const untrack = inject(UnsavedWork).trackOpen(
      computed(() => this.work.picture() !== null || this.opening()),
    );
    effect(() =>
      writeJson(PICTURE_TOOL_KEY, {
        format: this.work.format(),
        quality: this.work.quality(),
        shape: this.work.shape(),
      }),
    );
    effect(() => {
      const place = this.original()?.nativeElement;
      const canvas = this.work.written()?.drawn.canvas;
      if (place && canvas && this.comparing()) {
        place.replaceChildren(canvas);
      }
    });
    // A picture may have been added before it was known which campaign the tab is in.
    effect(() => {
      if (this.canAdd()) {
        untracked(() => void this.sizeForKind());
      }
    });
    if (tabParticipant()) {
      // Open to everybody, so nothing has restored the login after a reload; a visitor is asked nothing.
      void this.store.restore();
    }
    inject(DestroyRef).onDestroy(() => {
      this.left = true;
      untrack();
    });
  }

  hasUnsavedChanges(): boolean {
    return this.drafts.any();
  }

  protected dragOver(event: DragEvent): void {
    if (event.dataTransfer?.types.includes('Files')) {
      event.preventDefault();
      this.dropping.set(true);
    }
  }

  protected drop(event: DragEvent): void {
    this.dropping.set(false);
    const files = [...(event.dataTransfer?.files ?? [])];
    if (files.length) {
      event.preventDefault();
      void this.add(files);
    }
  }

  /** Opens the first of the files in place of the picture here. */
  protected async add([file, ...more]: readonly File[]): Promise<void> {
    if (this.opening()) {
      return;
    }
    this.opening.set(true);
    this.message.set(null);
    try {
      const opened = await this.maker.open(file);
      const mayReplace =
        !this.dirty() ||
        (await this.confirm.ask({
          heading: 'Go on with another picture?',
          message: `The one here has changes you have not downloaded${this.canAdd() ? ' or added' : ''}.`,
          confirmLabel: 'Use the other one',
        }));
      if (this.left || !mayReplace) {
        return;
      }
      this.work.show(file, opened);
      const name = file.name.replace(/\.[^./\\]*$/, '').replace(/\p{Cc}/gu, '') || 'picture';
      this.name.set(cutTo(name, this.limits.limits().pictureNameLength));
      void this.sizeForKind();
      this.view.set('crop');
      if (more.length) {
        this.message.set(`One picture at a time: ${file.name} is here, the others were left out.`);
      }
    } catch {
      this.message.set(
        `Could not read ${file.name}. It is no picture this browser can show, or it is too large.`,
      );
    } finally {
      this.opening.set(false);
    }
  }

  protected setKind(event: Event): void {
    this.kind.set(PICTURE_USES.find((use) => use.type === valueOf(event))?.type ?? null);
    void this.sizeForKind();
  }

  /** A token gets the size the campaign has for them, until another is chosen; anything else the one it had. */
  private sizeForKind(): Promise<void> {
    return (this.sizing = this.findSize());
  }

  private async findSize(): Promise<void> {
    this.work.shorterSide.set(null);
    const campaign = this.store.me()?.sessionId;
    const picture = this.work.picture();
    if (this.kind() !== 'TOKEN' || !campaign || !picture) {
      return;
    }
    const scale = this.work.scale();
    this.tokenSize ??= firstValueFrom(this.campaignApi.board(campaign)).then((board) =>
      tokenPictureSize(board.settings?.tokenPictureSize),
    );
    try {
      const size = await this.tokenSize;
      // Not over what was chosen while the answer was on its way.
      const same = this.work.picture() === picture && this.work.scale() === scale;
      if (this.kind() === 'TOKEN' && same) {
        this.work.shorterSide.set(size);
      }
    } catch {
      this.tokenSize = null; // it keeps its size, and the campaign is asked again next time
    }
  }

  /** GM: adds the picture to the campaign as it is set now; it stays here, for another part of it to be added. */
  protected async addToCampaign(): Promise<void> {
    const me = this.store.me();
    if (!me || !this.canAdd() || this.adding()) {
      return;
    }
    this.addProblem.set(null);
    const use = PICTURE_USES.find((u) => u.type === this.kind());
    if (!use) {
      this.addProblem.set('Choose what it is for first.');
      this.kindField()?.nativeElement.focus();
      return;
    }
    const given = this.name();
    this.adding.set(true);
    try {
      const [picture, crop] = [this.work.picture(), this.work.crop()];
      await this.sizing; // a token's size may still be on its way
      if (this.work.picture() !== picture || this.work.crop() !== crop) {
        this.addProblem.set(CHANGED_MEANWHILE);
        return;
      }
      const last = this.lastAdded();
      // Unchanged since it was added, it is sent under the same name: the server has it once, or again once deleted.
      const same =
        last?.of === this.work.wanted() &&
        last?.kind === use.type &&
        [last.name, last.next].includes(given);
      // It is sent as a file's name: a slash there would be read as a folder, and a browser sends " as %22.
      const typed = given.replace(/[/\\]/g, '-').replace(/"/g, "'").trim() || 'picture';
      const name = same ? last.name : typed;
      const written = await this.work.finish();
      if (!written) {
        if (!this.work.problem()) {
          this.addProblem.set(CHANGED_MEANWHILE);
        }
        return;
      }
      const refused = this.uploads.refusal(use.type, written.blob.size);
      if (refused) {
        this.addProblem.set(`${refused}. This is ${fileSize(written.blob.size)}.`);
        return;
      }
      // The extension is what the server takes off to get the name.
      const { type } = written.blob;
      const file = new File([written.blob], `${name}.${type.replace('image/', '')}`, { type });
      const id = await this.uploads.send(file, use.type, me.sessionId);
      if (same && id === last.id) {
        this.notices.info(`${name} is among the ${use.among} of ${me.sessionName} already.`);
        return;
      }
      tellTokensAdded(me.sessionId, [
        {
          id,
          name,
          folder: '',
          type: use.type,
          contentType: type,
          createdAt: new Date().toISOString(),
        },
      ]);
      this.saved.set(written.of);
      const next = nextName(name, this.limits.limits().pictureNameLength);
      this.lastAdded.set({ of: written.of, kind: use.type, name, next, id });
      if (this.name() === given) {
        this.name.set(next);
      }
      this.notices.success(
        `Added ${name} to the ${use.among} of ${me.sessionName}. ${use.type === 'FLOOR' ? 'Find it' : 'Search for it'} ${use.where}.`,
      );
    } catch (e) {
      this.addProblem.set(
        `${failure('add the picture', e).replace(/\.$/, '')}. It is still here: try again, or download it.`,
      );
    } finally {
      this.adding.set(false);
    }
  }

  /** Downloads the picture as it is set now, writing it first when that is not done yet. */
  protected async download(): Promise<void> {
    const file = await this.work.finish();
    if (file) {
      const name = file.of.picture.file.name.replace(/\.[^./\\]*$/, '') || 'picture';
      const extension = file.blob.type.replace('image/', '').replace('jpeg', 'jpg');
      downloadBlob(`${name}.${extension}`, file.blob);
      this.saved.set(file.of);
    }
  }
}
