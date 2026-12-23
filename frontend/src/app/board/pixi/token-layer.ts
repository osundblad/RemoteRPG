import {
  Circle,
  Container,
  FederatedPointerEvent,
  Graphics,
  Point,
  Sprite,
  Text,
  Texture,
} from 'pixi.js';
import { lightLow } from '../../core/game-time';
import { KnownWall, OthersDrag, Token, Wall } from '../../core/models';
import type { MoveChoices } from '../../core/commands/token-commands';
import type { MoveDistances } from '../../core/settings.service';
import { hexCorners, hexFootprint, isHexes } from '../../core/hexes';
import { footprintCenters, footprintSquares, sizeOf } from '../../core/token-size';
import { isClosedDoor, stopsTokens } from '../../core/walls';
import { IconName, iconSvg } from '../../ui/icons';
import type { SquareScale } from '../../core/models/distances';
import { elevationMark, elevationOf } from '../elevation';
import { FogMask } from '../fog-mask';
import { parseColor } from '../color';
import { initials, tokenDrop } from '../geometry';
import { firstWallHit, wallStop, WallStopped } from '../wall-stop';
import { findWay, firstWallOnWay } from '../path-finder';
import type { BoardPoint } from '../distances';
import { containsPoint } from '../rect';
import { isTouchScreen } from '../touch-screen';
import { badgeIcon, badgesSignature, TokenBadge, tokenBadges } from '../state-badges';
import {
  NameBox,
  arrangeNames,
  TOKEN_NAME_FONT_SIZE,
  TOKEN_NAME_WRAP_WIDTH,
  tokenNameScale,
} from '../token-name';
import type { RenderState } from './board-api';
import {
  BoardContext,
  DRAG_SEND_INTERVAL_MS,
  GRID_SIZE,
  SELECTION_COLOR,
  tokenRadius,
} from './board-context';
import type { BlockedDrag, TokenMoveLine } from './measure-layer';
import { markUi } from './picture';
import type { Press } from './ping-hold';
import type { Turnable } from './turning';

/** The ring around the tokens whose turn it is in a fight, and the fainter one of those next. */
const TURN_RING_COLOR = 0xffc83d;
const TURN_RING_WIDTH = 4;
const TURN_RING_GAP = 11;
const NEXT_RING_ALPHA = 0.4;
/**
 * The ring where a dragged token will land: as wide as the token, in the selection's color, faintly filled; a token of
 * more than a square has the squares it will cover tinted too.
 */
const LANDING_RING_WIDTH = 3;
const LANDING_RING_ALPHA = 0.8;
const LANDING_FILL_ALPHA = 0.15;
const LANDING_SQUARES_ALPHA = 0.12;

/**
 * How a token that has acted this turn is shown: its face darkened, a tick in the corner. Darkened, not faded: a
 * see-through face would show the tokens under it.
 */
const ACTED_TINT = 0x737373;
const NO_TINT = 0xffffff;
const ACTED_BADGE_RADIUS = 10;
/** The flame of a light that is about to go out: amber, as fire. */
const LIGHT_BADGE_COLOR = 0xd97706;
/**
 * Badges (Total HP wound, states): at most this many on a token (the last one then counts the rest), placed along the
 * rim.
 */
const MAX_STATE_BADGES = 4;
/** The most waypoints one drag goes by, as the server takes them. */
export const MAX_WAYPOINTS = 32;
/** The walls of a board with no state yet. */
const NO_WALLS: readonly Wall[] = [];
const STATE_BADGE_RADIUS = 9;
const STATE_ICON_SIZE = 12;
const STATE_BADGE_COLOR = 0x5b2a86;
/** The Total HP wound's badge: the dark red of blood, to stand apart from the states' purple. */
const WOUND_BADGE_COLOR = 0x9b1c1c;
/** Degrees clockwise from the right: the first badge sits at the lower left, the next ones further up. */
const STATE_BADGE_FIRST_ANGLE = 145;
const STATE_BADGE_STEP = 40;
/**
 * The least distance of the badges from a token's center, less their 2 pixels out: those of a ½ token sit just off its
 * disc, rather than on top of each other.
 */
const MIN_BADGE_RING = 21;
/** How far below a token's rim its name starts, in board pixels. */
const NAME_GAP = 4;
/**
 * The line under the name of a PC/NPC off the ground ("↑ 40 ft", "↓ 3 m"): a little smaller than the name, sky blue
 * above the ground and earth brown below it, with the names' dark outline.
 */
const HEIGHT_FONT_SIZE = TOKEN_NAME_FONT_SIZE - 2;
const ABOVE_COLOR = 0x7dd3fc;
const BELOW_COLOR = 0xd9a066;
/** The initials on a token of one square; smaller on a ½ token, larger on bigger ones up to twice this. */
const INITIALS_FONT_SIZE = 20;

export interface TokenView {
  container: Container;
  /** The radius of its disc, which grows with its size (see {@link tokenRadius}). */
  radius: number;
  /** The disc, picture and initials, turned the way the token faces; the name below stays upright. */
  face: Container;
  /** Marks the way a turned token faces, also when its picture does not show it. */
  pointer: Graphics;
  token: Token;
  signature: string;
  selection: Graphics;
  /**
   * The name under it, in the {@link TokenLayer.names} layer above all tokens: kept upright and enlarged when zoomed
   * out (see {@link tokenNameScale}), on two lines or more when long, and faded or left out while it would run into a
   * more important token's name (see {@link TokenLayer.arrangeNames}).
   */
  name: Text;
  /** How high it is above the ground, under its name and shown with it; empty (and left out) on the ground. */
  height: Text;
  /** The tick shown while the token has acted this turn. */
  actedBadge: Graphics;
  /** The amber flame shown while the light it carries is in its last ten minutes (on a dark map). */
  lightBadge: Container;
  /** The ring shown while it is the token's turn in a fight, or (fainter) next. */
  turnRing: Graphics;
  /** The badges of its Total HP wound and the states it is in, rebuilt when {@code badgesSignature} changes. */
  badges: Container;
  badgesSignature: string;
  /**
   * Where each badge is, from the token's center: the key of what it shows ({@link TokenBadge}), or null for the one
   * counting the rest. They take the pointer along with the disc, to tell what they mean.
   */
  badgeSpots: BadgeSpot[];
}

/** A badge's place on a token, from its center, and the key of what it shows (null: the one counting the rest). */
export interface BadgeSpot {
  key: string | null;
  x: number;
  y: number;
}

/** What the token layer passes on to the board, which decides what a press does. */
export interface TokenEvents {
  /** A press on a token the viewer may hover. */
  pointerDown(id: string, container: Container, e: FederatedPointerEvent): void;

  /** The pointer entered a token. */
  pointerOver(id: string): void;

  /** The token being dragged or turned is gone from the board: whatever the pointer was doing is over. */
  lost(): void;
}

/**
 * The PC and NPC tokens: their discs, pictures, names, state badges, acted ticks and the rings of a fight's turn, and
 * dragging one.
 */
