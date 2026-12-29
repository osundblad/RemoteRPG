import { currentEntry, nextEntry, tokensOf } from '../core/combat';
import { timeRunning } from '../core/game-time';
import {
  afterNextRender,
  Component,
  computed,
  effect,
  ElementRef,
  input,
  OnDestroy,
  output,
  signal,
  viewChild,
} from '@angular/core';
import {
  AreaTemplate,
  CampaignState,
  coneDegrees,
  Floor,
  ImageUrlBuilder,
  Glow,
  MapState,
  Measure,
  OthersDrag,
  PlacedTemplate,
  PlacementArea,
  SessionInfo,
  SessionSettings,
  WallKind,
  WallSegment,
  WallCap,
  WallThickness,
  TravelHexes,
} from '../core/models';
import type { ShownWay } from '../pages/board/board-journey';
import { Brush } from '../travel/brush';
import { DEFAULT_WALL_WIDTHS } from './pixi/wall-shapes';
import type { SketchOptions } from './sketch-options';
import {
  DEFAULT_ERASE_COLORS,
  DEFAULT_FADED_NAME_OPACITY,
  EraseColors,
  MoveDistances,
} from '../core/settings.service';
import { PixiBoard, Tool, TOKEN_IMAGE_SIZE } from './pixi-board';
import { MeasureLine, ShownView, WallPart } from './pixi/board-api';
import { distancesOf, squareOf } from './distances';
import { tokenSnapOf } from './geometry';
import { EraserTool } from './pixi/tools';
import { Covered, UNCOVERED } from './pixi/view-maths';
import { unexploredFog } from './fog-mask';
import { placementAreas, PlacementAreas, PlacementKind } from './placement-areas';
import type { BoardBox, Rect } from './rect';

export interface TokenMove {
  tokenId: string;
  x: number;
  y: number;
  /** Degrees, clockwise. */
  rotation: number;
  /** True when the token was dropped; false for in-flight drag updates. */
  done: boolean;
  /** The map it was moved on; the one shown when left out. */
  mapId?: string;
  /** The spots a drag goes by on its way there, in order; missing or empty for straight there. */
  waypoints?: readonly { x: number; y: number }[];
  /** A GM's drop: walls stop it, as they stop the players' tokens. */
  wallsStop?: boolean;
  /** A GM's drop: it puts the PC there from the area for new PCs, so its way is not explored. */
  placed?: boolean;
}

export interface StrokeDraft {
  color: string;
  width: number;
  points: number[];
}

/** A sweep of the eraser that erases the parts of drawings within {@code radius} of its path. */
export interface EraserSweep {
  path: number[];
  radius: number;
}

