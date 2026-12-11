import { Container, Graphics, Point } from 'pixi.js';
import type { SquareScale, TemplateShape, Token } from '../../core/models';
import { sizeOf } from '../../core/token-size';
import { distanceLabel } from '../distances';
import { parseColor } from '../geometry';
import { RenderScheduler } from '../render-scheduler';
import {
  apexOf,
  areaOutline,
  Template,
  TemplateArea,
  templateArea,
  TemplateRules,
  tokensInside,
} from '../template-area';
import { GRID_SIZE, tokenRadius } from './board-context';
import { LIVE_MEASURE_MS } from './measure-layer';
import { eyeOf, Plate } from './plate';
import { Viewport } from './viewport';

/** The key of the viewer's own template; the others' are their participant ids. */
export const MY_TEMPLATE = 'mine';
/**
 * How long another's placed template stays without a word from them: they left, or their connection did. Their
 * browser says it again every TEMPLATE_KEEP_ALIVE_MS while it is placed.
 */
export const PLACED_TEMPLATE_MS = 10_000;

const CASING = 0x111111;
/** How strongly an area's squares are tinted in its placer's color: enough to see, little enough to see through. */
const FILL_ALPHA = 0.16;
/** How far (screen pixels) the plate lies beyond the end of a cone or line, or beside a circle or square. */
const PLATE_GAP = 14;
/** The dashes round a PC or NPC inside an area. */
const MARK_DASHES = 12;

/** The shapes' names, on their plates. */
const SHAPE_NAMES: Record<TemplateShape, string> = {
  CIRCLE: 'Circle',
  CONE: 'Cone',
  SQUARE: 'Square',
  LINE: 'Line',
};

/** An area template on a map, as it is shown: whose it is, where it lies, and whether it is placed and shown. */
export interface TemplateShown {
  mapId: string;
  template: Template;
  /** Whether its placer let go of it: it then stays while they are on the board. */
  ended: boolean;
  /** Whether everybody sees it: a player's always, a game master's once shown. */
  shown: boolean;
  /** The placer's color, as #rrggbb. */
  color: string;
  /** The placer's name, on the plate of another's template; empty on the viewer's own. */
  name: string;
}

/** What drawing the templates takes from the board at the time it is drawn. */
export interface TemplateContext {
  square: SquareScale;
  rules: TemplateRules;
  /** Whether the viewer is a game master by the real role: their own templates are private, and they may take away
   * anybody's. */
  gm: boolean;
  /** The PCs and NPCs the viewer sees on the map, to mark and count those inside. */
  tokens: readonly Token[];
}

/** What the layer's plates do when pressed. */
export interface TemplateActions {
  /** Shows the viewer's own template (a GM's) to the players. */
  showMine(): void;
  /** Takes a template away: the viewer's own ({@link MY_TEMPLATE}), or (a GM) another's. */
  clear(key: string): void;
}

interface TemplateView extends TemplateShown {
  /** Its squares' tint, on the board under the tokens. */
  fill: Graphics;
  /** Its outline, and the marks on the PCs and NPCs inside, in screen space. */
  outline: Graphics;
  plate: Plate;
  removal: ReturnType<typeof setTimeout> | null;
  /** The squares it covers, worked out again only when it or the campaign's rules change. */
  area: TemplateArea | null;
  areaFor: string;
}

/**
 * The area templates shown, the viewer's and the others': the squares each covers, tinted in its placer's color on the
 * board under the tokens, with their outline over everything (above the fog) in that color with a dark casing, a
 * dashed white ring round each PC and NPC inside that the viewer sees, and a plate saying what it is ("Cone · 15 ft",
 * "3 squares") and whom it catches ("2 PCs · 1 NPC"). The outline and plates are drawn in screen space, as the
 * measures are, so they keep their size at any zoom; pictures of the board leave all of it out. The viewer's own stays
 * until they take it away; another's goes after {@link LIVE_MEASURE_MS} (being placed) or {@link PLACED_TEMPLATE_MS}
 * (placed) without a word from them.
 */
export class TemplateLayer {
  /** The areas' tints, in the board's own coordinates, under the tokens. */
  readonly fill = new Container();
  /** The outlines, marks and plates, in screen space over the board. */
  readonly layer = new Container();
  private readonly templates = new Map<string, TemplateView>();

