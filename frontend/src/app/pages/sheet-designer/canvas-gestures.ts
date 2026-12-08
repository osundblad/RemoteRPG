import { signal } from '@angular/core';
import {
  DropSide,
  findNode,
  insertNode,
  MAX_FIXED_HEIGHT,
  MAX_FIXED_WIDTH,
  MIN_FIXED_HEIGHT,
  MIN_FIXED_WIDTH,
  moveNode,
  parentOf,
  setAttributes,
  withoutPartsOf,
} from '../../core/sheet-layout';
import { SheetLayout, SheetLayoutBox, SheetLayoutNode } from '../../core/models';
import { sameJson } from '../../core/same-json';
import { PaletteItem } from './designer-palette';
import { dropSideAt } from './drop-side';

/**
 * The layout with a new component (from the palette) put beside {@code target}: a part it shows that is on the sheet
 * already moves into it (a preset's Stats, say). When the target was such a part, it goes at the end of the sheet.
 */
export function insertNew(
  layout: SheetLayout,
  node: SheetLayoutNode,
  target: string,
  side: DropSide,
): SheetLayout {
  const without = withoutPartsOf(layout, node);
  return findNode(without, target)
    ? insertNode(without, node, target, side)
    : insertNode(without, node, without.id, 'inside');
}

/**
 * The layout with a new component (from the palette, or pasted) put after the component of {@code after}: into it when
 * it is a box (unless {@code beside}, as for the next of several pasted, which go one after the other), else beside it
 * the way its box goes; at the end of the sheet when there is none, or it is the sheet itself.
 */
export function insertAfter(
  layout: SheetLayout,
  node: SheetLayoutNode,
  after: string | null,
  beside = false,
): SheetLayout {
  const target = after ? findNode(layout, after) : null;
  if (!target || target.id === layout.id) {
    return insertNew(layout, node, layout.id, 'inside');
  }
  if (target.kind === 'box' && !beside) {
    return insertNew(layout, node, target.id, 'inside');
  }
  return insertNew(
    layout,
    node,
    target.id,
    parentOf(layout, target.id)?.orientation === 'row' ? 'right' : 'bottom',
  );
}

/** What is being dragged onto the work area: a component from the palette, or one of the sheet's. */
export type Dragging = { kind: 'new'; item: PaletteItem } | { kind: 'move'; id: string };

/** Where the chosen component is drawn in the work area, for its resize handles. */
export interface Frame {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** A handle being dragged: which way, from where, and the size the component had. */
interface Resize {
  id: string;
  axis: 'width' | 'height';
  pointerId: number;
  start: number;
  size: number;
  /** Whether the size has changed yet: a press that moves nothing changes nothing, nor adds a step to undo. */
  started: boolean;
}

/** The id of the sheet's component an element is in, or null outside the sheet. */
export function nodeIdAt(target: EventTarget | null): string | null {
  const element = target instanceof Element ? target.closest<HTMLElement>('[data-node-id]') : null;
  return element?.dataset['nodeId'] ?? null;
}

/** What the designer's work area changes and reads. */
export interface CanvasContext {
  /** The work area, which draws the sheet. */
  canvas: () => HTMLElement;
  /** The layout of the tab shown. */
  draft: () => SheetLayout;
  /** Changes the layout of the tab shown, as one step to undo. */
  change: (change: (layout: SheetLayout) => SheetLayout) => void;
  /** Chooses a component. */
  select: (id: string) => void;
  /** The one component chosen, if one is. */
  selectedNode: () => SheetLayoutNode | null;
  /** Where the chosen component is drawn, for its handles. */
  frame: () => Frame | null;
  /** A resize's first change: one step back (on a panel that follows the full sheet, back to following). */
  startStep: () => void;
  /** A resize's change, as the layout of the tab shown, without a step of its own. */
  setDraft: (layout: SheetLayout) => void;
}

/**
 * What is done with the pointer on the designer's work area: components dragged from the palette or within the sheet
 * onto a component's edge or into a box (marked where they would go), and the chosen one resized by its handles, in
 * steps of 10 pixels, one step to undo for the whole drag.
 */
export class SheetCanvasGestures {
  /** Where a drag would drop what it drags. */
  readonly drop = signal<{ id: string; side: DropSide } | null>(null);
  private dragging: Dragging | null = null;
  private resizing: Resize | null = null;

  constructor(private readonly context: CanvasContext) {}

  /** A component of the palette is dragged. */
  dragNew(item: PaletteItem): void {
    this.dragging = { kind: 'new', item };
  }

  dragStart(event: DragEvent): void {
    const id = nodeIdAt(event.target);
    if (!id || id === this.context.draft().id) {
      return;
    }
    event.stopPropagation();
    event.dataTransfer?.setData('application/x-rrpg-sheet-node', id);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
    }
    this.dragging = { kind: 'move', id };
  }

