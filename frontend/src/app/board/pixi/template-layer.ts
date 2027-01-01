import { Container, Graphics, Point } from 'pixi.js';
import type { SquareScale, TemplateShape, Token, Wall } from '../../core/models';
import { sizeOf } from '../../core/token-size';
import { blocksView, straightWalls } from '../../core/walls';
import { BoardPoint, distanceLabel } from '../distances';
import { riseText } from '../elevation';
import { parseColor } from '../color';
import { RenderScheduler } from '../render-scheduler';
import {
  apexOf,
  caughtAtHeights,
  LineOfFireCatch,
  lineOfFireCatch,
  lineOfFireRise,
  Template,
  templateArea,
  TemplateRules,
  templateShape,
  tokensInside,
  tokensTouched,
  wallCrossings,
} from '../template-area';
import { hexCorners, isHexes } from '../../core/hexes';
import { GRID_SIZE, TOKEN_RADIUS, tokenRadius } from './board-context';
import { LIVE_MEASURE_MS } from './measure-layer';
import { eyeOf, Plate, PlatePart } from './plate';
import { Viewport } from './viewport';

/** The key of the viewer's own template; the others' are their participant ids. */
export const MY_TEMPLATE = 'mine';
/**
 * How long another's placed template stays without a word from them: they left, or their connection did. Their
 * browser says it again every TEMPLATE_KEEP_ALIVE_MS while it is placed.
 */
export const PLACED_TEMPLATE_MS = 10_000;

const CASING = 0x111111;
/** How strongly an area's shape is tinted in its placer's color: enough to see, little enough to see through. */
const FILL_ALPHA = 0.16;
/** How strongly the squares it covers are tinted instead, on a map where tokens go on the squares: a little lighter. */
const SQUARES_ALPHA = 0.12;
/** How far (screen pixels) the plate lies beyond the end of a cone or line, or beside a circle or square. */
const PLATE_GAP = 14;
/** The dashes round a PC or NPC inside an area. */
const MARK_DASHES = 12;
/** How far (screen pixels) a line of fire's target mark lies beyond the target's disc, and the mark at a bare end. */
const TARGET_GAP = 6;
const BARE_TARGET = 8;
/** Half the width (screen pixels) of the × where a line of fire crosses a wall. */
const WALL_MARK = 5;

/** The shapes' names, on their plates: a line area's says so, beside the line of fire. */
const SHAPE_NAMES: Record<TemplateShape, string> = {
  LINE_OF_FIRE: 'Line of fire',
  CIRCLE: 'Circle',
  CONE: 'Cone',
  SQUARE: 'Square',
  LINE: 'Line area',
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
  /**
   * Whether tokens go on the map's squares (its Token placement is Grid): the squares an area covers are tinted and
   * say who is inside. Else the shape itself is tinted, and catches the PCs and NPCs it overlaps.
   */
  grid: boolean;
  /** Whether the viewer is a game master by the real role: their own templates are private, and they may take away
   * anybody's. */
  gm: boolean;
  /** The PCs and NPCs the viewer sees on the map, to mark and count those inside. */
  tokens: readonly Token[];
  /**
   * The walls, doors and windows the viewer knows on the map (a player those of explored places, unfound secret doors
   * as walls), for a line of fire to mark those it crosses.
   */
  walls: readonly Wall[];
}

/** What the layer's plates do when pressed. */
export interface TemplateActions {
  /** Shows the viewer's own template (a GM's) to the players. */
  showMine(): void;
  /** Takes a template away: the viewer's own ({@link MY_TEMPLATE}), or (a GM) another's. */
  clear(key: string): void;
}

interface TemplateView extends TemplateShown {
  /** Its tint (its squares', or its shape's), on the board under the tokens. */
  fill: Graphics;
  /** Its outline, and the marks on the PCs and NPCs inside, in screen space. */
  outline: Graphics;
  plate: Plate;
  removal: ReturnType<typeof setTimeout> | null;
  /**
   * Its real shape, and whom it catches, worked out again only when it, the campaign's rules or the map's placement
   * change: the shape's points, and the squares it covers where tokens go on the squares.
   */
  drawn: DrawnArea | null;
  drawnFor: string;
}

