import {
  Circle,
  Container,
  FederatedPointerEvent,
  Graphics,
  Point,
  PointData,
  Rectangle,
  Sprite,
  Texture,
} from 'pixi.js';
import { isHexes, nearestHexPoint } from '../../core/hexes';
import { MapObject } from '../../core/models';
import { iconSvg } from '../../ui/icons';
import { FogMask } from '../fog-mask';
import {
  insideObject,
  objectBounds,
  parseColor,
  snapObjectCenter,
  snapToHalfSquares,
} from '../geometry';
import { isOnlyLight, objectAlpha, overheadAlpha, seeThrough } from '../object-alpha';
import type { ObjectPlacement, RenderState } from './board-api';
import { BoardContext, DRAG_SEND_INTERVAL_MS, GRID_SIZE, SELECTION_COLOR } from './board-context';
import { markUi } from './picture';
import { coverFrame } from './fog-cover';
import type { Press } from './ping-hold';
import type { Turnable } from './turning';

/** An object's picture over the tokens (a crown, a roof). */
interface OverheadView {
  /** In board coordinates: the picture and the fog over it, as see-through as the picture is shown. */
  group: Container;
  /** The picture, placed and turned with the object; the selection outline over it. */
  part: Container;
  /**
   * The picture again, never drawn, as the mask that cuts the fog over the picture to its shape; null until it
   * loads. A round object's picture is cut to a disc, its mask is not: a picture with corners that are not
   * see-through gets fog over them too.
   */
  shape: Sprite | null;
  /** The darkness of a dark map and the fog over the picture. */
  shade: Cover;
  fog: Cover;
}

/** What is drawn over the board (darkness, fog) again over a picture over the tokens. */
interface Cover {
  /** Cut from the board's around the object; null without any, or without the object's picture. */
  sprite: Sprite | null;
  /** What it was cut from and the object's place then; empty when there is none. */
  key: string;
}

/** A board-wide picture (the darkness, the fog) that the covers are cut from. */
interface CoverSource {
  picture: Sprite | null;
  /** Counts its pictures, so a cover cut from an earlier one (since freed) is cut again. */
  version: number;
}

interface ObjectView {
  /** Beneath the tokens: the object's picture or colored shape, and what the pointer presses. */
  container: Container;
  object: MapObject;
  signature: string;
  selection: Graphics;
  /** Whether the object's center is explored, for how opaque it is drawn (see {@link objectAlpha}). */
  explored: boolean;
  overhead: OverheadView | null;
  /** Whether the pointer is over the object. */
  hovered: boolean;
  /** The lock badge on its corner, made the first time it is shown (see {@link ObjectLayer.syncBadge}). */
  badge: Container | null;
}

/** A selected object dragged along with the one pressed, keeping its offset from it. */
interface Follower {
  id: string;
  dx: number;
  dy: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
}

/** The lock badge on a locked object's corner: a dark disc with a white padlock, in screen pixels at any zoom. */
const LOCK_BADGE_RADIUS = 10;
const LOCK_BADGE_COLOR = 0x303030;
const LOCK_ICON_SIZE = 13;
/**
 * How large the badge is beside a square, zoomed out, when it starts to fade (opaque while smaller) and when it has
 * faded away: a badge as large as half a square would hide the object it is on.
 */
const LOCK_BADGE_FADES_FROM = 0.25;
const LOCK_BADGE_GONE_AT = 0.5;

/**
 * How opaque the lock badge is at a zoom of {@code scale}: fully while it is small beside a square, fading as the
 * squares shrink round it, and gone once it is half a square across.
 */
export function lockBadgeAlpha(scale: number): number {
  const across = (2 * LOCK_BADGE_RADIUS) / (GRID_SIZE * scale);
  const t = (LOCK_BADGE_GONE_AT - across) / (LOCK_BADGE_GONE_AT - LOCK_BADGE_FADES_FROM);
  return Math.min(1, Math.max(0, t));
}
/** The selection outline's label among the object's children. */
export const SELECTION_LABEL = 'selection';
/** The badge's label among the object's children. */
export const LOCK_BADGE_LABEL = 'lock-badge';

