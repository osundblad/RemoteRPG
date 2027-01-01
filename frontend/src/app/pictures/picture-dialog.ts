import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationStart, Router } from '@angular/router';
import { filter } from 'rxjs';
import { SQUARE_PX } from '../board/board-growth';
import { BoardStore } from '../core/board.store';
import { LimitsService } from '../core/limits';
import { SettingsService } from '../core/settings.service';
import { named, TOKEN_QUALITY, tokenPictureSize } from '../tokens/shrink-picture';
import { TOKEN_PIXELS } from '../tokens/token-rendering';
import { MAX_ORIGINAL_BYTES } from '../uploads/picture-uploads.service';
import { ClickOnce } from '../ui/click-once';
import { checkedOf } from '../ui/dom-events';
import { fileSize } from '../ui/file-size';
import { Modal, ModalActions } from '../ui/modal';
import { NoticeService } from '../ui/notices';
import { SegmentedControl, SegmentOption } from '../ui/segmented-control';
import { CropShape } from './crop';
import { PictureCropper } from './picture-cropper';
import { FormatFields, SCALES } from './picture-fields';
import { PictureQuestion, PictureQuestions } from './picture-question';
import { DEFAULT_QUALITY, PictureWork } from './picture-work';

/** Said when the dialog was told not to show again. */
export const TOOL_TURNED_OFF =
  'The picture tool no longer shows at uploads. Turn it on again in Settings, under Misc.';

/**
 * The picture tool as a dialog, for a picture chosen for upload: crop it and choose its size. Untouched, it gives what
 * is uploaded when nothing is asked. Canceling uploads nothing.
 */
