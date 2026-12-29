import { BitmapText, Container, Graphics, GraphicsPath, Sprite } from 'pixi.js';
import { HexPoint } from '../../core/hexes';
import type { Point } from '../../core/point';
import { LandGrid } from '../../travel/land-grid';
import { placePoint } from '../../travel/site-places';
import type { TravelParty, TravelSite } from '../../core/models';
import { siteKind, siteName } from '../../travel/site-kinds';
import { ICONS, IconDef, IconName } from '../../ui/icons';
import type { RenderState } from './board-api';
import { BoardContext, SELECTION_COLOR } from './board-context';

/** The radius of a site's sign and of the party's marker, in board pixels. */
export const SITE_RADIUS = 15;
export const PARTY_RADIUS = 20;
/** How large the names are, in board pixels, and at least on the screen until they would be several times that. */
const NAME_SIZE = 14;
const NAME_ON_SCREEN = 11;
const NAME_GROWS = 3;
/** Where the party stands in a hex with a site, so that the site's sign shows beside it. */
const BESIDE_SITE = { x: 17, y: -13 };
/** A sign this near below the party, in board pixels, lies where the party's name would stand. */
const NAME_ROOM = { x: 30, y: 45 };

const PAPER = 0xf3ead2;
const INK = 0x2b2620;
const PARTY_COLOR = 0x4360e0;
const NPC_COLOR = 0x8c3b4a;
/** How far apart several parties stand in one hex, and how large they are drawn there, as beside a site. */
const PARTY_GAP = 22;
const SMALLER = 0.8;

/**
 * What stands on the land of a travel map: the sites with their names, those hidden from the players faint for the GM,
 * and the parties, one marker for all in each, in the middle of its hex, or beside the site and the other parties there;
 * the one selected of several is ringed. It takes no presses: whoever takes those asks {@link siteAt} whether one is on
 * a sign.
 */
export class TravelLayer {
  readonly layer = new Container();
  private readonly sites = new Container();
  private readonly parties = new Container();
  private shownSites: readonly TravelSite[] | null = null;
  /** What the markers were drawn from: the parties, the sites and which is selected. */
  private shownParties:
    readonly [readonly TravelParty[], readonly TravelSite[], string | null] | null = null;
  /** Where the signs stand, by the number of their hex. */
  private signs: { readonly hex: number; readonly at: HexPoint }[] = [];
  /** The parties' pictures in use. */
  private partyUrls: ReadonlySet<string> = new Set();

  constructor(private readonly board: BoardContext) {
    this.layer.addChild(this.sites, this.parties);
    this.layer.eventMode = 'none';
  }

  /** The hex whose site's sign is at a point of the board, the nearest where some overlap; null for none. */
  siteAt(point: Point): number | null {
    const [nearest] = this.signs
      .map(({ hex, at }) => ({ hex, away: Math.hypot(point.x - at.x, point.y - at.y) }))
      .filter(({ away }) => away <= SITE_RADIUS)
      .sort((a, b) => a.away - b.away);
    return nearest?.hex ?? null;
  }

  /**
   * Shows a site's sign at a point of the board, while it is dragged there; null: back where the site is. It stays there
   * until the sites change.
   */
  carry(siteId: string, at: Point | null): void {
    const i = this.shownSites?.findIndex((site) => site.id === siteId) ?? -1;
    if (i >= 0) {
      const { x, y } = at ?? this.signs[i].at;
      this.sites.children[i].position.set(x, y);
      this.board.requestRender();
    }
  }