  dragOver(event: DragEvent): void {
    if (!this.dragging) {
      return;
    }
    const element =
      event.target instanceof Element ? event.target.closest<HTMLElement>('[data-node-id]') : null;
    const id = element?.dataset['nodeId'] ?? this.context.draft().id;
    const target = findNode(this.context.draft(), id);
    if (!target) {
      return;
    }
    event.preventDefault();
    const moving = this.dragging.kind === 'move' ? this.dragging.id : null;
    if (
      moving &&
      (moving === id || findNode(findNode(this.context.draft(), moving) as SheetLayoutBox, id))
    ) {
      this.drop.set(null);
      return;
    }
    const side = element
      ? dropSideAt(
          event.clientX,
          event.clientY,
          element.getBoundingClientRect(),
          target.kind === 'box',
          id === this.context.draft().id,
        )
      : 'inside';
    if (this.drop()?.id !== id || this.drop()?.side !== side) {
      this.drop.set({ id, side });
    }
  }

  dragLeave(event: DragEvent): void {
    if (event.target === this.context.canvas()) {
      this.drop.set(null);
    }
  }

  dropped(event: DragEvent): void {
    const drop = this.drop();
    const dragging = this.dragging;
    event.preventDefault();
    this.dragEnd();
    if (!drop || !dragging) {
      return;
    }
    if (dragging.kind === 'new') {
      const node = dragging.item.make();
      this.context.change((layout) => insertNew(layout, node, drop.id, drop.side));
      this.context.select(node.id);
    } else {
      this.context.change((layout) => moveNode(layout, dragging.id, drop.id, drop.side));
      this.context.select(dragging.id);
    }
  }

  dragEnd(): void {
    this.dragging = null;
    this.drop.set(null);
  }

  /** Where the chosen component is drawn in the work area, or null when one component is not chosen. */
  measure(): Frame | null {
    const node = this.context.selectedNode();
    if (!node || node.id === this.context.draft().id) {
      return null;
    }
    const canvas = this.context.canvas();
    const element = canvas.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(node.id)}"]`);
    if (!element) {
      return null;
    }
    const outer = canvas.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    return {
      left: rect.left - outer.left + canvas.scrollLeft,
      top: rect.top - outer.top + canvas.scrollTop,
      width: rect.width,
      height: rect.height,
    };
  }

  resizeStart(event: PointerEvent, axis: 'width' | 'height'): void {
    const node = this.context.selectedNode();
    const frame = this.context.frame();
    if (!node || !frame || event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.resizing = {
      id: node.id,
      axis,
      pointerId: event.pointerId,
      start: axis === 'width' ? event.clientX : event.clientY,
      size: axis === 'width' ? frame.width : frame.height,
      started: false,
    };
    document.addEventListener('pointermove', this.onResizeMove);
    document.addEventListener('pointerup', this.onResizeEnd);
    document.addEventListener('pointercancel', this.onResizeEnd);
  }

  private readonly onResizeMove = (event: PointerEvent): void => {
    const resize = this.resizing;
    if (!resize || resize.pointerId !== event.pointerId) {
      return;
    }
    const moved = (resize.axis === 'width' ? event.clientX : event.clientY) - resize.start;
    const [min, max] =
      resize.axis === 'width'
        ? [MIN_FIXED_WIDTH, MAX_FIXED_WIDTH]
        : [MIN_FIXED_HEIGHT, MAX_FIXED_HEIGHT];
    const value = Math.min(max, Math.max(min, Math.round((resize.size + moved) / 10) * 10));
    const resized = (layout: SheetLayout) =>
      setAttributes(layout, resize.id, {
        [resize.axis]: { mode: 'fixed', value },
        ...(resize.axis === 'width' ? { weight: null } : {}),
      });
    if (sameJson(resized(this.context.draft()), this.context.draft())) {
      return;
    }
    if (!resize.started) {
      // The first change of the size is the one step back: on a panel that follows the full sheet, back to following
      resize.started = true;
      this.context.startStep();
    }
    this.context.setDraft(resized(this.context.draft()));
  };

  private readonly onResizeEnd = (event: PointerEvent): void => {
    if (this.resizing?.pointerId === event.pointerId) {
      this.stopResizing();
    }
  };

  /** Ends the resize under way, if any, and stops listening to the pointer. */
  stopResizing(): void {
    this.resizing = null;
    document.removeEventListener('pointermove', this.onResizeMove);
    document.removeEventListener('pointerup', this.onResizeEnd);
    document.removeEventListener('pointercancel', this.onResizeEnd);
  }
}
