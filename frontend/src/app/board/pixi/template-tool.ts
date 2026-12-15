import type { PlacedTemplate, TemplateShape } from '../../core/models';
import { BoardPoint } from '../distances';
import {
  lineOfFireTo,
  Template,
  TemplateOrigin,
  templateOrigin,
  TemplateRules,
  templateSize,
} from '../template-area';
import {
  BoardContext,
  DRAG_SEND_INTERVAL_MS,
  GRID_SIZE,
  TOKEN_RADIUS,
  tokenRadius,
} from './board-context';
import { MeasureLayer } from './measure-layer';
import { MEASURE_KEEP_ALIVE_MS } from './ruler';
import { MY_TEMPLATE, TemplateLayer } from './template-layer';

/**
 * How often the viewer's placed template is said again, so the others keep it (they let go of one they hear nothing
 * of for PLACED_TEMPLATE_MS) and those who come later get it.
 */
export const TEMPLATE_KEEP_ALIVE_MS = 3_000;

/** The viewer's template being placed: on which map, its shape, where it starts, and where the pointer is. */
interface Placing {
  mapId: string;
  shape: TemplateShape;
  origin: TemplateOrigin;
  pointer: BoardPoint;
  free: boolean;
  lastSent: number;
  /** Sends the latest, when it came too soon after the last send. */
  trailing: ReturnType<typeof setTimeout> | null;
}

/**
 * The viewer's placing of area templates, with one of the shapes in hand: the ruler's drag in that shape, from where
 * it is pressed (a corner of the grid, the middle of a side for a cone or line, or the footprint of the PC or NPC
 * pressed on) to where it is let go of, in whole squares as the campaign counts them (any size with Alt; Shift keeps a
 * cone or line to eight directions). A line of fire goes from the middle of a square or a PC or NPC to the middle of
 * another, as long as the ruler measures it. Shown in the {@link TemplateLayer} and sent to the others as it goes, at most
 * every {@link DRAG_SEND_INTERVAL_MS}. Before a press, the ruler's dot shows where a template would start. Let go of,
 * the template stays, said again every {@link TEMPLATE_KEEP_ALIVE_MS}, until the viewer places another, takes it away
 * (its ×, or Escape with a shape in hand) or the turn passes. A game master's is theirs only until they press its eye.
 */
export class TemplateTool {
  private placing: Placing | null = null;
  private keepAlive: ReturnType<typeof setInterval> | null = null;
  /** Whether the viewer, a GM, showed their template to the players. */
  private shownToPlayers = false;
  /** Where the pointer was last seen with a shape in hand and no template being placed, for the dot to follow Alt. */
  private aimed: { shape: TemplateShape; point: BoardPoint; free: boolean } | null = null;

  constructor(
    private readonly board: BoardContext,
    private readonly layer: TemplateLayer,
    private readonly measures: MeasureLayer,
  ) {}

  /** Whether a template is being placed. */
  isPlacing(): boolean {
    return this.placing !== null;
  }

  /** A press with a shape in hand: a new template starts there, in place of the viewer's last one. */
  start(shape: TemplateShape, point: BoardPoint, free: boolean): void {
    const mapId = this.board.mapId();
    if (!mapId) {
      return;
    }
    // The last one goes first, from the others too: a GM's new one is theirs only, and the last may have been shown.
    this.clear();
    this.stopAim();
    this.placing = {
      mapId,
      shape,
      origin: templateOrigin(
        shape,
        point,
        this.tokens(),
        free,
        TOKEN_RADIUS,
        GRID_SIZE,
        this.board.viewer.gridShape,
      ),
      pointer: point,
      free,
      lastSent: 0,
      trailing: null,
    };
    this.shownToPlayers = false;
    this.show(false);
    this.send(false);
    this.keepAlive = setInterval(() => this.send(false), MEASURE_KEEP_ALIVE_MS);
  }

