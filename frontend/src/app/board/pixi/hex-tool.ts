import { Graphics } from 'pixi.js';
import { hexAt, hexCorners } from '../../core/hexes';
import type { Point } from '../../core/point';
import type { BoardContext } from './board-context';
import type { LandGrid } from '../../travel/land-grid';
import { placePoint, SiteSpot, spotAt } from '../../travel/site-places';
import { LandLayer } from './land-layer';
import { SITE_RADIUS } from './travel-layer';
import type { Tool } from './tools';

/** How far apart the points of a stroke are looked at, in board pixels: no hex is jumped over by a quick one. */
const STEP = 12;

/** The tools of a travel map that work on whole hexes, one at a time. */
export function isHexTool(tool: Tool): tool is 'explore' | 'unexplore' | 'site' {
  return tool === 'explore' || tool === 'unexplore' || tool === 'site';
}

/** Where a site put down at a point of the board goes, with the one {@code moved} in the way of none; null off the map. */
export function siteSpot(
  board: BoardContext,
  layer: LandLayer,
  at: Point,
  moved: string | null,
): SiteSpot | null {
  const land = layer.land;
  const sites = board.state()?.travel?.sites ?? [];
  return (
    land &&
    spotAt(
      land.grid,
      land.at,
      sites.filter((site) => site.id !== moved),
      at,
      board.view.scale,
    )
  );
}

/** Outlines a hex of the land, as wide on the screen however the board is zoomed. */
export function outlineOne(
  g: Graphics,
  grid: LandGrid,
  hex: number,
  scale: number,
  color = 0xffffff,
): void {
  g.poly(hexCorners(grid.shape, grid.hex(hex)).flatMap(({ x, y }) => [x, y])).stroke({
    color,
    width: 2.5 / scale,
  });
}

/** Draws the blank sign that shows where a site would stand. */
export function drawSpot(g: Graphics, grid: LandGrid, spot: SiteSpot): void {
  const { x, y } = placePoint(grid.shape, grid.hex(spot.hex), spot.place);
  g.circle(x, y, SITE_RADIUS)
    .fill({ color: 0xf3ead2, alpha: 0.75 })
    .stroke({ color: 0x2b2620, width: 2 });
}

/**
 * The GM's tools that mark the hexes of a travel map as explored or not, by pressing and dragging over them, and put a
 * site in one: in its middle or at a corner, shown before the press. The hex under the pointer is outlined. A stroke is
 * sent when it is let go of.
 */
export class HexTool {
  readonly outline = new Graphics();
  /** The hexes gone over in the stroke under way, and whether they become explored; null while there is none. */
  private stroke: Map<number, boolean> | null = null;
  private last: Point | null = null;
  private pointer: Point | null = null;
  /** The site being moved, which is in the way of none; null for a new one. */
  private movedSite: string | null = null;

  constructor(
    private readonly board: BoardContext,
    private readonly layer: LandLayer,
  ) {
    this.outline.eventMode = 'none';
  }

  setMovedSite(id: string | null): void {
    this.movedSite = id;
  }

  /** A press on the board. Whether a stroke began. */
  press(at: Point): boolean {
    const { tool, isGm } = this.board.viewer;
    const hex = this.hexUnder(at);
    if (!isGm || hex < 0) {
      return false;
    }
    if (tool === 'site') {
      const spot = this.spotUnder(at);
      if (spot) {
        this.board.callbacks.placeSite(spot.hex, spot.place);
      }
      return false;
    }
    this.stroke = new Map();
    this.last = { x: at.x, y: at.y };
    this.dab(at);
    return true;
  }

  follow(at: Point): void {
    const from = this.last;
    this.pointer = { x: at.x, y: at.y };
    if (this.stroke && from) {
      const steps = Math.max(1, Math.ceil(Math.hypot(at.x - from.x, at.y - from.y) / STEP));
      for (let i = 1; i <= steps; i++) {
        this.dab({
          x: from.x + ((at.x - from.x) * i) / steps,
          y: from.y + ((at.y - from.y) * i) / steps,
        });
      }
      this.last = this.pointer;
    }
    this.draw();
  }

  /** The press is let go of: the hexes gone over are sent. */
  end(): void {
    const { stroke } = this;
    const mapId = this.board.mapId();
    this.stroke = null;
    this.last = null;
    if (stroke?.size && mapId) {
      this.layer.draftSent();
      this.board.callbacks.exploreHexes(mapId, [...stroke.keys()], [...stroke.values()][0]);
    }
    this.board.requestRender();
  }

  /** The stroke under way is dropped. */
  cancel(): void {
    if (this.stroke) {
      this.stroke = null;
      this.last = null;
      this.layer.setExploredDraft(new Map());
      this.board.requestRender();
    }
  }

  /** The pointer left the board, or the tool was put away. */
  leave(): void {
    this.pointer = null;
    this.draw();
  }

  /** The number of the hex under a point of the board, or -1 off the map. */
  hexUnder(at: Point): number {
    const grid = this.layer.land?.grid;
    return grid ? grid.index(hexAt(grid.shape, at.x, at.y)) : -1;
  }

  private spotUnder(at: Point): SiteSpot | null {
    return siteSpot(this.board, this.layer, at, this.movedSite);
  }

  private dab(at: Point): void {
    const hex = this.hexUnder(at);
    const explored = this.board.viewer.tool === 'explore';
    if (this.stroke && hex >= 0 && this.layer.land!.isExplored(hex) !== explored) {
      this.stroke.set(hex, explored);
      this.layer.setExploredDraft(new Map(this.stroke));
      this.board.requestRender();
    }
  }

  private draw(): void {
    const g = this.outline.clear();
    const grid = this.layer.land?.grid;
    const { tool, isGm } = this.board.viewer;
    const at = grid && isGm && isHexTool(tool) ? this.pointer : null;
    const spot = at && tool === 'site' ? this.spotUnder(at) : null;
    const hex = spot?.hex ?? (at ? this.hexUnder(at) : -1);
    if (grid && hex >= 0) {
      outlineOne(g, grid, hex, this.board.view.scale);
    }
    if (grid && spot) {
      drawSpot(g, grid, spot);
    }
    this.board.requestRender();
  }
}
