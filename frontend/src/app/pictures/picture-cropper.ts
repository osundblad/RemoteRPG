import {
  Component,
  computed,
  effect,
  ElementRef,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { Box } from '../tokens/token-rendering';
import { CropShape, Handle, HANDLES, moved, PictureSize, resized } from './crop';

/** A drag under way: what was taken hold of, where, and the crop as it was. */
interface Drag {
  readonly pointerId: number;
  readonly handle: Handle | null;
  readonly x: number;
  readonly y: number;
  readonly crop: Box;
}

const ARROWS: Partial<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/**
 * A picture with a frame on it that says which part is kept, the rest dimmed. The frame is dragged to move it, and by
 * its corners and sides to make it larger or smaller; with the keyboard the arrow keys move it, and the page's number
 * fields set its size. What it is asked to be is reported, not kept: the crop comes back in.
 */
@Component({
  selector: 'app-picture-cropper',
  template: `
    <div
      #picture
      class="picture"
      [style.aspect-ratio]="size().width + ' / ' + size().height"
      [style.--ratio]="size().width / size().height"
      [style.--own-width.px]="size().width"
    >
      <div
        class="frame"
        role="group"
        tabindex="0"
        aria-label="The part that is kept"
        aria-description="The arrow keys move it, ten pixels at a time with Shift. The number fields set its size."
        title="Drag to move it, its corners and sides to resize it. The arrow keys move it too."
        [class.dragged]="drag() !== null"
        [style.left.%]="share().left"
        [style.top.%]="share().top"
        [style.width.%]="share().width"
        [style.height.%]="share().height"
        (pointerdown)="take($event)"
        (pointermove)="pull($event)"
        (pointerup)="letGo($event)"
        (pointercancel)="letGo($event)"
        (keydown)="press($event)"
      >
        @if (circle()) {
          <span
            class="circle"
            [style.width.%]="across().width"
            [style.height.%]="across().height"
          ></span>
        }
        @for (handle of handles; track handle) {
          <span [class]="'handle ' + handle" [attr.data-handle]="handle"></span>
        }
      </div>
    </div>
  `,
  styles: `
    :host {
      display: grid;
      justify-items: center;
    }
    /* As large as fits, but a small picture at most at its own size (or wide enough to take hold of). */
    .picture {
      position: relative;
      overflow: hidden;
      width: min(100%, var(--most-height, 65vh) * var(--ratio), max(20rem, var(--own-width)));
      background: repeating-conic-gradient(#8a8a8a 0 25%, #b5b5b5 0 50%) 0 0 / 16px 16px;
      user-select: none;
    }
    .picture ::ng-deep img {
      display: block;
      width: 100%;
      height: 100%;
    }
    /* The dimming is the frame's shadow; the picture cuts it off at its edges. */
    .frame {
      position: absolute;
      box-sizing: border-box;
      outline: 2px solid #fff;
      outline-offset: -2px;
      box-shadow: 0 0 0 100vmax rgb(0 0 0 / 55%);
      cursor: move;
      touch-action: none;
    }
    .frame:focus-visible {
      outline-color: var(--accent);
    }
    /* What is seen of a token, in the middle of the frame. */
    .circle {
      position: absolute;
      inset: 0;
      box-sizing: border-box;
      margin: auto;
      border: 1px solid rgb(255 255 255 / 60%);
      border-radius: 50%;
      outline: 1px solid rgb(0 0 0 / 40%);
      pointer-events: none;
    }
    /* Inside the frame, so that they are whole when it is all of the picture. */
    .handle {
      position: absolute;
      width: 14px;
      height: 14px;
      border: 2px solid #222;
      background: #fff;
    }
    .handle:is(.nw, .w, .sw) {
      left: 0;
    }
    .handle:is(.ne, .e, .se) {
      right: 0;
    }
    .handle:is(.nw, .n, .ne) {
      top: 0;
    }
    .handle:is(.sw, .s, .se) {
      bottom: 0;
    }
    .handle:is(.n, .s) {
      left: calc(50% - 7px);
      cursor: ns-resize;
    }
    .handle:is(.e, .w) {
      top: calc(50% - 7px);
      cursor: ew-resize;
    }
    .handle:is(.nw, .se) {
      cursor: nwse-resize;
    }
    .handle:is(.ne, .sw) {
      cursor: nesw-resize;
    }
  `,
})
export class PictureCropper {
  /** The picture, decoded: it is shown itself, so that it needs no address of its own. Its size is in pixels. */
  readonly image = input.required<HTMLImageElement>();
  readonly size = input.required<PictureSize>();
  /** The part that is kept, in the picture's pixels. */
  readonly crop = input.required<Box>();
  readonly shape = input.required<CropShape>();
  /** Draws the circle a token shows of the part. */
  readonly circle = input(false);
  /** The part asked for, all along a drag. */
  readonly cropChange = output<Box>();

  private readonly picture = viewChild.required<ElementRef<HTMLElement>>('picture');
  protected readonly drag = signal<Drag | null>(null);
  protected readonly handles = HANDLES;

  /** The circle's size in percent of the frame: as wide as its shorter side. */
  protected readonly across = computed(() => {
    const { width, height } = this.crop();
    const side = 100 * Math.min(width, height);
    return { width: side / width, height: side / height };
  });

  /** The frame's place on the picture, in percent of it. */
  protected readonly share = computed(() => {
    const { width, height } = this.size();
    const crop = this.crop();
    return {
      left: (100 * crop.x) / width,
      top: (100 * crop.y) / height,
      width: (100 * crop.width) / width,
      height: (100 * crop.height) / height,
    };
  });

  constructor() {
    effect(() => {
      const image = this.image();
      image.alt = 'The picture';
      image.draggable = false;
      const place = this.picture().nativeElement;
      place.querySelector('img')?.remove();
      place.prepend(image); // under the frame
    });
  }

  protected take(event: PointerEvent): void {
    if (event.button !== 0 || this.drag()) {
      return;
    }
    const handle = (event.target as HTMLElement).dataset['handle'] as Handle | undefined;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.drag.set({
      pointerId: event.pointerId,
      handle: handle ?? null,
      x: event.clientX,
      y: event.clientY,
      crop: this.crop(),
    });
  }

  protected pull(event: PointerEvent): void {
    const drag = this.drag();
    const shown = this.picture().nativeElement.getBoundingClientRect().width;
    if (drag?.pointerId !== event.pointerId || !shown) {
      return;
    }
    const scale = this.size().width / shown;
    const dx = (event.clientX - drag.x) * scale;
    const dy = (event.clientY - drag.y) * scale;
    this.cropChange.emit(
      drag.handle
        ? resized(drag.crop, drag.handle, dx, dy, this.size(), this.shape())
        : moved(drag.crop, dx, dy, this.size()),
    );
  }

  protected letGo(event: PointerEvent): void {
    if (this.drag()?.pointerId === event.pointerId) {
      this.drag.set(null);
    }
  }

  protected press(event: KeyboardEvent): void {
    const arrow = ARROWS[event.key];
    if (!arrow || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    event.preventDefault(); // the page does not scroll
    const step = event.shiftKey ? 10 : 1;
    this.cropChange.emit(moved(this.crop(), arrow[0] * step, arrow[1] * step, this.size()));
  }
}