  /** The pointer moved while placing: the template follows it, and goes to the others when it is time. */
  follow(point: BoardPoint, free: boolean): void {
    const placing = this.placing;
    if (!placing) {
      return;
    }
    placing.pointer = point;
    placing.free = free;
    const before = this.layer.get(MY_TEMPLATE)?.template;
    const now = this.templateOf(placing);
    if (before && sameTemplate(before, now)) {
      return;
    }
    this.show(false);
    const wait = placing.lastSent + DRAG_SEND_INTERVAL_MS - performance.now();
    if (wait <= 0) {
      this.send(false);
    } else {
      placing.trailing ??= setTimeout(() => {
        placing.trailing = null;
        this.send(false);
      }, wait);
    }
  }

  /**
   * Alt ({@code free}) or Shift (missing: Alt as it was) pressed or let go of: the template, or the dot, goes anew
   * without the pointer moving.
   */
  modifiersChanged(free?: boolean): void {
    if (this.placing) {
      this.follow(this.placing.pointer, free ?? this.placing.free);
    } else if (this.aimed) {
      this.aim(this.aimed.shape, this.aimed.point, free ?? this.aimed.free);
    }
  }

  /**
   * The pointer moved over the board with a shape in hand and nothing being placed: the ruler's dot goes where a
   * template pressed there would start; on a PC or NPC, a ring goes round it, as the template starts from its squares.
   */
  aim(shape: TemplateShape, point: BoardPoint, free: boolean): void {
    if (this.placing) {
      return;
    }
    this.aimed = { shape, point, free };
    const origin = templateOrigin(
      shape,
      point,
      this.tokens(),
      free,
      TOKEN_RADIUS,
      GRID_SIZE,
      this.board.viewer.gridShape,
    );
    const color = this.board.state()?.measureColor ?? '#ffffff';
    this.measures.setAim(origin, color, origin.size ? tokenRadius(origin.size) : 0);
  }

  /** The pointer left the board, or another tool is in hand: no dot. */
  stopAim(): void {
    this.aimed = null;
    this.measures.setAim(null, '');
  }

  /** Let go of: the template is placed where it is, and stays for everybody who sees it. */
  end(): void {
    const placing = this.placing;
    if (!placing) {
      return;
    }
    this.stopTimers();
    this.send(true);
    this.show(true);
    this.placing = null;
    this.keepAlive = setInterval(() => this.send(true), TEMPLATE_KEEP_ALIVE_MS);
  }

  /**
   * Takes the viewer's template away, being placed or placed, also from the others (who saw it). Whether there was
   * one.
   */
  clear(): boolean {
    const mine = this.layer.get(MY_TEMPLATE);
    this.stopTimers();
    this.placing = null;
    if (!mine) {
      return false;
    }
    this.board.callbacks.template(mine.mapId, null, true, this.shownToPlayers);
    this.layer.remove(MY_TEMPLATE);
    return true;
  }

  /** GM: shows the template they placed to the players too. */
  showToPlayers(): void {
    const mine = this.layer.get(MY_TEMPLATE);
    if (!mine?.ended || mine.shown) {
      return;
    }
    this.shownToPlayers = true;
    this.layer.set(MY_TEMPLATE, { ...mine, shown: true });
    this.send(true);
  }

  /**
   * Forgets the viewer's template, sending nothing: a game master took it away (and told everybody), no map is shown,
   * or the board is gone.
   */
  forget(): void {
    this.stopTimers();
    this.placing = null;
    this.layer.remove(MY_TEMPLATE);
  }

  private tokens() {
    return this.board.state()?.tokens ?? [];
  }

  private rules(): TemplateRules {
    const state = this.board.state();
    return {
      diagonals: state?.diagonals ?? 'EACH_COUNTS_ONE',
      coneDegrees: state?.coneDegrees ?? 53,
      shape: this.board.viewer.gridShape,
    };
  }

