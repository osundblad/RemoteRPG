import type { Point } from '../core/point';
import { Circle } from './token-frame';

/** The sizes a token can be made in, in pixels across. */
export const TOKEN_PIXELS = [128, 256, 512] as const;
export type TokenPixels = (typeof TOKEN_PIXELS)[number];

/** The widest border, as a share of the token's width. */
export const MAX_BORDER = 0.25;

/**
 * What is cut out of a picture for one token: the circle, and the color behind the picture, where it is see-through or
 * does not reach; null leaves that see-through.
 */
export interface Cut {
  readonly circle: Circle;
  readonly behind: string | null;
}

/** How the tokens are made, all of them alike. */
export interface TokenLook {
  /** Pixels across. */
  readonly size: TokenPixels;
  /** The border's width as a share of the token's, so that it looks the same in every size; 0 for none. */
  readonly border: number;
  readonly borderColor: string;
  readonly format: 'webp' | 'png';
  /** 0 to 1; WebP only. */
  readonly quality: number;
}

/** A thin gray border: 7 pixels of 256. */
export const DEFAULT_LOOK: TokenLook = {
  size: 256,
  border: 7 / 256,
  borderColor: '#81838a',
  format: 'webp',
  quality: 0.8,
};

/** A picture to draw from, with its size. */
export interface Source {
  readonly image: CanvasImageSource;
  readonly width: number;
  readonly height: number;
}

/** Makes a canvas of a size with its context. */
export function makeCanvas(
  width: number,
  height: number,
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('This browser cannot draw the picture.');
  }
  ctx.imageSmoothingQuality = 'high';
  return { canvas, ctx };
}

/** A rectangle of a picture or a canvas. */
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Draws a part of the picture ({@code from}) into a part of {@code ctx} ({@code to}, in the same proportions). A part
 * much larger than that is halved until it is not: drawn small at once, a browser may skip most of its pixels, and fine
 * lines turn jagged.
 */
export function drawScaled(
  ctx: CanvasRenderingContext2D,
  picture: CanvasImageSource,
  from: Box,
  to: Box,
): void {
  let image = picture;
  let [x, y, w, h] = [from.x, from.y, from.width, from.height];
  while (w > 2 * to.width && w > 2 && h > 2) {
    const [halfW, halfH] = [Math.ceil(w / 2), Math.ceil(h / 2)];
    const half = makeCanvas(halfW, halfH);
    half.ctx.drawImage(image, x, y, w, h, 0, 0, halfW, halfH);
    image = half.canvas;
    [x, y, w, h] = [0, 0, halfW, halfH];
  }
  ctx.drawImage(image, x, y, w, h, to.x, to.y, to.width, to.height);
}

/** Draws the part of the picture in the circle over the whole of {@code ctx}, {@code size} pixels across. */
function drawPart(ctx: CanvasRenderingContext2D, source: Source, circle: Circle, size: number) {
  // The square round the circle, as far as there is picture in it.
  const left = Math.max(0, circle.x - circle.r);
  const top = Math.max(0, circle.y - circle.r);
  const width = Math.min(source.width, circle.x + circle.r) - left;
  const height = Math.min(source.height, circle.y + circle.r) - top;
  if (width <= 0 || height <= 0) {
    return;
  }
  const scale = size / (2 * circle.r);
  drawScaled(
    ctx,
    source.image,
    { x: left, y: top, width, height },
    {
      x: (left - circle.x + circle.r) * scale,
      y: (top - circle.y + circle.r) * scale,
      width: width * scale,
      height: height * scale,
    },
  );
}

/** Draws a token, {@code size} pixels across: what is behind the picture, the picture in its circle, the border. */
export function drawToken(
  ctx: CanvasRenderingContext2D,
  source: Source,
  { circle, behind }: Cut,
  size: number,
  look: Pick<TokenLook, 'border' | 'borderColor'>,
): void {
  const middle = size / 2;
  const border = look.border * size;
  ctx.save();
  ctx.beginPath();
  // Under the middle of the border, so that nothing shines through between the two.
  ctx.arc(middle, middle, middle - border / 2, 0, 2 * Math.PI);
  ctx.clip();
  if (behind) {
    ctx.fillStyle = behind;
    ctx.fillRect(0, 0, size, size);
  }
  drawPart(ctx, source, circle, size);
  ctx.restore();
  if (border > 0) {
    ctx.beginPath();
    ctx.arc(middle, middle, middle - border / 2, 0, 2 * Math.PI);
    ctx.lineWidth = border;
    ctx.strokeStyle = look.borderColor;
    ctx.stroke();
  }
}

/** How many of a picture's pixels across a color is taken from: one alone may be off in a JPEG. */
const SAMPLE = 3;

/**
 * The picture's color at a point of it, as #rrggbb: the average of the pixels round it that are not see-through; null
 * beside the picture, or where it is see-through.
 */
export function colorAt(source: Source, at: Point): string | null {
  const [x, y] = [Math.floor(at.x), Math.floor(at.y)];
  if (x < 0 || y < 0 || x >= source.width || y >= source.height) {
    return null;
  }
  const { ctx } = makeCanvas(SAMPLE, SAMPLE);
  ctx.drawImage(source.image, 1 - x, 1 - y, source.width, source.height);
  const { data } = ctx.getImageData(0, 0, SAMPLE, SAMPLE);
  const sum = [0, 0, 0];
  let seen = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] >= 128) {
      sum.forEach((_, part) => (sum[part] += data[i + part]));
      seen++;
    }
  }
  return seen
    ? '#' +
        sum
          .map((part) =>
            Math.round(part / seen)
              .toString(16)
              .padStart(2, '0'),
          )
          .join('')
    : null;
}

/** The canvas as a picture file of the type, or of the one the browser writes instead (PNG). */
export function encoded(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('This browser cannot save the picture.'))),
      type,
      quality,
    ),
  );
}

/** The extension of a token's file, by what was written. */
export function extensionOf(blob: Blob): string {
  return blob.type === 'image/webp' ? 'webp' : 'png';
}
