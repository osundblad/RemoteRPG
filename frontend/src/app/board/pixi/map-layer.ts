import { Container, Graphics, Sprite } from 'pixi.js';
import { parseColor } from '../geometry';
import type { RenderState } from './board-api';
import { BoardContext, GRID_SIZE } from './board-context';
import { PencilSheet, polylines } from './pencil';
import { edgeSeed, MapRect, sketchedGrid } from './sketched-grid';

/** The width of the pencil grid's lines where the pencil presses hardest, in screen pixels. */
const PENCIL_GRID_WIDTH = 1.2;

/**
 * The bottom of the board: its background color, the map picture and the floors on it (cut off at the edge of the board,
 * so they never show outside the fog) and the square grid over them.
 */
export class MapLayer {
  readonly backdrop = new Graphics();
  /** What cuts the ground off at the edge of the board, so it never shows outside the fog. */
  readonly mapMask = new Graphics();
  readonly picture = new Container();
  /** The picture and, over it, the floors: both end at the edge of the board. */
  readonly ground = new Container();
  readonly grid = new Graphics();

  /** Zoom the grid lines were drawn for. */
  private gridScale = 0;
  private gridColor = '#ffffff';
  private backgroundColor = '#2b2d36';
  private gridOpacity = 0.5;
  private mapUrl: string | null = null;
  private mapRequest = 0;
  /** The URL of the map picture on the board now: the one texture let go when another picture replaces it. */
  private shownMapUrl: string | null = null;
  private destroyed = false;

  constructor(private readonly board: BoardContext) {
    this.ground.addChild(this.picture);
  }

  /** Shows the background, the grid and the picture of the state. */
  sync(state: RenderState): void {
    this.setBackgroundColor(state.backgroundColor);
    this.grid.visible = state.showGrid;
    this.setGridColor(state.gridColor);
    this.setGridOpacity(state.gridOpacity);
    this.picture.scale.set(state.imageScale);
    this.picture.position.set(state.imageOffsetX, state.imageOffsetY);
    this.syncMap(state);
  }

  /** The natural size of the picture shown, in pixels; null while there is none. */
  pictureSize(): { width: number; height: number } | null {
    const picture = this.picture.children[0];
    return picture instanceof Sprite
      ? { width: picture.texture.width, height: picture.texture.height }
      : null;
  }

  /** Draws the board's background and the picture's mask for the board's extent, and the grid over it. */
  drawBackground(): void {
    const { x, y, width, height } = this.board.view.board;
    this.backdrop.clear().rect(x, y, width, height).fill(parseColor(this.backgroundColor).color);
    this.mapMask.clear().rect(x, y, width, height).fill(0xffffff);
    this.ground.mask = this.mapMask;
    this.gridScale = 0;
    this.drawGrid();
  }

  /**
   * Draws the grid in the chosen color with a contrasting outline (dark for light colors, light for dark ones), so
   * it shows on any map. The widths are in screen pixels: the grid is redrawn when the zoom changes so the lines
   * never fade away or get fat.
   */
  drawGrid(): void {
    const scale = this.board.view.scale;
    this.updateGridAlpha();
    if (scale === this.gridScale) {
      return;
    }
    this.gridScale = scale;
    const lines = (): void => {
      const { x: left, y: top, width, height } = this.board.view.board;
      for (let x = left; x <= left + width; x += GRID_SIZE) {
        this.grid.moveTo(x, top).lineTo(x, top + height);
      }
      for (let y = top; y <= top + height; y += GRID_SIZE) {
        this.grid.moveTo(left, y).lineTo(left + width, y);
      }
    };
    this.grid.clear();
    lines();
    const { color } = parseColor(this.gridColor);
    const luminance =
      (0.299 * ((color >> 16) & 0xff) + 0.587 * ((color >> 8) & 0xff) + 0.114 * (color & 0xff)) /
      255;
    this.grid.stroke({
      width: 3 / scale,
      color: luminance > 0.5 ? 0x000000 : 0xffffff,
      alpha: 0.35,
    });
    lines();
    this.grid.stroke({ width: 1 / scale, color, alpha: 0.7 });
  }

