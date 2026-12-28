import { BitmapText, Container, Graphics, ImageSource, Rectangle, Sprite, Texture } from 'pixi.js';
import {
  Hex,
  HEX_RADIUS,
  hexCenter,
  hexCorners,
  hexNeighbors,
  HexPoint,
  HexShape,
  isHexes,
} from '../../core/hexes';
import type { TravelMap } from '../../core/models';
import { drawHexEdges, drawHexTile, tileSize } from '../../travel/hex-tile';
import { DIRECTIONS, LandGrid, LineKind } from '../../travel/land-grid';
import { heightOf, TERRAINS, UNEXPLORED, VEGETATIONS } from '../../travel/land-kinds';
import { HexLand, Land, sameLand } from '../../travel/land';
import { Piece, roadLines, siteRoad } from '../../travel/road-lines';
import type { RenderState } from './board-api';

/** Pixels of a tile's picture to a board pixel: sharp until zoomed in this far. */
const TILE_DETAIL = 3;
const RIVER_COLOR = 0x2f7fae;
export const ROAD_COLOR = 0xd9b77a;
const ROAD_EDGE_COLOR = 0x5a4526;
const BRIDGE_COLOR = 0xf3e4c0;
/** How long and wide a bridge is, in board pixels. */
const BRIDGE_LENGTH = 14;
const BRIDGE_WIDTH = 11;
/** Where among the tiles' pictures the one of a hex not painted is: only its edges, over the picture under the map. */
const EDGES_ONLY = { terrain: UNEXPLORED, vegetation: 1 };
/** What the GM sees the hexes through that the players have not explored. */
const UNEXPLORED_TINT = 0x8d929b;

/** The land of a travel map: how its hexes lie, what is in them, and the hexes painted right now over it. */
export interface ShownLand {
  readonly grid: LandGrid;
  readonly at: (index: number) => HexLand;
  readonly isExplored: (index: number) => boolean;
}

/**
 * The land of a travel map: a picture for each hex, all cut from one drawn once for each shape of hexes, so that a map
 * of ten thousand draws in one go; over them the rivers and roads, and the hexes' heights while the GM paints those.
 * The GM sees the hexes the players have not explored darker; while painting, all of them as they are, with a line
 * around those explored.
 */
export class LandLayer {
  readonly layer = new Container();
  private readonly tiles = new Container();
  private readonly lines = new Graphics();
  private readonly border = new Graphics();
  private readonly heights = new Container();

  private travel: TravelMap | null = null;
  private grid: LandGrid | null = null;
  /** The hexes painted and not yet let go of, over what the map has. */
  private draft: ReadonlyMap<number, HexLand> = new Map();
  /** What each hex shows now, to draw only those that changed. */
  private shown: HexLand[] = [];
  private readonly atlases = new Map<HexShape, Atlas>();
  private heightsShown = false;
  /** The height written in each hex, by its number. */
  private readonly labels = new Map<number, BitmapText>();
  /** The hexes painted were let go of: they stay shown until the map has them. */
  private draftDone = false;
  /** The hexes being marked as explored or not, over what the map has. */
  private exploredDraft: ReadonlyMap<number, boolean> = new Map();
  private isGm = false;
  private painting = false;
  /** How strong the land painted shows over the picture it is painted over; null while that is not shown. */
  private share: number | null = null;
  /** Where the sites were that the roads to them were drawn for: a site's texts alone draw nothing anew. */
  private drawnSites = '';
  /** What was explored as it was drawn last, to draw it anew only when it changed. */
  private drawnExplored: unknown[] = [];

  constructor() {
    this.layer.addChild(this.tiles, this.lines, this.border, this.heights);
    this.layer.eventMode = 'none';
    this.layer.visible = false;
  }

  /** The land shown, with what is being painted; null on a map without one. */
  get land(): ShownLand | null {
    const { grid, travel } = this;
    if (!grid || !travel) {
      return null;
    }
    const land = Land.of(travel);
    return {
      grid,
      at: (index) => this.draft.get(index) ?? land.at(index),
      isExplored: (index) => this.exploredDraft.get(index) ?? land.isExplored(index),
    };
  }