export class TokenLayer {
  readonly layer = new Container();
  /**
   * The tokens' names, above every token, so a name is never drawn under a neighbor's disc or faded name: the faded
   * ones first, the shown ones over them, whose black outline hides the faint letters behind. They take no presses.
   */
  readonly names = new Container();
  /**
   * The selected token and the one being dragged, each with its name over it: above every other token and name, so a
   * neighbor's name is not drawn over them. Back in {@link layer} and {@link names} once neither.
   */
  readonly front = new Container();
  /**
   * Where the token being dragged will land, while tokens snap (the GM's Half grid or Grid, or Alt held): the token
   * follows the pointer freely, and lands on this ring when let go. Above the other tokens and their names, beneath the
   * dragged token; only the one dragging sees it, and pictures of the board leave it out.
   */
  readonly landing = markUi(new Graphics());
  /** The size of token the {@link landing} ring is drawn for, to draw it anew only when that changes. */
  /** What the landing ring was last drawn for (see drawLanding), so it is drawn again only when that changes. */
  private landingKey = '';
  readonly views = new Map<string, TokenView>();
  private drag: {
    id: string;
    offset: Point;
    /** Where the token stood when the drag started, for the distance it went to show. */
    startX: number;
    startY: number;
    lastSent: number;
    /** Where the pointer has the token, which follows it freely; where it lands is {@link landingOf} this. */
    x: number;
    y: number;
    /** Whether Alt was held at the last move: where tokens go anywhere, it lands them on half squares. */
    alt: boolean;
    /** Pressed with Shift: released without moving, it opens the token's states instead. */
    states: boolean;
    /** Positions of it went to the others, who show it there until where it ends is sent. */
    sent: boolean;
    /** Where a wall in its way stops it, on a map whose walls stop the viewer's tokens; null while none is. */
    blocked: WallStopped | null;
    /**
     * The spots it goes by on its way, in order, each where the token would have landed when it was set: the drag goes
     * on from the last, as a new straight leg.
     */
    waypoints: BoardPoint[];
    /** Which of {@link waypoints} (by index) are bends of a way round walls rather than spots the user set. */
    bends: Set<number>;
    /** How many waypoints there were before each the user set: Backspace goes back to the last of these. */
    marks: number[];
    /**
     * The bends of the leg under way, round the walls the viewer knows of, on a map whose players' tokens go round
     * walls: it goes by these from the last waypoint to where it lands. Empty while it goes straight.
     */
    route: BoardPoint[];
    /** What the leg under way was last worked out for (its start and where it lands), so it is not worked out again. */
    planned: string;
    /** Whether walls counted when it was: the GM may turn that round with Shift as they drag. */
    walls: boolean;
  } | null = null;

  constructor(
    private readonly board: BoardContext,
    private readonly events: TokenEvents,
  ) {
    this.layer.sortableChildren = false;
    this.names.sortableChildren = true;
    this.names.eventMode = 'none';
    this.front.sortableChildren = false;
    this.landing.eventMode = 'none';
    this.landing.visible = false;
  }

  /** The token under the pointer, whose name shows whatever it runs into. */
  private hoveredId: string | null = null;
  /** The badge under the pointer, and its token. */
  private hoveredBadge: { id: string; key: string } | null = null;
  /** How long a square is, for how high a token is: from the last state shown. */
  private square: SquareScale | null = null;
  /**
   * The walls of the state that stop tokens, and the state's walls they were picked from: picked again only when those
   * change, so a drag finds its ways on the same array, of which {@link findWay} makes its grid of walls only once.
   */
  private stopWalls: { of: readonly Wall[]; walls: Wall[] } | null = null;
  /** For the GM, the parts of those the players know of, and what they were picked from (see {@link wallsKnown}). */
  private knownWalls: {
    of: readonly Wall[];
    known: readonly KnownWall[];
    walls: Wall[];
  } | null = null;

  /**
   * Shows the tokens of the state. The one being dragged or turned ({@code turningId}) keeps where the pointer put
   * it; one that is gone ends its drag or turn, and its selection.
   */
  sync(state: RenderState, fog: FogMask | null, turningId: string | null): void {
    const seen = new Set<string>();
    this.square = state.square;
    const turn = new Set(state.turnTokenIds ?? []);
    const next = new Set(state.nextTokenIds ?? []);
    for (const token of state.tokens) {
      seen.add(token.id);
      let view = this.views.get(token.id);
      const signature = `${token.type}|${token.label}|${token.color}|${token.imageId ?? ''}|${sizeOf(token)}`;
      if (!view || view.signature !== signature) {
        view?.container.destroy({ children: true });
        view?.name.destroy();
        view?.height.destroy();
        view = this.createView(token, signature, state);
        this.views.set(token.id, view);
        this.layer.addChild(view.container);
      }
      view.token = token;
      this.showHeight(view);
      // The game master sees every token, but dims the ones the players cannot see: as the server tells, those of
      // which not the center of a single square (or hex) of their footprint is in view.
      view.container.alpha =
        state.isGm &&
        token.type === 'NPC' &&
        (!token.revealed ||
          (fog &&
            !footprintCenters(
              token.x,
              token.y,
              sizeOf(token),
              GRID_SIZE,
              this.board.viewer.gridShape,
            ).some((c) => fog.isVisibleAt(c.x, c.y))))
          ? 0.45
          : 1;
      const acted = state.turnsEnabled && token.acted;
      view.face.tint = acted ? ACTED_TINT : NO_TINT;
      view.actedBadge.visible = acted;
      view.lightBadge.visible = state.dark && lightLow(token.light, state.timeNow ?? null);
      view.turnRing.visible = turn.has(token.id) || next.has(token.id);
      view.turnRing.alpha = turn.has(token.id) ? 1 : NEXT_RING_ALPHA;
      this.syncBadges(
        view,
        tokenBadges(
          token,
          state.campaignStates,
          state.statesEnabled,
          state.showStateTurns,
          state.totalHpShown ?? false,
        ),
      );
      if (this.drag?.id !== token.id) {
        view.container.position.set(token.x, token.y);
      } else {
        // Where the pointer put it, also when its view was just made anew (renamed or recolored mid-drag), which
        // starts at the board's corner. Added last, it is in front, as a dragged token is.
        view.container.position.set(this.drag.x, this.drag.y);
      }
      if (turningId !== token.id) {
        this.face(view, token.rotation ?? 0);
      }
      this.applyInteractivity(view);
    }
    for (const [id, view] of this.views) {
      if (!seen.has(id)) {
        view.container.destroy({ children: true });
        view.name.destroy();
        view.height.destroy();
        this.views.delete(id);
        if (this.drag?.id === id || turningId === id) {
          this.drag = null;
          this.showLanding();
          this.events.lost();
        }
        if (this.board.viewer.selectedId === id) {
          this.board.callbacks.selectToken(null);
        }
      }
    }
    this.raise(this.board.viewer.selectedId);
    this.arrangeNames();
  }

  /** Sizes the token names for the zoom, so they stay readable when zoomed out. */
  fitNames(): void {
    const scale = tokenNameScale(this.board.view.scale);
    this.views.forEach((view) => {
      view.name.scale.set(scale);
      view.height.scale.set(scale);
    });
    this.arrangeNames();
  }

  /** Writes how high a token is under its name, in the map's unit, tinted up or down; nothing on the ground. */
  private showHeight(view: TokenView): void {
    const elevation = elevationOf(view.token);
    const text =
      (this.square && elevationMark(elevation, this.square, this.board.viewer.gridShape)) ?? '';
    if (view.height.text !== text) {
      view.height.text = text;
      view.height.style.fill = elevation < 0 ? BELOW_COLOR : ABOVE_COLOR;
    }
  }