export interface WallDraft {
  kind: WallKind;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface WallsDraft {
  kind: WallKind;
  segments: WallSegment[];
}

export interface NoteMove {
  noteId: string;
  x: number;
  y: number;
  done: boolean;
  /** The map it was moved on; the one shown when left out. */
  mapId?: string;
}

export interface ObjectMove {
  objectId: string;
  x: number;
  y: number;
  /** Degrees, clockwise. */
  rotation: number;
  done: boolean;
  /** The map it was moved on; the one shown when left out. */
  mapId?: string;
}

/** A square on the screen (viewport pixels). */
export interface ScreenBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * A PC or NPC under the pointer, and the square around it on the screen (viewport pixels); with {@code badge}, the
 * pointer is on one of its badges: its key (see {@code tokenBadges}) and the square around it.
 */
export interface TokenHover extends ScreenBox {
  tokenId: string;
  badge?: ScreenBox & { key: string };
}

/** A booklet hovered (id with page coordinates for the tooltip) or left (null). */
export interface NoteHover {
  noteId: string | null;
  x: number;
  y: number;
}

/** Where no light shines, always the same list so nothing is drawn again for it. */
const NO_GLOWS: readonly Glow[] = [];
/** The same for floors. */
const NO_FLOORS: readonly Floor[] = [];

/** Whether two views show the board the same. */
function sameView(a: ShownView | null, b: ShownView | null): boolean {
  return (
    a === b ||
    (!!a &&
      !!b &&
      a.x === b.x &&
      a.y === b.y &&
      a.scale === b.scale &&
      a.width === b.width &&
      a.height === b.height)
  );
}

/**
 * Hosts the PixiJS board. It only knows how to show one map and to report what the user did;
 * what happens next (network, permissions) is up to the parent.
 */
@Component({
  selector: 'app-board-canvas',
  template: `
    <div class="canvas" #host></div>
    <!-- Laid over the board by the page, e.g. the getting-started card. -->
    <ng-content />
    @if (failed()) {
      <p class="empty failed" role="alert">
        The board cannot be shown: this browser could not start WebGL. Turn on hardware acceleration
        in the browser's settings, or try another browser.
      </p>
    } @else if (!map()) {
      <p class="empty" role="status">
        {{ loading() ? 'Loading the board...' : 'The game master has not revealed a map yet.' }}
      </p>
    }
  `,
  styles: `
    :host {
      display: block;
      flex: 1;
      min-width: 0;
      position: relative;
    }
    /* In the middle of the part of the board the panels leave in sight. */
    .empty {
      position: absolute;
      inset: 0 var(--cover-right, 0px) 0 var(--cover-left, 0px);
      display: flex;
      align-items: center;
      justify-content: center;
      margin: 0;
      color: var(--muted);
      pointer-events: none;
    }
    .failed {
      padding: var(--space-lg);
      text-align: center;
      color: var(--error);
    }
    .canvas {
      width: 100%;
      height: 100%;
      position: relative;
      overflow: hidden;
      touch-action: none;
    }
  `,
})
export class BoardCanvas implements OnDestroy {
  /** The map to show; null when the player has not been shown any. */
  readonly map = input.required<MapState | null>();
  /** Whether the board has not arrived from the server yet, so a missing map means nothing yet. */
  readonly loading = input(false);
  readonly settings = input.required<SessionSettings | null>();
  readonly me = input.required<SessionInfo | null>();
  /** Resolves an image id to a URL; with a size, to a smaller copy of the image. */
  readonly imageUrl = input.required<ImageUrlBuilder>();
  readonly tool = input<Tool>('select');
  readonly penColor = input('#ff3b30');
  readonly penWidth = input(4);
  /** The color walls being drawn are previewed in. */
  readonly wallColor = input('#000000');
  /** The thickness new walls are drawn with, shown as they are drawn. */
  readonly wallThickness = input<WallThickness>('THIN');
  /** How new walls' free ends are drawn, shown as they are drawn. */
  readonly wallCap = input<WallCap>('ROUND');
  /** The walls, doors and windows selected with the wall select tool, which glow. */
  readonly selectedWalls = input<readonly string[]>([]);
  /** The drawings selected with the line select tool, which glow. */
  readonly selectedStrokes = input<readonly string[]>([]);
  /** The colors marking what the erasers would take, as the user chose on the settings page. */
  readonly eraseColors = input<EraseColors>(DEFAULT_ERASE_COLORS);
  readonly selectedTokenId = input<string | null>(null);
  readonly selectedObjectId = input<string | null>(null);
  /** GM: the floor selected, for the edit tool. */
  readonly selectedFloorId = input<string | null>(null);
  /** Every selected object, the primary {@link selectedObjectId} among them. */
  readonly selectedObjectIds = input<ReadonlySet<string>>(new Set());
  /** Whether pressing and holding pings, as the user chose on the settings page. */
  readonly pingOnHold = input(true);
  /** The user's choice: which dragged PCs/NPCs show how far they went. */
  readonly moveDistances = input<MoveDistances>('NONE');
  /** The GM's choice: walls stop the PCs and NPCs they drag. */
  readonly wallsStopMyDrags = input(false);
  /** How strongly a PC/NPC name partly covered by another shows, behind it, as the user chose (0 to 1). */
  readonly fadedNameOpacity = input(DEFAULT_FADED_NAME_OPACITY);
  /** The campaign's states, for the badges on the tokens. */
  readonly campaignStates = input<readonly CampaignState[]>([]);
  /** Whether the badges show how many turns the states have left. */
  readonly showStateTurns = input(true);
  /** Whether the campaign tracks Total HP, so a token that has lost some shows a blood drop badge. */
  readonly totalHpShown = input(false);
  /** The GM editing the map's placement areas: the areas to show and drag; null the rest of the time. */
  readonly placementAreas = input<PlacementAreas | null>(null);
  /**
   * How far the panels lie over the board from its left and right edges: the board is fitted and centered in the part
   * they leave in sight, and the page's notices sit in the middle of it.
   */
  readonly covered = input<Covered>(UNCOVERED);
  /** The viewer's color, that of their pings, for their measures with the ruler. */
  readonly measureColor = input('#ffffff');
  /** Whether the viewer's measures are a game master's (by the real role), shown to the players only when asked. */
  readonly measuresPrivate = input(false);
  /**
   * The tokens others are dragging, by id: where each drag started and the waypoints it goes by, for the way it took
   * and the distance it went to show.
   */
  readonly othersDrags = input<ReadonlyMap<string, OthersDrag>>(new Map());
  /** GM: the + Stairs tool in hand, with where the foot was clicked; null when it is not. */
  readonly stairsInHand = input<{ foot: { x: number; y: number } | null } | null>(null);
  /** A placement area moved or resized by the GM, in board pixels. */
  readonly placementAreaChanged = output<{ kind: PlacementKind; area: PlacementArea }>();

