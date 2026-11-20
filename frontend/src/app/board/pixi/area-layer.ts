import { Container, FederatedPointerEvent, Graphics, Point, Text } from 'pixi.js';
import { PlacementArea } from '../../core/models';
import { AreaGrip, draggedArea } from '../area-drag';
import {
  PLACEMENT_KINDS,
  PLACEMENT_NAMES,
  PlacementAreas,
  PlacementKind,
} from '../placement-areas';
import { BoardContext } from './board-context';

/** Each area's colour: PCs blue, NPCs red, objects amber, as tints over the map. */
const AREA_COLORS: Record<PlacementKind, number> = {
  pc: 0x4a90ff,
  npc: 0xff5a5a,
  object: 0xffb020,
};

/** A corner handle's size, in screen pixels: the same at any zoom. */
const HANDLE = 14;
/** The label's size, in screen pixels. */
const LABEL_SIZE = 15;

/** The corners that resize, and where each sits as a fraction of the area. */
const CORNERS: readonly { grip: AreaGrip; fx: number; fy: number; cursor: string }[] = [
  { grip: 'nw', fx: 0, fy: 0, cursor: 'nwse-resize' },
  { grip: 'ne', fx: 1, fy: 0, cursor: 'nesw-resize' },
  { grip: 'sw', fx: 0, fy: 1, cursor: 'nesw-resize' },
  { grip: 'se', fx: 1, fy: 1, cursor: 'nwse-resize' },
];

interface AreaView {
  container: Container;
  body: Graphics;
  label: Text;
  handles: Graphics[];
}

/** What the area layer passes on to the board, which routes the pointer. */
export interface AreaEvents {
  /** A press on an area ({@code move}) or one of its corners. */
  pointerDown(kind: PlacementKind, grip: AreaGrip, e: FederatedPointerEvent): void;
}

/**
 * The map's placement areas while the GM edits them: a tinted, labelled rectangle each for new PCs, NPCs and objects,
 * dragged to move it and by a corner to resize it, snapped to the squares. Hidden the rest of the time.
 */
export class AreaLayer {
  readonly layer = new Container();
  private readonly views = new Map<PlacementKind, AreaView>();
  private areas: PlacementAreas | null = null;
  private drag: {
    kind: PlacementKind;
    grip: AreaGrip;
    from: Point;
    start: PlacementArea;
    area: PlacementArea;
  } | null = null;

  constructor(
    private readonly board: BoardContext,
    private readonly events: AreaEvents,
  ) {
    this.layer.visible = false;
    for (const kind of PLACEMENT_KINDS) {
      const view = this.createView(kind);
      this.views.set(kind, view);
      this.layer.addChild(view.container);
    }
  }

  /** Shows the areas to edit, or none (null). An area being dragged keeps where the drag has it. */
  sync(areas: PlacementAreas | null): void {
    this.areas = areas;
    this.layer.visible = !!areas;
    if (!areas) {
      this.drag = null;
      return;
    }
    for (const kind of PLACEMENT_KINDS) {
      this.draw(kind, this.drag?.kind === kind ? this.drag.area : areas[kind]);
    }
  }

  /** The view's zoom, which the labels, handles and outlines make up for, to keep their size on the screen. */
  private get zoom(): number {
    return this.board.view.scale || 1;
  }

  /** The view zoomed: the labels, handles and outlines keep their size on the screen. */
  fitToZoom(): void {
    if (!this.areas) {
      return;
    }
    for (const kind of PLACEMENT_KINDS) {
      this.draw(kind, this.drag?.kind === kind ? this.drag.area : this.areas[kind]);
    }
  }

  /** Whether the areas show, and so take presses on them. */
  get editing(): boolean {
    return !!this.areas;
  }

  startDrag(kind: PlacementKind, grip: AreaGrip, e: FederatedPointerEvent): void {
    const start = this.areas?.[kind];
    if (!start) {
      return;
    }
    this.drag = { kind, grip, from: this.board.view.toBoard(e.global), start, area: start };
    this.layer.addChild(this.views.get(kind)!.container); // the one dragged on top
  }

  dragTo(e: FederatedPointerEvent): void {
    const drag = this.drag;
    const state = this.board.state();
    if (!drag || !state) {
      return;
    }
    const p = this.board.view.toBoard(e.global);
    drag.area = draggedArea(drag.start, drag.grip, p.x - drag.from.x, p.y - drag.from.y, state);
    this.draw(drag.kind, drag.area);
    this.board.requestRender();
  }

  /** Ends a drag: the area where it ended, when it changed, to be stored; else null. */
  endDrag(): { kind: PlacementKind; area: PlacementArea } | null {
    const drag = this.drag;
    this.drag = null;
    if (!drag) {
      return null;
    }
    const { start, area } = drag;
    const changed =
      start.x !== area.x ||
      start.y !== area.y ||
      start.width !== area.width ||
      start.height !== area.height;
    return changed ? { kind: drag.kind, area } : null;
  }

  cancel(): void {
    this.drag = null;
  }

  private createView(kind: PlacementKind): AreaView {
    const container = new Container();
    const body = new Graphics();
    body.eventMode = 'static';
    body.cursor = 'move';
    body.on('pointerdown', (e: FederatedPointerEvent) => this.events.pointerDown(kind, 'move', e));
    const label = new Text({
      text: PLACEMENT_NAMES[kind],
      style: {
        fontFamily: 'system-ui, sans-serif',
        fontSize: LABEL_SIZE * 2, // drawn at half size, so it stays sharp when zoomed in
        fontWeight: '700',
        fill: 0xffffff,
        stroke: { color: 0x000000, width: 4 },
      },
    });
    label.eventMode = 'none';
    const handles = CORNERS.map(({ grip, cursor }) => {
      const handle = new Graphics()
        .rect(-HANDLE / 2, -HANDLE / 2, HANDLE, HANDLE)
        .fill({ color: 0xffffff })
        .stroke({ width: 2, color: AREA_COLORS[kind] });
      handle.eventMode = 'static';
      handle.cursor = cursor;
      handle.on('pointerdown', (e: FederatedPointerEvent) =>
        this.events.pointerDown(kind, grip, e),
      );
      return handle;
    });
    container.addChild(body, label, ...handles);
    return { container, body, label, handles };
  }

  private draw(kind: PlacementKind, area: PlacementArea): void {
    const view = this.views.get(kind)!;
    const color = AREA_COLORS[kind];
    view.body
      .clear()
      .rect(area.x, area.y, area.width, area.height)
      .fill({ color, alpha: 0.18 })
      .stroke({ width: 3 / this.zoom, color, alpha: 0.9 });
    view.label.scale.set(0.5 / this.zoom);
    view.handles.forEach((handle) => handle.scale.set(1 / this.zoom));
    // Past the top left handle.
    view.label.position.set(area.x + (HANDLE + 6) / this.zoom, area.y + 3 / this.zoom);
    // Just inside the corner, so the corners of two areas side by side each keep a handle of their own.
    const inset = HANDLE / 2 / this.zoom;
    CORNERS.forEach(({ fx, fy }, i) =>
      view.handles[i].position.set(
        area.x + fx * area.width + (fx ? -inset : inset),
        area.y + fy * area.height + (fy ? -inset : inset),
      ),
    );
  }
}
