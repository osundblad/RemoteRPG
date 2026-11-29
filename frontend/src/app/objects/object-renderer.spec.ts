import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { recordingContext } from '../../testing/recording-context';
import {
  fittedFrame,
  ObjectRenderer,
  PreviewFrame,
  previewScale,
  viewedFrame,
} from './object-renderer';
import { SetItem } from './objects-archive';
import { OVERHEAD_FADED_ALPHA } from '../board/object-alpha';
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

  it('shows the part of a plan it is given, the object where it is in it, its pictures drawn once', () => {
    const renderer = TestBed.inject(ObjectRenderer);
    const picture = {} as HTMLCanvasElement;
    const draw = vi.spyOn(renderer, 'draw').mockReturnValue(picture);
    const house: SetItem = {
      ...item('building'),
      settings: { width: 4, height: 3, view: 'layered', padding: 1 },
    };
    const shown = (frame: PreviewFrame, shownItem = house) => {
      const { ctx, calls } = recordingContext(720, 720);
      const target = { width: 720, height: 720, getContext: () => ctx };
      expect(renderer.preview(target as unknown as HTMLCanvasElement, shownItem, frame)).toBe(true);
      return {
        pictures: calls.filter((c) => c.name === 'drawImage').map((c) => c.args.slice(1)),
        first: calls.find((c) => c.name === 'moveTo')!.args[0],
      };
    };
    // 16 squares across 720 pixels, 45 each: the object of 6 by 5 squares round the plan's middle.
    const whole = shown({ squares: 16, left: 0, top: 0, x: 8, y: 7.5 });
    expect(whole.pictures).toEqual([
      [225, 225, 270, 225],
      [225, 225, 270, 225],
    ]);
    expect(whole.first).toBe(0.5);
    expect(draw).toHaveBeenCalledTimes(2);

    // Zoomed in twice and moved, a quarter of a square off the lines: no picture is drawn again.
    const close = shown({ squares: 8, left: 3.75, top: 4, x: 8, y: 7.5 });
    expect(close.pictures[0]).toEqual([(8 - 3 - 3.75) * 90, (7.5 - 2.5 - 4) * 90, 540, 450]);
    expect(close.first).toBe(0.25 * 90 + 0.5);
    expect(draw).toHaveBeenCalledTimes(2);
    // Another item is.
    shown({ squares: 16, left: 0, top: 0, x: 8, y: 7.5 }, { ...house, seed: 2 });
    expect(draw).toHaveBeenCalledTimes(4);
  });

  it('has a sample token between its pictures, the one over it see-through while the token is over it', () => {
    const renderer = TestBed.inject(ObjectRenderer);
    vi.spyOn(renderer, 'draw').mockReturnValue({} as HTMLCanvasElement);
    const frame: PreviewFrame = { squares: 10, left: 0, top: 0, x: 5, y: 5 };
    const drawn = (view: string, token: { x: number; y: number } | null) => {
      const { ctx, calls } = recordingContext(500, 500);
      const target = { width: 500, height: 500, getContext: () => ctx };
      const house = { ...item('building'), settings: { width: 4, height: 3, view, padding: 1 } };
      renderer.preview(target as unknown as HTMLCanvasElement, house, frame, token);
      let alpha = 1;
      return calls.flatMap((c): unknown[] => {
        alpha = c.name === 'set globalAlpha' ? (c.args[0] as number) : alpha;
        return c.name === 'drawImage'
          ? [alpha]
          : c.name === 'fillText'
            ? [[c.args[1], Math.round(c.args[2] as number)]]
            : [];
      });
    };
    expect(drawn('layered', null)).toEqual([1, 1]);
    expect(drawn('layered', { x: 3.5, y: 0 })).toEqual([1, [425, 251], 1]);
    expect(drawn('layered', { x: 3, y: 0 })).toEqual([1, [400, 251], OVERHEAD_FADED_ALPHA]);
    // With one picture, the token is on it: a roof seen from outside, or the inside.
    expect(drawn('roof', { x: 0, y: 0 })).toEqual([1, [250, 251]]);
    expect(drawn('inside', { x: 0, y: 0 })).toEqual([1, [250, 251]]);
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
    // An object larger than that still fits.
    expect(previewScale({ width: 8, height: 3 }, 360, 360, 5)).toBeCloseTo((360 / 8) * 0.9, 9);
  });
});

describe('fittedFrame', () => {
  it('is what a square preview shows of the object fitted into it, the object in the middle', () => {
    // A table of 2 by 1 squares: it fills nine tenths of the width.
    const frame = fittedFrame({ width: 2, height: 1 }, undefined);
    expect(frame.squares).toBeCloseTo(2 / 0.9, 9);
    expect(frame.left).toBeCloseTo(1 - 1 / 0.9, 9);
    expect(frame.top).toBeCloseTo(0.5 - 1 / 0.9, 9);
    expect(frame).toMatchObject({ x: 1, y: 0.5 });
    // As many pixels a square as the preview fitted has.
    expect(720 / frame.squares).toBeCloseTo(
      previewScale({ width: 2, height: 1 }, 720, 720, undefined),
      9,
    );
  });

  it('shows at least the squares asked for, so a small object stays small among them', () => {
    expect(fittedFrame({ width: 0.6, height: 0.6 }, 5).squares).toBeCloseTo(5 / 0.9, 9);
    expect(fittedFrame({ width: 8, height: 3 }, 5).squares).toBeCloseTo(8 / 0.9, 9);
  });
});

describe('viewedFrame', () => {
  const frame: PreviewFrame = { squares: 10, left: -2, top: -3, x: 3, y: 2 };

  it('is the frame itself in the fitted view', () => {
    expect(viewedFrame(frame, { scale: 1, x: 0, y: 0 }, 720)).toEqual(frame);
  });

  it('shows a part of it zoomed in, and moved', () => {
    // Twice the size round the middle of a canvas of 720: the middle five squares.
    expect(viewedFrame(frame, { scale: 2, x: -360, y: -360 }, 720)).toEqual({
      ...frame,
      squares: 5,
      left: 0.5,
      top: -0.5,
    });
    // Moved 72 pixels (a tenth of the canvas) right, fitted: a square further left shows.
    expect(viewedFrame(frame, { scale: 1, x: 72, y: 0 }, 720)).toEqual({ ...frame, left: -3 });
  });
});
