import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { SheetLayout, SheetLayoutNode } from '../../core/models';
import { partLabel } from '../../core/sheet-layout';
import { Icon } from '../../ui/icon';
import { IconName } from '../../ui/icons';
import { nodeIcon } from './kind-icon';

/** Where a row dragged in the outline goes: just before or after another, or into a box. */
export type OutlinePlace = 'before' | 'after' | 'inside';

/**
 * What a component is called in the designer: a box by its name (or else its title) with its kind in brackets, e.g.
 * {@code Top [Row Box]}; the sheet, a part (by its display name with what it shows in brackets, {@code Race [ras]}), a
 * text, ...
 */
export function nodeLabel(node: SheetLayoutNode, layout: SheetLayout): string {
  switch (node.kind) {
    case 'box': {
      const kind =
        node.id === layout.id ? 'Sheet' : node.orientation === 'row' ? 'Row Box' : 'Column Box';
      const called = node.name || node.title;
      return called ? `${called} [${kind}]` : kind;
    }
    case 'part':
      return node.label ? `${node.label} [${partLabel(node.part)}]` : partLabel(node.part);
    case 'text':
      return `${node.style === 'heading' ? 'Heading' : node.style === 'note' ? 'Note' : 'Label'}: ${
        node.text.length > 24 ? node.text.slice(0, 23) + '…' : node.text
      }`;
    case 'spacer':
      return 'Spacer';
    case 'divider':
      return 'Divider';
  }
}

/**
 * The sheet designer's outline: the tree of the layout's components, also the boxes hidden behind what is in them.
 * A click chooses a component (Shift or Ctrl adds it to those chosen); the up and down arrows go to the one above or
 * below; a row dragged onto another moves its component just before or after it, or into a box. A double-click on a
 * box's row folds it (hides what is in it) or unfolds it, as its chevron and the left and right arrows do; a box with
 * a chosen component in it unfolds. Each row has its kind's icon, and a line runs down from a box past what is in
 * it. The page handles the other keys (moving, grouping, copying, deleting).
 */