  sync(state: Pick<RenderState, 'travel' | 'gridShape' | 'isGm'>): void {
    const { travel, gridShape } = state;
    this.isGm = state.isGm;
    this.layer.visible = !!travel;
    if (travel === this.travel && (!travel || gridShape === this.grid?.shape)) {
      this.drawExplored();
      return;
    }
    this.travel = travel;
    if (this.draftDone) {
      this.draft = new Map();
      this.exploredDraft = new Map();
      this.draftDone = false;
    }
    if (!travel || !isHexes(gridShape)) {
      this.grid = null;
      this.travel = null;
      this.clear();
      return;
    }
    const grid = this.grid;
    if (
      !grid ||
      grid.shape !== gridShape ||
      grid.columns !== travel.columns ||
      grid.rows !== travel.rows
    ) {
      this.lay(new LandGrid(gridShape, travel.columns, travel.rows));
    }
    this.draw();
  }

  /** Shows hexes as they are being painted, over what the map has; none once the map has them. */
  setDraft(draft: ReadonlyMap<number, HexLand>): void {
    this.draft = draft;
    this.draftDone = false;
    this.draw();
  }

  /** Shows hexes as they are being marked as explored or not. */
  setExploredDraft(draft: ReadonlyMap<number, boolean>): void {
    this.exploredDraft = draft;
    this.draftDone = false;
    this.drawExplored();
  }

  /** Whether the GM is painting: the land is shown as it is then, explored or not. */
  setPainting(painting: boolean): void {
    this.painting = painting;
    this.drawExplored();
  }

  /**
   * The picture the land is painted over is shown, the hexes painted {@code share} strong over it and of the others only
   * the edges; or it is not (null), and the land is as it is.
   */
  setOverPicture(share: number | null): void {
    if (share !== this.share) {
      this.share = share;
      this.draw(true);
    }
  }

  /** The hexes being painted were sent: they stay shown until the map comes with them, so that nothing blinks. */
  draftSent(): void {
    this.draftDone = true;
  }

  /** Whether the hexes' heights stand in them, in meters. */
  showHeights(shown: boolean): void {
    if (shown !== this.heightsShown) {
      this.heightsShown = shown;
      this.dropLabels();
      this.shown.forEach((land, index) => this.label(index, land));
    }
  }

  /** Lets go of the tiles' pictures, which go with nothing else. */
  destroy(): void {
    this.atlases.forEach((atlas) => atlas.destroy());
    this.atlases.clear();
  }

  private clear(): void {
    this.tiles.removeChildren().forEach((tile) => tile.destroy());
    this.dropLabels();
    this.lines.clear();
    this.border.clear();
    this.shown = [];
    this.draft = new Map();
    this.exploredDraft = new Map();
    this.drawnExplored = [];
    this.drawnSites = '';
  }

  private dropLabels(): void {
    this.heights.removeChildren().forEach((label) => label.destroy());
    this.labels.clear();
  }

  /** Lays out the tiles of another map, blank until drawn. */
  private lay(grid: LandGrid): void {
    this.clear();
    this.grid = grid;
    for (let index = 0; index < grid.size; index++) {
      const { x, y } = hexCenter(grid.shape, grid.hex(index));
      const tile = new Sprite();
      tile.anchor.set(0.5);
      tile.scale.set(1 / TILE_DETAIL);
      tile.position.set(x, y);
      this.tiles.addChild(tile);
    }
  }

