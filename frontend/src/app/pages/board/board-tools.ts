import { computed, effect, inject, linkedSignal, signal } from '@angular/core';
import { MOVE_WALLS_STOP_DISPLAY, toolDisplay } from '../../board/tool-buttons';
import { Tool } from '../../board/pixi-board';
import { EraserTool, isEraser, otherEraser } from '../../board/pixi/tools';
import { BoardStore } from '../../core/board.store';
import type { Stroke, Wall, WallCap, WallThickness } from '../../core/models';
import { tokenSnapOf } from '../../board/geometry';
import { DrawingCommands } from '../../core/commands/drawing-commands';
import { SettingsService } from '../../core/settings.service';
import { readJson, writeJson } from '../../core/storage';
import { BoardUndo } from './board-undo';

/** Where this browser keeps the wall end picked last. */
const WALL_CAP_KEY = 'rrpg.wallCap';
const WALL_CAPS: readonly WallCap[] = ['BUTT', 'ROUND', 'SQUARE'];

function isWallCap(value: unknown): value is WallCap {
  return WALL_CAPS.includes(value as WallCap);
}

/** Tools only the GM's own view offers. */
const GM_TOOLS: readonly Tool[] = [
  'wall',
  'freehand-wall',
  'circle-wall',
  'room-wall',
  'door',
  'secret',
  'window',
  'wall-eraser',
  'wall-part-eraser',
  'wall-select',
  'floor',
  'floor-rect',
  'floor-fill',
  'floor-edit',
  'note',
  'land',
  'explore',
  'unexplore',
];

/** The tools only a travel map has, and those it shares with the other maps. */
const LAND_TOOLS: readonly Tool[] = ['land', 'explore', 'unexplore'];
const TRAVEL_TOOLS: readonly Tool[] = ['select', 'ruler', ...LAND_TOOLS];

/** The tools that draw, which a player has only while the GM lets players draw. */
const DRAW_TOOLS: readonly Tool[] = ['line-select', 'pen', 'line', 'grid-line'];

/** Whether a tool may stay in hand, with what the viewer may do now, on a travel map or another. */
export function mayHold(tool: Tool, canDraw: boolean, seesAsGm: boolean, travel = false): boolean {
  const onMap = travel ? TRAVEL_TOOLS.includes(tool) : !LAND_TOOLS.includes(tool);
  return onMap && (canDraw || !DRAW_TOOLS.includes(tool)) && (seesAsGm || !GM_TOOLS.includes(tool));
}