/** The mark a light without a picture has for the GM, in board pixels. */
const LAMP_MARK_RADIUS = 10;
/** Its label among the object's children. */
export const LAMP_MARK_LABEL = 'lamp-mark';

/** What the object layer passes on to the board, which decides what a press does. */
export interface ObjectEvents {
  /** A press on an object the viewer may move, or, for the GM, on a locked one. */
  pointerDown(id: string, container: Container, e: FederatedPointerEvent): void;

  /** The dragged object moved: its rotate handle follows. */
  moved(): void;

  /** The object being dragged or turned is gone from the board: whatever the pointer was doing is over. */
  lost(): void;
}

/**
 * The objects on the map (furniture, doors drawn as pictures, anything the GM places), and dragging one. Their
 * pictures lie beneath the tokens, in {@link layer}; a picture over the tokens (a tree's crown, a house's roof) is in
 * {@link overheadLayer}, and turns see-through while a token is under it (see {@link updateOverhead}).
 */
export class ObjectLayer {
  readonly layer = new Container();
  /**
   * The pictures over the tokens, above the fog, the tokens and the walls. They only draw: presses go through to the
   * tokens, and to the object's own shape beneath them. The fog is drawn over each again, cut to its shape, so a roof
   * is darkened just like the ground around it.
   */
  readonly overheadLayer = new Container();
  /** The darkness and the fog over the board; none when the map is not dark, or has no fog of war. */
  private readonly shadeSource: CoverSource = { picture: null, version: 0 };
  private readonly fogSource: CoverSource = { picture: null, version: 0 };
  /** The centers of the tokens shown, as last given to {@link updateOverhead}. */
  private tokens: readonly PointData[] = [];
  private readonly views = new Map<string, ObjectView>();
  private drag: {
    id: string;
    offset: Point;
    lastSent: number;
    startX: number;
    startY: number;
    x: number;
    y: number;
    /** The other selected objects dragged along, each at its offset from the one pressed. */
    followers: Follower[];
    /** Positions of them went to the others, who show them there until where they end is sent. */
    sent: boolean;
  } | null = null;

  constructor(
    private readonly board: BoardContext,
    private readonly events: ObjectEvents,
  ) {
    this.overheadLayer.eventMode = 'none';
  }

  /** Whether the object is on the board. */
  has(id: string): boolean {
    return this.views.has(id);
  }

  /** Whether the object is on the board and locked in place. */
  isLocked(id: string): boolean {
    return this.views.get(id)?.object.locked ?? false;
  }

  /**
   * Shows the objects of the state, in its order. The one being dragged or turned ({@code turningId}) keeps where the
   * pointer put it; one that is gone ends its drag or turn, and its selection. {@code fogPicture} is the fog drawn
   * over the board, and {@code shade} the darkness of a dark map, drawn again over the pictures over the tokens. How see-through those are is left to
   * {@link updateOverhead}, which the board calls once the tokens are in place.
   */
  sync(
    state: RenderState,
    fog: FogMask | null,
    fogPicture: Sprite | null,
    turningId: string | null,
    shade: Sprite | null = null,
  ): void {
    const seen = new Set<string>();
    const stack: ObjectView[] = [];
    for (const object of state.objects) {
      seen.add(object.id);
      let view = this.views.get(object.id);
      const signature = `${object.imageId}|${object.overheadImageId}|${object.width}|${object.height}|${object.round}|${object.color}|${lampMark(object, state.isGm)}`;
      if (!view || view.signature !== signature) {
        if (view) {
          this.destroyView(view);
        }
        view = this.createView(object, signature, state);
        this.views.set(object.id, view);
        this.layer.addChild(view.container);
        if (view.overhead) {
          this.overheadLayer.addChild(view.overhead.group);
        }
      }
      stack.push(view);
      view.object = object;
      view.explored = !fog || fog.isExploredAt(object.x, object.y);
      view.container.alpha = objectAlpha(object, state.isGm, view.explored);
      if (!this.isDragged(object.id) && turningId !== object.id) {
        view.container.position.set(object.x, object.y);
        view.container.angle = object.rotation;
      }
      this.applyInteractivity(view);
      this.syncBadge(view);
    }
    for (const [id, view] of this.views) {
      if (!seen.has(id)) {
        this.destroyView(view);
        this.views.delete(id);
        if (this.drag?.id === id || turningId === id) {
          this.drag = null;
          this.events.lost();
        } else if (this.drag) {
          this.drag.followers = this.drag.followers.filter((f) => f.id !== id);
        }
        const { selectedId, selectedObjectIds } = this.board.viewer;
        if (selectedObjectIds.size > 1 && selectedObjectIds.has(id)) {
          this.board.callbacks.toggleObject(id); // the others stay selected
        } else if (selectedId === id) {
          this.board.callbacks.selectObject(null);
        }
      }
    }
    // The state lists objects bottom first, so the child order follows it.
    restack(
      this.layer,
      stack.map((view) => view.container),
    );
    restack(
      this.overheadLayer,
      stack.flatMap((view) => (view.overhead ? [view.overhead.group] : [])),
    );
    changeSource(this.fogSource, fogPicture);
    changeSource(this.shadeSource, shade);
  }