  /**
   * Shows the names that do not run into each other and leaves out the rest, the more important first: the token
   * dragged, the selected one, the one under the pointer, then those off the ground (whose height the line under the
   * name tells), then the PCs, then the NPCs, each in the order they were added. A name's box takes in that line.
   * Done again whenever the names change size or tokens move.
   */
  arrangeNames(): void {
    const { selectedId } = this.board.viewer;
    const rank = (view: TokenView): number => {
      const id = view.token.id;
      if (id === this.drag?.id) {
        return 0;
      }
      if (id === selectedId) {
        return 1;
      }
      if (id === this.hoveredId) {
        return 2;
      }
      if (elevationOf(view.token) !== 0) {
        return 3;
      }
      return view.token.type === 'PC' ? 4 : 5;
    };
    // Sorting keeps the order of equals: the order the tokens were added in.
    const views = [...this.views.values()].sort((a, b) => rank(a) - rank(b));
    const boxes: NameBox[] = views.map((view) => {
      const { x, y } = view.container.position;
      const top = y + view.radius + NAME_GAP;
      const half = Math.max(view.name.width, view.height.text ? view.height.width : 0) / 2;
      return {
        id: view.token.id,
        left: x - half,
        top,
        right: x + half,
        bottom: top + nameHeight(view) + (view.height.text ? view.height.height : 0),
      };
    });
    const { shown, faded } = arrangeNames(boxes);
    views.forEach((view) => {
      const id = view.token.id;
      const { name, container } = view;
      name.position.set(container.x, container.y + view.radius + NAME_GAP);
      // Partly covered ones as strongly as the user chose; at 0 they are left out.
      const { fadedNameOpacity } = this.board.viewer;
      name.visible = shown.has(id) || (faded.has(id) && fadedNameOpacity > 0);
      // Dimmed along with its token (the GM's NPCs the players cannot see).
      name.alpha = container.alpha * (shown.has(id) ? 1 : fadedNameOpacity);
      name.zIndex = shown.has(id) ? 1 : 0;
      const { height } = view;
      height.position.set(name.x, name.y + nameHeight(view));
      height.visible = name.visible && height.text !== '';
      height.alpha = name.alpha;
      height.zIndex = name.zIndex;
    });
  }

  /**
   * Outlines the selected token, if it is one of these, and draws it over the others; its name then shows whatever it
   * runs into.
   */
  setSelected(id: string | null): void {
    this.views.forEach((view) => (view.selection.visible = view.token.id === id));
    this.raise(id);
    this.arrangeNames();
  }

  /**
   * Draws the selected token ({@code selectedId}) and its name in {@link front}, over the other tokens and their names,
   * and the one being dragged over it in turn; a token no longer either goes back to the top of the others as high
   * above the ground. The others are drawn the higher over the lower, those as high in the order they were added.
   */
  private raise(selectedId: string | null): void {
    const raised = [selectedId, this.drag?.id ?? null]
      .map((id) => (id === null ? undefined : this.views.get(id)))
      .filter((view, i, all): view is TokenView => !!view && all.indexOf(view) === i);
    for (const view of this.views.values()) {
      if (!raised.includes(view) && view.container.parent === this.front) {
        this.layer.addChild(view.container);
        this.names.addChild(view.name, view.height);
      }
    }
    const order = raised.flatMap((view) => [view.container, view.name, view.height]);
    if (order.some((child, i) => this.front.children[i] !== child)) {
      this.front.addChild(...order);
    }
    this.stackByHeight();
  }

  /**
   * Puts the tokens of {@link layer} in the order they are drawn in: the lower first, those as high in the order they
   * are in now. Not by their zIndex, which would make {@link front} sort its own as well.
   */
  private stackByHeight(): void {
    const heights = new Map<Container, number>();
    this.views.forEach((view) => heights.set(view.container, elevationOf(view.token)));
    const children = this.layer.children;
    // Sorting keeps the order of equals.
    const stacked = [...children].sort((a, b) => (heights.get(a) ?? 0) - (heights.get(b) ?? 0));
    if (stacked.some((child, i) => children[i] !== child)) {
      this.layer.addChild(...stacked);
    }
  }

  /**
   * The token the viewer may move whose disc is under {@code global} (a point on the screen), other than
   * {@code exceptId}: the one drawn on top of several. A press on a token the viewer may not move goes on to it, so a
   * player can still take their PC from under a harpy flying over it.
   */
  movableUnder(global: Point, exceptId: string): TokenView | null {
    const drawnOrder = [...this.layer.children, ...this.front.children];
    const byContainer = new Map([...this.views.values()].map((view) => [view.container, view]));
    for (let i = drawnOrder.length - 1; i >= 0; i--) {
      const view = byContainer.get(drawnOrder[i] as Container);
      if (!view || view.token.id === exceptId || !this.canDrag(view.token)) {
        continue;
      }
      const local = view.container.toLocal(global);
      if (Math.hypot(local.x, local.y) <= view.radius) {
        return view;
      }
    }
    return null;
  }

  /** Makes every token take the pointer or not, for the tool now in hand. */
  applyAllInteractivity(): void {
    this.views.forEach((view) => this.applyInteractivity(view));
  }

  /** Whether the viewer may move (and turn) the token. */
  canDrag(token: Token): boolean {
    return (
      this.board.viewer.canMoveAnyToken || (!this.board.viewer.playersFrozen && this.mine(token))
    );
  }

  /**
   * Whether the token would be the viewer's to move but for the GM's pause of the players' moves: pressing it still
   * selects it, and tells why it stays put.
   */
  pausedFor(token: Token): boolean {
    return (
      !this.board.viewer.canMoveAnyToken && this.board.viewer.playersFrozen && this.mine(token)
    );
  }

  /** A PC the player moves while moving is not paused: their own, or every one when the GM allows it. */
  private mine(token: Token): boolean {
    const { playersMoveAnyPc, myParticipantId } = this.board.viewer;
    return (
      token.type === 'PC' && (playersMoveAnyPc || token.ownerParticipantId === myParticipantId)
    );
  }

  /** The pointer came onto a token, or left it: the name of the one under it shows. */
  private setHovered(id: string | null): void {
    if (id !== this.hoveredId) {
      this.hoveredId = id;
      this.arrangeNames();
      this.board.requestRender();
    }
  }

  /**
   * The pointer is over a token: tells its center and size on the screen, to list its states; over one of its badges,
   * also which, and its center and size on the screen, to tell what it means.
   */
  hover(id: string): void {
    const view = this.views.get(id);
    if (!view) {
      return;
    }
    const { scale } = this.board.view;
    const center = this.board.view.toScreen(view.container.position);
    const spot =
      this.hoveredBadge?.id === id
        ? view.badgeSpots.find((b) => b.key !== null && b.key === this.hoveredBadge!.key)
        : undefined;
    const badge = spot
      ? {
          key: spot.key!,
          x: center.x + spot.x * scale,
          y: center.y + spot.y * scale,
          radius: STATE_BADGE_RADIUS * scale,
        }
      : null;
    this.board.callbacks.hoverToken(id, center.x, center.y, view.radius * scale, badge);
  }

  /** The badge under the pointer, from the token's center; null when none is (or the one counting the rest is). */
  private badgeAt(view: TokenView, local: { x: number; y: number }): string | null {
    const spot = view.badgeSpots.find(
      (b) => Math.hypot(local.x - b.x, local.y - b.y) <= STATE_BADGE_RADIUS,
    );
    return spot?.key ?? null;
  }

