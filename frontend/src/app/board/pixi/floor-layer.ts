import { Container, Graphics, Matrix, Sprite, Texture } from 'pixi.js';
import type { Floor } from '../../core/models';
import { textureMatrix } from '../floor-geometry';
import { softMask } from '../soft-edge';
import type { RenderState } from './board-api';
import { BoardContext, GRID_SIZE } from './board-context';

/** What a floor looks like until its texture has loaded. */
const LOADING_COLOR = 0x6b665e;

interface FloorView {
  container: Container;
  floor: Floor;
  /** The floor's corners as they are drawn: its own, or where a drag has them. */
  points: readonly number[];
  url: string;
  texture: Texture | null;
  mask: Sprite | null;
  gone: boolean;
}

/**
 * The floors: on the map's picture, under the grid and all else. Each is drawn again only when it changed. A texture keeps its
 * size whatever the floor's, as it repeats (see {@link textureMatrix}). Their textures are loaded apart from the other
 * pictures (see {@link BoardContext.loadFloorTexture}) and let go when no floor has them any more.
 */
export class FloorLayer {
  readonly layer = new Container();
  private readonly views = new Map<string, FloorView>();
  private shown: readonly Floor[] | null = null;

  constructor(private readonly board: BoardContext) {
    // Only drawn: presses go through it, and the floor tools find the floors by their shape.
    this.layer.eventMode = 'none';
  }

  sync(state: Pick<RenderState, 'floors' | 'floorImageUrl'>): void {
    if (state.floors === this.shown) {
      return;
    }
    this.shown = state.floors;
    const ids = new Set(state.floors.map((f) => f.id));
    for (const [id, view] of this.views) {
      if (!ids.has(id)) {
        this.remove(id, view);
      }
    }
    for (const floor of state.floors) {
      const url = state.floorImageUrl(floor.imageId);
      const view = this.views.get(floor.id);
      if (!view) {
        this.add(floor, url);
      } else if (view.floor !== floor) {
        view.floor = floor;
        view.points = floor.points;
        if (view.url !== url) {
          this.board.textures.release(textureKey(view.url));
          this.load(view, url);
        }
        this.draw(view);
      }
    }
    // Bottom first, as the state has them.
    this.layer.removeChildren();
    state.floors.forEach((floor) => this.layer.addChild(this.views.get(floor.id)!.container));
  }

  /** Draws a floor with other corners while they are dragged; with null, with its own again. */
  preview(id: string, points: readonly number[] | null): void {
    const view = this.views.get(id);
    if (view) {
      view.points = points ?? view.floor.points;
      this.draw(view);
      this.board.requestRender();
    }
  }

  /** Nothing more is put on the board; the textures are freed with the board's others. */
  destroy(): void {
    this.views.forEach((view) => {
      view.gone = true;
      freeMask(view);
    });
    this.views.clear();
  }

  private add(floor: Floor, url: string): void {
    const view: FloorView = {
      container: new Container(),
      floor,
      points: floor.points,
      url,
      texture: null,
      mask: null,
      gone: false,
    };
    this.views.set(floor.id, view);
    this.load(view, url);
    this.draw(view);
  }

  private remove(id: string, view: FloorView): void {
    view.gone = true;
    this.views.delete(id);
    freeMask(view);
    view.container.destroy({ children: true });
    this.board.textures.release(textureKey(view.url));
  }

  private load(view: FloorView, url: string): void {
    view.url = url;
    view.texture = null;
    this.board
      .loadFloorTexture(url)
      .then((texture) => {
        if (!view.gone && view.url === url) {
          view.texture = texture;
          this.draw(view);
          this.board.requestRender();
        }
      })
      .catch((error) => console.error('Could not load a floor texture', error));
  }

  private draw(view: FloorView): void {
    const { container, floor, points, texture } = view;
    freeMask(view);
    container.removeChildren().forEach((child) => child.destroy());
    const graphics = new Graphics();
    graphics.poly([...points]);
    if (texture) {
      const m = textureMatrix({ ...floor, points: [...points] }, texture.width, texture.height);
      graphics.fill({
        texture,
        textureSpace: 'global',
        matrix: new Matrix(m.a, m.b, m.c, m.d, m.tx, m.ty),
      });
    } else {
      graphics.fill({ color: LOADING_COLOR });
    }
    container.alpha = floor.opacity;
    container.addChild(graphics);
    // Not while its corners are dragged: the edge is then sharp, and fades again once let go.
    if (floor.softEdge > 0 && points === floor.points) {
      const soft = softMask(points, floor.softEdge * GRID_SIZE);
      if (soft) {
        const mask = new Sprite(Texture.from(soft.canvas, true));
        mask.position.set(soft.left, soft.top);
        mask.scale.set(1 / soft.scale);
        container.addChild(mask);
        graphics.mask = mask;
        view.mask = mask;
      }
    }
  }
}

/** What a floor's texture is kept under: apart from the same picture as a map or a token, which does not repeat. */
export function textureKey(url: string): string {
  return `floor:${url}`;
}

/** Frees the picture of a floor's soft edge: it is its own. */
function freeMask(view: FloorView): void {
  view.mask?.texture.destroy(true);
  view.mask = null;
}
