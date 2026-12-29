import { Graphics } from 'pixi.js';
import type { TravelSite } from '../../core/models';
import type { Point } from '../../core/point';
import type { Brush } from '../../travel/brush';
import { placePoint, SiteSpot } from '../../travel/site-places';
import type { BoardContext } from './board-context';
import { drawSpot, outlineOne, siteSpot } from './hex-tool';
import type { LandLayer } from './land-layer';
import { SITE_RADIUS, TravelLayer } from './travel-layer';

/** How far a press on a site must move before it drags the site, in screen pixels. */
const DRAG_FROM = 5;
/** Two clicks on a site within this long of each other are a double-click. */
const DOUBLE_CLICK_MS = 400;
/** What cannot be: a site in a hex that has one, or one about to be deleted. */
const REFUSED = 0xe5484d;

/**
 * The GM's hand for the sites of a travel map, while its land is painted: a drag moves a site, a click in a hex without
 * one puts one there, and a double-click opens one; with the eraser, a click on a site deletes it. The mark under the
 * pointer shows where a site would stand, in the middle of the hex or at a corner.
 */
export class SiteTool {
  readonly outline = new Graphics();
  private brush: Brush | null = null;
  /** The site pressed, and whether the press has become a drag; null while there is none. */
  private drag: { readonly site: TravelSite; readonly from: Point; moved: boolean } | null = null;
  private pointer: Point | null = null;
  private lastClick: { readonly id: string; readonly at: number } | null = null;

  constructor(
    private readonly board: BoardContext,
    private readonly layer: LandLayer,
    private readonly signs: TravelLayer,
  ) {
    this.outline.eventMode = 'none';
  }

  setBrush(brush: Brush | null): void {
    this.brush = brush;
    if (!this.active()) {
      this.cancel();
    }
    this.draw();
  }

  /** Whether the GM has the sites in hand, on a map with a land. */
  active(): boolean {
    const { tool, isGm } = this.board.viewer;
    return tool === 'land' && isGm && this.brush?.what === 'site' && !!this.layer.land;
  }

  /** A press on the board. Whether it is on a site that may now be dragged. */
  press(at: Point): boolean {
    const site = this.siteUnder(at);
    if (this.brush?.how === 'erase') {
      if (site) {
        this.board.callbacks.removeSite(site.id);
      }
      return false;
    }
    if (site) {
      this.drag = { site, from: { x: at.x, y: at.y }, moved: false };
      return true;
    }
    const spot = this.spotUnder(at);
    if (spot) {
      this.board.callbacks.placeSite(spot.hex, spot.place);
    }
    return false;
  }

  follow(at: Point): void {
    this.pointer = { x: at.x, y: at.y };
    const { drag } = this;
    if (drag) {
      const away = Math.hypot(at.x - drag.from.x, at.y - drag.from.y) * this.board.view.scale;
      drag.moved ||= away >= DRAG_FROM;
      if (drag.moved) {
        this.signs.carry(drag.site.id, this.pointer);
      }
    }
    this.draw();
  }

  /** The press is let go of: the site stays where it was dragged, or was only clicked. */
  end(): void {
    const { drag } = this;
    this.drag = null;
    if (drag?.moved) {
      this.drop(drag.site);
    } else if (drag) {
      this.click(drag.site);
    }
    this.draw();
  }

  /** The drag under way is dropped, and the site back where it was. Whether there was one. */
  cancel(): boolean {
    const { drag } = this;
    this.drag = null;
    if (drag) {
      this.signs.carry(drag.site.id, null);
      this.draw();
    }
    return !!drag;
  }

  /** The pointer left the board, or the tool was put away. */
  leave(): void {
    this.pointer = null;
    this.draw();
  }

  /** The pointer's look, by what a press would do. */
  cursor(): string {
    if (this.drag) {
      return 'grabbing';
    }
    const onSite = !!this.pointer && !!this.siteUnder(this.pointer);
    return !onSite ? 'crosshair' : this.brush?.how === 'erase' ? 'pointer' : 'grab';
  }

  private drop(site: TravelSite): void {
    const spot = this.pointer && this.spotUnder(this.pointer, site.id);
    const grid = this.layer.land?.grid;
    const stays = !spot || (spot.hex === site.hex && spot.place === site.place);
    // The sign waits in its new place until the map comes with it there, so that nothing blinks.
    const back = stays || !grid || this.isTaken(spot, site.id);
    this.signs.carry(site.id, back ? null : placePoint(grid.shape, grid.hex(spot.hex), spot.place));
    if (!stays) {
      this.board.callbacks.moveSite(site.id, spot.hex, spot.place);
    }
  }

  private click(site: TravelSite): void {
    const now = performance.now();
    if (this.lastClick?.id === site.id && now - this.lastClick.at < DOUBLE_CLICK_MS) {
      this.lastClick = null;
      this.board.callbacks.openHex(site.hex);
    } else {
      this.lastClick = { id: site.id, at: now };
    }
  }

  private sites(): readonly TravelSite[] {
    return this.board.state()?.travel?.sites ?? [];
  }

  /** The site whose sign is at a point of the board; null for none. */
  private siteUnder(at: Point): TravelSite | null {
    const hex = this.signs.siteAt(at);
    return (hex !== null && this.sites().find((site) => site.hex === hex)) || null;
  }

  private spotUnder(at: Point, moved: string | null = null): SiteSpot | null {
    return siteSpot(this.board, this.layer, at, moved);
  }

  /** Whether another site than the one {@code moved} is in the hex already: it has one at most. */
  private isTaken(spot: SiteSpot, moved: string | null): boolean {
    return this.sites().some((site) => site.hex === spot.hex && site.id !== moved);
  }

  /** Shows what a press here, or letting go here, would do. */
  private draw(): void {
    const g = this.outline.clear();
    const { pointer, drag } = this;
    const grid = this.layer.land?.grid;
    if (grid && pointer && this.active()) {
      const onSite = drag?.moved ? null : this.siteUnder(pointer);
      if (onSite) {
        const at = placePoint(grid.shape, grid.hex(onSite.hex), onSite.place);
        g.circle(at.x, at.y, SITE_RADIUS + 3).stroke({
          color: this.brush?.how === 'erase' ? REFUSED : 0xffffff,
          width: 3,
        });
      } else if (this.brush?.how !== 'erase') {
        const moved = drag?.site.id ?? null;
        const spot = this.spotUnder(pointer, moved);
        const taken = !!spot && this.isTaken(spot, moved);
        if (spot) {
          outlineOne(g, grid, spot.hex, this.board.view.scale, taken ? REFUSED : undefined);
        }
        // The sign itself is there while it is dragged.
        if (spot && !taken && !drag) {
          drawSpot(g, grid, spot);
        } else if (spot && !taken) {
          const { x, y } = placePoint(grid.shape, grid.hex(spot.hex), spot.place);
          g.circle(x, y, SITE_RADIUS + 3).stroke({ color: 0xffffff, width: 3 });
        }
      }
    }
    this.board.requestRender();
  }
}