  /**
   * @param scheduler draws the board again, for a template that went
   * @param mapId the map shown, whose templates are drawn
   * @param context how distances count and the tokens shown, at the time of drawing
   * @param actions what the plates' eye and × do
   */
  constructor(
    private readonly view: Viewport,
    private readonly scheduler: RenderScheduler,
    private readonly mapId: () => string | null,
    private readonly context: () => TemplateContext | null,
    private readonly actions: TemplateActions,
  ) {
    // Only the plates' buttons take a press; the rest lets it through to the board.
    this.layer.eventMode = 'passive';
    this.fill.eventMode = 'none';
  }

  /** The template of this key ({@link MY_TEMPLATE} or another's participant id), if one is shown. */
  get(key: string): TemplateShown | undefined {
    const view = this.templates.get(key);
    if (!view) {
      return undefined;
    }
    const { mapId, template, ended, shown, color, name } = view;
    return { mapId, template, ended, shown, color, name };
  }

  /** The keys of the templates shown, the viewer's own among them. */
  keys(): string[] {
    return [...this.templates.keys()];
  }

  /**
   * Shows a template, or moves it on: the viewer's own ({@link MY_TEMPLATE}), which stays until taken away, or
   * another's. Each word of another's starts its time anew.
   */
  set(key: string, shown: TemplateShown): void {
    let view = this.templates.get(key);
    if (!view) {
      const fill = new Graphics();
      const outline = new Graphics();
      const plate = new Plate(key === MY_TEMPLATE ? () => this.actions.showMine() : null, () =>
        this.actions.clear(key),
      );
      this.fill.addChild(fill);
      this.layer.addChild(outline, plate.container);
      view = { ...shown, fill, outline, plate, removal: null, area: null, areaFor: '' };
      this.templates.set(key, view);
    } else {
      const { mapId, template, ended, color, name } = shown;
      Object.assign(view, { mapId, template, ended, shown: shown.shown, color, name });
    }
    if (view.removal !== null) {
      clearTimeout(view.removal);
      view.removal = null;
    }
    if (key !== MY_TEMPLATE) {
      view.removal = setTimeout(
        () => {
          this.remove(key);
          this.scheduler.request();
        },
        shown.ended ? PLACED_TEMPLATE_MS : LIVE_MEASURE_MS,
      );
    }
    this.scheduler.request();
  }

  /** Takes a template away. Whether there was one. */
  remove(key: string): boolean {
    const view = this.templates.get(key);
    if (!view) {
      return false;
    }
    if (view.removal !== null) {
      clearTimeout(view.removal);
    }
    view.fill.destroy();
    view.outline.destroy();
    view.plate.destroy();
    this.templates.delete(key);
    this.scheduler.request();
    return true;
  }

  /** Takes the others' templates away, keeping the viewer's own: another map is shown, or the turn passed. */
  dropOthers(): void {
    this.keys()
      .filter((key) => key !== MY_TEMPLATE)
      .forEach((key) => this.remove(key));
  }

  /** Takes every template away: no map is shown, or the board is gone. */
  dropAll(): void {
    this.keys().forEach((key) => this.remove(key));
  }

  /** Whether a press landed on a plate's eye or ×, which is the button's to answer. */
  isButton(target: unknown): boolean {
    return [...this.templates.values()].some((view) => view.plate.isButton(target));
  }

  /** Before each drawing of the board: lays the templates of the map shown over it. */
  draw(): void {
    const context = this.context();
    const mapId = this.mapId();
    for (const [key, view] of this.templates) {
      const shown = !!context && view.mapId === mapId;
      view.fill.visible = shown;
      view.outline.visible = shown;
      view.plate.container.visible = shown;
      if (shown) {
        this.drawTemplate(key, view, context);
      }
    }
  }

  /** Stops the timers, as the board is destroyed: they would come back to a board that is gone. */
  destroy(): void {
    for (const view of this.templates.values()) {
      if (view.removal !== null) {
        clearTimeout(view.removal);
      }
    }
  }

