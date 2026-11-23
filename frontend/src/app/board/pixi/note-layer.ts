import { Container, FederatedPointerEvent, Graphics, Point, Rectangle } from 'pixi.js';
import { Note } from '../../core/models';
import type { RenderState } from './board-api';
import { BoardContext, DRAG_SEND_INTERVAL_MS, NOTE_HEIGHT, NOTE_WIDTH } from './board-context';
import type { Press } from './ping-hold';

/** How far (board pixels) the pointer must travel before a note press counts as a drag rather than a click. */
const NOTE_DRAG_THRESHOLD = 4;

interface NoteView {
  container: Container;
  note: Note;
}

/** What the note layer passes on to the board, which decides what a press does. */
export interface NoteEvents {
  /** A press on a booklet. */
  pointerDown(id: string, container: Container, e: FederatedPointerEvent): void;
}

/**
 * The notes on the map, each a booklet: a click opens it, and the game master drags it. The GM sees the notes still
 * hidden from the players dimmed.
 */
export class NoteLayer {
  readonly layer = new Container();
  private readonly views = new Map<string, NoteView>();
  private drag: {
    id: string;
    offset: Point;
    lastSent: number;
    x: number;
    y: number;
    moved: boolean;
  } | null = null;
  /** A player's press on a booklet, which opens it when released. */
  private clickId: string | null = null;

  constructor(
    private readonly board: BoardContext,
    private readonly events: NoteEvents,
  ) {
    this.layer.sortableChildren = false;
  }

  sync(state: RenderState): void {
    const seen = new Set<string>();
    for (const note of state.notes) {
      seen.add(note.id);
      let view = this.views.get(note.id);
      if (!view) {
        view = this.createView(note);
        this.views.set(note.id, view);
        this.layer.addChild(view.container);
      }
      view.note = note;
      // The GM sees notes that are still hidden from the players dimmed; players only ever receive revealed ones.
      view.container.alpha = !note.revealed && state.isGm ? 0.5 : 1;
      if (this.drag?.id !== note.id) {
        view.container.position.set(note.x, note.y);
      }
      this.applyInteractivity(view);
    }
    for (const [id, view] of this.views) {
      if (!seen.has(id)) {
        view.container.destroy({ children: true });
        this.views.delete(id);
      }
    }
  }

  /** Makes every booklet take the pointer or not, for the tool now in hand. */
  applyAllInteractivity(): void {
    this.views.forEach((view) => this.applyInteractivity(view));
  }

  /**
   * The game master pressed a booklet: it comes to the front and follows the pointer, or opens if released before it
   * has really moved.
   */
  startDrag(id: string, container: Container, e: Press): void {
    const pointer = this.board.view.toBoard(e.global);
    this.drag = {
      id,
      offset: new Point(container.x - pointer.x, container.y - pointer.y),
      lastSent: 0,
      x: container.x,
      y: container.y,
      moved: false,
    };
    this.layer.addChild(container); // bring to front
    this.board.requestRender();
  }

  /** A player pressed a booklet: it opens when released. */
  press(id: string): void {
    this.clickId = id;
  }

  dragTo(e: FederatedPointerEvent): void {
    if (!this.drag) {
      return;
    }
    const view = this.views.get(this.drag.id);
    if (!view) {
      return;
    }
    const boardView = this.board.view;
    const pointer = boardView.toBoard(e.global);
    const x = Math.round(boardView.clampX(pointer.x + this.drag.offset.x));
    const y = Math.round(boardView.clampY(pointer.y + this.drag.offset.y));
    if (!this.drag.moved && Math.hypot(x - this.drag.x, y - this.drag.y) >= NOTE_DRAG_THRESHOLD) {
      this.drag.moved = true;
    }
    this.drag.x = x;
    this.drag.y = y;
    view.container.position.set(x, y);
    this.board.requestRender();
    const now = performance.now();
    if (this.drag.moved && now - this.drag.lastSent >= DRAG_SEND_INTERVAL_MS) {
      this.drag.lastSent = now;
      this.board.callbacks.moveNote(this.drag.id, x, y, false, this.board.mapId());
    }
  }

  /** The dragged booklet is let go: a click (no real movement) opens the note; an actual drag settles its place. */
  endDrag(): void {
    if (!this.drag) {
      return;
    }
    const { id, x, y, moved } = this.drag;
    if (moved) {
      this.board.callbacks.moveNote(id, x, y, true, this.board.mapId());
    } else {
      this.board.callbacks.openNote(id);
    }
    this.drag = null;
  }

  /**
   * Ends the drag or press under way without a release (another map is shown): a booklet dragged is settled where
   * it is now, as the others were shown it on the way; one only pressed does not open.
   */
  finish(): void {
    const drag = this.drag;
    this.cancel();
    if (drag?.moved) {
      this.board.callbacks.moveNote(drag.id, drag.x, drag.y, true, this.board.mapId());
    }
  }

  /** A player's press is let go: the note opens. */
  endPress(): void {
    if (this.clickId) {
      this.board.callbacks.openNote(this.clickId);
    }
    this.clickId = null;
  }

  /** Forgets the drag or press under way, opening and sending nothing. */
  cancel(): void {
    this.drag = null;
    this.clickId = null;
  }

  private createView(note: Note): NoteView {
    const container = new Container();
    container.hitArea = new Rectangle(-NOTE_WIDTH / 2, -NOTE_HEIGHT / 2, NOTE_WIDTH, NOTE_HEIGHT);
    container.interactiveChildren = false;
    this.drawBooklet(container);
    container.on('pointerdown', (e: FederatedPointerEvent) =>
      this.events.pointerDown(note.id, container, e),
    );
    container.on('pointerover', (e: FederatedPointerEvent) => this.onHover(note.id, e));
    container.on('pointerout', () => this.board.callbacks.hoverNote(null, 0, 0));
    return { container, note };
  }

  /** Draws a booklet icon, with a dark outline so it stands out on any map. */
  private drawBooklet(container: Container): void {
    const w = NOTE_WIDTH;
    const h = NOTE_HEIGHT;
    const outline = new Graphics()
      .roundRect(-w / 2, -h / 2, w, h, 4)
      .stroke({ width: 4, color: 0x000000, alpha: 0.35 });
    container.addChild(outline);
    const book = new Graphics();
    book
      .roundRect(-w / 2, -h / 2, w, h, 4)
      .fill({ color: 0xf4e9c1 })
      .stroke({ width: 2, color: 0x6b4f1d });
    book
      .moveTo(-w / 2 + 6, -h / 2 + 1)
      .lineTo(-w / 2 + 6, h / 2 - 1)
      .stroke({ width: 2, color: 0x6b4f1d, alpha: 0.7 });
    for (let i = 0; i < 3; i++) {
      const y = -h / 2 + 12 + i * 7;
      book
        .moveTo(-w / 2 + 11, y)
        .lineTo(w / 2 - 5, y)
        .stroke({ width: 1.5, color: 0x6b4f1d, alpha: 0.6 });
    }
    container.addChild(book);
  }

  private applyInteractivity(view: NoteView): void {
    // Notes are clickable (and, for the GM, draggable) with the select tool. The note tool is only for placing new ones.
    const interactive = this.board.viewer.tool === 'select';
    view.container.eventMode = interactive ? 'static' : 'none';
    view.container.cursor = interactive ? 'pointer' : 'default';
  }

  private onHover(id: string, e: FederatedPointerEvent): void {
    const rect = this.board.app.canvas.getBoundingClientRect();
    this.board.callbacks.hoverNote(id, rect.left + e.global.x, rect.top + e.global.y);
  }
}
