import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordingContext, RecordingContext } from '../../testing/recording-context';
import { isStillPicture, shrinkPicture, tokenPictureSize } from './shrink-picture';

const bytes = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const PNG = '\x89PNG\r\n\x1a\n';
/** A part of a PNG: its length, its name, its data and a checksum nobody reads here. */
const part = (name: string, data = '') =>
  `\0\0\0${String.fromCharCode(data.length)}${name}${data}\0\0\0\0`;
const STILL_PNG = PNG + part('IHDR', 'x'.repeat(13)) + part('IDAT', 'xx');
const webp = (kind: string, flags = 0) =>
  `RIFF\0\0\0\0WEBP${kind}\x0a\0\0\0${String.fromCharCode(flags)}\0\0\0`;

describe('isStillPicture', () => {
  it.each([
    ['a PNG', STILL_PNG, true],
    ['an animated PNG', PNG + part('IHDR', 'x'.repeat(13)) + part('acTL') + part('IDAT'), false],
    ['a PNG with the word in its data', PNG + part('IHDR') + part('IDAT', 'acTL'), true],
    ['a JPEG', '\xff\xd8\xff\xe0', true],
    ['a simple WebP', webp('VP8 ', 2), true],
    ['an extended WebP', webp('VP8X', 0x10), true],
    ['an animated WebP', webp('VP8X', 0x12), false],
    ['a GIF', 'GIF89a', false],
    ['something else', '<svg/>', false],
    ['nothing', '', false],
  ])('%s: %#', (_what, text, still) => {
    expect(isStillPicture(bytes(text))).toBe(still);
  });
});

describe('tokenPictureSize', () => {
  it.each([
    [128, 128],
    [512, 512],
    [300, 256],
    [null, 256],
    [undefined, 256],
  ])('takes %s as %s', (given, size) => expect(tokenPictureSize(given)).toBe(size));
});

describe('shrinkPicture', () => {
  let drawn: RecordingContext[];
  /** The size of the picture read, and what the browser writes: how large, of which types, how see-through. */
  let picture: { width: number; height: number };
  let writes: { bytes: number; types: string[]; alpha: number };

  const file = (size: number, name = 'My orc.v2.png', start = STILL_PNG) =>
    new File([bytes(start.padEnd(size, 'x'))], name, { type: 'image/png' });

  beforeEach(() => {
    drawn = [];
    picture = { width: 2000, height: 1000 };
    writes = { bytes: 100, types: ['image/webp', 'image/jpeg', 'image/png'], alpha: 255 };
    vi.stubGlobal(
      'Image',
      class {
        onload: (() => void) | null = null;
        naturalWidth = picture.width;
        naturalHeight = picture.height;
        set src(_url: string) {
          queueMicrotask(() => this.onload?.());
        }
        decode = () => Promise.resolve();
      },
    );
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      const made = recordingContext(this.width, this.height);
      (made.ctx as unknown as Record<string, unknown>)['getImageData'] = () => ({
        data: new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, writes.alpha]),
      });
      drawn.push(made);
      return made.ctx as never;
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done, type) =>
      done(
        new Blob(['y'.repeat(writes.bytes)], {
          type: writes.types.includes(type!) ? type : 'image/png',
        }),
      ),
    );
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('makes the shorter side the size, keeping the proportions and the name', async () => {
    const small = await shrinkPicture(file(5000), 256);
    expect(small).toMatchObject({ name: 'My orc.v2.webp', type: 'image/webp', size: 100 });
    // The first canvas is the picture written; the others are the steps on the way down.
    expect(drawn[0].ctx.canvas).toEqual({ width: 512, height: 256 });
    const last = drawn[0].calls.find((c) => c.name === 'drawImage')!;
    expect(last.args.slice(5)).toEqual([0, 0, 512, 256]);
  });

  it('leaves a small picture as it is, but writes a heavy one of its size anew when that is worth it', async () => {
    picture = { width: 200, height: 200 };
    expect(await shrinkPicture(file(5000), 256)).toBeNull();
    expect((await shrinkPicture(file(400_000), 256))?.size).toBe(100);
    expect(drawn.at(-1)!.ctx.canvas).toEqual({ width: 200, height: 200 });
    writes.bytes = 300_000;
    expect(await shrinkPicture(file(400_000), 256)).toBeNull();
  });

  it('keeps the original when the smaller picture is no smaller a file', async () => {
    writes.bytes = 5000;
    expect(await shrinkPicture(file(5000), 256)).toBeNull();
  });

  it('writes a JPEG where the browser cannot write WebP, or a PNG when some of it is see-through', async () => {
    writes.types = ['image/jpeg', 'image/png'];
    expect(await shrinkPicture(file(5000), 256)).toMatchObject({
      name: 'My orc.v2.jpg',
      type: 'image/jpeg',
    });
    writes.alpha = 254;
    expect(await shrinkPicture(file(5000), 256)).toMatchObject({
      name: 'My orc.v2.png',
      type: 'image/png',
    });
  });

  it('does not read a JPEG that takes more passes than the server allows', async () => {
    const jpeg = (passes: number) =>
      file(5000, 'orc.jpg', '\xff\xd8' + '\xff\xda\0\x02..'.repeat(passes));
    expect(await shrinkPicture(jpeg(100), 256)).toMatchObject({ name: 'orc.webp' });
    drawn = [];
    expect(await shrinkPicture(jpeg(101), 256)).toBeNull();
    expect(drawn).toEqual([]);
  });

  it('leaves alone what moves and what the browser cannot read', async () => {
    expect(await shrinkPicture(file(5000, 'dance.gif', 'GIF89a'), 256)).toBeNull();
    picture = { width: 0, height: 0 };
    expect(await shrinkPicture(file(5000), 256)).toBeNull();
  });
});