@Component({
  selector: 'app-designer-outline',
  imports: [Icon, NgTemplateOutlet],
  template: `
    <ul class="plain-list tree" role="tree" aria-label="Components of the sheet">
      <ng-container *ngTemplateOutlet="item; context: { $implicit: layout(), level: 1 }" />
    </ul>
    <ng-template #item let-node let-level="level">
      <li
        role="treeitem"
        [attr.aria-level]="level"
        [attr.aria-selected]="selected().has(node.id)"
        [attr.aria-expanded]="foldable(node) ? !folded().has(node.id) : null"
      >
        <button
          type="button"
          class="row"
          [attr.data-outline-id]="node.id"
          [attr.draggable]="node.id === layout().id ? null : 'true'"
          [attr.data-drop]="drop()?.id === node.id ? drop()!.place : null"
          [class.selected]="selected().has(node.id)"
          (dragstart)="dragStart($event, node.id)"
          (dragend)="dragEnd()"
          (dragover)="dragOver($event, node)"
          (drop)="dropOn($event, node.id)"
          [style.padding-left.rem]="0.25 + (level - 1) * indent"
          (click)="
            chosen.emit({ id: node.id, add: $event.shiftKey || $event.ctrlKey || $event.metaKey })
          "
          (dblclick)="toggle(node)"
          (keydown)="key($event, node)"
        >
          <!-- Folds the box, as a double-click and the arrow keys do; for the pointer, so not a stop of its own. -->
          <span
            class="chevron"
            aria-hidden="true"
            [class.foldable]="foldable(node)"
            (click)="foldable(node) && $event.stopPropagation(); toggle(node)"
            (dblclick)="$event.stopPropagation()"
          >
            @if (foldable(node)) {
              <app-icon
                [name]="folded().has(node.id) ? 'chevron-right' : 'chevron-down'"
                [size]="12"
              />
            }
          </span>
          <app-icon class="kind" [name]="iconOf(node)" [size]="14" />
          <span class="label">{{ label(node) }}</span>
          @if (foldable(node) && folded().has(node.id)) {
            <span class="count" [title]="node.children.length + ' components in it'">{{
              node.children.length
            }}</span>
          }
        </button>
        @if (foldable(node) && !folded().has(node.id)) {
          <ul
            class="plain-list"
            role="group"
            [style.--guide.rem]="0.25 + (level - 1) * indent + 0.45"
          >
            @for (child of node.children; track child.id) {
              <ng-container
                *ngTemplateOutlet="item; context: { $implicit: child, level: level + 1 }"
              />
            }
          </ul>
        }
      </li>
    </ng-template>
  `,
  styles: `
    .row {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      width: 100%;
      padding-top: 0.1rem;
      padding-bottom: 0.1rem;
      border: none;
      background: none;
      color: inherit;
      text-align: left;
      font-size: var(--text-sm);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      border-radius: var(--radius-sm);
    }
    .row:hover {
      background: var(--panel-strong);
    }
    .row.selected {
      background: var(--accent-fill);
      color: #fff;
    }
    /* Where a dragged row would go: above, below or into the box. */
    .row[data-drop='before'] {
      box-shadow: inset 0 2px 0 var(--accent);
    }
    .row[data-drop='after'] {
      box-shadow: inset 0 -2px 0 var(--accent);
    }
    .row[data-drop='inside'] {
      outline: 2px dashed var(--accent);
      outline-offset: -2px;
    }
    /* A line down from a box to the last of its components, so it is clear which box a row is in. */
    ul[role='group'] {
      position: relative;
    }
    ul[role='group']::before {
      content: '';
      position: absolute;
      top: 0;
      bottom: 0.4rem;
      left: var(--guide);
      border-left: 1px solid var(--border);
      pointer-events: none;
    }
    .chevron {
      display: inline-flex;
      justify-content: center;
      flex: 0 0 0.9rem;
      margin-right: calc(-1 * var(--space-2xs));
    }
    .chevron.foldable {
      cursor: pointer;
      opacity: 0.8;
    }
    .chevron.foldable:hover {
      opacity: 1;
    }
    .kind {
      flex: none;
      opacity: 0.75;
    }
    .label {
      overflow: hidden;
      text-overflow: ellipsis;
    }
    /* How many components a folded box hides. */
    .count {
      padding: 0 var(--space-2xs);
      border-radius: var(--radius-sm);
      background: var(--panel-strong);
      color: var(--muted);
      font-size: var(--text-xs);
    }
    .row.selected .count {
      background: transparent;
      color: inherit;
    }
  `,
})
export class DesignerOutline {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly layout = input.required<SheetLayout>();
  readonly selected = input<ReadonlySet<string>>(new Set());
  readonly chosen = output<{ id: string; add: boolean }>();
  /** A row dragged onto another: the component goes just before or after it, or into the box at its end. */
  readonly moved = output<{ id: string; target: string; place: OutlinePlace }>();

  /** The row being dragged, and where it would go. */
  private dragged: string | null = null;
  protected readonly drop = signal<{ id: string; place: OutlinePlace } | null>(null);

  /** The boxes folded in the outline, what is in them not listed. */
  protected readonly folded = signal<ReadonlySet<string>>(new Set());

  constructor() {
    // A component chosen (on the sheet, say) inside a folded box shows: the boxes around it unfold.
    effect(() => {
      const selected = this.selected();
      const layout = this.layout();
      untracked(() => {
        const around = new Set([...selected].flatMap((id) => boxesAround(layout, id)));
        if ([...this.folded()].some((id) => around.has(id))) {
          this.folded.update((f) => new Set([...f].filter((id) => !around.has(id))));
        }
      });
    });
  }

