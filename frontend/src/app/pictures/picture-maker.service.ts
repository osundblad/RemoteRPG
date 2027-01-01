import { Injectable } from '@angular/core';
import { howMuchIsSeen, isStillPicture, MAX_READ_BYTES } from '../tokens/shrink-picture';
import { decode, DecodedPicture } from '../tokens/token-pictures.service';
import { Box, drawScaled, encoded, makeCanvas, Source } from '../tokens/token-rendering';
import { PictureSize } from './crop';

/** How a picture is saved; {@code auto} takes what suits it: JPEG, or what can be see-through when some of it is. */
export const SAVE_FORMATS = ['auto', 'webp', 'jpeg', 'png'] as const;
export type SaveFormat = (typeof SAVE_FORMATS)[number];

/** A picture opened to work on. */
export interface OpenedPicture {
  readonly source: DecodedPicture;
  /** Whether it may be one that moves: what is saved of it stands still. */
  readonly moves: boolean;
}

/** A crop drawn at the size it is saved in, before it is written as a file. */
export interface DrawnPicture {
  readonly canvas: HTMLCanvasElement;
  /** Whether no part of it is see-through, as a JPEG has to be. */
  readonly opaque: boolean;
}

/** Opens pictures, and draws and writes the parts cut out of them, in the browser: nothing of it reaches the server. */
@Injectable({ providedIn: 'root' })
export class PictureMaker {
  /** The picture in a file; fails when the browser cannot read it, or it is too large to. */
  async open(file: File): Promise<OpenedPicture> {
    if (file.size > MAX_READ_BYTES) {
      throw new Error('Too large a file');
    }
    const source = await decode(file);
    return { source, moves: mayMove(new Uint8Array(await file.arrayBuffer())) };
  }

  /** Draws a part of the picture at a size; fails when the browser has no room for one so large. */
  async draw(source: Source, crop: Box, { width, height }: PictureSize): Promise<DrawnPicture> {
    const { canvas, ctx } = makeCanvas(width, height);
    drawScaled(ctx, source.image, crop, { x: 0, y: 0, width, height });
    const seen = await howMuchIsSeen(ctx, width, height);
    if (seen === 'NONE') {
      throw new Error('There is nothing to see in this part, or it is too large for this browser.');
    }
    return { canvas, opaque: seen === 'ALL' };
  }

  /**
   * Writes what was drawn as a file of the format, or of the nearest the picture and the browser allow: a JPEG has no
   * see-through parts, and some browsers cannot write a WebP. Its type says what it became.
   */
  async write(
    { canvas, opaque }: DrawnPicture,
    format: SaveFormat,
    quality: number,
  ): Promise<Blob> {
    if (format === 'png') {
      return encoded(canvas, 'image/png');
    }
    if (format === 'webp' || !opaque) {
      const blob = await encoded(canvas, 'image/webp', quality);
      if (blob.type === 'image/webp' || !opaque) {
        return blob; // asked for a type it cannot write, a browser writes a PNG
      }
    }
    return encoded(canvas, 'image/jpeg', quality);
  }
}

/** Whether the file may hold a picture that moves: a GIF, or a PNG or WebP that says so. */
export function mayMove(data: Uint8Array): boolean {
  const starts = (...bytes: number[]) => bytes.every((byte, i) => data[i] === byte);
  if (starts(0x47, 0x49, 0x46)) {
    return true;
  }
  return (
    (starts(0x89, 0x50, 0x4e, 0x47) || starts(0x52, 0x49, 0x46, 0x46)) && !isStillPicture(data)
  );
}