  /**
   * Puts each picture over the tokens where its object is (also while it is dragged or turned), with the fog over it,
   * and makes it see-through while it is over one of {@code tokens}, the centers of the tokens the viewer sees.
   */
  updateOverhead(tokens: readonly PointData[]): void {
    this.tokens = tokens;
    const isGm = this.board.viewer.isGm;
    for (const view of this.views.values()) {
      const overhead = view.overhead;
      if (!overhead) {
        continue;
      }
      const { x, y, angle } = view.container;
      const { width, height, round } = view.object;
      const footprint = { x, y, width, height, rotation: angle, round };
      const covering = tokens.some((t) => insideObject(footprint, t.x, t.y, GRID_SIZE));
      overhead.group.alpha = overheadAlpha(view.object, isGm, view.explored, covering);
      overhead.part.position.set(x, y);
      overhead.part.angle = angle;
      this.syncCover(overhead, overhead.shade, this.shadeSource, footprint);
      this.syncCover(overhead, overhead.fog, this.fogSource, footprint);
    }
  }

  /**
   * Cuts the darkness or the fog over the picture over the tokens from the board's, around the object, and masks it with
   * the picture's shape: a small piece, so its mask costs little to draw. Cut again when the object or it changes.
   */
  private syncCover(
    overhead: OverheadView,
    cover: Cover,
    source: CoverSource,
    footprint: Parameters<typeof objectBounds>[0],
  ): void {
    const from = source.picture;
    const key =
      from && overhead.shape
        ? `${source.version}|${footprint.x}|${footprint.y}|${footprint.rotation}`
        : '';
    if (key === cover.key) {
      return;
    }
    cover.key = key;
    if (cover.sprite) {
      cover.sprite.mask = null;
      cover.sprite.texture.destroy(); // only this piece: the fog or light layer frees its picture
      cover.sprite.destroy();
      cover.sprite = null;
    }
    if (!from || !overhead.shape) {
      return;
    }
    const frame = coverFrame(
      {
        x: from.x,
        y: from.y,
        scaleX: from.scale.x,
        scaleY: from.scale.y,
        width: from.texture.width,
        height: from.texture.height,
      },
      objectBounds(footprint, GRID_SIZE),
    );
    if (!frame) {
      return;
    }
    const piece = new Texture({
      source: from.texture.source,
      frame: new Rectangle(frame.x, frame.y, frame.width, frame.height),
    });
    const sprite = new Sprite(piece);
    sprite.position.set(from.x + frame.x * from.scale.x, from.y + frame.y * from.scale.y);
    sprite.scale.copyFrom(from.scale);
    sprite.mask = overhead.shape;
    // The darkness lies on the picture, the fog over both.
    if (cover === overhead.shade) {
      overhead.group.addChildAt(sprite, 1);
    } else {
      overhead.group.addChild(sprite);
    }
    cover.sprite = sprite;
  }

