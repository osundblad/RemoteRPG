import { Injectable } from '@angular/core';
import { drawPart, GeneratorId, PicturePart, PX_PER_SQUARE } from './object-generator';
import { generatorOf, SetItem, specOf } from './objects-archive';

/**
 * How many pixels a square takes in a preview {@code width} × {@code height}: the object fitted with a margin, but never
 * fewer than {@code squares} squares across (when given), halved by each step of {@code zoom}, so a small object shows
 * at its size among the squares.
 */
export function previewScale(
  spec: { width: number; height: number },
  width: number,
  height: number,
  squares: number | undefined,
  zoom = 1,
): number {
  const fewest = squares ? squares / zoom : 0;
  return (
    Math.min(width / Math.max(spec.width, fewest), height / Math.max(spec.height, fewest)) * 0.9
  );
}

/**
 * A part of a plan that a preview shows, rather than the object fitted into it, all in squares: how many it is across,
 * where in the plan its top left corner is, and where the object's middle is.
 */
export interface PreviewFrame {
  squares: number;
  left: number;
  top: number;
  x: number;
  y: number;
}

/** How many pixels of a preview there are for each pixel of its grid's lines. */
const GRID_PIXELS = 360;

/**
 * Draws the generated objects on canvases: the full-size picture, as a PNG for the archive, and a preview fitted into
 * a smaller canvas. A service of its own so the page's tests can stand in for it (jsdom has no canvas).
 */
@Injectable({ providedIn: 'root' })
export class ObjectRenderer {
  /** The generators that have loaded what they draw with. */
  private readonly prepared = new Set<GeneratorId>();
  /** The pictures of the item shown last in a frame, which is moved and zoomed without drawing them again. */
  private framed: { item: SetItem; pictures: HTMLCanvasElement[] } | null = null;

  /**
   * Waits until the item's generator has loaded what it draws with (such as the statue parts' pictures); rejects when
   * it could not. Null when there is nothing to wait for (nothing is needed, or it is loaded already), so a preview
   * is drawn once rather than drawn again after waiting for nothing.
   */
  ready(item: SetItem): Promise<void> | null {
    const generator = generatorOf(item.generator);
    if (!generator.prepare || this.prepared.has(item.generator)) {
      return null;
    }
    return generator.prepare().then(() => {
      this.prepared.add(item.generator);
    });
  }

  /**
   * The item's picture beneath the tokens, or over them ({@code part}), at {@link PX_PER_SQUARE}, on a new canvas;
   * null where the browser cannot draw.
   */
  draw(item: SetItem, part: PicturePart = 'ground'): HTMLCanvasElement | null {
    const spec = specOf(item);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(spec.width * PX_PER_SQUARE);
    canvas.height = Math.round(spec.height * PX_PER_SQUARE);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return null;
    }
    drawPart(generatorOf(item.generator), part, ctx, item.settings, item.seed);
    return canvas;
  }

  /** The item's picture beneath the tokens, or over them ({@code part}), as PNG bytes. */
  async png(item: SetItem, part: PicturePart = 'ground'): Promise<Uint8Array> {
    await this.ready(item);
    const canvas = this.draw(item, part);
    if (!canvas) {
      throw new Error('This browser cannot draw the pictures');
    }
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) {
      throw new Error('Could not make the picture');
    }
    return new Uint8Array(await blob.arrayBuffer());
  }

  /**
   * Draws the item into the preview canvas, fitted and centred, over a grid of the board's squares so its size shows.
   * A darkness, which has no picture, is drawn as the dark disc the board shows; the picture over the tokens, if any,
   * is drawn over the one beneath them. With {@code frame}, that part of its plan is shown instead, the object where it
   * is in it. Returns whether it could draw.
   */
  preview(
    target: HTMLCanvasElement,
    item: SetItem,
    zoom = 1,
    frame: PreviewFrame | null = null,
  ): boolean {
    const ctx = target.getContext('2d');
    if (!ctx) {
      return false;
    }
    const spec = specOf(item);
    const scale = frame
      ? target.width / frame.squares
      : previewScale(
          spec,
          target.width,
          target.height,
          generatorOf(item.generator).previewSquares,
          zoom,
        );
    const left = frame
      ? (frame.x - spec.width / 2 - frame.left) * scale
      : (target.width - spec.width * scale) / 2;
    const top = frame
      ? (frame.y - spec.height / 2 - frame.top) * scale
      : (target.height - spec.height * scale) / 2;
    // The lines of the squares: the plan's, or from the object's corner.
    const gridLeft = frame ? (Math.ceil(frame.left) - frame.left) * scale : left % scale;
    const gridTop = frame ? (Math.ceil(frame.top) - frame.top) * scale : top % scale;
    ctx.clearRect(0, 0, target.width, target.height);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    // A pixel of a preview of 360, as it looks when a larger one is shown smaller.
    ctx.lineWidth = Math.max(1, target.width / GRID_PIXELS);
    for (let x = gridLeft; x < target.width; x += scale) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, target.height);
      ctx.stroke();
    }
    for (let y = gridTop; y < target.height; y += scale) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(target.width, y + 0.5);
      ctx.stroke();
    }
    if (!spec.image && !spec.overhead) {
      ctx.globalAlpha = spec.opacity;
      ctx.fillStyle = spec.color;
      ctx.beginPath();
      ctx.ellipse(
        left + (spec.width * scale) / 2,
        top + (spec.height * scale) / 2,
        (spec.width * scale) / 2,
        (spec.height * scale) / 2,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      ctx.globalAlpha = 1;
      return true;
    }
    const pictures =
      frame && this.framed?.item === item
        ? this.framed.pictures
        : [
            spec.image ? this.draw(item, 'ground') : null,
            spec.overhead ? this.draw(item, 'overhead') : null,
          ].filter((picture) => picture !== null);
    if (frame) {
      this.framed = { item, pictures };
    }
    if (pictures.length === 0) {
      return false;
    }
    ctx.save();
    if (spec.round) {
      // As the board shows a round object: its picture cut to a circle.
      ctx.beginPath();
      ctx.ellipse(
        left + (spec.width * scale) / 2,
        top + (spec.height * scale) / 2,
        (spec.width * scale) / 2,
        (spec.height * scale) / 2,
        0,
        0,
        Math.PI * 2,
      );
      ctx.clip();
    }
    for (const picture of pictures) {
      ctx.drawImage(picture, left, top, spec.width * scale, spec.height * scale);
    }
    ctx.restore();
    return true;
  }
}
