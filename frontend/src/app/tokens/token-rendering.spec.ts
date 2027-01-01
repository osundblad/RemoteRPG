import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordingContext, RecordingContext } from '../../testing/recording-context';
import { TokenPicture } from './token-batch';
import { TokenPictures } from './token-pictures.service';
import {
  colorAt,
  DEFAULT_LOOK,
  drawToken,
  encoded,
  extensionOf,
  makeCanvas,
  Source,
} from './token-rendering';

const source = (width: number, height: number): Source => ({
  image: document.createElement('img'),
  width,
  height,
});
const look = { ...DEFAULT_LOOK, border: 0.1, borderColor: '#ff0000' };
const cut = (x: number, y: number, r: number, behind: string | null = null) => ({
  circle: { x, y, r },
  behind,
});

/** The canvases drawn on, in the order they were made. */
let canvases: RecordingContext[];
const callsOf = (recording: RecordingContext, name: string) =>
  recording.calls.filter((c) => c.name === name).map((c) => c.args);

beforeEach(() => {
  canvases = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    const made = recordingContext(this.width, this.height);
    canvases.push(made);
    return made.ctx as never;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('drawToken', () => {
  it('draws what is behind, the part of the picture in the circle, then the border at the edge', () => {
    const { ctx, calls } = recordingContext(200, 200);

    drawToken(ctx, source(300, 300), cut(150, 150, 100, '#0000ff'), 200, look);

    const order = calls.map((c) => c.name);
    expect(order.indexOf('clip')).toBeLessThan(order.indexOf('fillRect'));
    expect(order.indexOf('fillRect')).toBeLessThan(order.indexOf('drawImage'));
    expect(order.indexOf('drawImage')).toBeLessThan(order.indexOf('restore'));
    expect(order.indexOf('restore')).toBeLessThan(order.indexOf('stroke'));
    expect(calls.find((c) => c.name === 'drawImage')!.args.slice(1)).toEqual([
      50, 50, 200, 200, 0, 0, 200, 200,
    ]);
    // 20 pixels wide round a radius of 90: its outer edge is the token's.
    expect(calls).toContainEqual({ name: 'set lineWidth', args: [20] });
    expect(
      calls
        .filter((c) => c.name === 'arc')
        .at(-1)!
        .args.slice(0, 3),
    ).toEqual([100, 100, 90]);
    expect(calls).toContainEqual({ name: 'set strokeStyle', args: ['#ff0000'] });
    expect(calls).toContainEqual({ name: 'set fillStyle', args: ['#0000ff'] });
  });

  it('leaves out the border and what is behind when there are none', () => {
    const { ctx, calls } = recordingContext(200, 200);
    const plain = { border: 0, borderColor: '#ff0000' };
    drawToken(ctx, source(300, 300), cut(150, 150, 100), 200, plain);
    expect(calls.map((c) => c.name)).not.toContain('stroke');
    expect(calls.map((c) => c.name)).not.toContain('fillRect');
  });

  it('draws only as far as the picture goes, where it is in the circle', () => {
    const recording = recordingContext(100, 100);
    drawToken(recording.ctx, source(80, 40), cut(40, 20, 50), 100, look);
    expect(callsOf(recording, 'drawImage')[0].slice(1)).toEqual([0, 0, 80, 40, 10, 30, 80, 40]);
  });

  it('halves a large picture step by step until it is at most twice as large as the token', () => {
    const recording = recordingContext(100, 100);
    drawToken(recording.ctx, source(1000, 1000), cut(500, 500, 500), 100, look);

    const steps = canvases.map((c) => callsOf(c, 'drawImage')[0].slice(3));
    expect(steps).toEqual([
      [1000, 1000, 0, 0, 500, 500],
      [500, 500, 0, 0, 250, 250],
      [250, 250, 0, 0, 125, 125],
    ]);
    expect(callsOf(recording, 'drawImage')[0].slice(1)).toEqual([0, 0, 125, 125, 0, 0, 100, 100]);
  });
});

describe('colorAt', () => {
  /** What the browser gives for the nine pixels round the point. */
  const pixels = (...nine: number[][]) => {
    const made = recordingContext(3, 3);
    (made.ctx as unknown as Record<string, unknown>)['getImageData'] = () => ({
      data: new Uint8ClampedArray(nine.flat()),
    });
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(made.ctx as never);
    return made;
  };
  const times = (count: number, pixel: number[]) => Array.from({ length: count }, () => pixel);

  it('is the average round the point, so that one odd pixel does not decide it', () => {
    const made = pixels(...times(8, [10, 100, 200, 255]), [100, 100, 200, 255]);
    expect(colorAt(source(50, 50), { x: 20.7, y: 30.2 })).toBe('#1464c8');
    expect(callsOf(made, 'drawImage')[0].slice(1)).toEqual([-19, -29, 50, 50]);
  });

  it('leaves out see-through pixels, and is none where there are only such', () => {
    pixels(...times(6, [0, 0, 0, 0]), ...times(3, [1, 2, 3, 255]));
    expect(colorAt(source(50, 50), { x: 0, y: 0 })).toBe('#010203');
    pixels(...times(9, [0, 0, 0, 100]));
    expect(colorAt(source(50, 50), { x: 0, y: 0 })).toBeNull();
  });

  it('is none beside the picture', () => {
    pixels(...times(9, [1, 2, 3, 255]));
    for (const at of [
      { x: -0.1, y: 5 },
      { x: 5, y: -0.1 },
      { x: 50, y: 5 },
      { x: 5, y: 50 },
    ]) {
      expect(colorAt(source(50, 50), at)).toBeNull();
    }
  });
});

describe('encoded', () => {
  it('fails in words when the browser cannot save it, or draw at all', async () => {
    const canvas = document.createElement('canvas');
    canvas.toBlob = (done) => done(null);
    await expect(encoded(canvas, 'image/png')).rejects.toThrow('cannot save the picture');
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);
    expect(() => makeCanvas(1, 1)).toThrow('cannot draw the picture');
  });

  it('names a file after what was written, not after what was asked for', () => {
    expect(extensionOf(new Blob([], { type: 'image/webp' }))).toBe('webp');
    expect(extensionOf(new Blob([], { type: 'image/png' }))).toBe('png');
  });
});

describe('TokenPictures', () => {
  let decoded: number;
  let sides: { naturalWidth: number; naturalHeight: number };
  const picture = (id: number) => ({ id, blob: new Blob(['x']) }) as unknown as TokenPicture;
  const circle = { x: 5, y: 5, r: 5 };

  /** A browser whose canvases write the types given, and PNG for any other, as browsers do. */
  const writes = (...types: string[]) =>
    vi
      .spyOn(HTMLCanvasElement.prototype, 'toBlob')
      .mockImplementation((done, type = 'image/png') =>
        done(new Blob(['x'], { type: types.includes(type) ? type : 'image/png' })),
      );

  beforeEach(() => {
    decoded = 0;
    sides = { naturalWidth: 30, naturalHeight: 60 };
    vi.stubGlobal(
      'Image',
      class {
        onload: () => void = () => undefined;
        set src(_url: string) {
          queueMicrotask(() => this.onload());
        }
        naturalWidth = sides.naturalWidth;
        naturalHeight = sides.naturalHeight;
        async decode() {
          decoded++;
        }
      },
    );
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:small');
  });

  it('tells a picture’s size with a small copy, and lets go of its address', async () => {
    expect(await new TokenPictures().open(new Blob(['x']))).toEqual({
      width: 30,
      height: 60,
      thumbnail: 'data:small',
    });
    expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:x');
  });

  it('refuses a picture without a size, or a huge one, before its pixels are made', async () => {
    for (const [naturalWidth, naturalHeight] of [
      [0, 0],
      [16_385, 1],
      [1, 40_000],
      [10_001, 10_000],
    ]) {
      sides = { naturalWidth, naturalHeight };
      await expect(new TokenPictures().open(new Blob(['x']))).rejects.toThrow('without a size');
    }
    expect(decoded).toBe(0);
    expect(HTMLCanvasElement.prototype.getContext).not.toHaveBeenCalled();
    sides = { naturalWidth: 16_384, naturalHeight: 1 };
    expect((await new TokenPictures().open(new Blob(['x']))).width).toBe(16_384);
  });

  it('has an example of its own, on whose face the circle starts', async () => {
    sides = { naturalWidth: 1024, naturalHeight: 1536 };
    const answer = vi.fn(async () => new Response(new Blob(['pic'])));
    vi.stubGlobal('fetch', answer);
    const example = await new TokenPictures().example();
    expect(answer).toHaveBeenCalledWith('/token-example.jpg');
    expect(example).toMatchObject({ name: 'wizard', width: 1024, height: 1536 });
    expect(example.start!.y + example.start!.r).toBeLessThan(1536 / 2 + 100);

    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
    await expect(new TokenPictures().example()).rejects.toThrow('No example');
  });

  it('never gives an earlier picture for another with its id, as ids start over with the page', async () => {
    const pictures = new TokenPictures();
    const [first, second] = [picture(1), picture(1)];
    const source = await pictures.source(first);
    expect(await pictures.source(second)).not.toBe(source);
    expect(decoded).toBe(2);
    pictures.forget();
    await pictures.source(second);
    expect(decoded).toBe(3);
  });

  it('decodes a picture once for all its tokens', async () => {
    writes('image/webp');
    const pictures = new TokenPictures();
    const first = picture(1);
    await pictures.token(first, { circle, behind: null }, DEFAULT_LOOK);
    expect(await pictures.thumbnail(first, circle)).toBe('data:small');
    expect(decoded).toBe(1);
    await pictures.source(picture(2));
    expect(decoded).toBe(2);
  });

  it('writes the size, format and quality asked for', async () => {
    const toBlob = writes('image/webp');
    const blob = await new TokenPictures().token(
      picture(1),
      { circle, behind: null },
      {
        ...DEFAULT_LOOK,
        size: 128,
        quality: 0.5,
      },
    );
    expect(blob.type).toBe('image/webp');
    expect(toBlob.mock.calls[0].slice(1)).toEqual(['image/webp', 0.5]);
    expect((toBlob.mock.contexts[0] as HTMLCanvasElement).width).toBe(128);
  });

  it('knows whether the browser writes WebP, asking once', async () => {
    const toBlob = writes('image/webp');
    const pictures = new TokenPictures();
    expect(await pictures.writesWebp()).toBe(true);
    expect(await pictures.writesWebp()).toBe(true);
    expect(toBlob).toHaveBeenCalledTimes(1);

    writes();
    expect(await new TokenPictures().writesWebp()).toBe(false);
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);
    expect(await new TokenPictures().writesWebp()).toBe(false);
  });
});