  readonly tokenMoved = output<TokenMove>();
  /** The viewer let go of a PC or NPC, dragged or just clicked, its place told with {@link tokenMoved}. */
  readonly tokenReleased = output<string>();
  /** The pointer came onto stairs that work (their object's id), or left them (null). */
  readonly stairsHovered = output<string | null>();
  /** GM, with the + Stairs tool: a click on the foot or the top of new stairs, in board pixels. */
  readonly stairsPlaced = output<{ x: number; y: number }>();
  readonly objectSelected = output<string | null>();
  /** GM: Ctrl/Cmd+click on an object, to add it to the selection or take it away. */
  readonly objectToggled = output<string>();
  /** GM: the objects a box selected (Shift+drag, or Ctrl/Cmd+drag); {@code add} with Ctrl/Cmd held. */
  readonly objectsBoxed = output<{ ids: string[]; add: boolean }>();
  readonly objectMoved = output<ObjectMove>();
  /** Selected objects dragged together. */
  readonly objectsMoved = output<ObjectMove[]>();
  readonly strokeDrawn = output<StrokeDraft>();
  readonly strokeErased = output<string>();
  readonly strokePartsErased = output<EraserSweep>();
  readonly tokenSelected = output<string | null>();
  readonly wallDrawn = output<WallDraft>();
  readonly wallsDrawn = output<WallsDraft>();
  readonly doorToggled = output<string>();
  /** GM, with the wall select tool: a wall, door or window clicked (null: none near), to add to those selected or not. */
  readonly wallSelected = output<{ id: string | null; add: boolean }>();
  /** GM, with the wall select tool: a box selected these walls (with Ctrl/Cmd, along with those selected). */
  readonly wallsBoxed = output<{ ids: string[]; add: boolean }>();
  /** GM, with the wall select tool: the walls selected were dragged this far (board pixels). */
  readonly wallsMoved = output<{ ids: string[]; dx: number; dy: number }>();
  /** With the line select tool: a drawing clicked (null: none near), to add to those selected or not. */
  readonly strokeSelected = output<{ id: string | null; add: boolean }>();
  /** With the line select tool: a box selected these drawings (with Ctrl/Cmd, along with those selected). */
  readonly strokesBoxed = output<{ ids: string[]; add: boolean }>();
  /** With the line select tool: the drawings selected were dragged this far (board pixels). */
  readonly strokesMoved = output<{ ids: string[]; dx: number; dy: number }>();
  readonly secretRevealed = output<string>();
  /** A found secret door the GM hid again with Ctrl/Cmd+click. */
  readonly secretHidden = output<string>();
  readonly wallErased = output<string>();
  /** A click of the wall part eraser: the stretch of the wall around the point, between the walls crossing it. */
  readonly wallPieceErased = output<{ id: string; x: number; y: number }>();
  /** A drag of the wall part eraser: the stretches of walls it went over. */
  readonly wallPartsErased = output<WallPart[]>();
  /** The eraser in effect: the one in hand, the other one of its pair while Shift is held, or none. */
  readonly eraserChanged = output<EraserTool | null>();
  /** GM: a new floor was drawn: its corners, x and y of each in turn. */
  readonly floorDrawn = output<number[]>();
  /** GM: a floor was pressed with the edit tool, or the board beside them (null). */
  readonly floorSelected = output<string | null>();
  /** GM: a floor's corners were dragged, or all of it. */
  readonly floorChanged = output<{ id: string; points: number[] }>();
  /** GM: what was drawn makes no floor, and why. */
  readonly floorRefused = output<string>();
  readonly notePlaced = output<{ x: number; y: number }>();
  /** GM, lining up the grid: a click on the middle of a square or hex of the picture, in board pixels. */
  readonly pointPicked = output<{ x: number; y: number }>();
  readonly noteMoved = output<NoteMove>();
  readonly noteOpened = output<string>();
  /** Press and hold or Alt+click: point at a spot; {@code pull} when Shift was held too. */
  readonly pinged = output<{ x: number; y: number; pull: boolean }>();
  /** The viewer measures with the ruler on a map, or took their measure away (no line). */
  readonly measured = output<{
    mapId: string;
    line: MeasureLine | null;
    ended: boolean;
    shown: boolean;
  }>();
  /** The viewer places an area template on a map, or took theirs away (none placed). */
  readonly templated = output<{
    mapId: string;
    placed: PlacedTemplate | null;
    ended: boolean;
    shown: boolean;
  }>();
  /** A GM takes away another's area template with the × on its plate. */
  readonly templateCleared = output<{ mapId: string; participantId: string; shown: boolean }>();
  readonly noteHovered = output<NoteHover>();
  /** Shift+click on a PC or NPC: show its states menu, centered on the token (viewport coordinates). */
  readonly statesRequested = output<{ tokenId: string; clientX: number; clientY: number }>();
  /** Ctrl/Cmd+click on a PC or NPC: show its hit points, centered on the token (viewport coordinates). */
  readonly hitPointsRequested = output<{ tokenId: string; clientX: number; clientY: number }>();
  /** A player pressed one of their PCs while the GM has paused the players' moves. */
  readonly movesPaused = output<void>();
  /** The GM right-clicked an object; where, in viewport pixels. */
  readonly objectMenuRequested = output<{ objectId: string; clientX: number; clientY: number }>();
  /** The GM right-clicked a PC or NPC; where, in viewport pixels. */
  readonly tokenMenuRequested = output<{ tokenId: string; clientX: number; clientY: number }>();
  /** The pointer is on a PC or NPC (null when it left), with the token's place on the screen (viewport pixels). */
  readonly tokenHovered = output<TokenHover | null>();

