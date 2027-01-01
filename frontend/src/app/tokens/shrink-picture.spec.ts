import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordingContext, RecordingContext } from '../../testing/recording-context';
import { jpegOf } from '../../testing/jpeg';
import {
  MAX_READ_BYTES,
  isStillPicture,
  lightenPicture,
  shrinkPicture,
  tokenPictureSize,
} from './shrink-picture';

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
  /** How many times a picture's pixels were made of its file. */
  let pixelsMade: number;
  /** The size of the picture read, and what the browser writes: how large, of which types, how see-through. */
  let picture: { width: number; height: number };
  let writes: { bytes: number; types: string[]; alpha: number; firstAlpha: number };
  /** The parts of the canvas whose pixels were looked at: x, y, width and height. */
  let looked: number[][];

  const file = (size: number, name = 'My orc.v2.png', start = STILL_PNG) =>
    new File([bytes(start.padEnd(size, 'x'))], name, { type: 'image/png' });

  beforeEach(() => {
    drawn = [];
    pixelsMade = 0;
    picture = { width: 2000, height: 1000 };
    looked = [];
    writes = {
      bytes: 100,
      types: ['image/webp', 'image/jpeg', 'image/png'],
      alpha: 255,
      firstAlpha: 255,
    };
    vi.stubGlobal(
      'Image',
      class {
        onload: (() => void) | null = null;
        naturalWidth = picture.width;
        naturalHeight = picture.height;
        set src(_url: string) {
          queueMicrotask(() => this.onload?.());
        }
        decode = async () => {
          pixelsMade++;
        };
      },
    );
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      const made = recordingContext(this.width, this.height);
      (made.ctx as unknown as Record<string, unknown>)['getImageData'] = (...box: number[]) => {
        looked.push(box);
        return { data: new Uint8ClampedArray([0, 0, 0, writes.firstAlpha, 0, 0, 0, writes.alpha]) };
      };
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

  describe('of a JPEG in many passes', () => {
    it.each([
      [100, 2500, 2000, true],
      [100, 2500, 2001, false],
      [101, 300, 300, false],
      [10, 8000, 6000, true],
      [1, 10_000, 10_000, true],
      [1, 10_001, 10_000, false],
    ])('%i passes over %i x %i pixels: read %s', async (passes, width, height, read) => {
      // The browser may tell of a smaller picture than the one it reads.
      picture = { width: 960, height: 960 };
      const given = new File([jpegOf({ width, height, passes })], 'orc.jpg');
      Object.defineProperty(given, 'size', { value: 5000 });
      const small = await shrinkPicture(given, 256);
      expect(small?.name).toBe(read ? 'orc.webp' : undefined);
      expect(pixelsMade).toBe(read ? 1 : 0);
    });

    it('has the browser read the first picture alone', async () => {
      const first = jpegOf({ width: 400, height: 400, passes: 1 });
      const second = jpegOf({ width: 16_000, height: 16_000, passes: 100 });
      await shrinkPicture(new File([first, second], 'orc.jpg'), 256);
      const [read] = vi.mocked(URL.createObjectURL).mock.calls[0] as [Blob];
      expect(new Uint8Array(await read.arrayBuffer())).toEqual(first);
    });

    it('reads none without a size', async () => {
      expect(await shrinkPicture(file(5000, 'orc.jpg', '\xff\xd8'), 256)).toBeNull();
      expect(pixelsMade).toBe(0);
    });
  });

  describe('lightenPicture', () => {
    it('writes a large picture as a JPEG with as many pixels', async () => {
      const light = await lightenPicture(file(5000), 4999);
      expect(light).toMatchObject({ name: 'My orc.v2.jpg', type: 'image/jpeg', size: 100 });
      expect(drawn).toHaveLength(1);
      expect(drawn[0].ctx.canvas).toEqual({ width: 2000, height: 1000 });
    });

    it('does not read one so large that it could take all the memory', async () => {
      const sized = (size: number) => Object.defineProperty(file(5000), 'size', { value: size });
      const huge = sized(MAX_READ_BYTES + 1);
      const reading = vi.spyOn(huge, 'arrayBuffer');
      expect(await lightenPicture(huge, 1)).toBeNull();
      expect(reading).not.toHaveBeenCalled();
      expect(await lightenPicture(sized(MAX_READ_BYTES), 1)).not.toBeNull();
    });

    it('does not even read one that is not large', async () => {
      expect(await lightenPicture(file(5000), 5000)).toBeNull();
      expect(pixelsMade).toBe(0);
    });

    it('writes one that is partly see-through as a WebP, or leaves it where the browser cannot', async () => {
      writes.alpha = 254;
      expect(await lightenPicture(file(5000), 1)).toMatchObject({
        name: 'My orc.v2.webp',
        type: 'image/webp',
      });
      writes.types = ['image/jpeg', 'image/png'];
      expect(await lightenPicture(file(5000), 1)).toBeNull();
    });

    it('leaves one of which nothing got on the canvas', async () => {
      writes.alpha = 0;
      writes.firstAlpha = 0;
      expect(await lightenPicture(file(5000), 1)).toBeNull();
    });

    it('looks at a large one some rows at a time, to the last', async () => {
      picture = { width: 8000, height: 1100 };
      await lightenPicture(file(5000), 1);
      const looks = looked.map(([, y, , rows]) => [y, rows]);
      expect(looks).toEqual([
        [0, 500],
        [500, 500],
        [1000, 100],
      ]);
    });

    it('leaves one that would hardly get smaller, and what moves', async () => {
      writes.bytes = 3500;
      expect(await lightenPicture(file(5000), 1)).toBeNull();
      writes.bytes = 3499;
      expect(await lightenPicture(file(5000), 1)).not.toBeNull();
      expect(await lightenPicture(file(5000, 'dance.gif', 'GIF89a'), 1)).toBeNull();
    });

    it('has the browser read the first picture of a JPEG alone, and no look for what is see-through', async () => {
      const first = jpegOf({ width: 400, height: 400, passes: 1 });
      const given = new File([first, jpegOf({ width: 9, height: 9, passes: 1 })], 'orc.jpg');
      Object.defineProperty(given, 'size', { value: 5000 });
      expect((await lightenPicture(given, 1))?.name).toBe('orc.jpg');
      const [read] = vi.mocked(URL.createObjectURL).mock.calls[0] as [Blob];
      expect(new Uint8Array(await read.arrayBuffer())).toEqual(first);
      expect(looked).toEqual([]);
    });
  });

  it('leaves alone what moves and what the browser cannot read', async () => {
    expect(await shrinkPicture(file(5000, 'dance.gif', 'GIF89a'), 256)).toBeNull();
    picture = { width: 0, height: 0 };
    expect(await shrinkPicture(file(5000), 256)).toBeNull();
  });
});
