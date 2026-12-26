import { BitmapText, Container, Graphics, ImageSource, Rectangle, Sprite, Texture } from 'pixi.js';
import { HEX_RADIUS, hexCenter, hexCorners, HexPoint, HexShape, isHexes } from '../../core/hexes';
import type { TravelMap } from '../../core/models';
import { drawHexTile, tileSize } from '../../travel/hex-tile';
import { DIRECTIONS, LandGrid, LineKind } from '../../travel/land-grid';
import { heightOf, TERRAINS, UNEXPLORED, VEGETATIONS } from '../../travel/land-kinds';
import { HexLand, Land } from '../../travel/land';
import type { RenderState } from './board-api';

/** Pixels of a tile's picture to a board pixel: sharp until zoomed in this far. */
const TILE_DETAIL = 3;
const RIVER_COLOR = 0x2f7fae;
const ROAD_COLOR = 0xd9b77a;
const ROAD_EDGE_COLOR = 0x5a4526;

/** The land of a travel map: how its hexes lie, what is in them, and the hexes painted right now over it. */
export interface ShownLand {
  readonly grid: LandGrid;
  readonly at: (index: number) => HexLand;
}

/**
 * The land of a travel map: a picture for each hex, all cut from one drawn once for each shape of hexes, so that a map
 * of ten thousand draws in one go; over them the rivers and roads, and the hexes' heights while the GM paints those.
 */
export class LandLayer {
  readonly layer = new Container();
  private readonly tiles = new Container();
  private readonly lines = new Graphics();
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

  constructor() {
    this.layer.addChild(this.tiles, this.lines, this.heights);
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
    return { grid, at: (index) => this.draft.get(index) ?? land.at(index) };
  }

  sync(state: Pick<RenderState, 'travel' | 'gridShape'>): void {
    const { travel, gridShape } = state;
    this.layer.visible = !!travel;
    if (travel === this.travel && (!travel || gridShape === this.grid?.shape)) {
      return;
    }
    this.travel = travel;
    if (this.draftDone) {
      this.draft = new Map();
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
    this.shown = [];
    this.draft = new Map();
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

  private draw(): void {
    const shownLand = this.land;
    if (!shownLand) {
      return;
    }
    const { grid, at } = shownLand;
    const atlas = this.atlas(grid.shape);
    let linesChanged = false;
    for (let index = 0; index < grid.size; index++) {
      const land = at(index);
      const before = this.shown[index];
      if (
        before &&
        before.terrain === land.terrain &&
        before.vegetation === land.vegetation &&
        before.altitude === land.altitude &&
        before.lines === land.lines
      ) {
        continue;
      }
      this.shown[index] = land;
      (this.tiles.children[index] as Sprite).texture = atlas.tile(land.terrain, land.vegetation);
      linesChanged ||= (before?.lines ?? 0) !== land.lines;
      this.label(index, land);
    }
    if (linesChanged) {
      this.drawLines(grid);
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
    const trace = (kind: LineKind): boolean => {
      let any = false;
      this.shown.forEach(({ lines }, index) => {
        DIRECTIONS.forEach((_, direction) => {
          if (lines & (1 << (direction + (kind === 'road' ? 3 : 0)))) {
            const [from, to] = lineBetween(grid, index, grid.next(index, direction), kind);
            g.moveTo(from.x, from.y).lineTo(to.x, to.y);
            any = true;
          }
        });
      });
      return any;
    };
    const round = { cap: 'round', join: 'round' } as const;
    if (trace('river')) {
      g.stroke({ width: 6, color: RIVER_COLOR, ...round });
    }
    if (trace('road')) {
      g.stroke({ width: 7, color: ROAD_EDGE_COLOR, ...round });
      trace('road');
      g.stroke({ width: 3.5, color: ROAD_COLOR, ...round });
    }
  }
}

/** Where a river between two neighbors runs, along the side they share, or a road, from middle to middle. */
export function lineBetween(
  grid: LandGrid,
  a: number,
  b: number,
  kind: LineKind,
): [HexPoint, HexPoint] {
  const from = hexCenter(grid.shape, grid.hex(a));
  const to = hexCenter(grid.shape, grid.hex(b));
  if (kind === 'road') {
    return [from, to];
  }
  const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const [first, second] = hexCorners(grid.shape, grid.hex(a))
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
          drawHexTile(g, shape, terrain, code);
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
