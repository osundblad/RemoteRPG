import { computed, DestroyRef, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { readNumberField } from '../core/number-field';
import { TokenPictures } from '../tokens/token-pictures.service';
import { Box } from '../tokens/token-rendering';
import { CropShape, PictureSize, sameBox, scaledSize, squareIn, wholeOf, withNumber } from './crop';
import { DrawnPicture, OpenedPicture, PictureMaker, SaveFormat } from './picture-maker.service';

/** How long the crop and the settings rest before the picture is written again, in milliseconds. */
export const WRITE_DELAY_MS = 250;
export const DEFAULT_QUALITY = 0.85;

/** The picture worked on. */
export interface WorkPicture extends OpenedPicture {
  readonly file: File;
}

/** What is to be written: everything the file depends on. */
export interface Wanted {
  readonly picture: WorkPicture;
  readonly crop: Box;
  readonly size: PictureSize;
  readonly format: SaveFormat;
  readonly quality: number;
}

/** A file written, and what it was written of. */
export interface Written {
  readonly of: Wanted;
  readonly blob: Blob;
  readonly url: string;
  readonly drawn: DrawnPicture;
}

/**
 * The work on a picture, for the picture tool's page and the dialog at uploads: the part kept of it, the size, format
 * and quality it is saved in, and the file that comes of them, written anew once they have rested a moment. Provided by
 * the component that shows it, and gone with it.
 */
@Injectable()
export class PictureWork {
  private readonly maker = inject(PictureMaker);

  readonly picture = signal<WorkPicture | null>(null);
  readonly shape = signal<CropShape>('free');
  /** The part that is kept, in the picture's pixels. */
  readonly crop = signal<Box>({ x: 0, y: 0, width: 1, height: 1 });
  /** The free crop a square was made of, and that square: back to Free gives it back while the square is untouched. */
  private beforeSquare: { free: Box; square: Box } | null = null;
  /** The size it is saved in as a share of the crop's, so that it follows the crop; 1 at most. */
  readonly scale = signal(1);
  /** How many pixels the shorter side is saved in, as a token's is, in place of {@link scale}; null for that. */
  readonly shorterSide = signal<number | null>(null);
  readonly format = signal<SaveFormat>('auto');
  /** What Automatic writes: WebP for a token, as they are uploaded, else what suits the picture. */
  readonly automatic = signal<'auto' | 'webp'>('auto');
  readonly quality = signal(DEFAULT_QUALITY);
  /** Whether this browser can write WebP; taken to until it is known. */
  readonly webp = signal(true);
  /** Set while nothing is to be written, as the file is known without. */
  readonly resting = signal(false);

  /** The share of the crop's size it is saved in, however that was chosen. */
  readonly share = computed(() => {
    const { width, height } = this.crop();
    const side = this.shorterSide();
    return side === null ? this.scale() : Math.min(1, side / Math.min(width, height));
  });
  readonly size = computed(() => scaledSize(this.crop(), this.share()));
  readonly isWhole = computed(() => {
    const picture = this.picture();
    return !picture || sameBox(this.crop(), wholeOf(picture.source));
  });
  readonly wanted = computed<Wanted | null>(() => {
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
  private readonly file = signal<Written | null>(null);
  /** The file written last; that of a moment ago while the next one is being written. */
  readonly written = this.file.asReadonly();
  private readonly failed = signal<string | null>(null);
  /** Why no file could be written; null when one could. */
  readonly problem = this.failed.asReadonly();

  /** The crop drawn last, which another format or quality is written of without drawing it again. */
  private drawn: { of: Wanted; result: Promise<DrawnPicture> } | null = null;
  /** The file being written, and what of. */
  private writing: { of: Wanted; done: Promise<Written | null> } | null = null;
  /** The end of the drawing and writing under way: the next waits for it, as each may take hundreds of megabytes. */
  private turn: Promise<unknown> = Promise.resolve();
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    void inject(TokenPictures)
      .writesWebp()
      .then((can) => {
        this.webp.set(can);
        if (!can && this.format() === 'webp') {
          this.format.set('auto');
        }
      });
    effect(() => {
      const wanted = this.wanted();
      clearTimeout(this.timer);
      if (wanted && !this.resting()) {
        this.timer = setTimeout(() => void this.write(wanted), WRITE_DELAY_MS);
      }
    });
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.timer);
      this.letGo();
    });
  }

  /** Starts on a picture, all of it kept, in place of the one before. */
  show(file: File, opened: OpenedPicture): void {
    this.letGo();
    this.file.set(null);
    this.failed.set(null);
    this.picture.set({ ...opened, file });
    this.beforeSquare = null;
    this.crop.set(wholeOf(opened.source));
    this.scale.set(1);
    if (this.shape() === 'square') {
      this.makeSquare();
    }
  }

  /** Lets go of the file made of the picture, which the browser keeps in memory. */
  private letGo(): void {
    const made = untracked(this.file);
    if (made) {
      URL.revokeObjectURL(made.url);
    }
    this.drawn = null;
    this.writing = null;
  }

  setShape(shape: CropShape): void {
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
  keepWhole(): void {
    const picture = this.picture();
    if (picture) {
      const whole = wholeOf(picture.source);
      if (whole.width !== whole.height) {
        this.shape.set('free');
      }
      this.crop.set(whole);
    }
  }

  /** One of the crop's numbers, as typed in its field. */
  setNumber(field: keyof Box, event: Event): void {
    const input = event.target as HTMLInputElement;
    const picture = this.picture();
    const value = readNumberField(input, { current: this.crop()[field], decimals: 0 });
    if (picture && value !== null) {
      this.crop.update((crop) => withNumber(crop, field, value, picture.source, this.shape()));
      input.value = String(this.crop()[field]); // also when it was moved back to what it was
    }
  }

  /** The share of the crop's size it is saved in, in place of a size along the shorter side. */
  setScale(scale: number): void {
    this.shorterSide.set(null);
    this.scale.set(scale);
  }

  /** The width or height to save in, as typed; the other follows. */
  setSaved(side: 'width' | 'height', event: Event): void {
    const input = event.target as HTMLInputElement;
    const whole = this.crop()[side];
    const value = readNumberField(input, {
      current: this.size()[side],
      min: 1,
      max: whole,
      decimals: 0,
    });
    if (value !== null) {
      this.setScale(value / whole);
    }
  }

  /** The file as it is set now, written first when that is not done yet; null when it cannot be. */
  async finish(): Promise<Written | null> {
    const wanted = this.wanted();
    clearTimeout(this.timer);
    return wanted && this.write(wanted);
  }

  /** Writes what is wanted as a file, once; null when that failed, or something else is wanted by then. */
  private write(wanted: Wanted): Promise<Written | null> {
    if (this.writing?.of !== wanted) {
      const done = this.turn.then(() => this.makeFile(wanted));
      this.writing = { of: wanted, done };
      this.turn = done;
    }
    return this.writing.done;
  }

  private async makeFile(of: Wanted): Promise<Written | null> {
    const isLatest = () => this.writing?.of === of;
    if (!isLatest()) {
      return null;
    }
    try {
      const drawn = await this.draw(of);
      if (!isLatest()) {
        return null;
      }
      const format = of.format === 'auto' ? this.automatic() : of.format;
      const blob = await this.maker.write(drawn, format, of.quality);
      if (!isLatest()) {
        return null;
      }
      const before = this.file();
      const file = { of, blob, drawn, url: URL.createObjectURL(blob) };
      this.file.set(file);
      this.failed.set(null);
      if (before) {
        URL.revokeObjectURL(before.url);
      }
      return file;
    } catch (e) {
      if (isLatest()) {
        this.writing = null; // finish() tries again
        this.drawn = null;
        this.file.set(null);
        this.failed.set(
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