  private readonly picture = signal<{ width: number; height: number } | null>(null);
  /** The background picture's natural size in pixels; null when there is none or it has not loaded yet. */
  readonly pictureSize = this.picture.asReadonly();

  private readonly viewNow = signal<ShownView | null>(null, { equal: sameView });
  /** How the board is shown, as it was drawn last; null before it is. */
  readonly shownView = this.viewNow.asReadonly();

  /** GM: what the land of a travel map is painted with. */
  readonly landBrush = input<Brush | null>(null);
  /** GM: hexes of a travel map were painted, in one stroke. */
  readonly landPainted = output<{ mapId: string; hexes: TravelHexes }>();
  /** GM: hexes of a travel map were marked as explored, or as not, in one stroke. */
  readonly hexesExplored = output<{ mapId: string; hexes: number[]; explored: boolean }>();
  /** GM: a site is to be put in a hex of a travel map, at a place in it. */
  readonly sitePlaced = output<{ hex: number; place: number }>();
  /** GM: a site was dragged to a hex, at a place in it. */
  readonly siteMoved = output<{ id: string; hex: number; place: number }>();
  /** GM: a site is to be deleted, by its id. */
  readonly siteRemoved = output<string>();
  /** GM: the site being moved to where a click puts it, by its id; null for a new one. */
  readonly movedSite = input<string | null>(null);
  /** GM: how strong the land painted shows over the picture it is painted over, up to 1; null hides the picture. */
  readonly landShare = input<number | null>(null);
  /** The hex of a travel map picked, which is outlined; and one was clicked (null: beside the map) or double-clicked. */
  readonly pickedHex = input<number | null>(null);
  /** The party ringed on a travel map with several. */
  readonly selectedPartyId = input<string | null>(null);
  /** The ways drawn on a travel map: to the hex picked, and those the players suggest. */
  readonly ways = input<readonly ShownWay[]>([]);
  readonly hexPicked = output<number | null>();
  readonly hexOpened = output<number>();
  /** GM: what a hex has was taken up, to paint with. */
  readonly landPickedUp = output<Brush>();

  private readonly host = viewChild.required<ElementRef<HTMLElement>>('host');
  private pixi: PixiBoard | null = null;
  private readonly ready = signal(false);
  /** Whether the board could not start (no WebGL), so there is nothing to draw on. */
  protected readonly failed = signal(false);
  private destroyed = false;

  /** Where the shown map's board is and how large; the same object for as long as those stay the same. */
  private readonly boardArea = computed(
    () => {
      const map = this.map();
      return map
        ? {
            originX: map.originX,
            originY: map.originY,
            worldWidth: map.worldWidth,
            worldHeight: map.worldHeight,
          }
        : null;
    },
    {
      equal: (a, b) =>
        a === b ||
        (!!a &&
          !!b &&
          a.originX === b.originX &&
          a.originY === b.originY &&
          a.worldWidth === b.worldWidth &&
          a.worldHeight === b.worldHeight),
    },
  );

  /**
   * The fog the GM sees on a fogged map before its first Update FoW (see {@link unexploredFog}), made again only when
   * the board moves or changes size. The board draws its fog anew whenever it is handed another fog object: a new one
   * on every change (as often as every 40 ms while a token is dragged) had it draw the fog all the time.
   */
  private readonly unexplored = computed(() => {
    const area = this.boardArea();
    return area ? { ...unexploredFog(area), knownWalls: [] } : null;
  });

  /** A token's picture is asked for about as large as it is drawn; other pictures whole. */
  private readonly tokenImageUrl = computed(() => {
    const imageUrl = this.imageUrl();
    return (imageId: string) => imageUrl(imageId, TOKEN_IMAGE_SIZE);
  });

