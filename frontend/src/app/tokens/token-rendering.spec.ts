import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordingContext, RecordingContext } from '../../testing/recording-context';
import { TokenPicture } from './token-batch';
import { TokenPictures } from './token-pictures.service';
import {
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
const look = { ...DEFAULT_LOOK, border: 0.1, borderColor: '#ff0000', behind: '#0000ff' };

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

    drawToken(ctx, source(300, 300), { x: 150, y: 150, r: 100 }, 200, look);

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
    const plain = { border: 0, borderColor: '#ff0000', behind: null };
    drawToken(ctx, source(300, 300), { x: 150, y: 150, r: 100 }, 200, plain);
    expect(calls.map((c) => c.name)).not.toContain('stroke');
    expect(calls.map((c) => c.name)).not.toContain('fillRect');
  });

  it('draws only as far as the picture goes, where it is in the circle', () => {
    const recording = recordingContext(100, 100);
    drawToken(recording.ctx, source(80, 40), { x: 40, y: 20, r: 50 }, 100, look);
    expect(callsOf(recording, 'drawImage')[0].slice(1)).toEqual([0, 0, 80, 40, 10, 30, 80, 40]);
  });

  it('halves a large picture step by step until it is at most twice as large as the token', () => {
    const recording = recordingContext(100, 100);
    drawToken(recording.ctx, source(1000, 1000), { x: 500, y: 500, r: 500 }, 100, look);

    const steps = canvases.map((c) => callsOf(c, 'drawImage')[0].slice(3));
    expect(steps).toEqual([
      [1000, 1000, 0, 0, 500, 500],
      [500, 500, 0, 0, 250, 250],
      [250, 250, 0, 0, 125, 125],
    ]);
    expect(callsOf(recording, 'drawImage')[0].slice(1)).toEqual([0, 0, 125, 125, 0, 0, 100, 100]);
  });
});

describe('encoded', () => {
  it('fails in words when the browser cannot save it, or draw at all', async () => {
    const canvas = document.createElement('canvas');
    canvas.toBlob = (done) => done(null);
    await expect(encoded(canvas, 'image/png')).rejects.toThrow('cannot save the token');
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);
    expect(() => makeCanvas(1, 1)).toThrow('cannot draw the token');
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
        src = '';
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

  it('takes a picture without a size for none', async () => {
    sides = { naturalWidth: 0, naturalHeight: 0 };
    await expect(new TokenPictures().open(new Blob(['x']))).rejects.toThrow('without a size');
  });

  it('decodes a picture once for all its tokens', async () => {
    writes('image/webp');
    const pictures = new TokenPictures();
    await pictures.token(picture(1), circle, DEFAULT_LOOK);
    expect(await pictures.thumbnail(picture(1), circle)).toBe('data:small');
    expect(decoded).toBe(1);
    await pictures.source(picture(2));
    expect(decoded).toBe(2);
  });

  it('writes the size, format and quality asked for', async () => {
    const toBlob = writes('image/webp');
    const blob = await new TokenPictures().token(picture(1), circle, {
      ...DEFAULT_LOOK,
      size: 128,
      quality: 0.5,
    });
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
