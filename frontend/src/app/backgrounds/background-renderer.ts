import { BackgroundDesign } from './design';
import { compileDesign } from './feature-field';
import { renderDesign } from './design-renderer';
import { backgroundSize, BackgroundSettings } from './settings';

export { MAX_BACKGROUND_SQUARES, backgroundSize } from './settings';
export type { BackgroundSettings } from './settings';

/** A picture as RGBA bytes, row by row, the layout of a canvas's ImageData. */
export interface Pixels {
  data: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
}

/** Turns finished pixels into an image file's contents. */
export type Encode = (pixels: Pixels) => Promise<Blob>;

/** Gives the browser a moment to paint and handle input between bands of rows. */
const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** About how long to render before pausing, in milliseconds. */
const SLICE_MS = 40;

/**
 * Renders {@code height} rows a band at a time and pauses between bands, so the page stays responsive;
 * {@code onProgress} gets the part done, from 0 to 1.
 */
export async function inSlices(
  height: number,
  renderRows: (row: number, end: number) => void,
  onProgress: (done: number) => void = () => undefined,
): Promise<void> {
  let row = 0;
  while (row < height) {
    const started = performance.now();
    while (row < height && performance.now() - started < SLICE_MS) {
      const end = Math.min(row + 8, height);
      renderRows(row, end);
      row = end;
    }
    onProgress(row / height);
    await pause();
  }
}

/** The file name of a background: its materials and seed, e.g. "grass-and-dirt-48213.webp". */
export function backgroundFileName(settings: BackgroundSettings, type: string): string {
  const extension = type === 'image/webp' ? 'webp' : type === 'image/png' ? 'png' : 'jpg';
  const parts = [settings.material];
  if (settings.patch && settings.patchAmount > 0) {
    parts.push('and', settings.patch);
  }
  return `${parts.join('-')}-${settings.seed >>> 0}.${extension}`;
}

/**
 * Renders a whole background, its ground and features, at the board's 70 pixels per square and encodes it as an image
 * file, in slices (see {@link inSlices}).
 */
export async function generateBackground(
  design: BackgroundDesign,
  onProgress: (done: number) => void = () => undefined,
  encode: Encode = canvasEncode,
): Promise<File> {
  const { width, height } = backgroundSize(design.base);
  const compiled = compileDesign(design);
  const data = new Uint8ClampedArray(width * height * 4);
  await inSlices(
    height,
    (row, end) => renderDesign(compiled, data, 0, 0, width, height, 1, row, end),
    onProgress,
  );
  const blob = await encode({ data, width, height });
  return new File([blob], backgroundFileName(design.base, blob.type), { type: blob.type });
}

/** Encodes pixels through a canvas: WebP where the browser can write it, else JPEG (both much smaller than PNG). */
export async function canvasEncode(pixels: Pixels): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = pixels.width;
  canvas.height = pixels.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('This browser cannot draw the background.');
  }
  ctx.putImageData(new ImageData(pixels.data, pixels.width, pixels.height), 0, 0);
  const encoded = (type: string) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9));
  const webp = await encoded('image/webp');
  if (webp?.type === 'image/webp') {
    return webp;
  }
  const jpeg = await encoded('image/jpeg');
  if (!jpeg) {
    throw new Error('The background is too large for this browser.');
  }
  return jpeg;
}
