import {
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { downloadBlob } from '../core/download';
import { readNumberField } from '../core/number-field';
import { isRecord } from '../core/plain-values';
import { readJson, writeJson } from '../core/storage';
import {
  CropShape,
  PictureSize,
  sameBox,
  scaledSize,
  squareIn,
  wholeOf,
  withNumber,
} from '../pictures/crop';
import { PictureCropper } from '../pictures/picture-cropper';
import {
  DrawnPicture,
  OpenedPicture,
  PictureMaker,
  SAVE_FORMATS,
  SaveFormat,
} from '../pictures/picture-maker.service';
import { TokenPictures } from '../tokens/token-pictures.service';
import { Box } from '../tokens/token-rendering';
import { ConfirmService } from '../ui/confirm';
import { numberOf } from '../ui/dom-events';
import { FeedbackLink } from '../ui/feedback-link';
import { FileButton } from '../ui/file-button';
import { fileSize } from '../ui/file-size';
import { Icon } from '../ui/icon';
import { PageHeader } from '../ui/page-header';
import { SegmentedControl, SegmentOption } from '../ui/segmented-control';
import { HasUnsavedChanges, UnsavedDrafts } from '../ui/unsaved-drafts';
import { UnsavedWork } from '../ui/unsaved-work';
import { SECTION_HEADING_STYLES } from './page-styles';

/** Where the page keeps how pictures are saved, in this browser only; the pictures are not kept. */
export const PICTURE_TOOL_KEY = 'rrpg.pictureTool';
/** How long the crop and the settings rest before the picture is written again, in milliseconds. */
export const WRITE_DELAY_MS = 250;

const DEFAULT_QUALITY = 0.85;
const FORMAT_NAMES: Record<string, string> = {
  'image/webp': 'WebP',
  'image/jpeg': 'JPEG',
  'image/png': 'PNG',
};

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

/** The picture worked on. */
interface Picture extends OpenedPicture {
  readonly file: File;
  readonly url: string;
}

/** What is to be written: everything the file depends on. */
interface Wanted {
  readonly picture: Picture;
  readonly crop: Box;
  readonly size: PictureSize;
  readonly format: SaveFormat;
  readonly quality: number;
}

/** A file written, and what it was written of. */
interface Written {
  readonly of: Wanted;
  readonly blob: Blob;
  readonly url: string;
  readonly drawn: DrawnPicture;
}

/**
 * The picture tool: crops a picture and makes its file smaller, by fewer pixels, another format or less quality, and
 * shows what comes of it before it is downloaded. Open to everybody, as the token maker is: it all happens in the
 * browser, and nothing reaches the server.
 */
@Component({
  selector: 'app-picture-tool-page',
  imports: [
    FeedbackLink,
    FileButton,
    Icon,
    PageHeader,
    PictureCropper,
    RouterLink,
    SegmentedControl,
  ],
  providers: [UnsavedDrafts],
  host: {
    '(dragover)': 'dragOver($event)',
    '(dragleave)': 'dropping.set(false)',
    '(drop)': 'drop($event)',
  },
  template: `
    <main class="page">
      <app-page-header
        heading="Picture tool"
        subtitle="Crop a picture or make its file smaller. All is done locally in your browser."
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
          [class.primary]="!picture()"
          [disabled]="opening()"
          (picked)="add($event)"
        >
          <app-icon name="image" [size]="16" />
          {{
            opening() ? 'Reading the picture...' : picture() ? 'Another picture' : 'Add a picture'
          }}
        </button>
        <span class="hint">or drop one anywhere on the page</span>
      </div>
      @if (message(); as text) {
        <p class="banner warning message" role="status">{{ text }}</p>
      }
      @if (picture(); as shown) {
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
                [src]="shown.url"
                [size]="shown.source"
                [crop]="crop()"
                [shape]="shape()"
                (cropChange)="crop.set($event)"
              />
            } @else {
              <!-- At its own size, a pixel for a pixel, so that what the quality costs is seen. -->
              <div class="result" role="group" tabindex="0" aria-label="The picture as it is saved">
                <div class="pixels">
                  @if (written(); as file) {
                    <img [src]="file.url" alt="The picture as it is saved" [hidden]="comparing()" />
                  }
                  <div #original [hidden]="!comparing()"></div>
                </div>
              </div>
            }
          </section>

          <section class="settings" aria-label="How the picture is saved">
            <h2>Crop</h2>
            <app-segmented-control
              label="Shape of the crop"
              [options]="shapes"
              [value]="shape()"
              (picked)="setShape($event)"
            />
            <div class="numbers">
              @for (field of cropFields; track field.key) {
                <label class="field"
                  >{{ field.label }}
                  <input
                    type="number"
                    [name]="'crop-' + field.key"
                    [min]="field.least"
                    [value]="crop()[field.key]"
                    (change)="setNumber(field.key, $event)"
                  />
                </label>
              }
            </div>
            <button type="button" [disabled]="isWhole()" (click)="keepWhole()">
              Whole picture
            </button>

            <h2>Save as</h2>
            <div class="numbers">
              <label class="field"
                >Width, pixels
                <input
                  type="number"
                  name="saveWidth"
                  min="1"
                  [max]="crop().width"
                  [value]="size().width"
                  title="No larger than the crop; the height follows"
                  (change)="setSaved('width', $event)"
                />
              </label>
              <label class="field"
                >Height, pixels
                <input
                  type="number"
                  name="saveHeight"
                  min="1"
                  [max]="crop().height"
                  [value]="size().height"
                  title="No larger than the crop; the width follows"
                  (change)="setSaved('height', $event)"
                />
              </label>
            </div>
            <app-segmented-control
              label="Size, in percent of the crop"
              [options]="scales"
              [value]="scale()"
              (picked)="scale.set($event)"
            />
            @if (scale() < 1) {
              <p class="hint">
                For a map: fewer pixels cover fewer squares. Set Width in squares once it is
                uploaded.
              </p>
            }
            <app-segmented-control
              label="Format"
              fitWords
              [options]="formats()"
              [value]="format()"
              (picked)="format.set($event)"
            />
            @if (!webp()) {
              <p class="hint">This browser cannot save WebP.</p>
            }
            @if (format() !== 'png') {
              <label class="field" title="Lower makes smaller files with less detail"
                >Quality: {{ qualityPercent() }}%
                <input
                  type="range"
                  name="quality"
                  min="10"
                  max="100"
                  step="5"
                  [value]="qualityPercent()"
                  (input)="quality.set(numberOf($event) / 100)"
                />
              </label>
            }

            <h2>Result</h2>
            <p class="sizes">
              <span class="hint">Before</span>
              <span>{{ fileSize(shown.file.size) }}</span>
              <span>{{ shown.source.width }} × {{ shown.source.height }}</span>
              <span class="hint">After</span>
              @if (written(); as file) {
                <strong>{{ fileSize(file.blob.size) }}</strong>
                <span>{{ file.of.size.width }} × {{ file.of.size.height }}</span>
              } @else {
                <span class="working">Working...</span>
              }
            </p>
            @if (problem(); as text) {
              <p class="banner error" role="alert">{{ text }}</p>
            }
            @for (note of notes(); track note) {
              <p class="hint">{{ note }}</p>
            }
            <p class="sr-only" role="status">{{ told() }}</p>
            <div class="saving">
              <button
                type="button"
                class="primary"
                title="Save the picture as a file"
                (click)="download()"
              >
                Download
              </button>
            </div>
            <p class="hint">
              To use it in a campaign, choose <strong>Upload...</strong> where the picture is
              picked.
            </p>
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
        display: grid;
        padding: var(--space-sm) 0;
        background: var(--bg);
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
  private readonly confirm = inject(ConfirmService);
  private readonly drafts = inject(UnsavedDrafts, { self: true });

  protected readonly picture = signal<Picture | null>(null);
  protected readonly opening = signal(false);
  protected readonly message = signal<string | null>(null);
  protected readonly dropping = signal(false);

  private readonly start = storedSaving();
  protected readonly shape = signal<CropShape>(this.start.shape);
  /** The part that is kept, in the picture's pixels. */
  protected readonly crop = signal<Box>({ x: 0, y: 0, width: 1, height: 1 });
  /** The free crop a square was made of, and that square: back to Free gives it back while the square is untouched. */
  private beforeSquare: { free: Box; square: Box } | null = null;
  /** The size it is saved in as a share of the crop's, so that it follows the crop; 1 at most. */
  protected readonly scale = signal(1);
  protected readonly format = signal<SaveFormat>(this.start.format);
  protected readonly quality = signal(this.start.quality);
  /** Whether this browser can write WebP; taken to until it is known. */
  protected readonly webp = signal(true);

  protected readonly size = computed(() => scaledSize(this.crop(), this.scale()));
  protected readonly qualityPercent = computed(() => Math.round(this.quality() * 100));
  protected readonly isWhole = computed(() => {
    const picture = this.picture();
    return !picture || sameBox(this.crop(), wholeOf(picture.source));
  });

  private readonly wanted = computed<Wanted | null>(() => {
    const picture = this.picture();
    return (
      picture && {
        picture,
        crop: this.crop(),
        size: this.size(),
        format: this.format(),
        quality: this.quality(),
      }
    );
  });
  /** The file written last; that of a moment ago while the next one is being written. */
  protected readonly written = signal<Written | null>(null);
  protected readonly problem = signal<string | null>(null);
  /** What was downloaded last: as long as nothing has changed since, there is nothing to lose. */
  private readonly downloaded = signal<Wanted | null>(null);
  private readonly dirty = computed(() => {
    const wanted = this.wanted();
    return !!wanted && wanted !== this.downloaded() && (!this.isWhole() || this.scale() < 1);
  });

  /** What there is to say of the file beside its size. */
  protected readonly notes = computed(() => {
    const file = this.written();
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
    const file = this.written();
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
  protected readonly shapes: SegmentOption<CropShape>[] = [
    { value: 'free', label: 'Free', text: 'Free', title: 'Any width and height' },
    { value: 'square', label: 'Square', text: 'Square', title: 'As wide as it is high' },
  ];
  protected readonly scales: SegmentOption<number>[] = [1, 0.75, 0.5, 0.25].map((scale) => ({
    value: scale,
    label: `${scale * 100}%`,
    text: `${scale * 100}%`,
    title:
      scale === 1 ? 'As many pixels as the crop has' : `${scale * 100}% of its width and height`,
  }));
  protected readonly formats = computed<SegmentOption<SaveFormat>[]>(() => [
    {
      value: 'auto',
      label: 'Automatic',
      text: 'Automatic',
      title: 'JPEG, or a format that can be see-through when parts of the picture are',
    },
    ...(this.webp()
      ? [{ value: 'webp', label: 'WebP', text: 'WebP', title: 'The smallest files' } as const]
      : []),
    {
      value: 'jpeg',
      label: 'JPEG',
      text: 'JPEG',
      title: 'Small files that every program reads; not see-through',
    },
    { value: 'png', label: 'PNG', text: 'PNG', title: 'Without loss, in larger files' },
  ]);
  protected readonly cropFields = [
    { key: 'x', label: 'Left', least: 0 },
    { key: 'y', label: 'Top', least: 0 },
    { key: 'width', label: 'Width', least: 1 },
    { key: 'height', label: 'Height', least: 1 },
  ] as const;
  protected readonly numberOf = numberOf;
  protected readonly fileSize = fileSize;

  /** The crop drawn last, which another format or quality is written of without drawing it again. */
  private drawn: { of: Wanted; result: Promise<DrawnPicture> } | null = null;
  /** The file being written, and what of. */
  private writing: { of: Wanted; done: Promise<Written | null> } | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private left = false;

  constructor() {
    this.drafts.track(this.dirty);
    // A picture added is kept nowhere but here, so no new version may load by itself over it.
    const untrack = inject(UnsavedWork).trackOpen(
      computed(() => this.picture() !== null || this.opening()),
    );
    void inject(TokenPictures)
      .writesWebp()
      .then((can) => {
        this.webp.set(can);
        if (!can && this.format() === 'webp') {
          this.format.set('auto');
        }
      });
    effect(() =>
      writeJson(PICTURE_TOOL_KEY, {
        format: this.format(),
        quality: this.quality(),
        shape: this.shape(),
      }),
    );
    effect(() => {
      const wanted = this.wanted();
      clearTimeout(this.timer);
      if (wanted) {
        this.timer = setTimeout(() => void this.write(wanted), WRITE_DELAY_MS);
      }
    });
    effect(() => {
      const place = this.original()?.nativeElement;
      const canvas = this.written()?.drawn.canvas;
      if (place && canvas && this.comparing()) {
        place.replaceChildren(canvas);
      }
    });
    inject(DestroyRef).onDestroy(() => {
      this.left = true;
      untrack();
      clearTimeout(this.timer);
      this.letGo();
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
          message: 'The one here has changes you have not downloaded.',
          confirmLabel: 'Use the other one',
        }));
      if (this.left || !mayReplace) {
        return;
      }
      this.show(file, opened);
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

  private show(file: File, opened: OpenedPicture): void {
    this.letGo();
    const whole = wholeOf(opened.source);
    this.written.set(null);
    this.problem.set(null);
    this.picture.set({ ...opened, file, url: URL.createObjectURL(file) });
    this.beforeSquare = null;
    this.crop.set(whole);
    this.scale.set(1);
    this.view.set('crop');
    if (this.shape() === 'square') {
      this.makeSquare();
    }
  }

  /** Lets go of the picture and the file made of it, which the browser keeps in memory. */
  private letGo(): void {
    [untracked(this.picture)?.url, untracked(this.written)?.url].forEach(
      (url) => url && URL.revokeObjectURL(url),
    );
    this.drawn = null;
    this.writing = null;
  }

  protected setShape(shape: CropShape): void {
    this.shape.set(shape);
    if (shape === 'square') {
      this.makeSquare();
    } else if (this.beforeSquare && sameBox(this.crop(), this.beforeSquare.square)) {
      this.crop.set(this.beforeSquare.free);
    }
  }

  private makeSquare(): void {
    const free = this.crop();
    const square = squareIn(free);
    this.beforeSquare = { free, square };
    this.crop.set(square);
  }

  /** The whole picture is kept again, of any proportions: a square is the whole of few pictures. */
  protected keepWhole(): void {
    const picture = this.picture();
    if (picture) {
      const whole = wholeOf(picture.source);
      if (whole.width !== whole.height) {
        this.shape.set('free');
      }
      this.crop.set(whole);
    }
  }

  protected setNumber(field: keyof Box, event: Event): void {
    const input = event.target as HTMLInputElement;
    const picture = this.picture();
    const value = readNumberField(input, { current: this.crop()[field], decimals: 0 });
    if (picture && value !== null) {
      this.crop.update((crop) => withNumber(crop, field, value, picture.source, this.shape()));
      input.value = String(this.crop()[field]); // also when it was moved back to what it was
    }
  }

  /** The width or height to save in, as typed; the other follows. */
  protected setSaved(side: 'width' | 'height', event: Event): void {
    const input = event.target as HTMLInputElement;
    const whole = this.crop()[side];
    const value = readNumberField(input, {
      current: this.size()[side],
      min: 1,
      max: whole,
      decimals: 0,
    });
    if (value !== null) {
      this.scale.set(value / whole);
    }
  }

  /** Downloads the picture as it is set now, writing it first when that is not done yet. */
  protected async download(): Promise<void> {
    const wanted = this.wanted();
    if (!wanted) {
      return;
    }
    clearTimeout(this.timer);
    const file = await this.write(wanted);
    if (file) {
      const name = wanted.picture.file.name.replace(/\.[^./\\]*$/, '') || 'picture';
      const extension = file.blob.type.replace('image/', '').replace('jpeg', 'jpg');
      downloadBlob(`${name}.${extension}`, file.blob);
      this.downloaded.set(wanted);
    }
  }

  /** Writes what is wanted as a file, once; null when that failed, or something else is wanted by then. */
  private write(wanted: Wanted): Promise<Written | null> {
    if (this.writing?.of !== wanted) {
      this.writing = { of: wanted, done: this.makeFile(wanted) };
    }
    return this.writing.done;
  }

  private async makeFile(of: Wanted): Promise<Written | null> {
    try {
      const drawn = await this.draw(of);
      const blob = await this.maker.write(drawn, of.format, of.quality);
      if (this.left || this.writing?.of !== of) {
        return null;
      }
      const before = this.written();
      const file = { of, blob, drawn, url: URL.createObjectURL(blob) };
      this.written.set(file);
      this.problem.set(null);
      if (before) {
        URL.revokeObjectURL(before.url);
      }
      return file;
    } catch (e) {
      if (!this.left && this.writing?.of === of) {
        this.writing = null; // Download tries again
        this.drawn = null;
        this.written.set(null);
        this.problem.set(
          e instanceof Error ? e.message : 'This browser could not save the picture.',
        );
      }
      return null;
    }
  }

  private draw(of: Wanted): Promise<DrawnPicture> {
    const last = this.drawn;
    if (
      last?.of.picture === of.picture &&
      sameBox(last.of.crop, of.crop) &&
      last.of.size.width === of.size.width &&
      last.of.size.height === of.size.height
    ) {
      return last.result;
    }
    const result = this.maker.draw(of.picture.source, of.crop, of.size);
    this.drawn = { of, result };
    return result;
  }
}
