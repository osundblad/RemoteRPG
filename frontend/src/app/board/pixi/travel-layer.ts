import { BitmapText, Container, Graphics, GraphicsPath, Sprite } from 'pixi.js';
import { HexPoint } from '../../core/hexes';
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

const PAPER = 0xf3ead2;
const INK = 0x2b2620;
const PARTY_COLOR = 0x4360e0;

/**
 * What stands on the land of a travel map: the sites with their names, those hidden from the players faint for the GM,
 * and the party, one marker for all, beside the site of its hex rather than on it. It takes no presses: a press on it
 * is one on its hex.
 */
export class TravelLayer {
  readonly layer = new Container();
  private readonly sites = new Container();
  private readonly party = new Container();
  private shownSites: readonly TravelSite[] | null = null;
  private shownParty: { party: TravelParty; url: string | null; besideSite: boolean } | null = null;
  private partyUrl: string | null = null;

  constructor(private readonly board: BoardContext) {
    this.layer.addChild(this.sites, this.party);
    this.layer.eventMode = 'none';
  }

  /** @param center where the middle of a hex is, by its number; null on a map that is not a travel map. */
  sync(
    state: Pick<RenderState, 'travel' | 'partyImageUrl'>,
    center: ((hex: number) => HexPoint) | null,
  ): void {
    const travel = center ? state.travel : null;
    this.layer.visible = !!travel;
    if (!travel || !center) {
      this.clear(this.sites);
      this.clear(this.party);
      this.shownSites = null;
      this.shownParty = null;
      this.usePicture(null);
      return;
    }
    if (this.shownSites !== travel.sites) {
      this.shownSites = travel.sites;
      this.clear(this.sites);
      travel.sites.forEach((site) => this.sites.addChild(this.drawSite(site, center(site.hex))));
    }
    const { party } = travel;
    const url = state.partyImageUrl;
    const besideSite = travel.sites.some((site) => site.hex === party.hex);
    const shown = this.shownParty;
    if (shown?.party !== party || shown.url !== url || shown.besideSite !== besideSite) {
      this.shownParty = { party, url, besideSite };
      this.usePicture(url);
      this.clear(this.party);
      if (party.hex !== null) {
        this.drawParty(party, url, center(party.hex), besideSite);
      }
    }
  }

  /** The view was zoomed: the names stay large enough to read. */
  zoomed(): void {
    const scale = this.nameScale();
    this.names().forEach((name) => name.scale.set(scale));
  }

  private names(): BitmapText[] {
    return [this.sites, this.party]
      .flatMap((signs) => signs.children)
      .flatMap((sign) => sign.children)
      .filter((child) => child instanceof BitmapText);
  }

  /** What a name is scaled by, as it is written {@link NAME_GROWS} times its size. */
  private nameScale(): number {
    const onScreen = NAME_SIZE * this.board.view.scale;
    return Math.min(NAME_GROWS, Math.max(1, NAME_ON_SCREEN / onScreen)) / NAME_GROWS;
  }

  private label(text: string, y: number): BitmapText {
    const name = label(text, y);
    name.scale.set(this.nameScale());
    return name;
  }

  private clear(container: Container): void {
    container.removeChildren().forEach((child) => child.destroy({ children: true }));
  }

  /** Lets go of the party's picture before, when it is another now. */
  private usePicture(url: string | null): void {
    if (this.partyUrl && this.partyUrl !== url) {
      this.board.textures.release(this.partyUrl);
    }
    this.partyUrl = url;
  }

  private drawSite(site: TravelSite, at: HexPoint): Container {
    const view = new Container();
    view.position.set(at.x, at.y);
    view.alpha = site.hidden ? 0.55 : 1;
    view.addChild(
      new Graphics()
        .circle(0, 0, SITE_RADIUS)
        .fill(PAPER)
        .stroke({ width: site.hidden ? 1 : 2, color: INK }),
      iconGraphics(siteKind(site.type).icon, 19, INK),
      this.label(siteName(site), SITE_RADIUS + 1),
    );
    return view;
  }

  private drawParty(
    party: TravelParty,
    url: string | null,
    at: HexPoint,
    besideSite: boolean,
  ): void {
    const view = new Container();
    view.position.set(
      at.x + (besideSite ? BESIDE_SITE.x : 0),
      at.y + (besideSite ? BESIDE_SITE.y : 0),
    );
    view.scale.set(besideSite ? 0.8 : 1);
    view.addChild(
      new Graphics()
        .circle(0, 0, PARTY_RADIUS)
        .fill(PARTY_COLOR)
        .stroke({ width: 3, color: 0xffffff }),
      iconGraphics('people', 24, 0xffffff),
    );
    if (!besideSite) {
      view.addChild(this.label(party.name, PARTY_RADIUS + 2)); // the site's name stands there otherwise
    }
    this.party.addChild(view);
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
        .catch((error) => console.error('Could not load the party’s picture', error));
    }
  }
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

/** A name under a sign, readable on any land. */
function label(text: string, y: number): BitmapText {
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
  name.anchor.set(0.5, 0); // it grows downward, off the sign
  name.position.set(0, y);
  return name;
}
