import type { Region } from './background-rendering';
import type { BackgroundDesign } from './design';
import { renderDesign } from './design-renderer';
import { CompiledDesign, compileDesign } from './feature-field';

/** A band of rows of a region to render: in a worker, or on the page where there is none. */
export interface RenderJob {
  /** Names the job, so its answer finds its way back. */
  id: number;
  /** Names the design: the same number, the same design, so a worker compiles it once. */
  version: number;
  design: BackgroundDesign;
  region: Region;
  firstRow: number;
  endRow: number;
}

/** A band rendered: its rows' pixels, row by row. */
export interface RenderedBand {
  id: number;
  firstRow: number;
  endRow: number;
  pixels: Uint8ClampedArray<ArrayBuffer>;
}

/** Renders bands of designs, keeping the last design compiled. */
export class JobRenderer {
  private last: { version: number; compiled: CompiledDesign } | null = null;

  /** Renders the job's band of rows. */
  render(job: RenderJob): RenderedBand {
    if (this.last?.version !== job.version) {
      this.last = { version: job.version, compiled: compileDesign(job.design) };
    }
    const { x0, y0, columns, step } = job.region;
    const rows = job.endRow - job.firstRow;
    const pixels = new Uint8ClampedArray(columns * rows * 4);
    // The band as a region of its own, its first row where the job's first row is: the same pixels, by position.
    renderDesign(this.last.compiled, pixels, x0, y0 + job.firstRow * step, columns, rows, step);
    return { id: job.id, firstRow: job.firstRow, endRow: job.endRow, pixels };
  }
}
