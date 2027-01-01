import { Injectable } from '@angular/core';
import { PictureFile, TokenPicture } from './token-batch';
import { credited } from './token-credit';
import { Circle, startCircle } from './token-frame';
import { Cut, drawToken, encoded, makeCanvas, Source, TokenLook } from './token-rendering';

/** The most pixels a picture may be wide or high, as on the server: a small file can hold a picture of any size. */
const MAX_SIDE = 16_384;
/** The most pixels a picture may have in all: decoded, each takes four bytes. */
export const MAX_PIXELS = 100_000_000;
/** How many pixels across the small pictures of the list are: sharp on a screen with two pixels to the point. */
const THUMBNAIL_PX = 96;
/** The picture the page starts with, and the circle on the face in it. */
const EXAMPLE_URL = '/token-example.jpg';
const EXAMPLE_START: Circle = { x: 490, y: 640, r: 195 };
const PLAIN = { border: 0, borderColor: '' };

/** Decodes pictures and draws tokens of them, in the browser: nothing of it reaches the server. */
@Injectable({ providedIn: 'root' })
export class TokenPictures {
  /**
   * The picture decoded last; only one is kept, as a decoded picture is large. It is known by its bytes: ids start over
   * each time the page is opened.
   */
  private last: { blob: Blob; source: Promise<Source> } | null = null;
  private webp: Promise<boolean> | null = null;

  /** A picture's size and a small copy of it; fails when the browser cannot read it. */
  async open(blob: Blob): Promise<{ width: number; height: number; thumbnail: string }> {
    const source = await decode(blob);
    const { width, height } = source;
    return { width, height, thumbnail: small(source, startCircle(source)) };
  }

  /** The picture to try the tools on, one of the app's own files. */
  async example(): Promise<PictureFile> {
    const response = await fetch(EXAMPLE_URL);
    if (!response.ok) {
      throw new Error('No example');
    }
    const blob = await response.blob();
    return { ...(await this.open(blob)), name: 'wizard', blob, start: EXAMPLE_START };
  }

  /** The picture decoded, to draw from. */
  source(picture: TokenPicture): Promise<Source> {
    if (this.last?.blob !== picture.blob) {
      this.last = { blob: picture.blob, source: decode(picture.blob) };
    }
    return this.last.source;
  }

  /** Lets go of the picture decoded last: the page is left. */
  forget(): void {
    this.last = null;
  }

  /** A small copy of a token without its border and the color behind it, which the list draws itself. */
  async thumbnail(picture: TokenPicture, circle: Circle): Promise<string> {
    return small(await this.source(picture), circle);
  }

  /** A token as a file's bytes, which say where it was made; of the type asked for, or PNG where the browser cannot. */
  async token(picture: TokenPicture, cut: Cut, look: TokenLook): Promise<Blob> {
    const { canvas, ctx } = makeCanvas(look.size, look.size);
    drawToken(ctx, await this.source(picture), cut, look.size, look);
    return credited(await encoded(canvas, `image/${look.format}`, look.quality));
  }

  /** Whether the browser can write WebP pictures; asked for another type, a canvas writes PNG. */
  writesWebp(): Promise<boolean> {
    this.webp ??= (async () => {
      try {
        return (await encoded(makeCanvas(1, 1).canvas, 'image/webp')).type === 'image/webp';
      } catch {
        return false;
      }
    })();
    return this.webp;
  }
}

/** A picture decoded, which can be shown on a page as well as drawn from. */
export interface DecodedPicture extends Source {
  readonly image: HTMLImageElement;
}

/** The picture decoded, to draw from; fails when the browser cannot read it, or it is too large to. */
export async function decode(blob: Blob): Promise<DecodedPicture> {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('Not a picture'));
      image.src = url;
    });
    // Known once it is loaded, before its pixels are made.
    const { naturalWidth: width, naturalHeight: height } = image;
    if (!width || !height || Math.max(width, height) > MAX_SIDE || width * height > MAX_PIXELS) {
      throw new Error('A picture without a size, or too large');
    }
    await image.decode();
    return { image, width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function small(source: Source, circle: Circle): string {
  const { canvas, ctx } = makeCanvas(THUMBNAIL_PX, THUMBNAIL_PX);
  drawToken(ctx, source, { circle, behind: null }, THUMBNAIL_PX, PLAIN);
  return canvas.toDataURL('image/png');
}