  /** @param grid the hexes of the map; null on a map that is not a travel map. */
  sync(
    state: Pick<RenderState, 'travel' | 'selectedPartyId' | 'tokenImageUrl'>,
    grid: LandGrid | null,
  ): void {
    const travel = grid ? state.travel : null;
    this.layer.visible = !!travel;
    if (!travel || !grid) {
      this.clear(this.sites);
      this.clear(this.parties);
      this.shownSites = null;
      this.signs = [];
      this.shownParties = null;
      this.usePictures(new Set());
      return;
    }
    if (this.shownSites !== travel.sites) {
      this.shownSites = travel.sites;
      this.clear(this.sites);
      this.signs = travel.sites.map(({ hex, place }) => ({
        hex,
        at: placePoint(grid.shape, grid.hex(hex), place),
      }));
      travel.sites.forEach((site, i) => {
        const above = this.signs[i].at.y < placePoint(grid.shape, grid.hex(site.hex), 0).y - 1;
        this.sites.addChild(this.drawSite(site, this.signs[i].at, above));
      });
    }
    const { parties, sites } = travel;
    const selected = state.selectedPartyId;
    const shown = this.shownParties;
    if (shown?.[0] !== parties || shown[1] !== sites || shown[2] !== selected) {
      this.shownParties = [parties, sites, selected];
      const url = ({ imageId }: TravelParty) => (imageId ? state.tokenImageUrl(imageId) : null);
      const placed = parties.filter((party) => party.hex !== null);
      this.usePictures(new Set(placed.map(url).filter((used) => used !== null)));
      this.clear(this.parties);
      for (const party of placed) {
        this.drawParty(
          party,
          url(party),
          this.standing(party, placed, grid),
          party.id === selected,
        );
      }
    }
  }

  /** Where a party's marker stands, whether it is drawn smaller, and whether there is room for its name. */
  private standing(party: TravelParty, placed: readonly TravelParty[], grid: LandGrid): Standing {
    const hex = party.hex!;
    const middle = placePoint(grid.shape, grid.hex(hex), 0);
    const besideSite = !!this.shownSites?.some((site) => site.hex === hex && !site.place);
    const together = placed.filter((other) => other.hex === hex);
    const aside = (together.indexOf(party) - (together.length - 1) / 2) * PARTY_GAP;
    return {
      x: middle.x + (besideSite ? BESIDE_SITE.x : 0) + aside,
      y: middle.y + (besideSite ? BESIDE_SITE.y : 0),
      smaller: besideSite || together.length > 1,
      // The name of a site in the middle or of another party stands there, or a sign right below does.
      named:
        !besideSite &&
        together.length === 1 &&
        !this.signs.some(
          ({ at }) =>
            Math.abs(at.x - middle.x) < NAME_ROOM.x &&
            at.y > middle.y &&
            at.y - middle.y < NAME_ROOM.y,
        ),
    };
  }

  /** The view was zoomed: the names stay large enough to read. */
  zoomed(): void {
    const scale = this.nameScale();
    this.names().forEach((name) => name.scale.set(scale));
  }

  private names(): BitmapText[] {
    return [this.sites, this.parties]
      .flatMap((signs) => signs.children)
      .flatMap((sign) => sign.children)
      .filter((child) => child instanceof BitmapText);
  }

  /** What a name is scaled by, as it is written {@link NAME_GROWS} times its size. */
  private nameScale(): number {
    const onScreen = NAME_SIZE * this.board.view.scale;
    return Math.min(NAME_GROWS, Math.max(1, NAME_ON_SCREEN / onScreen)) / NAME_GROWS;
  }

  /** A name under a sign {@code y} high, or above it. */
  private label(text: string, y: number, above = false): BitmapText {
    const name = label(text, above ? -y : y, above);
    name.scale.set(this.nameScale());
    return name;
  }

  private clear(container: Container): void {
    container.removeChildren().forEach((child) => child.destroy({ children: true }));
  }

  /** Lets go of the pictures no party has any more. */
  private usePictures(urls: ReadonlySet<string>): void {
    this.partyUrls.forEach((url) => urls.has(url) || this.board.textures.release(url));
    this.partyUrls = urls;
  }

  private drawSite(site: TravelSite, at: HexPoint, above: boolean): Container {
    const view = new Container();
    view.position.set(at.x, at.y);
    view.alpha = site.hidden ? 0.55 : 1;
    view.addChild(
      new Graphics()
        .circle(0, 0, SITE_RADIUS)
        .fill(PAPER)
        .stroke({ width: site.hidden ? 1 : 2, color: INK }),
      iconGraphics(siteKind(site.type).icon, 19, INK),
      this.label(siteName(site), SITE_RADIUS + 1, above),
    );
    return view;
  }

