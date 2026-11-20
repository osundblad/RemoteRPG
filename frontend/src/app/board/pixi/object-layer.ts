import {
  Circle,
  Container,
  FederatedPointerEvent,
  Graphics,
  Point,
  Rectangle,
  Sprite,
} from 'pixi.js';
import { MapObject } from '../../core/models';
import { FogMask } from '../fog-mask';
import { snapObjectCentre, snapToHalfSquares } from '../geometry';
import { objectAlpha } from '../object-alpha';
import type { RenderState } from './board-api';
import { BoardContext, DRAG_SEND_INTERVAL_MS, GRID_SIZE, SELECTION_COLOR } from './board-context';
import type { Turnable } from './turning';

interface ObjectView {
  container: Container;
  object: MapObject;
  signature: string;
  selection: Graphics;
}

/** What the object layer passes on to the board, which decides what a press does. */
export interface ObjectEvents {
  /** A press on an object the viewer may move. */
  pointerDown(id: string, container: Container, e: FederatedPointerEvent): void;

  /** The dragged object moved: its rotate handle follows. */
  moved(): void;

  /** The object being dragged or turned is gone from the board: whatever the pointer was doing is over. */
  lost(): void;
}

/** The objects on the map (furniture, doors drawn as pictures, anything the GM places), and dragging one. */
export class ObjectLayer {
  readonly layer = new Container();
  private readonly views = new Map<string, ObjectView>();
  private drag: {
    id: string;
    offset: Point;
    lastSent: number;
    startX: number;
    startY: number;
    x: number;
    y: number;
  } | null = null;

  constructor(
    private readonly board: BoardContext,
    private readonly events: ObjectEvents,
  ) {}

  /** Whether the object is on the board. */
  has(id: string): boolean {
    return this.views.has(id);
  }

  /**
   * Shows the objects of the state, in its order. The one being dragged or turned ({@code turningId}) keeps where the
   * pointer put it; one that is gone ends its drag or turn, and its selection.
   */
  sync(state: RenderState, fog: FogMask | null, turningId: string | null): void {
    const seen = new Set<string>();
    const stack: Container[] = [];
    for (const object of state.objects) {
      seen.add(object.id);
      let view = this.views.get(object.id);
      const signature = `${object.imageId}|${object.width}|${object.height}|${object.round}|${object.color}`;
      if (!view || view.signature !== signature) {
        view?.container.destroy({ children: true });
        view = this.createView(object, signature, state);
        this.views.set(object.id, view);
        this.layer.addChild(view.container);
      }
      stack.push(view.container);
      view.object = object;
      view.container.alpha = objectAlpha(
        object,
        state.isGm,
        !fog || fog.isExploredAt(object.x, object.y),
      );
      if (this.drag?.id !== object.id && turningId !== object.id) {
        view.container.position.set(object.x, object.y);
        view.container.angle = object.rotation;
      }
      this.applyInteractivity(view);
    }
    for (const [id, view] of this.views) {
      if (!seen.has(id)) {
        view.container.destroy({ children: true });
        this.views.delete(id);
        if (this.drag?.id === id || turningId === id) {
          this.drag = null;
          this.events.lost();
        }
        if (this.board.viewer.selectedId === id) {
          this.board.callbacks.selectObject(null);
        }
      }
    }
    // The state lists objects bottom first, so the child order follows it.
    stack.forEach((container, i) => {
      if (this.layer.getChildAt(i) !== container) {
        this.layer.setChildIndex(container, i);
      }
    });
  }

  /** Outlines the selected object, if it is one of these. */
  setSelected(id: string | null): void {
    this.views.forEach((view) => (view.selection.visible = view.object.id === id));
  }

  /** Makes every object take the pointer or not, for the tool now in hand. */
  applyAllInteractivity(): void {
    this.views.forEach((view) => this.applyInteractivity(view));
  }

  /** An object is pressed to be dragged: it follows the pointer from where it was grabbed. */
  startDrag(id: string, container: Container, e: FederatedPointerEvent): void {
    const pointer = this.board.view.toBoard(e.global);
    this.drag = {
      id,
      offset: new Point(container.x - pointer.x, container.y - pointer.y),
      lastSent: 0,
      startX: container.x,
      startY: container.y,
      x: container.x,
      y: container.y,
    };
  }