/** A saturated, mid-lightness random color so each player starts drawing in their own hue (never a dull near-black). */
function randomDrawColor(): string {
  const hue = Math.floor(Math.random() * 360);
  const saturation = 0.7;
  const lightness = 0.5;
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const x = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lightness - chroma / 2;
  const [r, g, b] =
    hue < 60
      ? [chroma, x, 0]
      : hue < 120
        ? [x, chroma, 0]
        : hue < 180
          ? [0, chroma, x]
          : hue < 240
            ? [0, x, chroma]
            : hue < 300
              ? [x, 0, chroma]
              : [chroma, 0, x];
  const toHex = (v: number) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * The tool in hand and what it draws with (the pen's color and width, the GM's wall color), and clearing the drawings
 * on the shown map, once confirmed. Made by the board page, in its injection context.
 */
export class BoardTools {
  private readonly store = inject(BoardStore);
  private readonly drawingCommands = inject(DrawingCommands);
  private readonly settings = inject(SettingsService);
  private readonly undo = inject(BoardUndo);

  /** The GM can always draw, also in the player view. */
  readonly canDraw = computed(
    () => this.store.isGm() || (this.store.board()?.settings.playersDraw ?? false),
  );

  /**
   * The tool in hand. A player who is sitting on the pen when the GM switches drawing off goes back to moving tokens,
   * and so does the GM holding a wall or note tool when switching to the player view, or a tool the map now shown
   * does not have (a wall tool on a travel map).
   */
  readonly tool = linkedSignal<{ canDraw: boolean; seesAsGm: boolean; travel: boolean }, Tool>({
    source: () => ({
      canDraw: this.canDraw(),
      seesAsGm: this.store.seesAsGm(),
      travel: !!this.store.activeMap()?.travel,
    }),
    computation: ({ canDraw, seesAsGm, travel }, previous) => {
      const tool = previous?.value ?? 'select';
      return mayHold(tool, canDraw, seesAsGm, travel) ? tool : 'select';
    },
  });
  readonly penColor = signal(randomDrawColor());
  readonly penWidth = signal(4);
  /** GM only: the color new walls, doors and secret doors are drawn in. */
  readonly wallColor = signal(this.settings.wallPaletteColors()[0]);
  /** GM only: how thick new walls are drawn; thin, as walls were before they had a thickness, until another is picked. */
  readonly wallThickness = signal<WallThickness>('THIN');
  /**
   * GM only: how new walls' free ends are drawn, as picked last in this browser; until one is picked, flat, half the
   * wall's width past the end (square).
   */
  readonly wallCap = signal<WallCap>(readJson(WALL_CAP_KEY, isWallCap, 'SQUARE'));
  /** The ids of the walls selected with the wall select tool; none again whenever another tool is taken. */
  private readonly selectedWallIds = linkedSignal<Tool, readonly string[]>({
    source: () => this.tool(),
    computation: () => [],
  });
  /** GM only: the walls, doors and windows selected with the wall select tool, of those still on the map shown. */
  readonly selectedWalls = computed<readonly Wall[]>(() => {
    const ids = this.selectedWallIds();
    if (this.tool() !== 'wall-select' || !ids.length) {
      return [];
    }
    return (this.store.activeMap()?.walls ?? []).filter((w) => ids.includes(w.id));
  });
  /** The ids of the drawings selected with the line select tool; none again whenever another tool is taken. */
  private readonly selectedStrokeIds = linkedSignal<Tool, readonly string[]>({
    source: () => this.tool(),
    computation: () => [],
  });
  /** The drawings selected with the line select tool, of those still on the map shown. */
  readonly selectedStrokes = computed<readonly Stroke[]>(() => {
    const ids = this.selectedStrokeIds();
    if (this.tool() !== 'line-select' || !ids.length) {
      return [];
    }
    return (this.store.activeMap()?.strokes ?? []).filter((s) => ids.includes(s.id));
  });
  /** The ids of {@link selectedStrokes}, for the board to make them glow. */
  readonly selectedStrokeIdsShown = computed(() => this.selectedStrokes().map((s) => s.id));
  /** The drawings copied with the line select tool (Ctrl+C), to paste (Ctrl+V); none at first. */
  readonly copiedStrokes = signal<readonly Stroke[]>([]);

  constructor() {
    // A wall end picked is kept in this browser. The one read back is not written again, so the default stays the
    // default until the GM picks one.
    let kept = this.wallCap();
    effect(() => {
      const cap = this.wallCap();
      if (cap !== kept) {
        kept = cap;
        writeJson(WALL_CAP_KEY, cap);
      }
    });
  }

  /** A drawing clicked with the line select tool, as {@link selectWall} does with walls. */
  selectStroke(id: string | null, add: boolean): void {
    const ids = this.selectedStrokes().map((s) => s.id);
    if (!id) {
      if (!add) {
        this.selectedStrokeIds.set([]);
      }
      return;
    }
    this.selectedStrokeIds.set(
      !add ? [id] : ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id],
    );
  }

  /** The drawings a box drawn with the line select tool touches: they alone, or with {@code add} added. */
  selectStrokes(ids: readonly string[], add: boolean): void {
    const kept = add ? this.selectedStrokes().map((s) => s.id) : [];
    this.selectedStrokeIds.set([...kept, ...ids.filter((id) => !kept.includes(id))]);
  }

  /** Copies the drawings selected, if any; whether there were any. */
  copyStrokes(): boolean {
    const strokes = this.selectedStrokes();
    if (strokes.length) {
      this.copiedStrokes.set(strokes);
    }
    return strokes.length > 0;
  }

  /** The walls copied with the wall select tool (Ctrl+C), to paste (Ctrl+V), on this map or another; none at first. */
  readonly copiedWalls = signal<readonly Wall[]>([]);

  /** Copies the walls selected, if any; whether there were any. */
  copyWalls(): boolean {
    const walls = this.selectedWalls();
    if (walls.length) {
      this.copiedWalls.set(walls);
    }
    return walls.length > 0;
  }

  /** The ids of {@link selectedWalls}, for the board to make them glow. */
  readonly selectedWallIdsShown = computed(() => this.selectedWalls().map((w) => w.id));

  /** The walls a box drawn with the wall select tool touches: they alone are selected, or with {@code add} added. */
  selectWalls(ids: readonly string[], add: boolean): void {
    const kept = add ? this.selectedWalls().map((w) => w.id) : [];
    this.selectedWallIds.set([...kept, ...ids.filter((id) => !kept.includes(id))]);
  }

  /**
   * A wall, door or window clicked with the wall select tool (null: none near): it alone is selected, or with
   * {@code add} (Ctrl/Cmd held) added to those selected, or taken away if it was one; a click beside them all lets go
   * of them, unless Ctrl/Cmd is held.
   */
  selectWall(id: string | null, add: boolean): void {
    const ids = this.selectedWalls().map((w) => w.id);
    if (!id) {
      if (!add) {
        this.selectedWallIds.set([]);
      }
      return;
    }
    if (!add) {
      this.selectedWallIds.set([id]);
    } else {
      this.selectedWallIds.set(ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]);
    }
  }
  /** The eraser the board has in effect, which Shift swaps for the other one of its pair; null without one. */
  readonly eraserInEffect = signal<EraserTool | null>(null);
  /** The tool in hand (an eraser: the one in effect; Move: which of the GM's two) and its color, for the top bar. */
  readonly toolShown = computed(() => {
    const tool = this.tool();
    if (
      tool === 'select' &&
      this.store.seesAsGm() &&
      this.store.activeMap()?.walls?.length &&
      this.settings.wallsStopMyDrags()
    ) {
      return MOVE_WALLS_STOP_DISPLAY;
    }
    const eraser = this.eraserInEffect();
    // The board tells of its eraser a moment after the tool changed.
    const inEffect = eraser && isEraser(tool) && (eraser === tool || eraser === otherEraser(tool));
    return toolDisplay(inEffect ? eraser : tool);
  });
  readonly toolColor = computed(() => {
    const color = this.toolShown().color;
    return color === 'pen' ? this.penColor() : color === 'wall' ? this.wallColor() : null;
  });
  /** Where tokens may be put down on the shown map, its own placement or the campaign's. */
  readonly tokenSnap = computed(() =>
    tokenSnapOf(this.store.activeMap(), this.store.board()?.settings),
  );
  /** Where tokens snap while Move is in hand, for the top bar; null when they go anywhere or another tool is in hand. */
  readonly toolSnap = computed(() => {
    const snap = this.tokenSnap();
    return this.tool() === 'select' && snap !== 'FREE' ? snap : null;
  });

  readonly hasDrawings = computed(() => (this.store.activeMap()?.strokes.length ?? 0) > 0);
  readonly hasPlayerDrawings = computed(
    () => this.store.activeMap()?.strokes.some((s) => s.playerDrawn) ?? false,
  );

  readonly hasMyDrawings = computed(() => {
    const me = this.store.me()?.participantId;
    return this.store.activeMap()?.strokes.some((s) => s.authorParticipantId === me) ?? false;
  });

  /** Which clear action is waiting for the user's confirmation. */
  readonly confirmClear = signal<'mine' | 'players' | 'all' | null>(null);

  readonly clearTexts = computed(() => {
    switch (this.confirmClear()) {
      case 'all':
        return {
          heading: 'Clear all drawings?',
          message:
            'Every drawing on the board, including the ones made by players, will be removed. Undo (Ctrl+Z) brings them back.',
          confirm: 'Clear all',
        };
      case 'mine':
        return {
          heading: 'Clear my drawings?',
          message:
            'Everything you have drawn on this map will be removed. Undo (Ctrl+Z) brings it back.',
          confirm: 'Clear my drawings',
        };
      default:
        return {
          heading: 'Clear player drawings?',
          message:
            'Everything the players have drawn will be removed. Undo (Ctrl+Z) brings it back.',
          confirm: 'Clear player drawings',
        };
    }
  });

  clearDrawings(): void {
    const undoId = crypto.randomUUID();
    const clear = (send: (undoId: string) => void, text: string) => {
      send(undoId);
      this.undo.deleted(undoId, text, send);
    };
    switch (this.confirmClear()) {
      case 'all':
        clear((u) => this.drawingCommands.clearStrokes(u), 'All drawings cleared');
        break;
      case 'mine':
        clear((u) => this.drawingCommands.clearMyStrokes(u), 'Your drawings cleared');
        break;
      default:
        clear((u) => this.drawingCommands.clearPlayerStrokes(u), 'Player drawings cleared');
    }
    this.confirmClear.set(null);
  }
}