  constructor() {
    effect(() => {
      const map = this.map();
      const settings = this.settings();
      const me = this.me();
      const imageUrl = this.imageUrl();
      const tokenImageUrl = this.tokenImageUrl();
      const campaignStates = this.campaignStates();
      const showStateTurns = this.showStateTurns();
      const totalHpShown = this.totalHpShown();
      const measureColor = this.measureColor();
      const measuresPrivate = this.measuresPrivate();
      const othersDrags = this.othersDrags();
      if (!this.ready() || !this.pixi) {
        return;
      }
      if (!map || !settings || !me) {
        // No map to show (e.g. the GM hid the player's only revealed one): the last one must not stay on screen.
        this.pixi.clear();
        return;
      }
      this.pixi.render({
        mapId: map.id,
        originX: map.originX,
        originY: map.originY,
        worldWidth: map.worldWidth,
        worldHeight: map.worldHeight,
        // The hexes of a travel map have edges of their own.
        showGrid: map.showGrid && !map.travel,
        hatching: map.hatching ?? false,
        hatchingColor: map.hatchingColor ?? null,
        gridColor: map.gridColor,
        gridOpacity: map.gridOpacity,
        backgroundColor: map.backgroundColor,
        imageScale: map.imageScale,
        imageOffsetX: map.imageOffsetX,
        imageOffsetY: map.imageOffsetY,
        tokens: map.tokens,
        strokes: map.strokes,
        walls: map.walls,
        notes: map.notes,
        objects: map.objects,
        floors: map.floors ?? NO_FLOORS,
        travel: map.travel ?? null,
        travelPictureUrl: map.travel?.picture?.imageId
          ? imageUrl(map.travel.picture.imageId)
          : null,
        selectedPartyId: this.selectedPartyId(),
        // Before the first Update FoW the map has no fog yet: the GM sees all of it dimmed, as unexplored.
        fog: map.fog ?? (map.fogEnabled && me.role === 'GM' ? this.unexplored() : null),
        dark: map.dark ?? false,
        ambientLight: map.ambientLight ?? '#000000',
        bakedLighting: map.bakedLighting ?? false,
        glows: map.glows ?? NO_GLOWS,
        mapUrl: map.mapImageId ? imageUrl(map.mapImageId) : null,
        tokenImageUrl,
        objectImageUrl: imageUrl,
        floorImageUrl: imageUrl,
        myParticipantId: me.participantId,
        isGm: me.role === 'GM',
        playersDraw: settings.playersDraw,
        playersMoveAnyPc: settings.playersMoveAnyPc,
        playersFrozen: !!settings.playersFrozen,
        doorThickness: settings.doorThickness,
        mediumWallThickness: settings.mediumWallThickness ?? DEFAULT_WALL_WIDTHS.medium,
        thickWallThickness: settings.thickWallThickness ?? DEFAULT_WALL_WIDTHS.thick,
        tokenSnap: tokenSnapOf(map, settings),
        wallsStopTokens: !!map.wallsStopTokens,
        wallsRouteTokens: map.wallsRouteTokens !== false,
        exploresWays: map.fogEnabled && map.autoRecalculateFog && map.exploreAlongWay !== false,
        pcArea: placementAreas(map).pc,
        gridShape: map.gridShape ?? 'SQUARES',
        square: squareOf(map, settings.distances),
        diagonals: distancesOf(settings.distances).diagonals,
        coneDegrees: coneDegrees(distancesOf(settings.distances).cones),
        turn: map.combat?.current ?? null,
        measureColor,
        measuresPrivate,
        othersDrags,
        turnsEnabled: map.turnsEnabled,
        statesEnabled: map.statesEnabled,
        campaignStates,
        showStateTurns,
        totalHpShown,
        timeNow: timeRunning(settings.time) ? settings.time.now : null,
        turnTokenIds: tokensOf(currentEntry(map.combat)),
        nextTokenIds: tokensOf(nextEntry(map.combat)),
      });
    });

    // One effect per setter: setTool redoes every token's, note's and object's interactivity, so a pen drag or a
    // click selecting something must not run it.
    effect(() => {
      const color = this.penColor();
      const width = this.penWidth();
      if (this.ready() && this.pixi) {
        this.pixi.setPen(color, width);
      }
    });

    effect(() => {
      const color = this.wallColor();
      if (this.ready() && this.pixi) {
        this.pixi.setWallColor(color);
      }
    });

    effect(() => {
      const thickness = this.wallThickness();
      if (this.ready() && this.pixi) {
        this.pixi.setWallThickness(thickness);
      }
    });

    effect(() => {
      const cap = this.wallCap();
      if (this.ready() && this.pixi) {
        this.pixi.setWallCap(cap);
      }
    });

    effect(() => {
      const ids = this.selectedWalls();
      if (this.ready() && this.pixi) {
        this.pixi.setSelectedWalls(ids);
      }
    });

    effect(() => {
      const ids = this.selectedStrokes();
      if (this.ready() && this.pixi) {
        this.pixi.setSelectedStrokes(ids);
      }
    });

    effect(() => {
      const tokenId = this.selectedTokenId();
      const id = tokenId ?? this.selectedObjectId();
      const objectIds = tokenId ? new Set<string>() : this.selectedObjectIds();
      if (this.ready() && this.pixi) {
        this.pixi.setSelected(id, objectIds);
      }
    });

    effect(() => {
      const tool = this.tool();
      if (this.ready() && this.pixi) {
        this.pixi.setTool(tool);
      }
    });

    effect(() => {
      const brush = this.landBrush();
      if (this.ready() && this.pixi) {
        this.pixi.setLandBrush(brush);
      }
    });

    effect(() => {
      const share = this.landShare();
      if (this.ready() && this.pixi) {
        this.pixi.setLandShare(share);
      }
    });

    effect(() => {
      const id = this.movedSite();
      if (this.ready() && this.pixi) {
        this.pixi.setMovedSite(id);
      }
    });

    effect(() => {
      const hex = this.pickedHex();
      if (this.ready() && this.pixi) {
        this.pixi.setPickedHex(hex);
      }
    });

    effect(() => {
      const ways = this.ways();
      if (this.ready() && this.pixi) {
        this.pixi.setWays(ways);
      }
    });

    effect(() => {
      const floor = this.selectedFloorId();
      if (this.ready() && this.pixi) {
        this.pixi.setSelectedFloor(floor);
      }
    });

    effect(() => {
      const eraseColors = this.eraseColors();
      if (this.ready() && this.pixi) {
        this.pixi.setEraseColors(eraseColors);
      }
    });

    effect(() => {
      const pingOnHold = this.pingOnHold();
      if (this.ready() && this.pixi) {
        this.pixi.setPingOnHold(pingOnHold);
      }
    });

    effect(() => {
      const moveDistances = this.moveDistances();
      if (this.ready() && this.pixi) {
        this.pixi.setMoveDistances(moveDistances);
      }
    });

    effect(() => {
      const wallsStop = this.wallsStopMyDrags();
      if (this.ready() && this.pixi) {
        this.pixi.setWallsStopMyDrags(wallsStop);
      }
    });

    effect(() => {
      const opacity = this.fadedNameOpacity();
      if (this.ready() && this.pixi) {
        this.pixi.setFadedNameOpacity(opacity);
      }
    });

    effect(() => {
      const covered = this.covered();
      if (this.ready() && this.pixi) {
        this.pixi.setCovered(covered);
      }
    });

    effect(() => {
      const stairs = this.stairsInHand();
      if (this.ready() && this.pixi) {
        this.pixi.setStairsInHand(stairs);
      }
    });

    effect(() => {
      const areas = this.placementAreas();
      if (this.ready() && this.pixi) {
        this.pixi.setPlacementAreas(areas);
      }
    });

    afterNextRender(() => void this.init());
  }