  /**
   * The grid over the part of the board in {@code area} as if drawn by hand in pencil, for a picture of the board:
   * Rough.js's sketchy edges (see {@link sketchedGrid}) drawn by a pencil on a sheet the size of the picture, with
   * {@code pixels} of it to a map pixel (the zoom times the screen's resolution), in the grid's color and as strong as
   * the grid shows now. Placed just over the grid, under everything else. Whoever asked for it destroys it, with its
   * texture.
   */
  sketchGrid(area: MapRect, pixels: number): Sprite {
    // The area comes from the screen through the view's transform: a width of 500.0000001 is 500.
    const size = (length: number) => Math.max(1, Math.ceil(length * pixels - 1e-6));
    const sheet = new PencilSheet(size(area.width), size(area.height));
    const width = (PENCIL_GRID_WIDTH * pixels) / this.board.view.scale;
    for (const line of polylines(sketchedGrid(this.board.view.board, area))) {
      const onSheet = line.map((v, k) => (v - (k % 2 === 0 ? area.x : area.y)) * pixels);
      // Seeded by where the stroke starts on the map, so it presses alike in every picture.
      sheet.stroke(onSheet, { width, seed: edgeSeed(line.slice(0, 4)) });
    }
    const sketch = new Sprite(sheet.texture(parseColor(this.gridColor).color));
    sketch.position.set(area.x, area.y);
    sketch.scale.set(1 / pixels);
    sketch.alpha = this.grid.alpha;
    const parent = this.grid.parent;
    parent?.addChildAt(sketch, parent.getChildIndex(this.grid) + 1);
    return sketch;
  }

  /** A picture still loading is not put on the board once it is destroyed. */
  destroy(): void {
    this.destroyed = true;
  }

  private syncMap(state: RenderState): void {
    if (state.mapUrl === this.mapUrl) {
      return;
    }
    const callbacks = this.board.callbacks;
    this.mapUrl = state.mapUrl;
    const request = ++this.mapRequest;
    if (!state.mapUrl) {
      this.picture.removeChildren().forEach((child) => child.destroy());
      this.showingMapPicture(null);
      callbacks.pictureChanged(null);
      return;
    }
    callbacks.pictureChanged(null); // until the new picture has loaded
    const url = state.mapUrl;
    this.board
      .loadTexture(url)
      .then((texture) => {
        if (this.destroyed) {
          return;
        }
        if (request !== this.mapRequest) {
          // Another map was chosen while this picture loaded: this use of it ends. When it is wanted or shown after
          // all, that load or the picture shown holds it still.
          this.board.textures.release(url);
          return;
        }
        if (url === this.shownMapUrl) {
          // Shown already (the map was left and come back to before this loaded): the picture shown holds it.
          this.board.textures.release(url);
        }
        this.picture.removeChildren().forEach((child) => child.destroy());
        this.picture.addChild(new Sprite(texture));
        this.showingMapPicture(url);
        this.board.requestRender();
        callbacks.pictureChanged({ width: texture.width, height: texture.height });
      })
      .catch((error) => console.error('Could not load map image', error));
  }

  /**
   * The map picture now on the board (null: none). The one it replaces is let go: a map picture may be 4096 pixels
   * across, some 64 MB of graphics memory, and a GM going through many maps would otherwise keep every one of them.
   * Coming back to a map loads its picture again (from the browser's cache, mostly). The map holds one use of the
   * picture shown (see {@link TextureCache}), so the same picture on an object stays.
   */
  private showingMapPicture(url: string | null): void {
    const previous = this.shownMapUrl;
    this.shownMapUrl = url;
    if (previous && previous !== url) {
      this.board.textures.release(previous);
    }
  }

  private setBackgroundColor(color: string): void {
    if (color !== this.backgroundColor) {
      this.backgroundColor = color;
      this.board.app.renderer.background.color = parseColor(color).color;
      this.drawBackground();
    }
  }

  private setGridOpacity(opacity: number): void {
    this.gridOpacity = opacity;
    this.updateGridAlpha();
  }

  /**
   * The chosen opacity, faded out further when the squares get small on screen (zoomed out): below about 6 px per
   * square the lines would only be noise, and they are fully shown from about 32 px.
   */
  private updateGridAlpha(): void {
    const squareOnScreen = GRID_SIZE * this.board.view.scale;
    const fade = Math.max(0, Math.min(1, (squareOnScreen - 6) / 26));
    this.grid.alpha = this.gridOpacity * fade;
  }

  private setGridColor(color: string): void {
    if (color !== this.gridColor) {
      this.gridColor = color;
      this.gridScale = 0;
      this.drawGrid();
    }
  }
}
