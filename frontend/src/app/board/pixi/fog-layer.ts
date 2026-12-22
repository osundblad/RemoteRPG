import { Container, Sprite, Texture } from 'pixi.js';
import type { Fog, Wall } from '../../core/models';
import { blocksView } from '../../core/walls';
import { decodeSights, FogMask } from '../fog-mask';
import type { RenderState } from './board-api';
import { fogPicture } from './fog-edges';
import { FOG_COLOR, fogAlphas, fogPixels, litPixels } from './fog-pixels';
import { clipToCircle, tracePolygon } from './sight-paths';

/** Longest side, in texture pixels, of the fog picture with the sharp fields of vision cut out. */
const MAX_FOG_TEXTURE = 2048;

/**
 * The fog of war over the board. It only darkens the map; what players must not know (NPC tokens in the dark,
 * unexplored drawings, walls and doors) is never sent to them by the server in the first place.
 */
export class FogLayer {
  readonly layer = new Container();
  private fogMask: FogMask | null = null;
  private fogSprite: Sprite | null = null;
  /** The walls the fog was drawn along. */
  private walls: readonly Wall[] = [];

  constructor() {
    // Under the interactive stage every visible shape catches the pointer; the fog covers the whole board but only
    // draws, so presses go through to the objects and tokens beneath.
    this.layer.eventMode = 'none';
  }

  /** The fog's picture over the board, which the pictures over the tokens get again; null when fog of war is off. */
  get picture(): Sprite | null {
    return this.fogSprite;
  }

  /** What the fog shown says is explored and visible; null when fog of war is off. */
  get mask(): FogMask | null {
    return this.fogMask;
  }

  /**
   * Draws the fog over the board. The explored and unexplored shades come from a small picture of a few pixels per
   * fog cell, the edge between them soft but stopping at the walls (see {@link fogPicture}). The PCs' fields of vision are then cut out exactly along
   * their polygons, so the view ends sharply at the walls instead of fading out a cell short of them. Players get
   * opaque darkness over unexplored areas; the game master sees through it.
   */
  sync(state: RenderState): void {
    const fog = state.fog;
    const walls = state.walls.filter(blocksView);
    if (
      (fog === this.fogMask?.fog && sameWalls(walls, this.walls)) ||
      (fog === null && this.fogMask === null)
    ) {
      return;
    }
    this.walls = walls;
    this.fogSprite?.destroy({ texture: true, textureSource: true });
    this.fogSprite = null;
    this.fogMask = fog ? new FogMask(fog) : null;
    if (!fog || !this.fogMask) {
      return;
    }
    // Fog saved before the exact fields of vision existed has none: then the visible cells are cleared instead.
    const sights = decodeSights(fog.sight);
    const litSights = decodeSights(fog.litSight ?? '');
    const exact = sights.length > 0 || typeof fog.litSight === 'string';
    const cells = document.createElement('canvas');
    cells.width = fog.cols;
    cells.height = fog.rows;
    const context = cells.getContext('2d');
    if (!context) {
      return;
    }
    const image = context.createImageData(fog.cols, fog.rows);
    image.data.set(fogPixels(fog, this.fogMask, state.isGm, !exact));
    context.putImageData(image, 0, 0);
    if (!exact) {
      const texture = Texture.from(cells, true); // not kept in Pixi's global cache
      texture.source.scaleMode = 'linear';
      const sprite = new Sprite(texture);
      sprite.scale.set(fog.cellSize);
      sprite.position.set(fog.originX, fog.originY);
      this.layer.addChild(sprite);
      this.fogSprite = sprite;
      return;
    }

    const width = fog.cols * fog.cellSize;
    const height = fog.rows * fog.cellSize;
    const scale = Math.min(1, MAX_FOG_TEXTURE / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    const board = canvas.getContext('2d');
    if (!board) {
      return;
    }
    board.imageSmoothingEnabled = true;
    board.drawImage(
      this.softCells(fog, state.isGm, walls) ?? cells,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    board.globalCompositeOperation = 'destination-out';
    board.scale(scale, scale);
    board.translate(-fog.originX, -fog.originY);
    for (const sight of sights) {
      board.save();
      clipToCircle(board, sight);
      tracePolygon(board, sight.polygon);
      board.fill();
      board.restore();
    }
    // What is seen because it is lit: the visible cells, within the field of vision.
    const lit = litSights.length ? litCells(fog, this.fogMask) : null;
    if (lit) {
      for (const sight of litSights) {
        board.save();
        clipToCircle(board, sight);
        tracePolygon(board, sight.polygon);
        board.clip();
        board.drawImage(lit, fog.originX, fog.originY, width, height);
        board.restore();
      }
    }
    const texture = Texture.from(canvas, true);
    texture.source.scaleMode = 'linear';
    const sprite = new Sprite(texture);
    sprite.scale.set(1 / scale);
    sprite.position.set(fog.originX, fog.originY);
    this.layer.addChild(sprite);
    this.fogSprite = sprite;
  }

  /**
   * The explored and unexplored shades of the cells, softly blended but not across the walls (see {@link fogPicture}); null
   * without a canvas.
   */
  private softCells(fog: Fog, isGm: boolean, walls: readonly Wall[]): HTMLCanvasElement | null {
    const alphas = fogAlphas(fog, this.fogMask!, isGm, false);
    const picture = fogPicture(fog, alphas, FOG_COLOR, walls);
    const canvas = document.createElement('canvas');
    canvas.width = picture.width;
    canvas.height = picture.height;
    const context = canvas.getContext('2d');
    if (!context) {
      return null;
    }
    const image = context.createImageData(picture.width, picture.height);
    image.data.set(picture.data);
    context.putImageData(image, 0, 0);
    return canvas;
  }

  /** Frees the fog's picture, as the board is destroyed (destroying the app leaves textures alone). */
  destroy(): void {
    this.fogSprite?.destroy({ texture: true, textureSource: true });
    this.fogSprite = null;
  }
}

/** Whether two lists of walls are the same walls, in the same places: then the fog along them is too. */
function sameWalls(a: readonly Wall[], b: readonly Wall[]): boolean {
  return (
    a.length === b.length &&
    a.every((w, i) => {
      const v = b[i];
      return w === v || (w.x1 === v.x1 && w.y1 === v.y1 && w.x2 === v.x2 && w.y2 === v.y2);
    })
  );
}

/** The visible cells and those next to one, opaque on a picture with a pixel per cell; null without a canvas. */
function litCells(fog: Fog, mask: FogMask): HTMLCanvasElement | null {
  const canvas = document.createElement('canvas');
  canvas.width = fog.cols;
  canvas.height = fog.rows;
  const context = canvas.getContext('2d');
  if (!context) {
    return null;
  }
  const image = context.createImageData(fog.cols, fog.rows);
  image.data.set(litPixels(fog, mask));
  context.putImageData(image, 0, 0);
  return canvas;
}