  /** Where the pointer is on the map (map coordinates), while it is over the board; null when it is not. */
  pointerOnBoard(): { x: number; y: number } | null {
    return this.pixi?.pointerOnBoard() ?? null;
  }

  /** Center of the visible area in map coordinates; where new tokens should appear. */
  viewCenter(): { x: number; y: number } {
    return this.pixi?.viewCenter() ?? { x: 100, y: 100 };
  }

  /** The part of the map in sight between the panels, in map coordinates; null before the board is drawn. */
  viewRect(): Rect | null {
    return this.pixi?.viewRect() ?? null;
  }

  resetView(): void {
    this.pixi?.resetView();
  }

  /**
   * A hand-drawn picture of the part of the map in sight, without what is only there to work the board (see
   * {@link PixiBoard.sketch}); null before the board is drawn.
   */
  sketch(options?: SketchOptions): HTMLCanvasElement | null {
    return this.pixi?.sketch(options) ?? null;
  }

  /** Pans so that the map point sits in the middle of the part in sight, keeping the zoom. */
  centerOn(x: number, y: number): void {
    const view = this.pixi?.getView();
    if (view) {
      this.pixi?.applyView(x, y, view.scale);
    }
  }

  /** The area covered by everything on the shown map, the picture included, or null when it is empty. */
  contentBounds(): BoardBox | null {
    return this.pixi?.contentBounds() ?? null;
  }

  /**
   * While the turn key is held, the selected token or object shows its rotate handle and pressing a token or object
   * turns it.
   */
  setRotateHeld(held: boolean): void {
    this.pixi?.setRotateHeld(held);
  }

  /** Ends an in-progress wall polyline. Returns whether a chain was open, so the caller can swallow the key. */
  endWallChain(): boolean {
    return this.pixi?.endWallChain() ?? false;
  }

  /** Closes the outline of the floor under way. Whether there was one that could be. */
  finishFloor(): boolean {
    return this.pixi?.finishFloor() ?? false;
  }

  /** Takes back the last corner of the floor under way, or the marked one of the floor edited. Whether there was one. */
  deleteFloorCorner(): boolean {
    return this.pixi?.deleteFloorCorner() ?? false;
  }

  isBusy(): boolean {
    return this.pixi?.isBusy() ?? false;
  }

  /** The current view (map center and zoom), for sharing the GM's view with players. */
  getView(): { centerX: number; centerY: number; scale: number } | null {
    return this.pixi?.getView() ?? null;
  }