  /** A token is pressed to be dragged: it comes to the front, and follows the pointer from where it was grabbed. */
  startDrag(id: string, container: Container, e: Press): void {
    const pointer = this.board.view.toBoard(e.global);
    this.drag = {
      id,
      offset: new Point(container.x - pointer.x, container.y - pointer.y),
      startX: container.x,
      startY: container.y,
      lastSent: 0,
      x: container.x,
      y: container.y,
      alt: false,
      states: e.shiftKey,
      sent: false,
      blocked: null,
      waypoints: [],
      bends: new Set(),
      marks: [],
      route: [],
      planned: '',
      walls: this.wallsCount(),
    };
    this.raise(this.board.viewer.selectedId); // to the front
    this.board.requestRender();
  }

  /**
   * Moves the dragged token under the pointer, freely: the GM's token snap, or {@code alt} (Alt held) where tokens go
   * anywhere, only decides where it lands, which the ring shows (see {@link landing}). Alt pressed or let go with the
   * pointer still comes here too.
   */
  dragTo(screen: Point, alt: boolean): void {
    if (!this.drag) {
      return;
    }
    const view = this.views.get(this.drag.id);
    if (!view) {
      return;
    }
    const { view: boardView } = this.board;
    const pointer = boardView.toBoard(screen);
    const x = Math.round(boardView.clampX(pointer.x + this.drag.offset.x));
    const y = Math.round(boardView.clampY(pointer.y + this.drag.offset.y));
    const changed = alt !== this.drag.alt || this.wallsCount() !== this.drag.walls;
    this.drag.alt = alt;
    if (x === this.drag.x && y === this.drag.y) {
      if (changed) {
        this.planLeg(this.drag);
        this.placeDragged(view.container);
        this.showLanding();
        this.board.requestRender();
      }
      return;
    }
    this.drag.x = x;
    this.drag.y = y;
    this.planLeg(this.drag);
    const at = this.placeDragged(view.container);
    this.showLanding();
    this.arrangeNames();
    this.board.requestRender();
    this.sendStep(view, at);
  }

  /** Shift was pressed or let go of, or the GM changed whether walls stop their drags: the drag under way follows. */
  modifiersChanged(): void {
    const view = this.drag ? this.views.get(this.drag.id) : undefined;
    if (view && this.wallsCount() !== this.drag!.walls) {
      this.wayChanged(view);
    }
  }

  /**
   * A step of the drag under way goes to the others, where the token is shown and with the waypoints it goes by, unless
   * one went less than {@link DRAG_SEND_INTERVAL_MS} ago.
   */
  private sendStep(view: TokenView, at: BoardPoint): void {
    const drag = this.drag!;
    const now = performance.now();
    if (now - drag.lastSent < DRAG_SEND_INTERVAL_MS) {
      return;
    }
    drag.lastSent = now;
    drag.sent = true;
    this.board.callbacks.moveToken(
      drag.id,
      at.x,
      at.y,
      view.token.rotation ?? 0,
      false,
      this.board.mapId(),
      ...wayOf(drag),
    );
  }

  /**
   * The waypoint key while a token is dragged: where the token would land now becomes a spot its way goes by, with the
   * bends of the way round walls that lead to it, and the drag goes on from there as a new leg. False when no token is
   * dragged; true, with nothing added, when the token would land where the way is already, or the way would have more
   * than {@link MAX_WAYPOINTS} spots.
   */
  addWaypoint(): boolean {
    const drag = this.drag;
    const view = drag ? this.views.get(drag.id) : undefined;
    if (!drag || !view) {
      return false;
    }
    const spot = this.landingOf(drag);
    const last = drag.route.at(-1) ?? drag.waypoints.at(-1) ?? { x: drag.startX, y: drag.startY };
    if (
      (spot.x === last.x && spot.y === last.y) ||
      drag.waypoints.length + drag.route.length >= MAX_WAYPOINTS
    ) {
      return true;
    }
    drag.marks.push(drag.waypoints.length);
    for (const bend of drag.route) {
      drag.bends.add(drag.waypoints.length);
      drag.waypoints.push(bend);
    }
    drag.route = [];
    drag.waypoints.push({ x: spot.x, y: spot.y });
    this.wayChanged(view);
    return true;
  }

  /**
   * Backspace while a token is dragged: the last waypoint is taken back, with the bends round walls that led to it.
   * False when there is none to take back.
   */
  removeWaypoint(): boolean {
    const drag = this.drag;
    const view = drag ? this.views.get(drag.id) : undefined;
    if (!drag || !view || !drag.waypoints.length) {
      return false;
    }
    const length = drag.marks.pop() ?? drag.waypoints.length - 1;
    drag.waypoints.length = length;
    for (const bend of [...drag.bends]) {
      if (bend >= length) {
        drag.bends.delete(bend);
      }
    }
    this.wayChanged(view);
    return true;
  }

  /** The waypoints of the drag changed: the leg under way starts elsewhere, so a wall may stop it, or no longer. */
  private wayChanged(view: TokenView): void {
    const drag = this.drag!;
    this.planLeg(drag);
    const at = this.placeDragged(view.container);
    this.showLanding();
    this.board.requestRender();
    this.sendStep(view, at);
  }

  /**
   * Puts the dragged token where the pointer has it, or, stopped by a wall, where it stops, so nobody sees it pass the
   * wall; returns where that is.
   */
  private placeDragged(container: Container): { x: number; y: number } {
    const drag = this.drag!;
    const at = drag.blocked?.stop ?? { x: drag.x, y: drag.y };
    container.position.set(at.x, at.y);
    return at;
  }

  /**
   * The viewer's drag stopped by a wall: where the token stops, where the wall is, and where the pointer has it;
   * null when there is no drag, or nothing stops it.
   */
  blocked(): BlockedDrag | null {
    const drag = this.drag;
    return drag?.blocked
      ? {
          ...drag.blocked,
          pointer: { x: drag.x, y: drag.y },
          size: this.sizeOf(drag.id),
          ...(this.mayPassWithShift() ? { passWithShift: true } : {}),
        }
      : null;
  }

  /**
   * Esc: the drag under way ends with the token back where it started, as told to the others who were shown any of the
   * way. False when no token is dragged.
   */
  cancelDragBack(): boolean {
    const drag = this.drag;
    if (!drag) {
      return false;
    }
    this.drag = null;
    const view = this.views.get(drag.id);
    view?.container.position.set(drag.startX, drag.startY);
    if (drag.sent) {
      this.board.callbacks.moveToken(
        drag.id,
        drag.startX,
        drag.startY,
        view?.token.rotation ?? 0,
        true,
        this.board.mapId(),
      );
    }
    this.showLanding();
    this.raise(this.board.viewer.selectedId);
    this.arrangeNames();
    this.board.requestRender();
    return true;
  }

  /**
   * The dragged token is let go: where it ended is sent. Pressed with Shift and not moved, its states open
   * instead.
   */
  endDrag(): void {
    if (!this.drag) {
      return;
    }
    const drag = this.drag;
    const { id, x, y, states, sent } = drag;
    const view = this.views.get(id);
    if (
      states &&
      !sent &&
      !drag.waypoints.length &&
      view &&
      x === view.token.x &&
      y === view.token.y
    ) {
      const center = this.board.view.toScreen(view.container.position);
      this.board.callbacks.openStates(id, center.x, center.y);
    } else {
      // It lands where the ring showed, at once: the server puts it there too.
      const spot = this.landingOf(drag);
      view?.container.position.set(spot.x, spot.y);
      this.board.callbacks.moveToken(
        id,
        spot.x,
        spot.y,
        view?.token.rotation ?? 0,
        true,
        this.board.mapId(),
        ...this.dropOf(drag),
      );
      this.board.callbacks.releaseToken(id);
    }
    this.drag = null;
    this.showLanding();
    this.raise(this.board.viewer.selectedId);
    this.arrangeNames();
    this.board.requestRender();
  }

