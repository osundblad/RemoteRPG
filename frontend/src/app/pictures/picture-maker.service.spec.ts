import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_READ_BYTES } from '../tokens/shrink-picture';
import { mayMove, PictureMaker, SaveFormat } from './picture-maker.service';

/** A canvas that writes the types given, and a PNG for any other, as browsers do. */
function canvasWriting(...types: string[]) {
  return {
    toBlob: vi.fn((done: (blob: Blob) => void, type: string) =>
      done(new Blob(['x'], { type: types.includes(type) ? type : 'image/png' })),
    ),
  } as unknown as HTMLCanvasElement;
}

describe('PictureMaker', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each<[SaveFormat, boolean, boolean, string]>([
    ['auto', true, true, 'jpeg'],
    ['auto', false, true, 'webp'],
    ['auto', false, false, 'png'],
    ['webp', true, true, 'webp'],
    ['webp', true, false, 'jpeg'],
    ['webp', false, false, 'png'],
    ['jpeg', true, true, 'jpeg'],
    ['jpeg', false, true, 'webp'],
    ['png', true, true, 'png'],
  ])('writes %s (opaque: %s, WebP possible: %s) as %s', async (format, opaque, webp, expected) => {
    const canvas = canvasWriting('image/jpeg', ...(webp ? ['image/webp'] : []));
    const blob = await TestBed.inject(PictureMaker).write({ canvas, opaque }, format, 0.7);
    expect(blob.type).toBe(`image/${expected}`);
  });

  /** Lets the page's canvases hold pixels that are as seen as said. */
  function stubCanvas(alpha: number) {
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage,
      getImageData: (_x: number, _y: number, w: number, h: number) => ({
        data: new Uint8ClampedArray(w * h * 4).fill(alpha),
      }),
    } as unknown as never);
    return drawImage;
  }

  it('draws the crop at its size, and says whether it can be seen through', async () => {
    const drawImage = stubCanvas(255);
    const image = document.createElement('img');
    const source = { image, width: 40, height: 30 };
    const crop = { x: 5, y: 6, width: 20, height: 10 };
    const maker = TestBed.inject(PictureMaker);
    const { canvas, opaque } = await maker.draw(source, crop, { width: 10, height: 5 });
    expect([canvas.width, canvas.height, opaque]).toEqual([10, 5, true]);
    expect(drawImage).toHaveBeenCalledExactlyOnceWith(image, 5, 6, 20, 10, 0, 0, 10, 5);
    stubCanvas(100);
    expect((await maker.draw(source, crop, crop)).opaque).toBe(false);
  });

  it('says so when nothing came of it, as where a browser has no canvas that large', async () => {
    stubCanvas(0);
    const source = { image: document.createElement('img'), width: 40, height: 30 };
    const crop = { x: 0, y: 0, width: 40, height: 30 };
    await expect(TestBed.inject(PictureMaker).draw(source, crop, crop)).rejects.toThrow(
      'too large for this browser',
    );
  });

  it('does not read a file that could take all the memory', async () => {
    const file = { size: MAX_READ_BYTES + 1 } as File;
    await expect(TestBed.inject(PictureMaker).open(file)).rejects.toThrow('Too large');
  });

  it('knows pictures that may move by their bytes', () => {
    const bytes = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
    expect(mayMove(bytes('GIF89a'))).toBe(true);
    expect(mayMove(bytes('\x89PNG\r\n\x1a\n\0\0\0\0acTL\0\0\0\0'))).toBe(true);
    expect(mayMove(bytes('\x89PNG\r\n\x1a\n\0\0\0\0IDAT\0\0\0\0'))).toBe(false);
    expect(mayMove(bytes('\xff\xd8\xff'))).toBe(false);
    expect(mayMove(bytes('<svg>'))).toBe(false);
  });
});
