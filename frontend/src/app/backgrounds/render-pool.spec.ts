import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackgroundDesign, designOf, newFeature } from './design';
import { renderDesign } from './design-renderer';
import { compileDesign } from './feature-field';
import { JobRenderer } from './render-job';
import { FakeRenderWorker as FakeWorker } from '../../testing/fake-render-worker';
import { BAND, RenderPool } from './render-pool';

const design: BackgroundDesign = {
  ...designOf({
    material: 'grass',
    patch: 'dirt',
    patchAmount: 0.4,
    widthSquares: 4,
    heightSquares: 3,
    seed: 2,
  }),
  features: [
    newFeature(
      'lake',
      [
        { x: 1, y: 1 },
        { x: 3, y: 1 },
        { x: 2, y: 2.5 },
      ],
      'lake',
      5,
    )!,
  ],
};

/** A region of the design rendered whole, on this thread. */
function whole(columns: number, rows: number, step: number): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(columns * rows * 4);
  renderDesign(compileDesign(design), pixels, -20, -10, columns, rows, step);
  return pixels;
}

describe('RenderPool', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    FakeWorker.reset();
  });
  const pool = (size = 3) => {
    vi.stubGlobal('Worker', FakeWorker);
    return new RenderPool(() => new FakeWorker() as unknown as Worker, size);
  };
  const region = { x0: -20, y0: -10, columns: 30, rows: 3 * BAND + 5, step: 3 };

  it('renders a region in bands across its workers, as it would be rendered whole', async () => {
    const workers = pool();
    const pixels = new Uint8ClampedArray(region.columns * region.rows * 4);
    const bands: [number, number][] = [];
    const done = await workers.render(design, region, (band) => {
      bands.push([band.firstRow, band.endRow]);
      pixels.set(band.pixels, band.firstRow * region.columns * 4);
    });
    expect(done).toBe(true);
    expect(bands.sort((a, b) => a[0] - b[0])).toEqual([
      [0, 32],
      [32, 64],
      [64, 96],
      [96, 101],
    ]);
    expect(pixels).toEqual(whole(region.columns, region.rows, region.step));
    // Started once, as many as it has.
    await workers.render(design, region, () => undefined);
    expect(FakeWorker.started).toBe(3);
  });

  it('sends no more bands of a render that is cancelled, and says it is not whole', async () => {
    const workers = pool(1);
    let cancelled = false;
    let bands = 0;
    const done = await workers.render(
      design,
      region,
      () => {
        bands++;
        cancelled = true;
      },
      () => cancelled,
    );
    expect(done).toBe(false);
    expect(bands).toBe(1);
  });

  it('stops for good when a worker fails, giving up what it had', async () => {
    const workers = pool();
    FakeWorker.fail = true;
    expect(await workers.render(design, region, () => undefined)).toBe(false);
    expect(workers.broken).toBe(true);
    expect(workers.available).toBe(false);
    expect(await workers.render(design, region, () => undefined)).toBe(false);
  });

  it('is not there where the browser has no workers, or they cannot start', async () => {
    expect(new RenderPool(() => new FakeWorker() as unknown as Worker).available).toBe(
      typeof Worker !== 'undefined',
    );
    vi.stubGlobal('Worker', FakeWorker);
    const failing = new RenderPool(() => {
      throw new Error('blocked');
    }, 2);
    expect(await failing.render(design, region, () => undefined)).toBe(false);
    expect(failing.broken).toBe(true);
  });
});

describe('JobRenderer', () => {
  it('renders a band of rows as those rows of the region rendered whole', () => {
    const renderer = new JobRenderer();
    const region = { x0: -20, y0: -10, columns: 25, rows: 40, step: 2 };
    const band = renderer.render({ id: 7, version: 1, design, region, firstRow: 12, endRow: 20 });
    expect(band).toMatchObject({ id: 7, firstRow: 12, endRow: 20 });
    const all = whole(25, 40, 2);
    expect(band.pixels).toEqual(all.slice(12 * 25 * 4, 20 * 25 * 4));
  });
});