  private drawTemplate(key: string, view: TemplateView, context: TemplateContext): void {
    const color = parseColor(view.color).color;
    const areaFor = JSON.stringify([view.template, context.rules, view.color]);
    if (!view.area || view.areaFor !== areaFor) {
      view.area = templateArea(view.template, context.rules, GRID_SIZE);
      view.areaFor = areaFor;
      view.fill.clear();
      for (const { col, row } of view.area.squares) {
        view.fill.rect(col * GRID_SIZE, row * GRID_SIZE, GRID_SIZE, GRID_SIZE);
      }
      view.fill.fill({ color, alpha: FILL_ALPHA });
    }
    const area = view.area;
    const segments = areaOutline(area, GRID_SIZE).map(({ x1, y1, x2, y2 }) => [
      this.view.toScreen(new Point(x1, y1)),
      this.view.toScreen(new Point(x2, y2)),
    ]);
    const outline = view.outline.clear();
    const trace = () => {
      for (const [a, b] of segments) {
        outline.moveTo(a.x, a.y).lineTo(b.x, b.y);
      }
    };
    trace();
    outline.stroke({ width: 5, color: CASING, alpha: 0.55, cap: 'square' });
    trace();
    outline.stroke({ width: 2.5, color, cap: 'square' });
    // Where it starts: a dot on a point, none on a token, whose own squares it leaves out.
    if (!view.template.origin.size) {
      const at = this.view.toScreen(new Point(area.apex.x, area.apex.y));
      outline.circle(at.x, at.y, 4).fill(color).stroke({ width: 2, color: CASING, alpha: 0.7 });
    }
    const inside = tokensInside(area, context.tokens, view.template.origin.tokenId, GRID_SIZE);
    for (const token of inside) {
      this.markInside(outline, token);
    }
    const label = distanceLabel(view.template.size, context.square);
    const mine = key === MY_TEMPLATE;
    view.plate.update(
      { length: `${SHAPE_NAMES[view.template.shape]} · ${label.length}`, squares: label.squares },
      {
        name: view.name,
        eye: eyeOf(mine, view, context.gm),
        detail: insideText(inside),
        close: view.ended && (mine || context.gm),
      },
    );
    this.placePlate(view, segments);
  }

  /** A dashed white ring with a dark casing round a PC or NPC inside: plain whatever the colors round it. */
  private markInside(graphics: Graphics, token: Token): void {
    const at = this.view.toScreen(new Point(token.x, token.y));
    const radius = tokenRadius(sizeOf(token)) * this.view.scale + 5;
    const dashes = () => {
      for (let i = 0; i < MARK_DASHES; i++) {
        const start = (i * 2 * Math.PI) / MARK_DASHES;
        const end = start + Math.PI / MARK_DASHES;
        graphics
          .moveTo(at.x + radius * Math.cos(start), at.y + radius * Math.sin(start))
          .arc(at.x, at.y, radius, start, end);
      }
    };
    dashes();
    graphics.stroke({ width: 5, color: CASING, alpha: 0.6 });
    dashes();
    graphics.stroke({ width: 2.5, color: 0xffffff });
  }

  /**
   * The plate beyond the end of a cone or line, on the side it points, so it covers neither the area nor what it
   * reaches; beside a circle or square, to the right of it.
   */
  private placePlate(view: TemplateView, segments: { x: number; y: number }[][]): void {
    const { template } = view;
    if (template.shape === 'CONE' || template.shape === 'LINE') {
      const apex = apexOf(template.origin, template.toward, GRID_SIZE);
      const dx = template.toward.x - apex.x;
      const dy = template.toward.y - apex.y;
      const length = Math.hypot(dx, dy);
      const ux = length > 0 ? dx / length : 1;
      const uy = length > 0 ? dy / length : 0;
      const reach = template.size * GRID_SIZE;
      const tip = this.view.toScreen(new Point(apex.x + ux * reach, apex.y + uy * reach));
      view.plate.placeAt(
        tip.x + ux * PLATE_GAP,
        tip.y + uy * PLATE_GAP,
        0.5 - ux / 2,
        0.5 - uy / 2,
      );
      return;
    }
    const xs = segments.flat().map((p) => p.x);
    const ys = segments.flat().map((p) => p.y);
    view.plate.placeAt(
      Math.max(...xs) + PLATE_GAP,
      (Math.min(...ys) + Math.max(...ys)) / 2,
      0,
      0.5,
    );
  }
}

/** Whom an area catches, as its plate says it: "2 PCs · 1 NPC", "1 PC", or "Nobody inside". */
export function insideText(inside: readonly Pick<Token, 'type'>[]): string {
  const pcs = inside.filter((token) => token.type === 'PC').length;
  const npcs = inside.length - pcs;
  const parts = [
    pcs ? `${pcs} ${pcs === 1 ? 'PC' : 'PCs'}` : '',
    npcs ? `${npcs} ${npcs === 1 ? 'NPC' : 'NPCs'}` : '',
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Nobody inside';
}
