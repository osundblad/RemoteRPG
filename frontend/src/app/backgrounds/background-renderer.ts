import { fbm, perlin, warp } from '../objects/noise';
import { smoothstep } from '../objects/math';
import { Material, materialById, Rgb, SQUARE } from './materials';

/** The most squares a generated background can have along each side (5600 pixels). */
export const MAX_BACKGROUND_SQUARES = 80;

/** What a generated background is made of and how big it is. */
export interface BackgroundSettings {
  /** The id of the main material. */
  material: string;
  /** The id of a second material scattered over the main one in patches, or null for none. */
  patch: string | null;
  /** How much of the ground the patches cover, from 0 (none) to 1 (all). */
  patchAmount: number;
  widthSquares: number;
  heightSquares: number;
  /** Any 32-bit number; the same settings and seed always give the same picture. */
  seed: number;
}

/** A picture as RGBA bytes, row by row, the layout of a canvas's ImageData. */
export interface Pixels {
  data: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
}

/** Turns finished pixels into an image file's contents. */
export type Encode = (pixels: Pixels) => Promise<Blob>;

/** Wavelength of the patches, in board pixels: a few squares across. */
const PATCH_SCALE = 320;

/** How much of a pixel is covered by the patch material, from 0 to 1, with soft edges. */
export function patchCover(x: number, y: number, amount: number, seed: number): number {
  if (amount <= 0) {
    return 0;
  }
  if (amount >= 1) {
    return 1;
  }
  const p = warp(x, y, PATCH_SCALE, PATCH_SCALE * 0.15, seed + 501);
  // Large, rounded shapes, with a ragged fringe from the fine noise added at their edges.
  const n = fbm(p.x, p.y, PATCH_SCALE, seed + 503, 3) + perlin(x, y, 9, seed + 505) * 0.04;
  // The fractal noise is roughly normal around 0 with most values within ±0.5.
  const threshold = (0.5 - amount) * 0.9;
  return smoothstep(threshold - 0.05, threshold + 0.05, n);
}

/** The width and height in board pixels of a background. */
export function backgroundSize(settings: BackgroundSettings): { width: number; height: number } {
  return { width: settings.widthSquares * SQUARE, height: settings.heightSquares * SQUARE };
}

/**
 * Renders part of a background into {@code pixels}: {@code columns} by {@code rows} pixels starting at board position
 * (x0, y0), one pixel per {@code step} board pixels (1 for the real picture, more for a small overview). The color of a
 * pixel depends only on its board position, so any part rendered on its own matches the whole picture exactly.
 */
export function renderArea(
  settings: BackgroundSettings,
  pixels: Uint8ClampedArray,
  x0: number,
  y0: number,
  columns: number,
  rows: number,
  step = 1,
  firstRow = 0,
  endRow = rows,
): void {
  const main = materialById(settings.material);
  const patch: Material | null = settings.patch ? materialById(settings.patch) : null;
  const amount = patch ? settings.patchAmount : 0;
  const seed = settings.seed >>> 0;
  const patchSeed = (seed + 0x9e3779b9) >>> 0;
  const color: Rgb = [0, 0, 0];
  const other: Rgb = [0, 0, 0];
  for (let row = firstRow; row < endRow; row++) {
    const y = y0 + row * step;
    let i = row * columns * 4;
    for (let column = 0; column < columns; column++) {
      const x = x0 + column * step;
      const cover = patch ? patchCover(x, y, amount, seed) : 0;
      if (cover < 1) {
        main.pixel(x, y, seed, color);
      }
      if (patch && cover > 0) {
        patch.pixel(x, y, patchSeed, other);
        if (cover >= 1) {
          color[0] = other[0];
          color[1] = other[1];
          color[2] = other[2];
        } else {
          color[0] += (other[0] - color[0]) * cover;
          color[1] += (other[1] - color[1]) * cover;
          color[2] += (other[2] - color[2]) * cover;
        }
      }
      pixels[i] = color[0];
      pixels[i + 1] = color[1];
      pixels[i + 2] = color[2];
      pixels[i + 3] = 255;
      i += 4;
    }
  }
}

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
 * Renders a whole background at the board's 70 pixels per square and encodes it as an image file, in slices (see
 * {@link inSlices}).
 */
export async function generateBackground(
  settings: BackgroundSettings,
  onProgress: (done: number) => void = () => undefined,
  encode: Encode = canvasEncode,
): Promise<File> {
  const { width, height } = backgroundSize(settings);
  const data = new Uint8ClampedArray(width * height * 4);
  await inSlices(
    height,
    (row, end) => renderArea(settings, data, 0, 0, width, height, 1, row, end),
    onProgress,
  );
  const blob = await encode({ data, width, height });
  return new File([blob], backgroundFileName(settings, blob.type), { type: blob.type });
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

/**
 * Draws a preview of a background into a canvas: the left part is the whole map shrunk to fit, the right part a piece
 * at full size so the texture can be judged. Does nothing where there is no canvas (tests).
 */
export function drawPreview(canvas: HTMLCanvasElement, settings: BackgroundSettings): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return;
  }
  const { width, height } = backgroundSize(settings);
  const h = canvas.height;
  const detailWidth = Math.min(Math.floor(canvas.width / 2), width);
  const overviewSpace = canvas.width - detailWidth - 8;
  const step = Math.max(width / overviewSpace, height / h, 1);
  const columns = Math.max(1, Math.floor(width / step));
  const rows = Math.max(1, Math.floor(height / step));
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const overview = ctx.createImageData(columns, rows);
  renderArea(settings, overview.data, 0, 0, columns, rows, step);
  ctx.putImageData(overview, Math.floor((overviewSpace - columns) / 2), Math.floor((h - rows) / 2));

  const detailHeight = Math.min(h, height);
  const detail = ctx.createImageData(detailWidth, detailHeight);
  renderArea(settings, detail.data, 0, 0, detailWidth, detailHeight);
  ctx.putImageData(detail, canvas.width - detailWidth, 0);
}
