import { Container, Sprite, Texture } from 'pixi.js';
import { decodeSights, FogMask } from '../fog-mask';
import type { RenderState } from './board-api';
import { fogPixels } from './fog-pixels';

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
   * Draws the fog over the board. The explored and unexplored shades come from a small picture with a pixel per
   * fog cell, stretched so the edge between them is soft. The PCs' fields of vision are then cut out exactly along
   * their polygons, so the view ends sharply at the walls instead of fading out a cell short of them. Players get
   * opaque darkness over unexplored areas; the game master sees through it.
   */
  sync(state: RenderState): void {
    const fog = state.fog;
    if (fog === this.fogMask?.fog || (fog === null && this.fogMask === null)) {
      return;
    }
    this.fogSprite?.destroy({ texture: true, textureSource: true });
    this.fogSprite = null;
    this.fogMask = fog ? new FogMask(fog) : null;
    if (!fog || !this.fogMask) {
      return;
    }
    // Fog saved before the exact fields of vision existed has none: then the visible cells are cleared instead.
    const sights = decodeSights(fog.sight);
    const cells = document.createElement('canvas');
    cells.width = fog.cols;
    cells.height = fog.rows;
    const context = cells.getContext('2d');
    if (!context) {
      return;
    }
    const image = context.createImageData(fog.cols, fog.rows);
    image.data.set(fogPixels(fog, this.fogMask, state.isGm, sights.length === 0));
    context.putImageData(image, 0, 0);
    if (sights.length === 0) {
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
    board.drawImage(cells, 0, 0, canvas.width, canvas.height);
    board.globalCompositeOperation = 'destination-out';
    board.scale(scale, scale);
    board.translate(-fog.originX, -fog.originY);
    for (const sight of sights) {
      board.save();
      board.beginPath();
      board.arc(sight.x, sight.y, sight.radius, 0, Math.PI * 2);
      board.clip();
      board.beginPath();
      for (let i = 0; i + 1 < sight.polygon.length; i += 2) {
        board.lineTo(sight.polygon[i], sight.polygon[i + 1]);
      }
      board.closePath();
      board.fill();
      board.restore();
    }
    const texture = Texture.from(canvas, true);
    texture.source.scaleMode = 'linear';
    const sprite = new Sprite(texture);
    sprite.scale.set(1 / scale);
    sprite.position.set(fog.originX, fog.originY);
    this.layer.addChild(sprite);
    this.fogSprite = sprite;
  }

  /** Frees the fog's picture, as the board is destroyed (destroying the app leaves textures alone). */
  destroy(): void {
    this.fogSprite?.destroy({ texture: true, textureSource: true });
    this.fogSprite = null;
  }
}
