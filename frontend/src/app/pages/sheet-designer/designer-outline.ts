import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, ElementRef, inject, input, output } from '@angular/core';
import { SheetLayout, SheetLayoutNode } from '../../core/models';
import { nodesOf, partLabel } from '../../core/sheet-layout';

/** What a component is called in the designer: the sheet, a row or column (with its title), a part, a text, ... */
export function nodeLabel(node: SheetLayoutNode, layout: SheetLayout): string {
  switch (node.kind) {
    case 'box': {
      const kind =
        node.id === layout.id ? 'Sheet' : node.orientation === 'row' ? 'Row box' : 'Column box';
      return node.title ? `${kind}: ${node.title}` : kind;
    }
    case 'part':
      return partLabel(node.part);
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
 * below. The page handles the other keys (moving, grouping, deleting).
 */
@Component({
  selector: 'app-designer-outline',
  imports: [NgTemplateOutlet],
  template: `
    <ul class="tree" role="tree" aria-label="Components of the sheet">
      <ng-container *ngTemplateOutlet="item; context: { $implicit: layout(), level: 1 }" />
    </ul>
    <ng-template #item let-node let-level="level">
      <li
        role="treeitem"
        [attr.aria-level]="level"
        [attr.aria-selected]="selected().has(node.id)"
        [attr.aria-expanded]="node.kind === 'box' ? true : null"
      >
        <button
          type="button"
          class="row"
          [attr.data-outline-id]="node.id"
          [class.selected]="selected().has(node.id)"
          [style.padding-left.rem]="0.25 + (level - 1) * 0.9"
          (click)="
            chosen.emit({ id: node.id, add: $event.shiftKey || $event.ctrlKey || $event.metaKey })
          "
          (keydown)="key($event, node.id)"
        >
          <span class="kind" aria-hidden="true">{{ markOf(node) }}</span>
          {{ label(node) }}
        </button>
        @if (node.kind === 'box' && node.children.length) {
          <ul role="group">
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
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
    }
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
    .kind {
      width: 1rem;
      text-align: center;
      opacity: 0.7;
    }
  `,
})
export class DesignerOutline {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly layout = input.required<SheetLayout>();
  readonly selected = input<ReadonlySet<string>>(new Set());
  readonly chosen = output<{ id: string; add: boolean }>();

  protected readonly marks: Record<SheetLayoutNode['kind'], string> = {
    box: '▤',
    part: '▣',
    text: 'T',
    spacer: '␣',
    divider: '—',
  };

  /** The components in the order the outline lists them. */
  private readonly order = computed(() => nodesOf(this.layout()).map((n) => n.id));

  protected markOf(node: SheetLayoutNode): string {
    return this.marks[node.kind];
  }

  protected label(node: SheetLayoutNode): string {
    return nodeLabel(node, this.layout());
  }

  /** Up and down go to the component above or below, choosing it. */
  protected key(event: KeyboardEvent, id: string): void {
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

  /** Puts the focus on a component's row, e.g. once it moved. */
  focus(id: string): void {
    setTimeout(() =>
      this.host.nativeElement
        .querySelector<HTMLElement>(`[data-outline-id="${CSS.escape(id)}"]`)
        ?.focus(),
    );
  }
}