  /**
   * Ends the drag under way without a release (another map is shown): where the token is now is sent if the others
   * were shown any of the way, so they do not keep it where the server never put it. Nothing opens.
   */
  finishDrag(): void {
    const drag = this.drag;
    this.drag = null;
    this.showLanding();
    if (!drag?.sent) {
      return;
    }
    const rotation = this.views.get(drag.id)?.token.rotation ?? 0;
    const spot = this.landingOf(drag);
    this.board.callbacks.moveToken(
      drag.id,
      spot.x,
      spot.y,
      rotation,
      true,
      this.board.mapId(),
      ...this.dropOf(drag),
    );
  }

  /**
   * What the drop of the drag says of its way: its waypoints, and for the GM that walls stop it when they have them do
   * so, and that it places a PC rather than walks it.
   */
  private dropOf(drag: NonNullable<TokenLayer['drag']>): [BoardPoint[]?, MoveChoices?] {
    const [way] = wayOf(drag);
    const token = this.views.get(drag.id)?.token;
    const how: MoveChoices = {
      ...(this.board.viewer.isGm && drag.walls ? { wallsStop: true } : {}),
      ...(token && this.waysExplored(token) && this.places(drag) ? { placed: true } : {}),
    };
    return Object.keys(how).length ? [way ?? [], how] : wayOf(drag);
  }

  /** Whether the drag started where new PCs are put: it places the PC on the map, it does not walk it. */
  private places(drag: NonNullable<TokenLayer['drag']>): boolean {
    const area = this.board.state()?.pcArea;
    return !!area && containsPoint(area, { x: drag.startX, y: drag.startY });
  }

  /**
   * The viewer's drag under way, for the distance it went to show: where the token started, where the pointer has it,
   * and where it would land; and the others' drags the state tells of ({@code othersDrags}: where each started), to
   * where their tokens are now. None for a token no longer shown. {@code shown} is the viewer's choice: none, only
   * their own drag, or all of them. A GM's drag of a PC whose way is explored shows its
   * line whatever they chose, without how far it went, dashed when it goes through a wall: then only where the PC lands
   * is explored.
   */
  moves(othersDrags: ReadonlyMap<string, OthersDrag>, shown: MoveDistances): TokenMoveLine[] {
    const moves: TokenMoveLine[] = [];
    const drag = this.drag;
    const dragged = drag ? this.views.get(drag.id) : undefined;
    const explores = !!drag && !!dragged && this.waysExplored(dragged.token) && !this.places(drag);
    if (drag && dragged && (shown !== 'NONE' || explores)) {
      moves.push({
        from: { x: drag.startX, y: drag.startY },
        via: [...drag.waypoints, ...drag.route],
        bends: [...drag.bends, ...drag.route.map((_, i) => drag.waypoints.length + i)],
        at: drag.blocked?.stop ?? { x: drag.x, y: drag.y },
        lands: this.landingOf(drag),
        size: sizeOf(dragged.token),
        ...(shown === 'NONE' ? { lineOnly: true } : {}),
        ...(explores && this.passesWall(drag) ? { dashed: true } : {}),
      });
    }
    if (shown !== 'ALL') {
      return moves;
    }
    for (const [id, from] of othersDrags) {
      const view = this.views.get(id);
      if (view && id !== drag?.id) {
        const at = { x: view.token.x, y: view.token.y };
        const start = { x: from.x, y: from.y };
        moves.push({
          from: start,
          via: from.waypoints ?? [],
          at,
          lands: at,
          size: sizeOf(view.token),
        });
      }
    }
    return moves;
  }

  /** Whether what the token passes when the GM drags it is explored: for a PC that sees, on a map where ways are. */
  private waysExplored(token: Token): boolean {
    return (
      this.board.viewer.isGm &&
      !!this.board.state()?.exploresWays &&
      token.type === 'PC' &&
      (token.visionRadius ?? 0) > 0
    );
  }

  /** Whether the way of the drag goes through a wall, as the server tells it; never while walls stop it. */
  private passesWall(drag: NonNullable<TokenLayer['drag']>): boolean {
    if (drag.walls) {
      return false;
    }
    const way = [
      { x: drag.startX, y: drag.startY },
      ...drag.waypoints,
      ...drag.route,
      this.landingOf(drag),
    ];
    const walls = this.wallsStopping();
    return way.some((at, i) => i > 0 && firstWallHit(way[i - 1], at, walls) >= 0);
  }

  /** Forgets the drag under way, sending nothing. */
  cancelDrag(): void {
    this.drag = null;
    this.showLanding();
  }

  /**
   * Where the dragged token lands: where the GM's token snap lets it, from where the pointer has it (see
   * {@link placeAt}), or, stopped by a wall, where it stops.
   */
  private landingOf(drag: NonNullable<TokenLayer['drag']>): { x: number; y: number } {
    return drag.blocked?.stop ?? this.placeAt(drag.x, drag.y, drag);
  }

  /**
   * Where the dragged token put down at (x, y) lands: where the GM's token snap lets it; where tokens go anywhere, on the
   * nearest half square while Alt is held, like walls and lines. Kept on the board.
   */
  private placeAt(x: number, y: number, drag: { id: string; alt: boolean }): BoardPoint {
    const { viewer, view } = this.board;
    const spot = tokenDrop(
      x,
      y,
      viewer.tokenSnap,
      drag.alt,
      GRID_SIZE,
      this.sizeOf(drag.id),
      viewer.gridShape,
    );
    const at = { x: view.clampX(spot.x), y: view.clampY(spot.y) };
    // A hex's middle or corner is no whole pixel: kept exact, it is where the server puts the token too.
    const onHexes = isHexes(viewer.gridShape) && (viewer.tokenSnap !== 'FREE' || drag.alt);
    return onHexes ? at : { x: Math.round(at.x), y: Math.round(at.y) };
  }

  /** The size of the token with this id, in squares across; 1 for one no longer shown. */
  private sizeOf(id: string): number {
    const token = this.views.get(id)?.token;
    return token ? sizeOf(token) : 1;
  }

  /**
   * Whether walls count for the viewer's drags: a player's as the map says; the GM's as they chose, or the other way
   * round while Shift is held.
   */
  private wallsCount(): boolean {
    const { isGm, wallsStop, wallsStopMyDrags, shiftHeld } = this.board.viewer;
    return isGm ? wallsStopMyDrags !== shiftHeld : wallsStop;
  }

  /** Whether the GM, stopped by a wall, gets through it by holding Shift: not when it is Shift that has walls count. */
  private mayPassWithShift(): boolean {
    const { isGm, wallsStopMyDrags } = this.board.viewer;
    return isGm && wallsStopMyDrags && !isTouchScreen();
  }