  /** Frees the object's pictures, beneath and over the tokens. */
  private destroyView(view: ObjectView): void {
    view.container.destroy({ children: true });
    view.overhead?.shade.sprite?.texture.destroy();
    view.overhead?.fog.sprite?.texture.destroy();
    view.overhead?.group.destroy({ children: true });
  }

  /** Outlines the selected objects (the viewer's selection), those of them that are on the board. */
  setSelected(): void {
    this.views.forEach((view) => {
      view.selection.visible = this.isSelected(view.object.id);
      this.syncBadge(view);
    });
  }

  /** Whether the object is selected: the primary one or one of several. */
  private isSelected(id: string): boolean {
    const { selectedId, selectedObjectIds } = this.board.viewer;
    return selectedId === id || selectedObjectIds.has(id);
  }

  /** Whether the object is being dragged, pressed or along with it. */
  private isDragged(id: string): boolean {
    return !!this.drag && (this.drag.id === id || this.drag.followers.some((f) => f.id === id));
  }

  /**
   * The ids of the objects whose bounds touch the rectangle (board pixels), bottom first: what a Shift+drag box
   * selects.
   */
  idsTouching(box: { left: number; top: number; right: number; bottom: number }): string[] {
    return [...this.views.values()]
      .sort((a, b) => a.object.stackOrder - b.object.stackOrder)
      .filter((view) => {
        const b = objectBounds(view.object, GRID_SIZE);
        return (
          b.left <= box.right && b.right >= box.left && b.top <= box.bottom && b.bottom >= box.top
        );
      })
      .map((view) => view.object.id);
  }

  /** Makes every object take the pointer or not, for the tool now in hand. */
  applyAllInteractivity(): void {
    this.views.forEach((view) => this.applyInteractivity(view));
  }