/** An area as worked out for drawing: its real shape, and whom it catches of the PCs and NPCs shown. */
interface DrawnArea {
  shape: BoardPoint[];
  catches: (tokens: readonly Token[], originTokenId: string | undefined) => Token[];
}

/**
 * The area templates shown, the viewer's and the others': each its real shape (a circle, a cone's circle sector, a
 * square, a line area), outlined over everything (above the fog) in its placer's color with a dark casing, and tinted
 * on the board under the tokens: the squares it covers on a map where tokens go on the squares, else the shape. A
 * dashed white ring goes round each PC and NPC inside that the viewer sees, and a plate says what it is ("Cone ·
 * 15 ft", "3 squares") and whom it catches ("2 PCs · 1 NPC"). The outline and plates are drawn in screen space, as the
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
      // Drawn only: a press on it, or on the rings round the tokens inside, is for the token or board under it.
      const outline = new Graphics();
      outline.eventMode = 'none';
      const plate = new Plate(key === MY_TEMPLATE ? () => this.actions.showMine() : null, () =>
        this.actions.clear(key),
      );
      this.fill.addChild(fill);
      this.layer.addChild(outline, plate.container);
      view = { ...shown, fill, outline, plate, removal: null, drawn: null, drawnFor: '' };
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

  /** What of a template's plate the pointer is on: its eye or ×, the rest of it, or none. */
  plateUnder(target: unknown): PlatePart | null {
    for (const view of this.templates.values()) {
      const part = view.plate.partOf(target);
      if (part) {
        return part;
      }
    }
    return null;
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
    const { template } = view;
    if (template.shape === 'LINE_OF_FIRE') {
      this.drawLineOfFire(key, view, context, color);
      return;
    }
    const drawnFor = JSON.stringify([template, context.rules, context.grid, view.color]);
    if (!view.drawn || view.drawnFor !== drawnFor) {
      view.drawn = this.workOut(view, context, color);
      view.drawnFor = drawnFor;
    }
    const points = view.drawn.shape.map((p) => this.view.toScreen(new Point(p.x, p.y)));
    const outline = view.outline.clear();
    outline.poly(points, true).stroke({ width: 5, color: CASING, alpha: 0.55, join: 'round' });
    outline.poly(points, true).stroke({ width: 2.5, color, join: 'round' });
    // Where it starts: a dot on a point (on a hex's edge for an area from that hex), none on a token, whose own squares
    // it leaves out.
    if (!template.origin.tokenId) {
      const start =
        template.shape === 'CONE' || template.shape === 'LINE'
          ? apexOf(template.origin, template.toward, GRID_SIZE)
          : template.origin;
      const at = this.view.toScreen(new Point(start.x, start.y));
      outline.circle(at.x, at.y, 4).fill(color).stroke({ width: 2, color: CASING, alpha: 0.7 });
    }
    const inside = view.drawn.catches(context.tokens, template.origin.tokenId);
    for (const token of inside) {
      this.markInside(outline, token);
    }
    const label = distanceLabel(view.template.size, context.square, context.rules.shape);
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
    this.placePlate(view, points);
  }

  /**
   * A line of fire: a thin line in its placer's color with the dark casing, from a dot where it starts on a point (none
   * on a PC or NPC) to its target, marked with corner ticks (a bare end gets them too, smaller). A dashed white ring goes
   * round each PC and NPC in the way, an × where it crosses a wall the viewer knows, and the plate says it all.
   */
  private drawLineOfFire(
    key: string,
    view: TemplateView,
    context: TemplateContext,
    color: number,
  ): void {
    const { template } = view;
    view.fill.clear(); // it tints nothing, though the viewer's last template may have
    view.drawn = null;
    view.drawnFor = '';
    const from = this.view.toScreen(new Point(template.origin.x, template.origin.y));
    const to = this.view.toScreen(new Point(template.toward.x, template.toward.y));
    const outline = view.outline.clear();
    outline.moveTo(from.x, from.y).lineTo(to.x, to.y);
    outline.stroke({ width: 5, color: CASING, alpha: 0.55, cap: 'round' });
    outline.moveTo(from.x, from.y).lineTo(to.x, to.y);
    outline.stroke({ width: 2.5, color, cap: 'round' });
    if (!template.origin.size) {
      outline.circle(from.x, from.y, 4).fill(color).stroke({ width: 2, color: CASING, alpha: 0.7 });
    }
    const caught = lineOfFireCatch(template, context.tokens, TOKEN_RADIUS);
    for (const token of caught.inTheWay) {
      this.markInside(outline, token);
    }
    if (caught.target) {
      const at = this.view.toScreen(new Point(caught.target.x, caught.target.y));
      const reach = tokenRadius(sizeOf(caught.target)) * this.view.scale + TARGET_GAP;
      this.markTarget(outline, at, reach, color);
    } else {
      this.markTarget(outline, to, BARE_TARGET, color);
    }
    const crossings = wallCrossings(
      template.origin,
      template.toward,
      straightWalls(context.walls).filter(blocksView),
    );
    for (const crossing of crossings) {
      this.markWall(outline, this.view.toScreen(new Point(crossing.x, crossing.y)));
    }
    const label = distanceLabel(template.size, context.square, context.rules.shape);
    const mine = key === MY_TEMPLATE;
    view.plate.update(
      { length: `${SHAPE_NAMES.LINE_OF_FIRE} · ${label.length}`, squares: label.squares },
      {
        name: view.name,
        eye: eyeOf(mine, view, context.gm),
        detail: [
          riseText(
            lineOfFireRise(template, caught.target),
            context.square,
            context.rules.shape ?? 'SQUARES',
          ),
          lineOfFireText(caught, crossings.length, context.gm),
        ]
          .filter(Boolean)
          .join(' · '),
        close: view.ended && (mine || context.gm),
      },
    );
    // Beyond its end, on the side it points, as a line area's.
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.hypot(dx, dy);
    const ux = length > 0 ? dx / length : 1;
    const uy = length > 0 ? dy / length : 0;
    view.plate.placeAt(
      to.x + ux * (PLATE_GAP + BARE_TARGET),
      to.y + uy * (PLATE_GAP + BARE_TARGET),
      0.5 - ux / 2,
      0.5 - uy / 2,
    );
  }

  /** Four corner ticks round a line of fire's target, {@code reach} out from its middle, in the placer's color. */
  private markTarget(graphics: Graphics, at: BoardPoint, reach: number, color: number): void {
    const tick = Math.max(4, reach * 0.45);
    const ticks = () => {
      for (const [sx, sy] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        const x = at.x + sx * reach;
        const y = at.y + sy * reach;
        graphics
          .moveTo(x, y - sy * tick)
          .lineTo(x, y)
          .lineTo(x - sx * tick, y);
      }
    };
    ticks();
    graphics.stroke({ width: 5, color: CASING, alpha: 0.6, join: 'round', cap: 'round' });
    ticks();
    graphics.stroke({ width: 2.5, color, join: 'round', cap: 'round' });
  }

  /** A white × with a dark casing where a line of fire crosses a wall. */
  private markWall(graphics: Graphics, at: BoardPoint): void {
    const cross = () =>
      graphics
        .moveTo(at.x - WALL_MARK, at.y - WALL_MARK)
        .lineTo(at.x + WALL_MARK, at.y + WALL_MARK)
        .moveTo(at.x + WALL_MARK, at.y - WALL_MARK)
        .lineTo(at.x - WALL_MARK, at.y + WALL_MARK);
    cross();
    graphics.stroke({ width: 5, color: CASING, alpha: 0.7, cap: 'round' });
    cross();
    graphics.stroke({ width: 2.5, color: 0xffffff, cap: 'round' });
  }

  /**
   * Works an area out for drawing, and tints it: where tokens go on the squares, the squares it covers, which also say
   * whom it catches; else its shape, which catches the PCs and NPCs it overlaps.
   */
  private workOut(view: TemplateView, context: TemplateContext, color: number): DrawnArea {
    const shape = templateShape(view.template, context.rules, GRID_SIZE);
    const fill = view.fill.clear();
    if (!context.grid) {
      fill.poly(shape, true).fill({ color, alpha: FILL_ALPHA });
      return {
        shape,
        catches: (tokens, originTokenId) =>
          caughtAtHeights(view.template, tokens, context.rules.diagonals, (at, standing) =>
            tokensTouched(
              at === view.template ? shape : templateShape(at, context.rules, GRID_SIZE),
              standing,
              originTokenId,
              TOKEN_RADIUS,
            ),
          ),
      };
    }
    const area = templateArea(view.template, context.rules, GRID_SIZE);
    const grid = context.rules.shape ?? 'SQUARES';
    for (const { col, row } of area.squares) {
      if (isHexes(grid)) {
        fill.poly(hexCorners(grid, { q: col, r: row }), true);
      } else {
        fill.rect(col * GRID_SIZE, row * GRID_SIZE, GRID_SIZE, GRID_SIZE);
      }
    }
    fill.fill({ color, alpha: SQUARES_ALPHA });
    return {
      shape,
      catches: (tokens, originTokenId) =>
        caughtAtHeights(view.template, tokens, context.rules.diagonals, (at, standing) =>
          tokensInside(
            at === view.template ? area : templateArea(at, context.rules, GRID_SIZE),
            standing,
            originTokenId,
            GRID_SIZE,
            grid,
          ),
        ),
    };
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
  private placePlate(view: TemplateView, points: readonly BoardPoint[]): void {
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
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    view.plate.placeAt(
      Math.max(...xs) + PLATE_GAP,
      (Math.min(...ys) + Math.max(...ys)) / 2,
      0,
      0.5,
    );
  }
}