  private draw(all = false): void {
    const shownLand = this.land;
    if (!shownLand) {
      return;
    }
    const { grid, at } = shownLand;
    const atlas = this.atlas(grid.shape);
    const sites = this.travel!.sites.map(({ hex, place }) => `${hex}/${place ?? 0}`).join();
    let linesChanged = sites !== this.drawnSites;
    this.drawnSites = sites;
    for (let index = 0; index < grid.size; index++) {
      const land = at(index);
      const before = this.shown[index];
      if (!all && before && sameLand(before, land)) {
        continue;
      }
      this.shown[index] = land;
      const tile = this.tiles.children[index] as Sprite;
      const edges = this.share !== null && !land.painted;
      const { terrain, vegetation } = edges ? EDGES_ONLY : land;
      tile.texture = atlas.tile(terrain, vegetation);
      tile.alpha = edges ? 1 : (this.share ?? 1);
      linesChanged ||=
        (before?.lines ?? 0) !== land.lines || (before?.sideRoads ?? 0) !== land.sideRoads;
      this.label(index, land);
    }
    if (linesChanged) {
      this.drawLines(grid);
    }
    this.drawExplored();
  }

  /** Shows the GM which hexes the players have explored; the players see only those anyway. */
  private drawExplored(): void {
    const shownLand = this.land;
    const drawn = [this.grid, this.travel?.explored, this.exploredDraft, this.isGm, this.painting];
    if (!shownLand || drawn.every((one, i) => one === this.drawnExplored[i])) {
      return;
    }
    this.drawnExplored = drawn;
    const { grid, isExplored } = shownLand;
    const g = this.border.clear();
    let any = false;
    for (let index = 0; index < grid.size; index++) {
      const explored = isExplored(index);
      (this.tiles.children[index] as Sprite).tint =
        this.isGm && !this.painting && !explored ? UNEXPLORED_TINT : 0xffffff;
      if (this.isGm && this.painting && explored) {
        const hex = grid.hex(index);
        for (const next of hexNeighbors(hex)) {
          const neighbor = grid.index(next);
          if (neighbor < 0 || !isExplored(neighbor)) {
            const [from, to] = sideBetween(grid.shape, hex, next);
            g.moveTo(from.x, from.y).lineTo(to.x, to.y);
            any = true;
          }
        }
      }
    }
    if (any) {
      g.stroke({ width: 3, color: 0xffffff, alpha: 0.8, cap: 'round' });
    }
  }

  private atlas(shape: HexShape): Atlas {
    let atlas = this.atlases.get(shape);
    if (!atlas) {
      atlas = new Atlas(shape);
      this.atlases.set(shape, atlas);
    }
    return atlas;
  }

  /** Writes a hex's height in it, while heights are shown. */
  private label(index: number, land: HexLand): void {
    if (!this.heightsShown || !this.grid) {
      return;
    }
    this.labels.get(index)?.destroy();
    this.labels.delete(index);
    if (land.terrain === UNEXPLORED) {
      return;
    }
    const { x, y } = hexCenter(this.grid.shape, this.grid.hex(index));
    const text = new BitmapText({
      text: heightOf(land).toLocaleString('en-US'),
      style: {
        fontFamily: 'sans-serif',
        fontSize: 18,
        fontWeight: 'bold',
        fill: 0xffffff,
        stroke: { color: 0x000000, width: 4 },
      },
    });
    text.anchor.set(0.5);
    text.position.set(x, y);
    this.heights.addChild(text);
    this.labels.set(index, text);
  }

