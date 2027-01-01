import { firstPicture, JpegPicture } from './jpeg-parts';
import { decode, DecodedPicture, MAX_PIXELS } from './token-pictures.service';
import { drawScaled, encoded, makeCanvas, TOKEN_PIXELS, TokenPixels } from './token-rendering';

/** The size pictures uploaded for tokens are made unless the campaign says otherwise. */
export const DEFAULT_TOKEN_PICTURE_SIZE: TokenPixels = 256;
/** A picture no larger than it should be, in pixels, is still written anew when its file is larger than this. */
export const HEAVY_TOKEN_BYTES = 300 * 1024;
/** One written anew at the size it had is worth its loss only when it gets at most this share of its file. */
const WORTH_IT = 0.7;
/** The quality of a token's picture, which is mostly looked at small. */
export const TOKEN_QUALITY = 0.8;
/** The quality of a picture that keeps its pixels, which is looked at closely: as the server's own small copies. */
const FULL_SIZE_QUALITY = 0.85;
/** A larger file is not read at all: it could take all the memory the page has. */
export const MAX_READ_BYTES = 200 * 1024 * 1024;
/** How many pixels are looked at before the page gets its turn. */
const PIXELS_AT_A_TIME = 4_000_000;
/** The most passes a JPEG may take to be read here, as many as the server takes; programs write some ten. */
const MAX_PASSES = 100;
/**
 * The most pixels a JPEG may have in all its passes together to be read here: each pass goes over the whole picture
 * while the page waits, a quarter to two thirds of a second for this many. A photo of 48 million pixels in ten passes
 * is within it.
 */
const MAX_PASSED_PIXELS = 500_000_000;

/** The campaign's size for token pictures: one of those there are, or the default. */
export function tokenPictureSize(size: number | null | undefined): TokenPixels {
  return TOKEN_PIXELS.find((s) => s === size) ?? DEFAULT_TOKEN_PICTURE_SIZE;
}

/**
 * Whether the file is a PNG, JPEG or WebP that stands still, by its bytes: an animated one would lose its movement (and
 * a GIF, which mostly is, counts as one), and anything else is for the server to refuse.
 */
export function isStillPicture(data: Uint8Array): boolean {
  const text = (at: number, length: number) =>
    String.fromCharCode(...data.subarray(at, at + length));
  if (data[0] === 0xff && data[1] === 0xd8) {
    return true;
  }
  if (text(0, 4) === 'RIFF' && text(8, 4) === 'WEBP') {
    // Only the extended kind can be animated: a bit of its first part says so.
    return text(12, 4) !== 'VP8X' || (data[20] & 0x02) === 0;
  }
  if (text(0, 8) !== '\x89PNG\r\n\x1a\n') {
    return false;
  }
  // An animated PNG says so in a part of its own, before the picture's data.
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  for (let at = 8; at + 8 <= data.length; at += 12 + view.getUint32(at)) {
    const part = text(at + 4, 4);
    if (part === 'acTL') {
      return false;
    }
    if (part === 'IDAT') {
      break;
    }
  }
  return true;
}

/** Whether the JPEG is quick enough to read on the page. */
function isQuickToRead({ width, height, passes }: JpegPicture): boolean {
  return (
    passes <= MAX_PASSES &&
    width * height <= Math.min(MAX_PIXELS, MAX_PASSED_PIXELS / Math.max(1, passes))
  );
}

/**
 * The picture made smaller for a token: its shorter side at most {@code size} pixels, as a token is filled by it, the
 * proportions kept. It is a WebP, or where the browser cannot write that, a JPEG, or a PNG when some of it is
 * see-through. Null when it is to be uploaded as it is: it is small already, is animated, would hardly get smaller,
 * would take too long to read, or the browser cannot read it.
 */
export async function shrinkPicture(file: File, size: TokenPixels): Promise<File | null> {
  try {
    const source = (await read(file))?.source;
    if (!source) {
      return null;
    }
    const scale = Math.min(1, size / Math.min(source.width, source.height));
    if (scale === 1 && file.size <= HEAVY_TOKEN_BYTES) {
      return null;
    }
    const width = Math.round(source.width * scale);
    const height = Math.round(source.height * scale);
    const { canvas, ctx } = makeCanvas(width, height);
    drawScaled(
      ctx,
      source.image,
      { x: 0, y: 0, width: source.width, height: source.height },
      { x: 0, y: 0, width, height },
    );
    const blob = await written(canvas, ctx);
    if (blob.size >= file.size * (scale === 1 ? WORTH_IT : 1)) {
      return null;
    }
    return named(blob, file);
  } catch {
    return null;
  }
}