  /**
   * Works out the leg under way, from the last waypoint to where the token would land, while walls count for it (see
   * {@link wallsCount}): straight when no wall the viewer knows of is in the way; round the walls by the
   * shortest way ({@link findWay}) where the players' tokens go round them, unless the first wall in the way is a closed
   * door, which the token stops at so it can be opened; otherwise, or when no way round gets there, stopped where the
   * server stops it (see {@link wallStop}), which goes by every wall, so a wall in the dark may stop it sooner. A PC the GM drags
   * goes round the walls the players know of, as its player's drag would, and stops at any other, which the GM sees.
   */
  private planLeg(drag: NonNullable<TokenLayer['drag']>): void {
    const from = drag.waypoints.at(-1) ?? { x: drag.startX, y: drag.startY };
    const to = this.placeAt(drag.x, drag.y, drag);
    const count = this.wallsCount();
    const key = `${from.x},${from.y};${to.x},${to.y};${drag.alt};${count}`;
    drag.walls = count;
    if (key === drag.planned) {
      return;
    }
    drag.planned = key;
    drag.route = [];
    drag.blocked = null;
    if (!count) {
      return;
    }
    const walls = this.wallsStopping();
    const known = this.views.get(drag.id)?.token.type === 'PC' ? this.wallsKnown() : walls;
    this.planAmong(drag, from, to, known);
    if (known !== walls) {
      this.stopAtUnknown(drag, from, to, walls);
    }
  }

  /**
   * The leg, worked out among the walls the players know of, stops at the first other wall on it: its bends before that
   * stay, and the token goes no further.
   */
  private stopAtUnknown(
    drag: NonNullable<TokenLayer['drag']>,
    from: BoardPoint,
    to: BoardPoint,
    walls: readonly Wall[],
  ): void {
    const legs = [from, ...drag.route, drag.blocked?.stop ?? to];
    for (let i = 1; i < legs.length; i++) {
      const blocked = this.wallStopOf(drag, legs[i - 1], legs[i], walls);
      if (blocked) {
        drag.route = drag.route.slice(0, i - 1);
        drag.blocked = blocked;
        return;
      }
    }
  }

  /** Works out the leg from {@code from} to {@code to} among {@code walls}: see {@link planLeg}. */
  private planAmong(
    drag: NonNullable<TokenLayer['drag']>,
    from: BoardPoint,
    to: BoardPoint,
    walls: readonly Wall[],
  ): void {
    const first = firstWallOnWay(from, to, walls);
    if (!first) {
      return;
    }
    const room = MAX_WAYPOINTS - drag.waypoints.length - 1;
    const { isGm, wallsRoute, tokenSnap, gridShape } = this.board.viewer;
    if ((isGm || wallsRoute) && !isClosedDoor(first) && room > 0) {
      const way = findWay(from, to, walls, {
        shape: gridShape,
        diagonals: this.board.state()?.diagonals ?? 'EACH_COUNTS_ONE',
        square: GRID_SIZE,
        size: this.sizeOf(drag.id),
        bounds: this.board.view.board,
        place: (x, y) => this.placeAt(x, y, drag),
        maxVia: room,
        // By half squares where tokens land on them or anywhere; on hexes, half hexes where they land anywhere.
        halfSteps: isHexes(gridShape) ? tokenSnap === 'FREE' && !drag.alt : tokenSnap !== 'GRID',
      });
      drag.route = way.via;
      if (!way.reached) {
        const last = way.via.at(-1) ?? from;
        const hit = firstWallHit(last, to, walls);
        const wall =
          hit < 0
            ? way.end
            : { x: last.x + (to.x - last.x) * hit, y: last.y + (to.y - last.y) * hit };
        drag.blocked = { stop: way.end, wall };
      }
      return;
    }
    drag.blocked = this.wallStopOf(drag, from, to, walls);
  }

  /** The walls of the state that stop tokens ({@link stopsTokens}): the same array while the state's walls stay. */
  private wallsStopping(): Wall[] {
    const of = this.board.state()?.walls ?? NO_WALLS;
    if (this.stopWalls?.of !== of) {
      this.stopWalls = { of, walls: of.filter(stopsTokens) };
    }
    return this.stopWalls.walls;
  }

  /**
   * Of the walls that stop tokens, those the players know of, each as far as they have seen it: all of them for a
   * player, who has no others, and on a map without fog. The same array while the state's walls and fog stay.
   */
  private wallsKnown(): readonly Wall[] {
    const walls = this.wallsStopping();
    const known = this.board.viewer.isGm ? this.board.state()?.fog?.knownWalls : null;
    if (!known) {
      return walls;
    }
    if (this.knownWalls?.of !== walls || this.knownWalls.known !== known) {
      const parts = new Map(known.map((part) => [part.id, part]));
      this.knownWalls = {
        of: walls,
        known,
        walls: walls.flatMap((wall) => {
          const part = parts.get(wall.id);
          return part ? [stretchOf(wall, part)] : [];
        }),
      };
    }
    return this.knownWalls.walls;
  }

  /** Where the walls stop a token dragged straight from {@code from} to {@code to}: see {@link wallStop}. */
  private wallStopOf(
    drag: NonNullable<TokenLayer['drag']>,
    from: BoardPoint,
    to: BoardPoint,
    walls: readonly Wall[],
  ): WallStopped | null {
    const snapping = this.board.viewer.tokenSnap !== 'FREE' || drag.alt;
    const stopped = wallStop(
      from,
      to,
      walls,
      snapping ? (x, y) => this.placeAt(x, y, drag) : null,
      (this.sizeOf(drag.id) * GRID_SIZE) / 2,
      GRID_SIZE / 10,
    );
    // Where tokens land anywhere it stops on a whole pixel, as they land; a spot of the placement is one already.
    return stopped && !snapping
      ? { ...stopped, stop: { x: Math.round(stopped.stop.x), y: Math.round(stopped.stop.y) } }
      : stopped;
  }

  /** Puts the landing ring where the dragged token will land while tokens snap, and hides it otherwise. */
  private showLanding(): void {
    const drag = this.drag;
    const snapping = !!drag && (this.board.viewer.tokenSnap !== 'FREE' || drag.alt);
    this.landing.visible = snapping;
    if (drag && snapping) {
      const token = this.views.get(drag.id)?.token;
      const spot = this.landingOf(drag);
      this.drawLanding(token ? sizeOf(token) : 1, spot);
      this.landing.position.set(spot.x, spot.y);
    }
  }

  /**
   * Draws the landing ring for a token of this size landing at {@code at}: its disc, and for one of more than a square
   * its squares, or on hexes its hexes (whose shape depends on where it lands: three hexes point up or down).
   */
  private drawLanding(size: number, at: { x: number; y: number }): void {
    const shape = this.board.viewer.gridShape;
    const across = footprintSquares(size);
    const hexes =
      isHexes(shape) && across > 1
        ? hexFootprint(shape, at.x, at.y, size).map((hex) =>
            hexCorners(shape, hex).map((c) => ({ x: c.x - at.x, y: c.y - at.y })),
          )
        : null;
    const key = `${size} ${hexes?.map((h) => `${Math.round(h[0].x)},${Math.round(h[0].y)}`).join(' ') ?? ''}`;
    if (key === this.landingKey) {
      return;
    }
    this.landingKey = key;
    this.landing.clear();
    if (hexes) {
      for (const corners of hexes) {
        this.landing.poly(insetHex(corners));
      }
      this.landing.fill({ color: SELECTION_COLOR, alpha: LANDING_SQUARES_ALPHA });
    } else if (across > 1) {
      const half = (across * GRID_SIZE) / 2;
      for (let i = 0; i < across; i++) {
        for (let j = 0; j < across; j++) {
          this.landing.rect(
            -half + i * GRID_SIZE + 1,
            -half + j * GRID_SIZE + 1,
            GRID_SIZE - 2,
            GRID_SIZE - 2,
          );
        }
      }
      this.landing.fill({ color: SELECTION_COLOR, alpha: LANDING_SQUARES_ALPHA });
    }
    this.landing
      .circle(0, 0, tokenRadius(size))
      .fill({ color: SELECTION_COLOR, alpha: LANDING_FILL_ALPHA })
      .stroke({ width: LANDING_RING_WIDTH, color: SELECTION_COLOR, alpha: LANDING_RING_ALPHA });
  }