  /** Moves the dragged object under the pointer; with {@code snap}, lined up with the grid. */
  dragTo(screen: Point, snap: boolean): void {
    const drag = this.drag;
    const view = drag ? this.views.get(drag.id) : undefined;
    if (!drag || !view) {
      return;
    }
    const { view: boardView, callbacks } = this.board;
    const pointer = boardView.toBoard(screen);
    let target = { x: pointer.x + drag.offset.x, y: pointer.y + drag.offset.y };
    if (snap) {
      const { width, height, rotation, round } = view.object;
      target = round
        ? snapToHalfSquares(target.x, target.y, GRID_SIZE)
        : snapObjectCentre(target.x, target.y, width, height, rotation, GRID_SIZE);
    }
    const x = Math.round(boardView.clampX(target.x));
    const y = Math.round(boardView.clampY(target.y));
    if (x === drag.x && y === drag.y) {
      return;
    }
    drag.x = x;
    drag.y = y;
    view.container.position.set(x, y);
    this.events.moved();
    this.board.requestRender();
    const now = performance.now();
    if (now - drag.lastSent >= DRAG_SEND_INTERVAL_MS) {
      drag.lastSent = now;
      callbacks.moveObject(drag.id, x, y, view.object.rotation, false);
    }
  }

  /** The dragged object is let go: where it ended is sent, if it moved. */
  endDrag(): void {
    if (!this.drag) {
      return;
    }
    const { id, x, y, startX, startY } = this.drag;
    const view = this.views.get(id);
    if (view && (x !== startX || y !== startY)) {
      this.board.callbacks.moveObject(id, x, y, view.object.rotation, true);
    }
    this.drag = null;
  }

  /** Forgets the drag under way, sending nothing. */
  cancelDrag(): void {
    this.drag = null;
  }

  /** The object with this id as something to turn, or null when there is none. */
  turnable(id: string | null): Turnable | null {
    const object = id ? this.views.get(id) : undefined;
    if (!object) {
      return null;
    }
    return {
      kind: 'object',
      id: object.object.id,
      container: object.container,
      turned: object.container,
      rotation: object.object.rotation,
      top: -(object.object.height * GRID_SIZE) / 2 - 3,
      movable: this.canMove(object.object),
    };
  }

  /**
   * The image stretched over width by height squares, centred on the object's position; in the object's color,
   * see-through until the image loads, or solid for good when the object has no image. A round object's image fills a disc as wide as the object, cut from the
   * middle like a token's.
   */
  private createView(object: MapObject, signature: string, state: RenderState): ObjectView {
    const width = object.width * GRID_SIZE;
    const height = object.height * GRID_SIZE;
    const radius = width / 2;
    const container = new Container();
    container.hitArea = object.round
      ? new Circle(0, 0, radius)
      : new Rectangle(-width / 2, -height / 2, width, height);
    container.interactiveChildren = false;

    const placeholder = (
      object.round
        ? new Graphics().circle(0, 0, radius)
        : new Graphics().rect(-width / 2, -height / 2, width, height)
    )
      .fill({ color: object.color, alpha: object.imageId ? 0.6 : 1 })
      .stroke({ width: 2, color: 0x404040 });
    container.addChild(placeholder);
    if (object.imageId) {
      this.addImage(container, placeholder, object, state.objectImageUrl(object.imageId));
    }

    const selection = (
      object.round
        ? new Graphics().circle(0, 0, radius + 3)
        : new Graphics().rect(-width / 2 - 3, -height / 2 - 3, width + 6, height + 6)
    ).stroke({ width: 3, color: SELECTION_COLOR });
    selection.visible = object.id === this.board.viewer.selectedId;
    container.addChild(selection);

    container.on('pointerdown', (e: FederatedPointerEvent) =>
      this.events.pointerDown(object.id, container, e),
    );
    return { container, object, signature, selection };
  }

  /** Puts the object's image over its colored placeholder once loaded. */
  private addImage(
    container: Container,
    placeholder: Graphics,
    object: MapObject,
    url: string,
  ): void {
    const width = object.width * GRID_SIZE;
    const height = object.height * GRID_SIZE;
    const radius = width / 2;
    this.board
      .loadTexture(url)
      .then((texture) => {
        if (container.destroyed) {
          return;
        }
        const sprite = new Sprite(texture);
        sprite.anchor.set(0.5);
        if (object.round) {
          sprite.scale.set(width / Math.min(texture.width, texture.height));
          const mask = new Graphics().circle(0, 0, radius).fill(0xffffff);
          sprite.mask = mask;
          container.addChildAt(mask, 1);
          container.addChildAt(sprite, 2);
        } else {
          sprite.width = width;
          sprite.height = height;
          container.addChildAt(sprite, 1);
        }
        placeholder.visible = false;
        this.board.requestRender();
      })
      .catch((error) => console.error('Could not load object image', error));
  }

  /** The game master moves and turns every object; players only those the GM lets them move. */
  private canMove(object: MapObject): boolean {
    return this.board.viewer.isGm || object.playersCanMove;
  }

  private applyInteractivity(view: ObjectView): void {
    const { tool, rotateHeld } = this.board.viewer;
    const interactive = tool === 'select' && this.canMove(view.object);
    view.container.eventMode = interactive ? 'static' : 'none';
    view.container.cursor = !interactive ? 'default' : rotateHeld ? 'crosshair' : 'grab';
  }
}
