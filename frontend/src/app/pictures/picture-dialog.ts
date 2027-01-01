import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { SQUARE_PX } from '../board/board-growth';
import { BoardStore } from '../core/board.store';
import { SettingsService } from '../core/settings.service';
import { named, TOKEN_QUALITY, tokenPictureSize } from '../tokens/shrink-picture';
import { TOKEN_PIXELS } from '../tokens/token-rendering';
import { PictureUploads } from '../uploads/picture-uploads.service';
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
      <!-- Nothing changes once Use this is pressed: what is uploaded is what was seen then. -->
      <div class="layout" [attr.inert]="finishing() ? '' : null">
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
            } @else if (!problem()) {
              Working...
            }
          </p>
          @if (problem() ?? tooLarge(); as text) {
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
  private readonly uploads = inject(PictureUploads);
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
    return result && this.refused(result.bytes);
  });
  protected readonly originalRefused = computed(() => {
    const { type, file } = this.question();
    return this.uploads.refusal(type, file.size);
  });
  /** Why the picture could not be written; what went wrong before is no matter once nothing is changed. */
  protected readonly problem = computed(() => (this.untouched() ? null : this.work.problem()));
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
  }

  /** Why Use this cannot upload so many bytes, or null: untouched, it is what is uploaded without the dialog. */
  private refused(bytes: number): string | null {
    return this.untouched()
      ? this.uploads.refusedByServer(bytes)
      : this.uploads.refusal(this.question().type, bytes);
  }

  private start(question: PictureQuestion): void {
    const { file, source } = question;
    if (this.isToken()) {
      this.work.shorterSide.set(this.tokenSize);
      this.work.automatic.set('webp');
      this.work.quality.set(TOKEN_QUALITY);
    }
    this.work.show(file, { source, moves: false });
    void question.automatic.then((small) => this.automatic.set(small ?? file));
  }

  protected async useThis(): Promise<void> {
    const question = this.question();
    this.finishing.set(true);
    const file = this.untouched()
      ? ((await question.automatic) ?? question.file)
      : await this.work.finish().then((written) => written && named(written.blob, question.file));
    this.finishing.set(false);
    // Too large is known only now when it was pressed before the file was written: the dialog says so, and stays.
    const fits = file && !this.refused(file.size);
    if (fits && this.questions.asked()?.inputs.question === question) {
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
