import { NgTemplateOutlet } from '@angular/common';
import { Component, input, TemplateRef } from '@angular/core';
import { SheetLayout, SheetLayoutNode, SheetLayoutPart } from '../../../core/models';
import { boxStyle, DropSide, nodeStyle } from '../../../core/sheet-layout';

/** What the host's template for a part is given: the part's component. */
export interface SheetPartContext {
  $implicit: SheetLayoutPart;
}

/**
 * Draws a sheet layout: its boxes in rows and columns (with their titles, frames, gaps and alignment), texts, spacers
 * and dividers, each component as wide and tall as its attributes say (see {@link nodeStyle}). The parts of the sheet
 * are drawn by the host's {@link partTemplate}, so the sheet panel keeps its steppers and inputs and the designer draws
 * a sample. Every component is in an element with its id as {@code data-node-id}, for the designer to find it from a
 * pointer or a drop.
 *
 * <p>On a sheet ({@code design} off) a component {@link shown} says has nothing to show is left out, and so is a box
 * with nothing shown in it; in the designer everything is drawn, an empty box as a place to drop components, with the
 * {@link selected} components and where a drag would {@link drop} marked.
 */
@Component({
  selector: 'app-sheet-layout-view',
  imports: [NgTemplateOutlet],
  template: `
    <ng-container
      *ngTemplateOutlet="
        nodeView;
        context: { $implicit: layout(), parent: null, gap: null, wraps: true }
      "
    />
    <ng-template #nodeView let-node let-parent="parent" let-gap="gap" let-wraps="wraps">
      <div
        class="node"
        [attr.data-node-id]="node.id"
        [attr.data-kind]="node.kind"
        [attr.draggable]="design() && parent !== null ? 'true' : null"
        [attr.data-drop]="drop()?.id === node.id ? drop()!.side : null"
        [class.selected]="selected().has(node.id)"
        [class.fill-height]="node.height?.mode === 'fill'"
        [style]="nodeStyle(node, parent, { fixedHeight: !fitContent(), gap, wraps })"
      >
        @switch (node.kind) {
          @case ('box') {
            <div
              class="box"
              [class.frame-line]="node.frame === 'line'"
              [class.frame-filled]="node.frame === 'filled'"
            >
              @if (node.title) {
                <div class="box-title">{{ node.title }}</div>
              }
              <div class="box-body" [style]="boxStyle(node)">
                @for (child of node.children; track child.id) {
                  @if (visible(child)) {
                    <ng-container
                      *ngTemplateOutlet="
                        nodeView;
                        context: {
                          $implicit: child,
                          parent: node.orientation,
                          gap: node.gap,
                          wraps: node.wrap !== false,
                        }
                      "
                    />
                  }
                }
                @if (design() && !node.children.length) {
                  <div class="empty">Empty box: drop components here</div>
                }
              </div>
            </div>
          }
          @case ('part') {
            <ng-container *ngTemplateOutlet="partTemplate(); context: { $implicit: node }" />
          }
          @case ('text') {
            <p class="text" [class]="'text ' + (node.style ?? 'label')">{{ node.text }}</p>
          }
          @case ('spacer') {
            <div class="spacer" [class.design]="design()"></div>
          }
          @case ('divider') {
            <div class="divider" [class.across]="parent === 'row'" role="separator"></div>
          }
        }
      </div>
    </ng-template>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .node {
      display: flex;
      flex-direction: column;
      min-width: 0;
      position: relative;
    }
    /* What is in a component that fills its row's height stretches with it. */
    .node.fill-height > * {
      flex: 1 1 auto;
    }
    .box {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      min-width: 0;
    }
    .box-body {
      display: flex;
      min-width: 0;
    }
    .frame-line,
    .frame-filled {
      padding: var(--space-xs) var(--space-sm) var(--space-sm);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
    }
    .frame-filled {
      background: var(--panel-strong);
    }
    .box-title {
      font-weight: 600;
    }
    .empty {
      flex: 1;
      padding: var(--space-sm);
      border: 1px dashed var(--border-strong);
      border-radius: var(--radius-sm);
      color: var(--muted);
      font-size: var(--text-xs);
      text-align: center;
    }
    .text {
      margin: 0;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .text.heading {
      font-size: var(--text-lg, 1.1rem);
      font-weight: 600;
    }
    .text.label {
      color: var(--muted);
      font-size: var(--text-xs);
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .text.note {
      color: var(--muted);
      font-size: var(--text-sm);
      font-style: italic;
    }
    .spacer {
      min-height: var(--space-md);
      min-width: var(--space-md);
    }
    .spacer.design {
      background: repeating-linear-gradient(
        45deg,
        transparent,
        transparent 4px,
        var(--border) 4px,
        var(--border) 5px
      );
    }
    .divider {
      border-top: 1px solid var(--border-strong);
      margin: var(--space-2xs) 0;
    }
    .divider.across {
      border-top: none;
      border-left: 1px solid var(--border-strong);
      margin: 0 var(--space-2xs);
      min-height: 1rem;
    }
  `,
})
export class SheetLayoutView {
  readonly layout = input.required<SheetLayout>();
  /** Draws a part of the sheet, given its component. */
  readonly partTemplate = input.required<TemplateRef<SheetPartContext>>();
  /** Whether a component has something to show; on a sheet, one without is left out. */
  readonly shown = input<(node: SheetLayoutNode) => boolean>(() => true);
  /**
   * Lets every component grow to what it holds, as a form must, with nothing scrolled out of sight: fixed heights are
   * left out. The widths stay.
   */
  readonly fitContent = input(false);
  /** Draws everything, for the designer: empty boxes too, and marks the selection and drops. */
  readonly design = input(false);
  /** The ids of the components chosen in the designer. */
  readonly selected = input<ReadonlySet<string>>(new Set());
  /** Where a drag in the designer would put what it drags. */
  readonly drop = input<{ id: string; side: DropSide } | null>(null);

  /** Whether a component is drawn: always in the designer; on a sheet when it (or a box's component) has something. */
  protected visible(node: SheetLayoutNode): boolean {
    if (this.design()) {
      return true;
    }
    return node.kind === 'box'
      ? node.children.some((child) => this.visible(child))
      : this.shown()(node);
  }

  protected readonly nodeStyle = nodeStyle;
  protected readonly boxStyle = boxStyle;
}