  /**
   * An object is pressed to be dragged: it follows the pointer from where it was grabbed. When it is one of several
   * selected, the others the viewer may move come along, keeping their places around it.
   */
  startDrag(id: string, container: Container, e: Press): void {
    const pointer = this.board.view.toBoard(e.global);
    const selected = this.board.viewer.selectedObjectIds;
    const followers: Follower[] = [];
    if (selected.has(id)) {
      for (const other of selected) {
        const view = other === id ? undefined : this.views.get(other);
        if (view && this.canMove(view.object)) {
          const { x, y } = view.container;
          followers.push({
            id: other,
            dx: x - container.x,
            dy: y - container.y,
            startX: x,
            startY: y,
            x,
            y,
          });
        }
      }
    }
    this.drag = {
      id,
      offset: new Point(container.x - pointer.x, container.y - pointer.y),
      lastSent: 0,
      startX: container.x,
      startY: container.y,
      x: container.x,
      y: container.y,
      followers,
      sent: false,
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
    const shape = this.board.viewer.gridShape;
    if (snap && isHexes(shape)) {
      // On hexes: in the middle of a hex, on a corner or on a side's middle.
      target = nearestHexPoint(shape, target.x, target.y);
    } else if (snap) {
      const { width, height, rotation, round } = view.object;
      target = round
        ? snapToHalfSquares(target.x, target.y, GRID_SIZE)
        : snapObjectCenter(target.x, target.y, width, height, rotation, GRID_SIZE);
    }
    const x = Math.round(boardView.clampX(target.x));
    const y = Math.round(boardView.clampY(target.y));
    if (x === drag.x && y === drag.y) {
      return;
    }
    drag.x = x;
    drag.y = y;
    view.container.position.set(x, y);
    for (const f of drag.followers) {
      f.x = Math.round(boardView.clampX(x + f.dx));
      f.y = Math.round(boardView.clampY(y + f.dy));
      this.views.get(f.id)?.container.position.set(f.x, f.y);
    }
    this.events.moved();
    this.board.requestRender();
    const now = performance.now();
    if (now - drag.lastSent >= DRAG_SEND_INTERVAL_MS) {
      drag.lastSent = now;
      drag.sent = true;
      const mapId = this.board.mapId();
      if (drag.followers.length) {
        callbacks.moveObjects(
          this.placements(drag, () => true),
          false,
          mapId,
        );
      } else {
        callbacks.moveObject(drag.id, x, y, view.object.rotation, false, mapId);
      }
    }
  }

  /**
   * The dragged object is let go: where it ended is sent, if it moved, and where those dragged along ended. Returns
   * whether anything moved.
   */
  endDrag(): boolean {
    const drag = this.drag;
    this.drag = null;
    if (!drag) {
      return false;
    }
    const moved = drag.x !== drag.startX || drag.y !== drag.startY;
    this.settle(drag, moved);
    return moved;
  }

  /**
   * Ends the drag under way without a release (another map is shown): where the objects are now is sent if the
   * others were shown any of the way, so they do not keep them where the server never put them.
   */
  finishDrag(): void {
    const drag = this.drag;
    this.drag = null;
    if (drag) {
      this.settle(drag, false);
    }
  }

  /**
   * Sends where a drag ended: when the objects {@code moved}, or when the others were shown positions on the way
   * (also of a drag that came back to where it began, which the others last saw elsewhere). Of several, those that
   * moved, or all of them after positions were sent.
   */
  private settle(drag: NonNullable<ObjectLayer['drag']>, moved: boolean): void {
    if (!moved && !drag.sent) {
      return;
    }
    const mapId = this.board.mapId();
    if (drag.followers.length) {
      const placements = this.placements(
        drag,
        (p) => drag.sent || p.x !== p.startX || p.y !== p.startY,
      );
      this.board.callbacks.moveObjects(placements, true, mapId);
    } else {
      const view = this.views.get(drag.id);
      if (view) {
        this.board.callbacks.moveObject(drag.id, drag.x, drag.y, view.object.rotation, true, mapId);
      }
    }
  }

  /** Where the dragged objects are now: the one pressed and those dragged along, as {@code which} picks them. */
  private placements(
    drag: NonNullable<ObjectLayer['drag']>,
    which: (p: { x: number; y: number; startX: number; startY: number }) => boolean,
  ): ObjectPlacement[] {
    return [{ ...drag, id: drag.id }, ...drag.followers].filter(which).flatMap((p) => {
      const view = this.views.get(p.id);
      return view ? [{ id: p.id, x: p.x, y: p.y, rotation: view.object.rotation }] : [];
    });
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

  /** The zoom changed: the lock badges keep their size on screen, fading as the squares shrink round them. */
  fitToZoom(): void {
    this.views.forEach((view) => this.syncBadge(view));
  }

  /**
   * Shows the GM the lock badge on a locked object's top right corner while it is hovered or selected, upright
   * however the object is turned and the same size on screen at any zoom, fading out as the view zooms out (see
   * {@link lockBadgeAlpha}). Players are not shown it: to them a locked object is one they may not move.
   */
  private syncBadge(view: ObjectView): void {
    const shown =
      this.board.viewer.isGm &&
      view.object.locked &&
      (view.hovered || this.isSelected(view.object.id));
    if (shown && !view.badge) {
      view.badge = this.createBadge(view.object);
      (view.overhead?.part ?? view.container).addChild(view.badge);
    }
    if (view.badge) {
      const alpha = lockBadgeAlpha(this.board.view.scale);
      view.badge.visible = shown && alpha > 0;
      view.badge.alpha = alpha;
      view.badge.angle = -view.object.rotation;
      view.badge.scale.set(1 / this.board.view.scale);
    }
  }

  private createBadge(object: MapObject): Container {
    // Shown to the GM on the object hovered or selected: a hint to work the board with, not part of it.
    const badge = markUi(new Container({ label: LOCK_BADGE_LABEL }));
    const corner = object.round ? ((object.width * GRID_SIZE) / 2) * Math.SQRT1_2 : null;
    badge.position.set(
      corner ?? (object.width * GRID_SIZE) / 2,
      -(corner ?? (object.height * GRID_SIZE) / 2),
    );
    badge.addChild(
      new Graphics()
        .circle(0, 0, LOCK_BADGE_RADIUS)
        .fill({ color: LOCK_BADGE_COLOR })
        .stroke({ width: 1.5, color: 0xffffff }),
    );
    this.loadLockIcon()
      .then((texture) => {
        if (badge.destroyed) {
          return;
        }
        const icon = new Sprite(texture);
        icon.anchor.set(0.5);
        icon.scale.set(LOCK_ICON_SIZE / texture.width);
        badge.addChild(icon);
        this.board.requestRender();
      })
      .catch((error) => console.error('Could not draw the lock icon', error));
    return badge;
  }

  /** The padlock drawn white, as a texture; made once. */
  private loadLockIcon(): Promise<Texture> {
    return this.board.textures.get('icon:lock', async () => {
      const image = new Image();
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(iconSvg('lock', '#ffffff', 48))}`;
      await image.decode();
      return { texture: Texture.from(image, true) };
    });
  }

  /**
   * The image stretched over width by height squares, centered on the object's position; in the object's color,
   * see-through until the image loads, or solid for good when the object has no image. A round object's image fills a
   * disc as wide as the object, cut from the middle like a token's. An object with only a picture over the tokens has
   * nothing beneath them but the shape the pointer presses; its picture over the tokens has the colored placeholder
   * until it loads, and the selection outline, so a roof does not hide it.
   */
  private createView(object: MapObject, signature: string, state: RenderState): ObjectView {
    const container = new Container();
    container.hitArea = object.round
      ? new Circle(0, 0, (object.width * GRID_SIZE) / 2)
      : new Rectangle(
          (-object.width * GRID_SIZE) / 2,
          (-object.height * GRID_SIZE) / 2,
          object.width * GRID_SIZE,
          object.height * GRID_SIZE,
        );
    container.interactiveChildren = false;
    if (object.imageId || !object.overheadImageId) {
      this.addPicture(container, object, object.imageId && state.objectImageUrl(object.imageId));
    }

    let overhead: OverheadView | null = null;
    if (object.overheadImageId) {
      const part = new Container();
      const group = new Container();
      group.addChild(part);
      overhead = {
        group,
        part,
        shape: null,
        shade: { sprite: null, key: '' },
        fog: { sprite: null, key: '' },
      };
      this.addPicture(part, object, state.objectImageUrl(object.overheadImageId), overhead);
    }

    const selection = (
      object.round
        ? new Graphics().circle(0, 0, (object.width * GRID_SIZE) / 2 + 3)
        : new Graphics().rect(
            (-object.width * GRID_SIZE) / 2 - 3,
            (-object.height * GRID_SIZE) / 2 - 3,
            object.width * GRID_SIZE + 6,
            object.height * GRID_SIZE + 6,
          )
    ).stroke({ width: 3, color: SELECTION_COLOR });
    selection.label = SELECTION_LABEL;
    markUi(selection);
    selection.visible = this.isSelected(object.id);
    (overhead?.part ?? container).addChild(selection);

    container.on('pointerdown', (e: FederatedPointerEvent) =>
      this.events.pointerDown(object.id, container, e),
    );
    const view: ObjectView = {
      container,
      object,
      signature,
      selection,
      explored: true,
      overhead,
      hovered: false,
      badge: null,
    };
    container.on('pointerover', () => this.hover(view, true));
    container.on('pointerout', () => this.hover(view, false));
    return view;
  }

  /**
   * Adds the object's picture from {@code url} to {@code container}, over a placeholder in the object's color:
   * see-through until the picture loads, solid for good without one ({@code url} empty). A picture over the tokens
   * also gets its {@link OverheadView.shape}, and the fog over it.
   */
  private addPicture(
    container: Container,
    object: MapObject,
    url: string | null | undefined,
    overhead: OverheadView | null = null,
  ): void {
    const width = object.width * GRID_SIZE;
    const height = object.height * GRID_SIZE;
    const placeholder = (
      object.round
        ? new Graphics().circle(0, 0, width / 2)
        : new Graphics().rect(-width / 2, -height / 2, width, height)
    )
      .fill({ color: object.color, alpha: url ? 0.6 : 1 })
      .stroke({ width: 2, color: 0x404040 });
    container.addChild(placeholder);
    if (!url && seeThrough(object)) {
      placeholder.visible = false;
      this.addLampMark(container, object);
    }
    if (!url) {
      return;
    }
    this.board
      .loadTexture(url)
      .then((texture) => {
        if (container.destroyed) {
          return;
        }
        // Just over the placeholder, beneath the selection outline.
        pictureOf(texture, object).forEach((child, i) => container.addChildAt(child, 1 + i));
        placeholder.visible = false;
        if (overhead) {
          const shape = spriteOf(texture, object);
          shape.renderable = false;
          container.addChildAt(shape, 1);
          overhead.shape = shape;
          this.updateOverhead(this.tokens);
        }
        this.board.requestRender();
      })
      .catch((error) => console.error('Could not load object image', error));
  }

  /** A light without a picture shows nothing; the GM gets a lamp in its color to find it by, hollow when it is out. */
  private addLampMark(container: Container, object: MapObject): void {
    if (!this.board.viewer.isGm || !object.light) {
      return;
    }
    const { color } = parseColor(object.light.color);
    const mark = new Graphics({ label: LAMP_MARK_LABEL })
      .circle(0, 0, LAMP_MARK_RADIUS)
      .fill({ color, alpha: object.light.lit ? 0.9 : 0.15 })
      .stroke({ width: 2, color: 0xffffff, alpha: 0.8 });
    container.addChild(mark);
  }

  private hover(view: ObjectView, hovered: boolean): void {
    view.hovered = hovered;
    if (view.object.locked) {
      this.syncBadge(view);
      this.board.requestRender();
    }
  }

  /**
   * Nobody moves or turns a locked object; otherwise the game master moves and turns every object, players only
   * those the GM lets them move, and none while the GM has paused their moves.
   */
  private canMove(object: MapObject): boolean {
    const viewer = this.board.viewer;
    return !object.locked && (viewer.isGm || (object.playersCanMove && !viewer.playersFrozen));
  }

  /**
   * With the select tool, the objects the viewer may move take a press. The GM's locked ones do too, to be selected
   * and right-clicked, though a drag on them pans the board; the rest leave the press to the board.
   */
  private applyInteractivity(view: ObjectView): void {
    const { tool, rotateHeld, isGm } = this.board.viewer;
    const movable = tool === 'select' && this.canMove(view.object);
    const pressable = movable || (tool === 'select' && isGm && view.object.locked);
    view.container.eventMode = pressable ? 'static' : 'none';
    view.container.cursor = !movable ? 'default' : rotateHeld ? 'crosshair' : 'grab';
  }
}

/**
 * The object's picture, centered: stretched over its width by height squares, or for a round object filling a disc as
 * wide as the object, cut from the middle like a token's (the disc's mask comes first).
 */
function pictureOf(texture: Texture, object: MapObject): Container[] {
  const sprite = spriteOf(texture, object);
  if (!object.round) {
    return [sprite];
  }
  const mask = new Graphics().circle(0, 0, (object.width * GRID_SIZE) / 2).fill(0xffffff);
  sprite.mask = mask;
  return [mask, sprite];
}

/** The object's picture as one sprite, centered and sized as {@link pictureOf} draws it, but not cut to a disc. */
function spriteOf(texture: Texture, object: MapObject): Sprite {
  const width = object.width * GRID_SIZE;
  const sprite = new Sprite(texture);
  sprite.anchor.set(0.5);
  if (object.round) {
    sprite.scale.set(width / Math.min(texture.width, texture.height));
  } else {
    sprite.width = width;
    sprite.height = object.height * GRID_SIZE;
  }
  return sprite;
}

/** What the lamp mark of an object looks like, for drawing it again when that changes; empty without one. */
function lampMark(object: MapObject, isGm: boolean): string {
  return isGm && isOnlyLight(object) ? `${object.light?.color}|${object.light?.lit}` : '';
}

/** Notes that the covers are to be cut from another picture. */
function changeSource(source: CoverSource, picture: Sprite | null): void {
  if (picture !== source.picture) {
    source.picture = picture;
    source.version++;
  }
}

/** Puts the layer's children in the order given, bottom first. */
function restack(layer: Container, order: readonly Container[]): void {
  order.forEach((child, i) => {
    if (layer.getChildAt(i) !== child) {
      layer.setChildIndex(child, i);
    }
  });
}
