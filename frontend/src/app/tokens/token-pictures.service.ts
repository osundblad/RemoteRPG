import { Injectable } from '@angular/core';
import { TokenPicture } from './token-batch';
import { Circle, startCircle } from './token-frame';
import { Cut, drawToken, encoded, makeCanvas, Source, TokenLook } from './token-rendering';

/** How many pixels across the small pictures of the list are: sharp on a screen with two pixels to the point. */
const THUMBNAIL_PX = 96;
const PLAIN = { border: 0, borderColor: '' };

/** Decodes pictures and draws tokens of them, in the browser: nothing of it reaches the server. */
@Injectable({ providedIn: 'root' })
export class TokenPictures {
  /** The picture decoded last; only one is kept, as a decoded picture is large. */
  private last: { id: number; source: Promise<Source> } | null = null;
  private webp: Promise<boolean> | null = null;

  /** A picture's size and a small copy of it; fails when the browser cannot read it. */
  async open(blob: Blob): Promise<{ width: number; height: number; thumbnail: string }> {
    const source = await decode(blob);
    const { width, height } = source;
    return { width, height, thumbnail: small(source, startCircle(source)) };
  }

  /** The picture decoded, to draw from. */
  source(picture: TokenPicture): Promise<Source> {
    if (this.last?.id !== picture.id) {
      this.last = { id: picture.id, source: decode(picture.blob) };
    }
    return this.last.source;
  }

  /** A small copy of a token without its border and the color behind it, which the list draws itself. */
  async thumbnail(picture: TokenPicture, circle: Circle): Promise<string> {
    return small(await this.source(picture), circle);
  }

  /** A token as a file's bytes; of the type asked for, or PNG where the browser cannot write that. */
  async token(picture: TokenPicture, cut: Cut, look: TokenLook): Promise<Blob> {
    const { canvas, ctx } = makeCanvas(look.size, look.size);
    drawToken(ctx, await this.source(picture), cut, look.size, look);
    return encoded(canvas, `image/${look.format}`, look.quality);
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

async function decode(blob: Blob): Promise<Source> {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const { naturalWidth: width, naturalHeight: height } = image;
    if (!width || !height) {
      throw new Error('A picture without a size');
    }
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
