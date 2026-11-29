import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeRenderWorker } from '../../testing/fake-render-worker';
import { BackgroundSettings, Pixels } from './background-renderer';
import { BackgroundRendering, Region } from './background-rendering';
import { designOf } from './design';
import { renderArea } from './design-renderer';

const settings: BackgroundSettings = {
  material: 'grass',
  patch: 'dirt',
  patchAmount: 0.4,
  widthSquares: 2,
  heightSquares: 2,
  seed: 9,
};
const region: Region = { x0: -13, y0: 7, columns: 30, rows: 70, step: 2.5 };

/** The region rendered whole by renderArea. */
function expected(): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(region.columns * region.rows * 4);
  renderArea(settings, pixels, region.x0, region.y0, region.columns, region.rows, region.step);
  return pixels;
}

/** Renders the region, recording the bands handed on. */
async function renderRegion(rendering: BackgroundRendering) {
  const bands: [number, number][] = [];
  let last: Uint8ClampedArray | null = null;
  const whole = await rendering.region(designOf(settings), region, (pixels, first, end) => {
    bands.push([first, end]);
    last = pixels;
  });
  return { whole, bands: bands.sort((a, b) => a[0] - b[0]), last };
}

/** Whether bands cover rows 0 up to {@code rows} without gaps or overlaps. */
function covers(bands: [number, number][], rows: number): boolean {
  return (
    bands.every(([first], i) => first === (i === 0 ? 0 : bands[i - 1][1])) &&
    bands.at(-1)?.[1] === rows
  );
}

describe('BackgroundRendering', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    FakeRenderWorker.reset();
  });

  it("renders a region on the page's thread where there are no workers, as renderArea does", async () => {
    vi.stubGlobal('Worker', undefined);
    const { whole, bands, last } = await renderRegion(new BackgroundRendering());
    expect(whole).toBe(true);
    expect(covers(bands, region.rows)).toBe(true);
    expect(last).toEqual(expected());
  });

  it('stops when cancelled, and says so', async () => {
    vi.stubGlobal('Worker', undefined);
    let calls = 0;
    const whole = await new BackgroundRendering().region(
      designOf(settings),
      region,
      () => calls++,
      () => true,
    );
    expect(whole).toBe(false);
    expect(calls).toBe(0);
  });

  it('renders a region in workers where there are, the same pixels', async () => {
    vi.stubGlobal('Worker', FakeRenderWorker);
    const { whole, bands, last } = await renderRegion(new BackgroundRendering());
    expect(FakeRenderWorker.started).toBeGreaterThan(0);
    expect(whole).toBe(true);
    expect(covers(bands, region.rows)).toBe(true);
    expect(last).toEqual(expected());
  });

  it('renders on its own thread when a worker fails, the region still whole', async () => {
    vi.stubGlobal('Worker', FakeRenderWorker);
    FakeRenderWorker.fail = true;
    const { whole, last } = await renderRegion(new BackgroundRendering());
    expect(whole).toBe(true);
    expect(last).toEqual(expected());
  });

  it.each([
    ['in workers', FakeRenderWorker],
    ["on the page's thread", undefined],
  ])('generates the whole picture %s, named after its materials and seed', async (_, worker) => {
    vi.stubGlobal('Worker', worker);
    let encoded: Pixels | null = null;
    const progress: number[] = [];
    const file = await new BackgroundRendering().generate(
      designOf(settings),
      (done) => progress.push(done),
      async (pixels) => {
        encoded = pixels;
        return new Blob(['x'], { type: 'image/webp' });
      },
    );
    expect(file.name).toBe('grass-and-dirt-9.webp');
    expect(progress.at(-1)).toBe(1);
    const full = new Uint8ClampedArray(140 * 140 * 4);
    renderArea(settings, full, 0, 0, 140, 140);
    expect(encoded!.data).toEqual(full);
  });
});