  /** The token with this id as something to turn, or null when there is none. */
  turnable(id: string | null): Turnable | null {
    const token = id ? this.views.get(id) : undefined;
    if (!token) {
      return null;
    }
    return {
      kind: 'token',
      id: token.token.id,
      container: token.container,
      turned: token.face,
      rotation: token.token.rotation ?? 0,
      top: -(token.radius + 9),
      movable: this.canDrag(token.token),
    };
  }

  /** Turns the token's face; the pointer shows once it faces any other way than up. */
  private face(view: TokenView, rotation: number): void {
    view.face.angle = rotation;
    view.pointer.visible = rotation !== 0;
  }

  private createView(token: Token, signature: string, state: RenderState): TokenView {
    const { color, alpha } = parseColor(token.color);
    const size = sizeOf(token);
    const radius = tokenRadius(size);
    const container = new Container();
    container.interactiveChildren = false;
    const face = new Container();
    container.addChild(face);

    const rim = token.type === 'PC' ? 0xffffff : 0x1a1a1a;
    const body = new Graphics()
      .circle(0, 0, radius)
      .fill({ color, alpha })
      // As thick on every token of a square or more; thinner on a ½ token, whose disc would be mostly rim.
      .stroke({ width: Math.min(4, radius / 7), color: rim, alpha: 0.95 });
    face.addChild(body);

    const initialsText = new Text({
      text: initials(token.label),
      style: {
        fontFamily: 'system-ui, sans-serif',
        fontSize: INITIALS_FONT_SIZE * Math.min(size, 2),
        fontWeight: '700',
        fill: 0xffffff,
        stroke: { color: 0x000000, width: 3 },
      },
    });
    initialsText.anchor.set(0.5);
    face.addChild(initialsText);

    if (token.imageId) {
      this.addImage(face, state.tokenImageUrl(token.imageId), initialsText, radius);
    }

    // A notch on the rim at the top of the face, so it points the way the token is turned.
    const pointer = new Graphics()
      .poly([0, -radius - 9, -7, -radius + 1, 7, -radius + 1])
      .fill({ color: rim, alpha: 0.95 })
      .stroke({ width: 1.5, color: token.type === 'PC' ? 0x1a1a1a : 0xffffff, alpha: 0.8 });
    face.addChild(pointer);

    const name = new Text({
      text: token.label,
      style: {
        fontFamily: 'system-ui, sans-serif',
        fontSize: TOKEN_NAME_FONT_SIZE,
        fontWeight: '600',
        fill: 0xffffff,
        stroke: { color: 0x000000, width: 4 },
        // A long name goes on to a next line between words, centered, rather than running far to the sides.
        wordWrap: true,
        wordWrapWidth: TOKEN_NAME_WRAP_WIDTH,
        align: 'center',
      },
    });
    name.anchor.set(0.5, 0);
    name.scale.set(tokenNameScale(this.board.view.scale));
    const height = new Text({
      text: '',
      style: {
        fontFamily: 'system-ui, sans-serif',
        fontSize: HEIGHT_FONT_SIZE,
        fontWeight: '700',
        fill: ABOVE_COLOR,
        stroke: { color: 0x000000, width: 4 },
      },
    });
    height.anchor.set(0.5, 0);
    height.scale.set(tokenNameScale(this.board.view.scale));
    this.names.addChild(name, height); // placed under the token by arrangeNames

    const selection = markUi(
      new Graphics().circle(0, 0, radius + 6).stroke({ width: 3, color: SELECTION_COLOR }),
    );
    selection.visible = token.id === this.board.viewer.selectedId;
    // Under the face, so the pointer on the rim is drawn over the ring.
    container.addChildAt(selection, 0);

    // Outside the selection's ring, so both show on the token whose turn it is and that is selected.
    const turnRing = new Graphics()
      .circle(0, 0, radius + TURN_RING_GAP)
      .stroke({ width: TURN_RING_WIDTH, color: TURN_RING_COLOR });
    turnRing.visible = false;
    container.addChildAt(turnRing, 0);

    // A green tick in the top right corner once the token has acted this turn; it stays put when the token turns.
    const corner = radius * Math.SQRT1_2;
    const actedBadge = new Graphics()
      .circle(0, 0, ACTED_BADGE_RADIUS)
      .fill({ color: 0x2e9e4f })
      .stroke({ width: 2, color: 0xffffff })
      .moveTo(-4.5, 0.5)
      .lineTo(-1.5, 3.5)
      .lineTo(4.5, -3)
      .stroke({ width: 2.5, color: 0xffffff, cap: 'round', join: 'round' });
    actedBadge.position.set(corner, -corner);
    actedBadge.visible = false;
    container.addChild(actedBadge);

    // An amber flame in the lower right corner while the light it carries is about to go out.
    const lightBadge = new Container();
    lightBadge.addChild(
      new Graphics()
        .circle(0, 0, STATE_BADGE_RADIUS)
        .fill({ color: LIGHT_BADGE_COLOR })
        .stroke({ width: 1.5, color: 0xffffff }),
    );
    lightBadge.position.set(corner, corner);
    lightBadge.visible = false;
    container.addChild(lightBadge);
    this.loadBadgeIcon('state-burning')
      .then((texture) => {
        if (lightBadge.destroyed) {
          return;
        }
        const icon = new Sprite(texture);
        icon.anchor.set(0.5);
        icon.scale.set(STATE_ICON_SIZE / texture.width);
        lightBadge.addChild(icon);
        this.board.requestRender();
      })
      .catch((error) => console.error('Could not draw the flame of a light', error));

    const badges = new Container();
    container.addChild(badges);

    container.on('pointerdown', (e: FederatedPointerEvent) =>
      this.events.pointerDown(token.id, container, e),
    );
    container.on('pointerover', (e: FederatedPointerEvent) => {
      this.setHovered(token.id);
      this.hoverBadge(token.id, e);
      this.events.pointerOver(token.id);
    });
    container.on('pointermove', (e: FederatedPointerEvent) => {
      // Onto a badge, off it, or from one to another: the tip tells what is under the pointer now.
      if (this.hoverBadge(token.id, e)) {
        this.events.pointerOver(token.id);
      }
    });
    container.on('pointerout', () => {
      this.setHovered(null);
      this.hoveredBadge = null;
      this.board.callbacks.hoverToken(null, 0, 0, 0);
    });
    const view: TokenView = {
      container,
      radius,
      face,
      pointer,
      name,
      height,
      token,
      signature,
      selection,
      actedBadge,
      lightBadge,
      turnRing,
      badges,
      badgesSignature: '',
      badgeSpots: [],
    };
    // The disc and its badges, which stick out over the rim.
    const disc = new Circle(0, 0, radius);
    container.hitArea = {
      contains: (x: number, y: number) =>
        disc.contains(x, y) ||
        view.badgeSpots.some((b) => Math.hypot(x - b.x, y - b.y) <= STATE_BADGE_RADIUS),
    };
    this.face(view, token.rotation ?? 0);
    return view;
  }