@Component({
  selector: 'app-picture-dialog',
  imports: [ClickOnce, FormatFields, Modal, ModalActions, PictureCropper, SegmentedControl],
  providers: [PictureWork],
  template: `
    <app-modal
      heading="Crop and resize the picture"
      width="56rem"
      [closeOnBackdrop]="false"
      (canceled)="questions.answer(null)"
    >
      <div class="layout">
        @if (work.picture(); as picture) {
          <app-picture-cropper
            [image]="picture.source.image"
            [size]="picture.source"
            [crop]="work.crop()"
            [shape]="work.shape()"
            [circle]="isToken()"
            (cropChange)="work.crop.set($event)"
          />
        }
        <div class="settings">
          <h3>Crop</h3>
          <app-segmented-control
            label="Shape of the crop"
            [options]="shapes"
            [value]="work.shape()"
            (picked)="work.setShape($event)"
          />
          <button type="button" [disabled]="work.isWhole()" (click)="work.keepWhole()">
            Whole picture
          </button>
          <h3>{{ isToken() ? 'Size, pixels' : 'Size' }}</h3>
          @if (isToken()) {
            <app-segmented-control
              label="Size in pixels, along the shorter side"
              [options]="tokenSizes"
              [value]="work.shorterSide()"
              (picked)="work.shorterSide.set($event)"
            />
          } @else {
            <app-segmented-control
              label="Size, in percent of the crop"
              [options]="scales"
              [value]="work.scale()"
              (picked)="work.scale.set($event)"
            />
          }
          @if (squares(); as text) {
            <p class="hint">{{ text }}</p>
          }
          <p class="sizes" role="status">
            @if (result(); as now) {
              <span>{{ fileSize(question().file.size) }} → </span>
              <strong>{{ fileSize(now.bytes) }}</strong>, {{ now.width }} × {{ now.height }}
            } @else if (!work.problem()) {
              Working...
            }
          </p>
          @if (work.problem() ?? tooLarge(); as text) {
            <p class="banner error" role="alert">{{ text }}</p>
          }
          <details>
            <summary>More</summary>
            <app-format-fields />
          </details>
        </div>
      </div>
      <label class="field check again">
        <input
          type="checkbox"
          name="showAgain"
          [checked]="again()"
          (change)="again.set(checkedOf($event))"
        />
        Show this at every upload
      </label>
      <app-modal-actions>
        <button type="button" (click)="questions.answer(null)">Cancel</button>
        <button
          type="button"
          [disabled]="!!originalRefused()"
          [title]="originalRefused() ?? 'Upload the file as you chose it'"
          (click)="use(question().file)"
        >
          Use the original
        </button>
        <!-- Once: Enter still held from choosing the file is no answer. -->
        <button
          type="button"
          class="primary"
          appClickOnce
          [disabled]="finishing() || !!tooLarge()"
          (click)="useThis()"
        >
          Use this
        </button>
      </app-modal-actions>
    </app-modal>
  `,
  styles: `
    .layout {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 16rem;
      gap: var(--space-lg);
      align-items: start;
    }
    app-picture-cropper {
      --most-height: 55vh;
    }
    .settings {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      min-width: 0;
    }
    h3 {
      margin: 0;
      font-size: var(--text-base);
    }
    p {
      margin: 0;
    }
    summary {
      cursor: pointer;
      margin-bottom: var(--space-sm);
    }
    .again {
      margin-top: var(--space-md);
    }
    @media (max-width: 700px) {
      .layout {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class PictureDialog {
  readonly question = input.required<PictureQuestion>();

  protected readonly questions = inject(PictureQuestions);
  protected readonly work = inject(PictureWork, { self: true });
  private readonly settings = inject(SettingsService);
  private readonly limits = inject(LimitsService);
  private readonly notices = inject(NoticeService);
  private readonly store = inject(BoardStore);

  protected readonly isToken = computed(() => this.question().type === 'TOKEN');
  /** Whether the dialog shows at the next upload too. */
  protected readonly again = signal(true);
  /** Use this was pressed, and the file is still being written. */
  protected readonly finishing = signal(false);
  /** What is uploaded when nothing is asked; null until it is known. */
  private readonly automatic = signal<File | null>(null);

  private readonly tokenSize = tokenPictureSize(this.store.board()?.settings?.tokenPictureSize);
  /** Nothing has been changed: the file is the one uploaded when nothing is asked. */
  private readonly untouched = computed(() => {
    const work = this.work;
    return (
      work.isWhole() &&
      (this.isToken() ? work.shorterSide() === this.tokenSize : work.scale() === 1) &&
      work.format() === 'auto' &&
      work.quality() === (this.isToken() ? TOKEN_QUALITY : DEFAULT_QUALITY)
    );
  });
  /** How large a file is uploaded with Use this, and how many pixels it has; null until that is known. */
  protected readonly result = computed(() => {
    if (this.untouched()) {
      const file = this.automatic();
      const { source } = this.question();
      // The file as it is keeps its pixels; a token made smaller has the size the work would give it.
      const size = file === this.question().file ? source : this.work.size();
      return file && { bytes: file.size, width: size.width, height: size.height };
    }
    const written = this.work.written();
    return written && { bytes: written.blob.size, ...written.of.size };
  });
  protected readonly tooLarge = computed(() => {
    const result = this.result();
    return result && this.limits.sizeProblem('uploadBytes', result.bytes);
  });
  protected readonly originalRefused = computed(() => {
    const { size } = this.question().file;
    return this.isToken() && size > MAX_ORIGINAL_BYTES
      ? `A token's picture can be at most ${fileSize(MAX_ORIGINAL_BYTES)} as it is`
      : this.limits.sizeProblem('uploadBytes', size);
  });
  /** How many squares a map's picture will cover, once that is another number than the whole picture does. */
  protected readonly squares = computed(() => {
    const { isMap, source } = this.question();
    const across = (pixels: number) => Math.round((10 * pixels) / SQUARE_PX) / 10;
    const [before, after] = [across(source.width), across(this.work.size().width)];
    return isMap && before !== after
      ? `The map gets ${after} squares wide, not ${before}. Set Width in squares once it is uploaded.`
      : null;
  });

  protected readonly shapes: SegmentOption<CropShape>[] = [
    { value: 'free', label: 'Free', text: 'Free', title: 'Any width and height' },
    { value: 'square', label: 'Square', text: 'Square', title: 'As wide as it is high' },
  ];
  protected readonly scales = SCALES;
  protected readonly tokenSizes: SegmentOption<number | null>[] = TOKEN_PIXELS.map((size) => ({
    value: size,
    label: `${size} pixels`,
    text: `${size}`,
    title: `${size} pixels along the shorter side, or as many as the crop has`,
  }));
  protected readonly checkedOf = checkedOf;
  protected readonly fileSize = fileSize;

  constructor() {
    effect(() => this.work.resting.set(this.untouched()));
    effect(() => {
      const question = this.question();
      untracked(() => this.start(question));
    });
    // What it asks about is for the page being left.
    inject(Router)
      .events.pipe(
        filter((event) => event instanceof NavigationStart),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.questions.answer(null));
  }

  private start(question: PictureQuestion): void {
    const { file, source } = question;
    if (this.isToken()) {
      this.work.shorterSide.set(this.tokenSize);
      this.work.automatic.set('webp');
      this.work.quality.set(TOKEN_QUALITY);
    }
    this.work.format.set('auto');
    this.work.show(file, { source, moves: false });
    this.automatic.set(null);
    void question.automatic.then((small) => {
      if (this.question() === question) {
        this.automatic.set(small ?? file);
      }
    });
  }

  protected async useThis(): Promise<void> {
    const question = this.question();
    this.finishing.set(true);
    const file = this.untouched()
      ? ((await question.automatic) ?? question.file)
      : await this.work.finish().then((written) => written && named(written.blob, question.file));
    this.finishing.set(false);
    // Too large is known only now when it was pressed before the file was written: the dialog says so, and stays.
    const fits = file && !this.limits.sizeProblem('uploadBytes', file.size);
    if (fits && this.questions.question() === question) {
      this.use(file);
    }
  }

  protected use(file: File): void {
    if (!this.again()) {
      this.settings.setPictureToolAtUploads(false);
      this.notices.info(TOOL_TURNED_OFF);
    }
    this.questions.answer(file);
  }
}
