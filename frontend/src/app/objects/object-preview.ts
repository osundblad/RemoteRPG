import { afterRenderEffect, Component, ElementRef, inject, input, viewChild } from '@angular/core';
import { ObjectRenderer, PreviewFrame } from './object-renderer';
import { SetItem, specOf } from './objects-archive';

/** A generated object drawn into a square canvas, over the board's squares: the big preview, and the thumbnails. */
@Component({
  selector: 'app-object-preview',
  template: `<canvas
    #canvas
    role="img"
    [attr.aria-label]="label()"
    [width]="size()"
    [height]="size()"
  ></canvas>`,
  styles: `
    :host {
      display: inline-block;
      line-height: 0;
    }
    canvas {
      max-width: 100%;
      border-radius: var(--radius-sm);
      /* The ground the object is drawn on, a drawing color like the object's own rather than a surface of the page. */
      background: #2b2d26;
    }
  `,
})
export class ObjectPreview {
  readonly item = input.required<SetItem>();
  /** Pixels across. */
  readonly size = input(360);
  /** How far it is zoomed in: 1, or 2 for twice as close (for generators that show a few squares at least). */
  readonly zoom = input(1);
  /** The part of its plan shown, rather than the object fitted into the preview. */
  readonly frame = input<PreviewFrame | null>(null);
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly renderer = inject(ObjectRenderer);

  protected label(): string {
    const spec = specOf(this.item());
    return `${spec.name}, ${spec.width} by ${spec.height} squares`;
  }

  constructor() {
    afterRenderEffect(() => {
      const canvas = this.canvas().nativeElement;
      const item = this.item();
      const zoom = this.zoom();
      const frame = this.frame();
      this.renderer.preview(canvas, item, zoom, frame);
      // Drawn again once the generator has loaded what it draws with, unless another item is shown by then. What could
      // not be loaded stays left out of the preview; a download says so.
      this.renderer.ready(item)?.then(
        () => {
          if (this.item() === item) {
            this.renderer.preview(canvas, item, zoom, this.frame());
          }
        },
        () => undefined,
      );
    });
  }
}
