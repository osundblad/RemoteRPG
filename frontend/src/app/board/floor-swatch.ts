import { afterRenderEffect, Component, ElementRef, input, viewChild } from '@angular/core';
import { drawSwatch } from '../backgrounds/floor-tile';
import { Material } from '../backgrounds/materials';

/** A small picture of a floor texture of the app's own. */
@Component({
  selector: 'app-floor-swatch',
  template: `<canvas #canvas width="48" height="48"></canvas>`,
  styles: `
    :host,
    canvas {
      display: block;
      width: 100%;
      height: 100%;
    }
  `,
})
export class FloorSwatch {
  readonly material = input.required<Material>();
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

  constructor() {
    afterRenderEffect(() => drawSwatch(this.canvas().nativeElement, this.material()));
  }
}