  /**
   * Jumps to a shared view on the given map. Used when a player follows the GM: the view is applied after the map
   * switch (not on a timer), so it cannot be overwritten by the default fit.
   */
  showView(mapId: string, centerX: number, centerY: number, scale: number): void {
    this.pixi?.showView(mapId, centerX, centerY, scale);
  }

  /** Shows a ping pulse; one for a map not shown yet waits for it. */
  showPing(mapId: string, x: number, y: number, color: string, name: string): void {
    this.pixi?.showPing(mapId, x, y, color, name);
  }

  /** Shows another's measure with the ruler on the map shown, in their color with their name, or takes it away. */
  showMeasure(mapId: string, measure: Measure, color: string, name: string): void {
    this.pixi?.showMeasure(mapId, measure, color, name);
  }

  /** Shows another's area template on the map shown, in their color with their name, or takes it away. */
  showTemplate(mapId: string, template: AreaTemplate, color: string, name: string): void {
    this.pixi?.showTemplate(mapId, template, color, name);
  }

  /** Takes the viewer's area template away (Escape with a shape in hand). Whether there was one. */
  clearTemplate(): boolean {
    return this.pixi?.clearTemplate() ?? false;
  }

  /** A game master took the viewer's area template away: it goes, with nothing more said. */
  dropMyTemplate(): void {
    this.pixi?.dropMyTemplate();
  }

  /** Esc: the viewer's token drag under way ends with the token back where it started. Whether there was one. */
  cancelTokenDrag(): boolean {
    return this.pixi?.cancelTokenDrag() ?? false;
  }

  /**
   * The waypoint key: where the viewer's dragged token would land now becomes a spot its way goes by. Whether a token
   * is dragged.
   */
  addTokenWaypoint(): boolean {
    return this.pixi?.addTokenWaypoint() ?? false;
  }

  /** Backspace: the last waypoint of the viewer's token drag is taken back. Whether there was one. */
  removeTokenWaypoint(): boolean {
    return this.pixi?.removeTokenWaypoint() ?? false;
  }

  /** Takes the viewer's measure away (Escape). Whether there was one. */
  clearMeasure(): boolean {
    return this.pixi?.clearMeasure() ?? false;
  }

  /** How many measures the viewer started, so the held ruler key can tell a hold that measured from a tap. */
  measureStarts(): number {
    return this.pixi?.measureStarts() ?? 0;
  }

  /** The next tool change keeps the viewer's measure: the held ruler key, let go of, gives the tool back. */
  keepMeasureOnToolChange(): void {
    this.pixi?.keepMeasureOnToolChange();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.pixi?.destroy();
    this.pixi = null;
  }