  private drawLines(grid: LandGrid): void {
    const g = this.lines.clear();
    const rivers = this.shown.flatMap(({ lines }, index) =>
      DIRECTIONS.flatMap((_, direction): Piece[] =>
        lines & (1 << direction)
          ? [lineBetween(grid, index, grid.next(index, direction), 'river')]
          : [],
      ),
    );
    const at = (index: number) => this.shown[index];
    const { pieces, bridges } = roadLines(grid, at);
    const roads = [
      ...pieces,
      ...this.travel!.sites.map((site) => siteRoad(grid, at, site)).filter(
        (piece) => piece !== null,
      ),
    ];
    const round = { cap: 'round', join: 'round' } as const;
    const stroke = (lines: readonly Piece[], style: Parameters<Graphics['stroke']>[0]) => {
      if (lines.length) {
        lines.forEach(([from, to]) => g.moveTo(from.x, from.y).lineTo(to.x, to.y));
        g.stroke(style);
      }
    };
    stroke(rivers, { width: 6, color: RIVER_COLOR, ...round });
    stroke(roads, { width: 7, color: ROAD_EDGE_COLOR, ...round });
    const planks = bridges.map(({ at: { x, y }, along }): Piece => {
      const half = BRIDGE_LENGTH / 2;
      return [
        { x: x - along.x * half, y: y - along.y * half },
        { x: x + along.x * half, y: y + along.y * half },
      ];
    });
    stroke(planks, { width: BRIDGE_WIDTH, color: ROAD_EDGE_COLOR });
    stroke(planks, { width: BRIDGE_WIDTH - 4, color: BRIDGE_COLOR });
    stroke(roads, { width: 3.5, color: ROAD_COLOR, ...round });
  }
}

/** Where a river between two neighbors runs, along the side they share, or a road, from middle to middle. */
export function lineBetween(
  grid: LandGrid,
  a: number,
  b: number,
  kind: LineKind,
): [HexPoint, HexPoint] {
  return kind === 'road'
    ? [hexCenter(grid.shape, grid.hex(a)), hexCenter(grid.shape, grid.hex(b))]
    : sideBetween(grid.shape, grid.hex(a), grid.hex(b));
}

/** The side two neighboring hexes share, by its ends. */
function sideBetween(shape: HexShape, a: Hex, b: Hex): [HexPoint, HexPoint] {
  const from = hexCenter(shape, a);
  const to = hexCenter(shape, b);
  const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const [first, second] = hexCorners(shape, a)
    .map((corner) => ({ corner, away: Math.hypot(corner.x - middle.x, corner.y - middle.y) }))
    .sort((c, d) => c.away - d.away);
  return [first.corner, second.corner];
}

/** The picture the tiles of one shape are cut from: a row for each terrain, a column for each vegetation. */
class Atlas {
  private readonly source: ImageSource;
  private readonly tiles = new Map<string, Texture>();
  private readonly width: number;
  private readonly height: number;

  constructor(shape: HexShape) {
    const { width, height } = tileSize(shape);
    this.width = Math.ceil(width * TILE_DETAIL);
    this.height = Math.ceil(height * TILE_DETAIL);
    const canvas = document.createElement('canvas');
    canvas.width = this.width * VEGETATIONS.length;
    canvas.height = this.height * (TERRAINS.length + 1);
    const g = canvas.getContext('2d');
    if (g) {
      for (let terrain = 0; terrain <= TERRAINS.length; terrain++) {
        for (const { code } of VEGETATIONS) {
          g.save();
          g.translate((code + 0.5) * this.width, (terrain + 0.5) * this.height);
          g.scale(TILE_DETAIL, TILE_DETAIL);
          // A little larger than its hex, so that no gap shows between neighbors.
          g.scale(1 + 0.5 / HEX_RADIUS, 1 + 0.5 / HEX_RADIUS);
          if (terrain === EDGES_ONLY.terrain && code === EDGES_ONLY.vegetation) {
            drawHexEdges(g, shape);
          } else {
            drawHexTile(g, shape, terrain, code);
          }
          g.restore();
        }
      }
    }
    this.source = new ImageSource({ resource: canvas, autoGenerateMipmaps: true });
  }

  tile(terrain: number, vegetation: number): Texture {
    const key = `${terrain}/${vegetation}`;
    let tile = this.tiles.get(key);
    if (!tile) {
      tile = new Texture({
        source: this.source,
        frame: new Rectangle(
          vegetation * this.width,
          terrain * this.height,
          this.width,
          this.height,
        ),
      });
      this.tiles.set(key, tile);
    }
    return tile;
  }

  destroy(): void {
    this.tiles.forEach((tile) => tile.destroy());
    this.source.destroy();
  }
}