  /**
   * Remembers the badge under the pointer on the token; true when that changed (onto one, off it, or to another).
   */
  private hoverBadge(id: string, e: FederatedPointerEvent): boolean {
    const view = this.views.get(id);
    // Most tokens have no badges: no need to work out where on the token the pointer is.
    const key = view?.badgeSpots.length
      ? this.badgeAt(view, view.container.toLocal(e.global))
      : null;
    const before = this.hoveredBadge?.id === id ? this.hoveredBadge.key : null;
    this.hoveredBadge = key === null ? null : { id, key };
    return key !== before;
  }

  /**
   * The badges of the token's Total HP wound (in red) and states (in purple) along the left of its rim, from the lower
   * left up to the top; past {@link MAX_STATE_BADGES} the last one counts the rest. A state set for some turns shows
   * how many are left.
   */
  private syncBadges(view: TokenView, shown: readonly TokenBadge[]): void {
    const signature = badgesSignature(shown);
    if (signature === view.badgesSignature) {
      return;
    }
    view.badgesSignature = signature;
    view.badges.removeChildren().forEach((child) => child.destroy({ children: true }));
    const overflow = shown.length > MAX_STATE_BADGES;
    const badges = overflow ? shown.slice(0, MAX_STATE_BADGES - 1) : shown;
    const place = (index: number): { x: number; y: number } => {
      const angle = ((STATE_BADGE_FIRST_ANGLE + index * STATE_BADGE_STEP) * Math.PI) / 180;
      const distance = Math.max(view.radius, MIN_BADGE_RING) + 2;
      return { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance };
    };
    view.badgeSpots = badges.map((b, index) => ({ key: b.key, ...place(index) }));
    badges.forEach((shownBadge, index) => {
      const turnsLeft = 'turnsLeft' in shownBadge ? shownBadge.turnsLeft : null;
      const badge = new Container();
      badge.position.copyFrom(place(index));
      badge.addChild(
        new Graphics()
          .circle(0, 0, STATE_BADGE_RADIUS)
          .fill({ color: 'wound' in shownBadge ? WOUND_BADGE_COLOR : STATE_BADGE_COLOR })
          .stroke({ width: 1.5, color: 0xffffff }),
      );
      this.loadBadgeIcon(badgeIcon(shownBadge))
        .then((texture) => {
          if (badge.destroyed) {
            return;
          }
          const icon = new Sprite(texture);
          icon.anchor.set(0.5);
          icon.scale.set(STATE_ICON_SIZE / texture.width);
          badge.addChildAt(icon, 1);
          this.board.requestRender();
        })
        .catch((error) => console.error('Could not draw a state icon', error));
      if (turnsLeft !== null) {
        const turns = new Text({
          text: String(turnsLeft),
          style: {
            fontFamily: 'system-ui, sans-serif',
            fontSize: 10,
            fontWeight: '700',
            fill: 0xffd60a,
            stroke: { color: 0x000000, width: 3 },
          },
        });
        turns.anchor.set(0.5);
        turns.position.set(-STATE_BADGE_RADIUS + 1, STATE_BADGE_RADIUS - 2);
        badge.addChild(turns);
      }
      view.badges.addChild(badge);
    });
    if (overflow) {
      view.badgeSpots.push({ key: null, ...place(MAX_STATE_BADGES - 1) });
      const more = new Container();
      more.position.copyFrom(place(MAX_STATE_BADGES - 1));
      more.addChild(
        new Graphics()
          .circle(0, 0, STATE_BADGE_RADIUS)
          .fill({ color: STATE_BADGE_COLOR })
          .stroke({ width: 1.5, color: 0xffffff }),
      );
      const count = new Text({
        text: `+${shown.length - badges.length}`,
        style: {
          fontFamily: 'system-ui, sans-serif',
          fontSize: 10,
          fontWeight: '700',
          fill: 0xffffff,
        },
      });
      count.anchor.set(0.5);
      more.addChild(count);
      view.badges.addChild(more);
    }
  }

  /** A badge's icon drawn white, as a texture; made once per icon. */
  private loadBadgeIcon(icon: IconName): Promise<Texture> {
    return this.board.textures.get(`state:${icon}`, async () => {
      const image = new Image();
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(iconSvg(icon, '#ffffff', 48))}`;
      await image.decode();
      return { texture: Texture.from(image, true) };
    });
  }

  private addImage(container: Container, url: string, initialsText: Text, radius: number): void {
    this.board
      .loadTexture(url)
      .then((texture) => {
        if (container.destroyed) {
          return;
        }
        const sprite = new Sprite(texture);
        sprite.anchor.set(0.5);
        sprite.scale.set((radius * 2) / Math.min(texture.width, texture.height));
        const mask = new Graphics().circle(0, 0, radius - 2).fill(0xffffff);
        sprite.mask = mask;
        container.addChildAt(mask, 1);
        container.addChildAt(sprite, 2);
        initialsText.visible = false;
        this.board.requestRender();
      })
      .catch((error) => console.error('Could not load token image', error));
  }

  /**
   * With the select tool every token can be hovered, to show its states and wounds; only those the viewer may move
   * take a press, the others leave it to the board (which pans).
   */
  private applyInteractivity(view: TokenView): void {
    const hoverable = this.board.viewer.tool === 'select';
    const draggable = hoverable && this.canDrag(view.token);
    view.container.eventMode = hoverable ? 'static' : 'none';
    view.container.cursor = !draggable
      ? hoverable && this.pausedFor(view.token)
        ? 'not-allowed'
        : 'default'
      : this.board.viewer.rotateHeld
        ? 'crosshair'
        : 'grab';
  }
}

/** How tall a token's name is drawn, nothing for none (an empty text still measures a line). */
function nameHeight(view: TokenView): number {
  return view.name.text ? view.name.height : 0;
}

/** A hex's corners pulled a pixel in towards its middle, so the hexes of a landing ring show apart. */
function insetHex(corners: readonly { x: number; y: number }[]): number[] {
  const middle = {
    x: corners.reduce((sum, c) => sum + c.x, 0) / corners.length,
    y: corners.reduce((sum, c) => sum + c.y, 0) / corners.length,
  };
  return corners.flatMap((c) => {
    const away = Math.hypot(c.x - middle.x, c.y - middle.y);
    const keep = away > 0 ? (away - 1.5) / away : 1;
    return [middle.x + (c.x - middle.x) * keep, middle.y + (c.y - middle.y) * keep];
  });
}

/** The stretch of the wall the players know. */
function stretchOf(wall: Wall, { from, to }: KnownWall): Wall {
  const dx = wall.x2 - wall.x1;
  const dy = wall.y2 - wall.y1;
  return {
    ...wall,
    x1: wall.x1 + dx * from,
    y1: wall.y1 + dy * from,
    x2: wall.x1 + dx * to,
    y2: wall.y1 + dy * to,
  };
}

/** The waypoints a move of the drag sends: a copy, or nothing at all for a straight drag, whose moves say no more. */
function wayOf(drag: {
  waypoints: readonly BoardPoint[];
  route: readonly BoardPoint[];
}): [BoardPoint[]] | [] {
  const way = [...drag.waypoints, ...drag.route];
  return way.length ? [way] : [];
}