  /** How far each level of boxes is indented, in rem. */
  protected readonly indent = 0.9;

  /** The components in the order the outline lists them, but those in folded boxes. */
  private readonly order = computed(() => {
    const folded = this.folded();
    const listed = (node: SheetLayoutNode): string[] =>
      node.kind === 'box' && !folded.has(node.id)
        ? [node.id, ...node.children.flatMap(listed)]
        : [node.id];
    return listed(this.layout());
  });

  /** A box with something in it, which can be folded. */
  protected foldable(node: SheetLayoutNode): boolean {
    return node.kind === 'box' && node.children.length > 0;
  }

  /** Folds a box, or unfolds it. */
  protected toggle(node: SheetLayoutNode, fold = !this.folded().has(node.id)): void {
    if (!this.foldable(node) || fold === this.folded().has(node.id)) {
      return;
    }
    this.folded.update((f) => {
      const next = new Set(f);
      if (fold) {
        next.add(node.id);
      } else {
        next.delete(node.id);
      }
      return next;
    });
  }

  protected iconOf(node: SheetLayoutNode): IconName {
    return nodeIcon(node, this.layout().id);
  }

  protected label(node: SheetLayoutNode): string {
    return nodeLabel(node, this.layout());
  }

  /** Up and down go to the component above or below, choosing it; left folds a box, right unfolds it. */
  protected key(event: KeyboardEvent, node: SheetLayoutNode): void {
    const id = node.id;
    if (!event.altKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      if (this.foldable(node)) {
        event.preventDefault();
        event.stopPropagation();
        this.toggle(node, event.key === 'ArrowLeft');
      }
      return;
    }
    if (event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const order = this.order();
    const next = order[order.indexOf(id) + (event.key === 'ArrowUp' ? -1 : 1)];
    if (next) {
      this.chosen.emit({ id: next, add: false });
      this.focus(next);
    }
  }

  protected dragStart(event: DragEvent, id: string): void {
    this.dragged = id;
    event.dataTransfer?.setData('application/x-rrpg-sheet-outline', id);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
    }
  }

  protected dragEnd(): void {
    this.dragged = null;
    this.drop.set(null);
  }

  /** Over a row: its top third is before it, its bottom third after it, and the middle of a box's row into the box. */
  protected dragOver(event: DragEvent, node: SheetLayoutNode): void {
    if (!this.dragged || this.dragged === node.id) {
      return;
    }
    event.preventDefault();
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const at = rect.height ? (event.clientY - rect.top) / rect.height : 0.5;
    const place: OutlinePlace =
      node.id === this.layout().id || (node.kind === 'box' && at > 1 / 3 && at < 2 / 3)
        ? 'inside'
        : at < 0.5
          ? 'before'
          : 'after';
    if (this.drop()?.id !== node.id || this.drop()?.place !== place) {
      this.drop.set({ id: node.id, place });
    }
  }

  protected dropOn(event: DragEvent, id: string): void {
    event.preventDefault();
    const dragged = this.dragged;
    const drop = this.drop();
    this.dragEnd();
    if (dragged && drop?.id === id) {
      this.moved.emit({ id: dragged, target: id, place: drop.place });
    }
  }

  /** Puts the focus on a component's row, e.g. once it moved. */
  focus(id: string): void {
    setTimeout(() =>
      this.host.nativeElement
        .querySelector<HTMLElement>(`[data-outline-id="${CSS.escape(id)}"]`)
        ?.focus(),
    );
  }
}

/** The ids of the boxes around the component of {@code id}, outermost first; none when the layout lacks it. */
function boxesAround(node: SheetLayoutNode, id: string): string[] {
  if (node.kind !== 'box') {
    return [];
  }
  for (const child of node.children) {
    if (child.id === id) {
      return [node.id];
    }
    const inner = boxesAround(child, id);
    if (inner.length) {
      return [node.id, ...inner];
    }
  }
  return [];
}