/**
 * What a line of fire's plate says of whom it catches and the walls it crosses: "Goblin · 1 PC · 1 NPC in the way ·
 * crosses a wall", "Goblin · no PCs or NPCs in the way", or "No PCs or NPCs in the way" with no target; never that
 * nothing is in the way, as it does not look at objects. A game master's says which of them the players do not see.
 */
export function lineOfFireText(
  caught: LineOfFireCatch<Pick<Token, 'type' | 'label' | 'revealed'>>,
  walls: number,
  gm: boolean,
): string {
  const hidden = (token: Pick<Token, 'type' | 'revealed'>) =>
    gm && token.type !== 'PC' && !token.revealed;
  const target = caught.target
    ? `${caught.target.label || 'Target'}${hidden(caught.target) ? ' (hidden)' : ''}`
    : '';
  const counted = insideCount(caught.inTheWay);
  const unseen = caught.inTheWay.filter(hidden).length;
  const way = counted
    ? `${counted} in the way${unseen ? ` (${unseen} hidden)` : ''}`
    : `${target ? 'no' : 'No'} PCs or NPCs in the way`;
  const crossed = walls ? (walls === 1 ? 'crosses a wall' : `crosses ${walls} walls`) : '';
  return [target, way, crossed].filter(Boolean).join(' · ');
}

/** "2 PCs · 1 NPC", "1 PC", or nothing for nobody. */
function insideCount(tokens: readonly Pick<Token, 'type'>[]): string {
  const pcs = tokens.filter((token) => token.type === 'PC').length;
  const npcs = tokens.length - pcs;
  return [
    pcs ? `${pcs} ${pcs === 1 ? 'PC' : 'PCs'}` : '',
    npcs ? `${npcs} ${npcs === 1 ? 'NPC' : 'NPCs'}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Whom an area catches, as its plate says it: "2 PCs · 1 NPC", "1 PC", or "Nobody inside". */
export function insideText(inside: readonly Pick<Token, 'type'>[]): string {
  return insideCount(inside) || 'Nobody inside';
}
