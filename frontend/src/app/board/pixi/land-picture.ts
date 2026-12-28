import { Container, Graphics, Sprite } from 'pixi.js';
import type { TravelPicture } from '../../core/models';
import type { RenderState } from './board-api';
import type { BoardContext } from './board-context';

/**
 * The picture the GM paints a travel map over, under the land, cut off at the edge of the board. It is loaded when it is
 * first to be shown: the GM paints for a while, and plays without it.
 */
export class LandPicture {
  readonly layer = new Container();
  private readonly mask = new Graphics();
  private readonly picture = new Container();
  private place: TravelPicture | null = null;
  private url: string | null = null;
  /** What is being loaded, or is on the board; null for nothing. */
  private wanted: string | null = null;
  private request = 0;
  private shown = false;
  private destroyed = false;

  /** @param loaded told once the picture can be seen */
  constructor(
    private readonly board: BoardContext,
    private readonly loaded: () => void,
  ) {
    this.layer.addChild(this.mask, this.picture);
    this.layer.mask = this.mask;
    this.layer.eventMode = 'none';
    this.layer.visible = false;
  }

  sync(state: Pick<RenderState, 'travel' | 'travelPictureUrl'>): void {
    this.place = state.travel?.picture ?? null;
    this.url = this.place ? state.travelPictureUrl : null;
    if (this.place) {
      const { x, y, width, height } = this.board.view.board;
      this.mask.clear().rect(x, y, width, height).fill(0xffffff);
      this.picture.position.set(this.place.x, this.place.y);
      this.picture.scale.set(this.place.scale);
    }
    this.update();
  }

  /** Whether the GM is to see it now. */
  show(shown: boolean): void {
    this.shown = shown;
    this.update();
  }

  /** Whether the picture is shown and has loaded. */
  get visible(): boolean {
    return this.layer.visible && this.picture.children.length > 0;
  }

  /** A picture still loading is not put on the board once it is destroyed. */
  destroy(): void {
    this.destroyed = true;
  }

  private update(): void {
    this.layer.visible = this.shown && !!this.url;
    if (this.wanted && this.wanted !== this.url) {
      this.drop();
    }
    if (this.layer.visible && this.wanted !== this.url) {
      void this.load(this.url!);
    }
  }

  /** Lets go of the picture on the board. One still loading is let go of once it has loaded. */
  private drop(): void {
    if (this.picture.children.length) {
      this.picture.removeChildren().forEach((child) => child.destroy());
      this.board.textures.release(this.wanted!);
    }
    this.wanted = null;
    this.request++;
  }

  private async load(url: string): Promise<void> {
    this.wanted = url;
    const request = ++this.request;
    try {
      const texture = await this.board.loadTexture(url);
      if (this.destroyed) {
        return;
      }
      if (request !== this.request) {
        this.board.textures.release(url);
        return;
      }
      this.picture.addChild(new Sprite(texture));
      this.loaded();
      this.board.requestRender();
    } catch (error) {
      console.error('Could not load the picture to paint over', error);
    }
  }
}
