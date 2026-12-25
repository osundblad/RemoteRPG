import { Container, Sprite, Texture } from 'pixi.js';
import type { Wall } from '../../core/models';
import { blocksView } from '../../core/walls';
import { FogMask } from '../fog-mask';
import type { RenderState } from './board-api';
import { canvasOf, FogPainter, sameWalls } from './fog-edges';
import { FOG_COLOR, fogAlphas } from './fog-pixels';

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
  /** Makes the fog's pictures, each from the one before. */
  private readonly painter = new FogPainter();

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
   * Draws the fog over the board: clear where the PCs see, darker where they have been and darkest elsewhere. It is a
   * picture of a few pixels per fog cell, the edges between the shades soft but stopping at the walls known (see
   * {@link fogPicture}), so the view ends at a wall instead of fading out a cell short of it or beyond it. Players get
   * opaque darkness over unexplored areas; the game master sees through it. Only the cells near those that changed are
   * worked out again (see {@link FogPainter}), and the picture stays when none did.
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
    this.fogMask = fog ? new FogMask(fog) : null;
    if (!fog || !this.fogMask) {
      this.destroy();
      return;
    }
    const alphas = fogAlphas(fog, this.fogMask, state.isGm);
    const { picture, changed } = this.painter.paint(fog, alphas, FOG_COLOR, walls);
    if (!changed && this.fogSprite) {
      return;
    }
    this.fogSprite?.destroy({ texture: true, textureSource: true });
    this.fogSprite = null;
    const canvas = canvasOf(picture);
    if (!canvas) {
      return;
    }
    const texture = Texture.from(canvas, true); // not kept in Pixi's global cache
    texture.source.scaleMode = 'linear';
    const sprite = new Sprite(texture);
    sprite.scale.set(fog.cellSize / picture.perCell);
    sprite.position.set(fog.originX, fog.originY);
    this.layer.addChild(sprite);
    this.fogSprite = sprite;
  }

  /** Frees the fog's picture, as the board is destroyed (destroying the app leaves textures alone). */
  destroy(): void {
    this.fogSprite?.destroy({ texture: true, textureSource: true });
    this.fogSprite = null;
    this.painter.forget();
  }
}