/**
 * The picture with as many pixels as it has, in a smaller file, when its own is larger than {@code large} bytes: a JPEG,
 * of which the server makes the small copies for lists, or a WebP when some of it is see-through. Null when it is to be
 * uploaded as it is: it is not large, is animated, would hardly get smaller, would take too long to read, or the browser
 * cannot read it or write it so.
 */
export async function lightenPicture(file: File, large: number): Promise<File | null> {
  if (file.size <= large) {
    return null;
  }
  try {
    const picture = await read(file);
    if (!picture) {
      return null;
    }
    const { image, width, height } = picture.source;
    const { canvas, ctx } = makeCanvas(width, height);
    ctx.drawImage(image, 0, 0);
    const seen = picture.isJpeg ? 'ALL' : await howMuchIsSeen(ctx, width, height);
    if (seen === 'NONE') {
      return null; // the browser has no canvas this large, or there was nothing to see
    }
    const type = seen === 'ALL' ? 'image/jpeg' : 'image/webp';
    const blob = await encoded(canvas, type, FULL_SIZE_QUALITY);
    return blob.type === type && blob.size < file.size * WORTH_IT ? named(blob, file) : null;
  } catch {
    return null;
  }
}

/** The picture of a file, to work on; null when it is animated, or cannot be read or would take too long to. */
export async function readStillPicture(file: File): Promise<DecodedPicture | null> {
  try {
    return (await read(file))?.source ?? null;
  } catch {
    return null;
  }
}

/** The picture of a file that is to be written anew; null when it is animated, or too large or slow to read. */
async function read(file: File): Promise<{ source: DecodedPicture; isJpeg: boolean } | null> {
  if (file.size > MAX_READ_BYTES) {
    return null;
  }
  const data = new Uint8Array(await file.arrayBuffer());
  if (!isStillPicture(data)) {
    return null;
  }
  const isJpeg = data[0] === 0xff;
  const jpeg = isJpeg ? firstPicture(data) : null;
  if (isJpeg && (!jpeg || !isQuickToRead(jpeg))) {
    return null;
  }
  const source = await decode(jpeg ? new Blob([...jpeg.parts], { type: 'image/jpeg' }) : file);
  return { source, isJpeg };
}

/** What was written, named as the file it was made of: the server names the picture so, without the extension. */
export function named(blob: Blob, file: File): File {
  const extension = blob.type.replace('image/', '').replace('jpeg', 'jpg');
  return new File([blob], `${file.name.replace(/\.[^./\\]*$/, '')}.${extension}`, {
    type: blob.type,
  });
}

/**
 * Whether all of the canvas is seen, some of it is see-through, or nothing is on it. It is read some rows at a time, as
 * the pixels of a large map take hundreds of megabytes, and the page gets its turn in between.
 */
export async function howMuchIsSeen(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): Promise<'ALL' | 'SOME' | 'NONE'> {
  const rows = Math.max(1, Math.floor(PIXELS_AT_A_TIME / width));
  let seen = false;
  let through = false;
  for (let y = 0; y < height; y += rows) {
    const { data } = ctx.getImageData(0, y, width, Math.min(rows, height - y));
    for (let i = 3; i < data.length; i += 4) {
      seen ||= data[i] > 0;
      through ||= data[i] < 255;
      if (seen && through) {
        return 'SOME';
      }
    }
    await new Promise((resolve) => setTimeout(resolve));
  }
  return seen ? 'ALL' : 'NONE';
}

/** The canvas as a WebP, or else the best the browser can write; asked for a type it cannot, it writes a PNG. */
async function written(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D): Promise<Blob> {
  const first = await encoded(canvas, 'image/webp', TOKEN_QUALITY);
  if (first.type === 'image/webp') {
    return first;
  }
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 255) {
      return first;
    }
  }
  return encoded(canvas, 'image/jpeg', TOKEN_QUALITY);
}