  private drawParty(
    party: TravelParty,
    url: string | null,
    { x, y, smaller, named }: Standing,
    selected: boolean,
  ): void {
    const view = new Container();
    view.position.set(x, y);
    view.scale.set(smaller ? SMALLER : 1);
    view.alpha = party.hidden ? 0.55 : 1;
    const npcs = party.kind === 'NPC';
    view.addChild(
      new Graphics()
        .circle(0, 0, PARTY_RADIUS)
        .fill(npcs ? NPC_COLOR : PARTY_COLOR)
        .stroke({ width: 3, color: 0xffffff }),
      iconGraphics(npcs ? 'npc' : 'people', 24, 0xffffff),
    );
    if (named) {
      view.addChild(this.label(party.name, PARTY_RADIUS + (selected ? 6 : 2)));
    }
    if (selected) {
      const ring = new Graphics().circle(0, 0, PARTY_RADIUS + 4);
      view.addChild(ring.stroke({ width: 4, color: SELECTION_COLOR }));
    }
    this.parties.addChild(view);
    if (url) {
      this.board
        .loadTexture(url)
        .then((texture) => {
          if (view.destroyed) {
            return;
          }
          const inside = PARTY_RADIUS - 1;
          const picture = new Sprite(texture);
          picture.anchor.set(0.5);
          picture.scale.set((2 * inside) / Math.max(texture.width, texture.height));
          const mask = new Graphics().circle(0, 0, inside).fill(0xffffff);
          picture.mask = mask;
          view.addChildAt(mask, 2);
          view.addChildAt(picture, 3);
          this.board.requestRender();
        })
        .catch((error) => console.error('Could not load a party’s picture', error));
    }
  }
}

/** How a party's marker stands in its hex. */
interface Standing extends HexPoint {
  readonly smaller: boolean;
  readonly named: boolean;
}

/** The hex picked on a travel map, outlined. */
export function outlineHex(g: Graphics, corners: readonly HexPoint[], scale: number): void {
  g.poly(corners.flatMap(({ x, y }) => [x, y])).stroke({
    color: SELECTION_COLOR,
    width: Math.max(3, 2 / scale),
  });
}

/** How far apart the dots of a way are, in board pixels, and how large at least on the screen. */
const DOT_GAP = 13;
const DOT_RADIUS = 3.5;
const DOT_ON_SCREEN = 2;

/**
 * A way over a travel map, dotted from hex to hex, readable on any land; the {@code nth} of several is put a little
 * to the side, so that ways through the same hexes all show.
 */
export function drawWay(
  g: Graphics,
  points: readonly HexPoint[],
  color: string,
  scale: number,
  nth = 0,
): void {
  const aside = (nth % 2 ? 1 : -1) * Math.ceil(nth / 2) * 7;
  const radius = Math.max(DOT_RADIUS, DOT_ON_SCREEN / scale);
  const gap = Math.max(DOT_GAP, radius * 3);
  points.slice(1).forEach((to, i) => {
    const from = points[i];
    const dots = Math.max(1, Math.round(Math.hypot(to.x - from.x, to.y - from.y) / gap));
    for (let dot = 1; dot <= dots; dot++) {
      const along = dot / dots;
      const x = from.x + (to.x - from.x) * along + aside;
      const y = from.y + (to.y - from.y) * along + aside;
      g.circle(x, y, radius)
        .fill(color)
        .stroke({ color: 0x000000, width: radius / 2.5 });
    }
  });
}

/** One of the shared icons, drawn {@code size} board pixels large around its middle. */
function iconGraphics(name: IconName, size: number, color: number): Graphics {
  const def: IconDef = ICONS[name];
  const g = new Graphics();
  for (const path of def.paths ?? []) {
    g.path(new GraphicsPath(typeof path === 'string' ? path : path.d));
  }
  for (const { cx, cy, r } of def.circles ?? []) {
    g.moveTo(cx + r, cy).circle(cx, cy, r);
  }
  g.stroke({ width: 2, color, cap: 'round', join: 'round' });
  g.pivot.set(12, 12);
  g.scale.set(size / 24);
  return g;
}

/** A name under a sign, or above it, readable on any land. */
function label(text: string, y: number, above: boolean): BitmapText {
  const name = new BitmapText({
    text,
    style: {
      fontFamily: 'sans-serif',
      fontSize: NAME_SIZE * NAME_GROWS, // as large as it gets, and made smaller, to stay sharp
      fontWeight: 'bold',
      fill: 0xffffff,
      stroke: { color: 0x000000, width: 4 * NAME_GROWS, join: 'round' },
    },
  });
  name.anchor.set(0.5, above ? 1 : 0); // it grows off the sign
  name.position.set(0, y);
  return name;
}
