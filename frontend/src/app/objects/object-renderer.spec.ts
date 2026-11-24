import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { recordingContext } from '../../testing/recording-context';
import { ObjectRenderer, previewScale } from './object-renderer';
import { SetItem } from './objects-archive';
import { STATUES } from './statues';
import { TREES } from './trees';

const item = (generator: SetItem['generator']): SetItem => ({
  id: '1',
  generator,
  settings: {},
  seed: 1,
  name: 'x',
});

describe('ObjectRenderer', () => {
  afterEach(() => vi.restoreAllMocks());

  it('waits for the generator to load what it draws with, and not at all when it needs nothing', async () => {
    const renderer = TestBed.inject(ObjectRenderer);
    let loaded!: () => void;
    const prepare = vi
      .spyOn(STATUES, 'prepare')
      .mockReturnValue(new Promise<void>((resolve) => (loaded = resolve)));
    let ready = false;
    const waiting = renderer.ready(item('statue'))!.then(() => (ready = true));
    await Promise.resolve();
    expect(prepare).toHaveBeenCalled();
    expect(ready).toBe(false);
    loaded();
    await waiting;
    expect(ready).toBe(true);

    expect(TREES.prepare).toBeUndefined();
    expect(renderer.ready(item('tree'))).toBeNull();
    // Loaded once, there is nothing more to wait for, so a preview is not drawn twice.
    expect(renderer.ready(item('statue'))).toBeNull();
  });

  it('waits again after loading failed, and rejects so a download says so', async () => {
    const renderer = TestBed.inject(ObjectRenderer);
    const prepare = vi
      .spyOn(STATUES, 'prepare')
      .mockRejectedValueOnce(new Error('Some statue pictures could not be loaded'))
      .mockResolvedValueOnce(undefined);

    await expect(renderer.png(item('statue'))).rejects.toThrow('could not be loaded');
    await expect(renderer.ready(item('statue'))).resolves.toBeUndefined();
    expect(prepare).toHaveBeenCalledTimes(2);
  });

  it('loads what the generator needs before drawing the PNG', async () => {
    const renderer = TestBed.inject(ObjectRenderer);
    const order: string[] = [];
    vi.spyOn(STATUES, 'prepare').mockImplementation(async () => {
      order.push('prepare');
    });
    vi.spyOn(renderer, 'draw').mockImplementation(() => {
      order.push('draw');
      return null;
    });
    // jsdom cannot draw, so the PNG fails, but only after loading.
    await expect(renderer.png(item('statue'))).rejects.toThrow();
    expect(order).toEqual(['prepare', 'draw']);
  });

  it('draws the grid of a large preview as thick as it looks shown smaller, never thinner than a pixel', () => {
    const renderer = TestBed.inject(ObjectRenderer);
    const widthAt = (size: number) => {
      const { ctx, calls } = recordingContext(size, size);
      const target = { width: size, height: size, getContext: () => ctx };
      renderer.preview(target as unknown as HTMLCanvasElement, item('effect'));
      return calls.find((c) => c.name === 'set lineWidth')?.args[0];
    };
    expect(widthAt(720)).toBe(2);
    expect(widthAt(360)).toBe(1);
    expect(widthAt(64)).toBe(1);
  });

  it("draws the picture over the tokens with the generator's drawOverhead, and the one beneath with draw", () => {
    const renderer = TestBed.inject(ObjectRenderer);
    const context = {} as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
    const ground = vi.spyOn(TREES, 'draw').mockImplementation(() => undefined);
    const overhead = vi.spyOn(TREES, 'drawOverhead').mockImplementation(() => undefined);

    expect(renderer.draw(item('tree'), 'overhead')).not.toBeNull();
    expect(overhead).toHaveBeenCalledWith(context, {}, 1);
    expect(ground).not.toHaveBeenCalled();
    renderer.draw(item('tree'));
    expect(ground).toHaveBeenCalledWith(context, {}, 1);
  });
});

describe('previewScale', () => {
  it('fits the object with a margin when the generator asks for no squares', () => {
    expect(previewScale({ width: 2, height: 1 }, 360, 360, undefined)).toBeCloseTo(
      (360 / 2) * 0.9,
      9,
    );
  });

  it('shows at least the squares asked for, so a small object stays small among them', () => {
    // A chair of 0.6 squares among at least five.
    expect(previewScale({ width: 0.6, height: 0.6 }, 360, 360, 5)).toBeCloseTo((360 / 5) * 0.9, 9);
    // Zoomed in twice, half as many: two and a half.
    expect(previewScale({ width: 0.6, height: 0.6 }, 360, 360, 5, 2)).toBeCloseTo(
      (360 / 2.5) * 0.9,
      9,
    );
    // An object larger than that still fits.
    expect(previewScale({ width: 8, height: 3 }, 360, 360, 5)).toBeCloseTo((360 / 8) * 0.9, 9);
    expect(previewScale({ width: 4, height: 4 }, 360, 360, 5, 2)).toBeCloseTo((360 / 4) * 0.9, 9);
  });
});