  private async init(): Promise<void> {
    let pixi: PixiBoard;
    try {
      pixi = await PixiBoard.create(this.host().nativeElement, {
        moveToken: (tokenId, x, y, rotation, done, mapId, waypoints, how) =>
          this.tokenMoved.emit({
            tokenId,
            x,
            y,
            rotation,
            done,
            ...onMap(mapId),
            ...(waypoints?.length ? { waypoints: [...waypoints] } : {}),
            ...how,
          }),
        releaseToken: (id) => this.tokenReleased.emit(id),
        hoverStairs: (id) => this.stairsHovered.emit(id),
        placeStairs: (x, y) => this.stairsPlaced.emit({ x, y }),
        viewShown: (view) => this.viewNow.set(view),
        addStroke: (points) =>
          this.strokeDrawn.emit({ color: this.penColor(), width: this.penWidth(), points }),
        eraseStroke: (id) => this.strokeErased.emit(id),
        eraseAlong: (path, radius) => this.strokePartsErased.emit({ path, radius }),
        paintLand: (mapId, hexes) => this.landPainted.emit({ mapId, hexes }),
        pickUpLand: (brush) => this.landPickedUp.emit(brush),
        exploreHexes: (mapId, hexes, explored) =>
          this.hexesExplored.emit({ mapId, hexes, explored }),
        placeSite: (hex, place) => this.sitePlaced.emit({ hex, place }),
        moveSite: (id, hex, place) => this.siteMoved.emit({ id, hex, place }),
        removeSite: (id) => this.siteRemoved.emit(id),
        pickHex: (hex) => this.hexPicked.emit(hex),
        openHex: (hex) => this.hexOpened.emit(hex),
        selectToken: (id) => this.tokenSelected.emit(id),
        selectObject: (id) => this.objectSelected.emit(id),
        selectWall: (id, add) => this.wallSelected.emit({ id, add }),
        selectWalls: (ids, add) => this.wallsBoxed.emit({ ids, add }),
        moveWalls: (ids, dx, dy) => this.wallsMoved.emit({ ids, dx, dy }),
        selectStroke: (id, add) => this.strokeSelected.emit({ id, add }),
        selectStrokes: (ids, add) => this.strokesBoxed.emit({ ids, add }),
        moveStrokes: (ids, dx, dy) => this.strokesMoved.emit({ ids, dx, dy }),
        toggleObject: (id) => this.objectToggled.emit(id),
        selectObjects: (ids, add) => this.objectsBoxed.emit({ ids, add }),
        moveObject: (objectId, x, y, rotation, done, mapId) =>
          this.objectMoved.emit({ objectId, x, y, rotation, done, ...onMap(mapId) }),
        moveObjects: (moves, done, mapId) =>
          this.objectsMoved.emit(
            moves.map(({ id, x, y, rotation }) => ({
              objectId: id,
              x,
              y,
              rotation,
              done,
              ...onMap(mapId),
            })),
          ),
        addWall: (kind, x1, y1, x2, y2) => this.wallDrawn.emit({ kind, x1, y1, x2, y2 }),
        addWalls: (kind, segments) => this.wallsDrawn.emit({ kind, segments }),
        toggleDoor: (id) => this.doorToggled.emit(id),
        revealSecretDoor: (id) => this.secretRevealed.emit(id),
        hideSecretDoor: (id) => this.secretHidden.emit(id),
        removeWall: (id) => this.wallErased.emit(id),
        eraseWallPiece: (id, x, y) => this.wallPieceErased.emit({ id, x, y }),
        eraseWallParts: (parts) => this.wallPartsErased.emit(parts),
        eraserChanged: (eraser) => this.eraserChanged.emit(eraser),
        addFloor: (points) => this.floorDrawn.emit(points),
        selectFloor: (id) => this.floorSelected.emit(id),
        changeFloor: (id, points) => this.floorChanged.emit({ id, points }),
        floorRefused: (why) => this.floorRefused.emit(why),
        placeNote: (x, y) => this.notePlaced.emit({ x, y }),
        pickPoint: (x, y) => this.pointPicked.emit({ x, y }),
        moveNote: (noteId, x, y, done, mapId) =>
          this.noteMoved.emit({ noteId, x, y, done, ...onMap(mapId) }),
        openNote: (id) => this.noteOpened.emit(id),
        hoverNote: (noteId, clientX, clientY) =>
          this.noteHovered.emit({ noteId, x: clientX, y: clientY }),
        pictureChanged: (size) => this.picture.set(size),
        ping: (x, y, pull) => this.pinged.emit({ x, y, pull }),
        measure: (mapId, line, ended, shown) => this.measured.emit({ mapId, line, ended, shown }),
        template: (mapId, placed, ended, shown) =>
          this.templated.emit({ mapId, placed, ended, shown }),
        clearTemplate: (mapId, participantId, shown) =>
          this.templateCleared.emit({ mapId, participantId, shown }),
        placementAreaChanged: (kind, area) => this.placementAreaChanged.emit({ kind, area }),
        hoverToken: (tokenId, x, y, radius, badge) => {
          if (!tokenId) {
            this.tokenHovered.emit(null);
            return;
          }
          const rect = this.host().nativeElement.getBoundingClientRect();
          const box = (cx: number, cy: number, r: number): ScreenBox => ({
            left: rect.left + cx - r,
            top: rect.top + cy - r,
            right: rect.left + cx + r,
            bottom: rect.top + cy + r,
          });
          this.tokenHovered.emit({
            tokenId,
            ...box(x, y, radius),
            ...(badge ? { badge: { key: badge.key, ...box(badge.x, badge.y, badge.radius) } } : {}),
          });
        },
        openStates: (tokenId, x, y) => {
          const rect = this.host().nativeElement.getBoundingClientRect();
          this.statesRequested.emit({ tokenId, clientX: rect.left + x, clientY: rect.top + y });
        },
        openHitPoints: (tokenId, x, y) => {
          const rect = this.host().nativeElement.getBoundingClientRect();
          this.hitPointsRequested.emit({ tokenId, clientX: rect.left + x, clientY: rect.top + y });
        },
        movesPaused: () => this.movesPaused.emit(),
        openObjectMenu: (objectId, x, y) => {
          const rect = this.host().nativeElement.getBoundingClientRect();
          this.objectMenuRequested.emit({
            objectId,
            clientX: rect.left + x,
            clientY: rect.top + y,
          });
        },
        openTokenMenu: (tokenId, x, y) => {
          const rect = this.host().nativeElement.getBoundingClientRect();
          this.tokenMenuRequested.emit({ tokenId, clientX: rect.left + x, clientY: rect.top + y });
        },
      });
    } catch (error) {
      // Without WebGL there is nothing to draw on; the template says so instead of leaving the area empty.
      console.error('Could not start the board', error);
      if (!this.destroyed) {
        this.failed.set(true);
      }
      return;
    }
    if (this.destroyed) {
      pixi.destroy();
      return;
    }
    this.pixi = pixi;
    // Before the first map is fitted in the part in sight.
    pixi.setCovered(this.covered());
    this.ready.set(true);
  }
}

/** The map of a move, for its event: left out when the board showed none. */
function onMap(mapId: string | null): { mapId?: string } {
  return mapId ? { mapId } : {};
}