  /** The template as the pointer has it now: Shift keeps a cone or line to the eight directions. */
  private templateOf(placing: Placing): Template {
    const { shape, origin } = placing;
    if (shape === 'LINE_OF_FIRE') {
      const line = lineOfFireTo(
        origin,
        placing.pointer,
        this.tokens(),
        placing.free,
        this.rules().diagonals,
        TOKEN_RADIUS,
        GRID_SIZE,
        this.board.viewer.gridShape,
      );
      return {
        shape,
        origin,
        toward: { x: rounded(line.toward.x), y: rounded(line.toward.y) },
        size: rounded(line.size),
        ...(line.towardElevation !== undefined ? { towardElevation: line.towardElevation } : {}),
      };
    }
    let toward = placing.pointer;
    if (this.board.viewer.shiftHeld && (shape === 'CONE' || shape === 'LINE')) {
      const dx = toward.x - origin.x;
      const dy = toward.y - origin.y;
      const step = Math.PI / 4;
      const angle = Math.round(Math.atan2(dy, dx) / step) * step;
      const far = Math.hypot(dx, dy);
      toward = { x: origin.x + far * Math.cos(angle), y: origin.y + far * Math.sin(angle) };
    }
    const size = rounded(
      templateSize(shape, origin, toward, this.rules(), GRID_SIZE, placing.free),
    );
    if (shape === 'CIRCLE') {
      // Its size is all that the pointer gives a circle.
      toward = { x: origin.x, y: origin.y };
    } else if (shape === 'SQUARE') {
      // Which way it was dragged is all that the pointer gives a square, besides its size: its far corner.
      const reach = size * GRID_SIZE;
      toward = {
        x: origin.x + (toward.x >= origin.x ? reach : -reach),
        y: origin.y + (toward.y >= origin.y ? reach : -reach),
      };
    }
    return { shape, origin, toward: { x: rounded(toward.x), y: rounded(toward.y) }, size };
  }

  /** Shows the viewer's template as it is now. */
  private show(ended: boolean): void {
    const placing = this.placing;
    if (!placing) {
      return;
    }
    const state = this.board.state();
    this.layer.set(MY_TEMPLATE, {
      mapId: placing.mapId,
      template: this.templateOf(placing),
      ended,
      shown: this.shownToPlayers || !state?.measuresPrivate,
      color: state?.measureColor ?? '#ffffff',
      name: '',
    });
  }

  private send(ended: boolean): void {
    const mine = this.layer.get(MY_TEMPLATE);
    if (!mine) {
      return;
    }
    if (this.placing) {
      this.placing.lastSent = performance.now();
    }
    this.board.callbacks.template(mine.mapId, placedOf(mine.template), ended, this.shownToPlayers);
  }

  private stopTimers(): void {
    if (this.placing?.trailing) {
      clearTimeout(this.placing.trailing);
      this.placing.trailing = null;
    }
    if (this.keepAlive !== null) {
      clearInterval(this.keepAlive);
      this.keepAlive = null;
    }
  }
}

/** A template as it is sent: the heights of its ends only when off the ground. */
export function placedOf(template: Template): PlacedTemplate {
  const { shape, origin, toward, size } = template;
  return {
    shape,
    originX: origin.x,
    originY: origin.y,
    originSize: origin.size ?? null,
    originTokenId: origin.tokenId ?? null,
    towardX: toward.x,
    towardY: toward.y,
    size,
    ...(origin.elevation ? { originElevation: origin.elevation } : {}),
    ...(template.towardElevation ? { towardElevation: template.towardElevation } : {}),
  };
}

/** A coordinate kept to two decimals, as the server keeps it, so the viewer's template is the one the others get. */
function rounded(value: number): number {
  return Math.round(value * 100) / 100;
}

function sameTemplate(a: Template, b: Template): boolean {
  return (
    a.shape === b.shape &&
    a.size === b.size &&
    a.origin.x === b.origin.x &&
    a.origin.y === b.origin.y &&
    a.toward.x === b.toward.x &&
    a.toward.y === b.toward.y &&
    a.towardElevation === b.towardElevation
  );
}
