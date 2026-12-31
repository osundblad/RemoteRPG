import { decode } from './token-pictures.service';
import { drawScaled, encoded, makeCanvas, TOKEN_PIXELS, TokenPixels } from './token-rendering';

/** The size pictures uploaded for tokens are made unless the campaign says otherwise. */
export const DEFAULT_TOKEN_PICTURE_SIZE: TokenPixels = 256;
/** A picture no larger than it should be, in pixels, is still written anew when its file is larger than this. */
const HEAVY_BYTES = 300 * 1024;
/** One written anew at the size it had is worth its loss only when it gets at most this share of its file. */
const WORTH_IT = 0.7;
const QUALITY = 0.8;
/** The most passes a JPEG may take to be read here, as many as the server takes; programs write some ten. */
const MAX_PASSES = 100;
/**
 * The most pixels a JPEG may have in all its passes together to be read here: each pass goes over the whole picture
 * while the page waits, a quarter of a second for this many. A photo of 48 million pixels in ten passes is within it.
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

/**
 * How many passes over its picture the JPEG's data may take, counted no further than one more than {@link MAX_PASSES}:
 * the marks one starts with, wherever they stand, so never too few. The picture's own data has none, and what else a
 * file holds has one by chance in some 65,000 bytes.
 */
function passes(data: Uint8Array): number {
  let count = 0;
  for (let at = 1; at < data.length && count <= MAX_PASSES; at++) {
    if (data[at] === 0xda && data[at - 1] === 0xff) {
      count++;
    }
  }
  return count;
}

/**
 * The picture made smaller for a token: its shorter side at most {@code size} pixels, as a token is filled by it, the
 * proportions kept. It is a WebP, or where the browser cannot write that, a JPEG, or a PNG when some of it is
 * see-through. Null when it is to be uploaded as it is: it is small already, is animated, would hardly get smaller, would
 * take too long to read, or the browser cannot read it.
 */
export async function shrinkPicture(file: File, size: TokenPixels): Promise<File | null> {
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    if (!isStillPicture(data)) {
      return null;
    }
    const over = data[0] === 0xff ? passes(data) : 1;
    if (over > MAX_PASSES) {
      return null;
    }
    const source = await decode(file, MAX_PASSED_PIXELS / Math.max(1, over));
    const scale = Math.min(1, size / Math.min(source.width, source.height));
    if (scale === 1 && file.size <= HEAVY_BYTES) {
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
    const extension = blob.type.replace('image/', '').replace('jpeg', 'jpg');
    // The server names the picture after its file, without the extension.
    return new File([blob], `${file.name.replace(/\.[^./\\]*$/, '')}.${extension}`, {
      type: blob.type,
    });
  } catch {
    return null;
  }
}

/** The canvas as a WebP, or else the best the browser can write; asked for a type it cannot, it writes a PNG. */
async function written(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D): Promise<Blob> {
  const first = await encoded(canvas, 'image/webp', QUALITY);
  if (first.type === 'image/webp') {
    return first;
  }
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 255) {
      return first;
    }
  }
  return encoded(canvas, 'image/jpeg', QUALITY);
}
