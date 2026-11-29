import { Injectable } from '@angular/core';
import {
  backgroundFileName,
  canvasEncode,
  Encode,
  generateBackground,
  inSlices,
} from './background-renderer';
import { BackgroundDesign } from './design';
import { renderDesign } from './design-renderer';
import { CompiledDesign, compileDesign } from './feature-field';
import { RenderPool } from './render-pool';
import { backgroundSize } from './settings';

/**
 * A part of a background to render, in board pixels: the top left corner, how many pixels across and down, and how
 * many board pixels each one stands for (1 at full size, more for a view zoomed out).
 */
export interface Region {
  x0: number;
  y0: number;
  columns: number;
  rows: number;
  step: number;
}

/**
 * Rows of a region rendered: {@code pixels} holds the whole region (what is not rendered yet see-through), rows
 * {@code firstRow} up to {@code endRow} just done. Bands come in any order.
 */
export type RowsDone = (
  pixels: Uint8ClampedArray<ArrayBuffer>,
  firstRow: number,
  endRow: number,
) => void;

/**
 * Renders backgrounds for the background generator: a region of the editor's view as it comes, and the finished
 * picture. In workers side by side where the browser has them ({@link RenderPool}); on the page's own thread, a band at
 * a time with pauses, where it has none (and in tests, where jsdom has neither workers nor a canvas) or one failed.
 */
@Injectable({ providedIn: 'root' })
export class BackgroundRendering {
  private readonly pool = new RenderPool();

  /**
   * Renders a region, handing on the rows as they are done; stops early once {@code cancelled} answers true. Resolves
   * to whether it rendered the whole region.
   */
  async region(
    design: BackgroundDesign,
    region: Region,
    onRows: RowsDone,
    cancelled: () => boolean = () => false,
  ): Promise<boolean> {
    const pixels = new Uint8ClampedArray(region.columns * region.rows * 4);
    if (this.pool.available) {
      const whole = await this.pool.render(
        design,
        region,
        (band) => {
          pixels.set(band.pixels, band.firstRow * region.columns * 4);
          onRows(pixels, band.firstRow, band.endRow);
        },
        cancelled,
      );
      if (whole || cancelled() || !this.pool.broken) {
        return whole;
      }
    }
    return this.onThisThread(design, region, pixels, onRows, cancelled);
  }

  /** Renders a region on the page's thread, a band at a time, pausing between bands. */
  private async onThisThread(
    design: BackgroundDesign,
    region: Region,
    pixels: Uint8ClampedArray<ArrayBuffer>,
    onRows: RowsDone,
    cancelled: () => boolean,
  ): Promise<boolean> {
    const { x0, y0, columns, rows, step } = region;
    const compiled = this.compiled(design);
    let reported = 0;
    let done = 0;
    let stopped = false;
    await inSlices(
      rows,
      (row, end) => {
        if (stopped || cancelled()) {
          stopped = true;
          return;
        }
        renderDesign(compiled, pixels, x0, y0, columns, rows, step, row, end);
        done = end;
      },
      () => {
        if (!stopped && done > reported) {
          onRows(pixels, reported, done);
          reported = done;
        }
      },
    );
    return !stopped;
  }

  /**
   * Renders the whole background at full size into an image file, reporting the part done from 0 to 1: in the workers
   * where it can, on the page's thread otherwise.
   */
  async generate(
    design: BackgroundDesign,
    onProgress: (done: number) => void,
    encode: Encode = canvasEncode,
  ): Promise<File> {
    if (this.pool.available) {
      const { width, height } = backgroundSize(design.base);
      const data = new Uint8ClampedArray(width * height * 4);
      let rows = 0;
      const whole = await this.pool.render(
        design,
        { x0: 0, y0: 0, columns: width, rows: height, step: 1 },
        (band) => {
          data.set(band.pixels, band.firstRow * width * 4);
          rows += band.endRow - band.firstRow;
          onProgress(rows / height);
        },
      );
      if (whole) {
        const blob = await encode({ data, width, height });
        return new File([blob], backgroundFileName(design.base, blob.type), { type: blob.type });
      }
    }
    return generateBackground(design, onProgress, encode);
  }

  /** The design last rendered on this thread, compiled once for all the regions of it. */
  private last: { design: BackgroundDesign; compiled: CompiledDesign } | null = null;

  private compiled(design: BackgroundDesign): CompiledDesign {
    if (this.last?.design !== design) {
      this.last = { design, compiled: compileDesign(design) };
    }
    return this.last.compiled;
  }
}
