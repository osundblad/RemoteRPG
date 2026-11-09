import { Component, ElementRef, computed, inject, input, output, signal } from '@angular/core';
import { FoldStateService } from '../../core/fold-state.service';
import { Icon } from '../../ui/icon';

/** The drag data type of a section heading, so only sections can be dropped on sections. */
const SECTION_TYPE = 'application/x-rrpg-section';

/**
 * A titled section of the side panel that can be folded; its state is remembered. A reorderable section can be dragged
 * by its heading onto another one, or moved with the arrow keys on its grip; the parent decides the order.
 */
@Component({
  selector: 'app-fold-section',
  imports: [Icon],
  template: `
    <details class="fold" [open]="open()" (toggle)="onToggle($event)">
      <summary [attr.draggable]="reorderable() ? 'true' : null" (dragstart)="onDragStart($event)">
        {{ heading() }}
        @if (reorderable()) {
          <span
            class="grip"
            role="button"
            tabindex="0"
            [attr.aria-label]="'Move ' + heading() + ' section'"
            title="Drag to move the section, or use the arrow keys"
            (click)="$event.preventDefault()"
            (keydown.arrowup)="nudge($event, -1)"
            (keydown.arrowdown)="nudge($event, 1)"
          >
            <app-icon name="grip" [size]="14" />
          </span>
        }
      </summary>
      <div class="fold-body"><ng-content /></div>
    </details>
  `,
  styles: `
    .fold {
      border-bottom: 1px solid #ffffff18;
      padding-bottom: 0.5rem;
    }
    summary {
      cursor: pointer;
      font-weight: 600;
      font-size: 0.95rem;
      padding: 0.25rem 0;
      user-select: none;
    }
    summary:hover {
      color: var(--accent);
    }
    .grip {
      float: right;
      display: inline-flex;
      padding: 0.15rem;
      color: var(--muted);
      cursor: grab;
    }
    .grip:hover,
    .grip:focus-visible {
      color: var(--text);
    }
    :host(.drop-before) .fold {
      box-shadow: 0 -2px 0 var(--accent);
    }
    :host(.drop-after) .fold {
      box-shadow: 0 2px 0 var(--accent);
    }
    .fold-body {
      padding-top: 0.4rem;
    }
  `,
  host: {
    '[class.drop-before]': 'dropAt() === "before"',
    '[class.drop-after]': 'dropAt() === "after"',
    '(dragover)': 'onDragOver($event)',
    '(dragleave)': 'onDragLeave($event)',
    '(drop)': 'onDrop($event)',
  },
})
export class FoldSection {
  readonly heading = input.required<string>();
  /** Offers dragging the section (and the arrow keys on its grip) to change its place among its siblings. */
  readonly reorderable = input(false);
  /** Another section, by heading, was dropped on this one: it goes before or after this one. */
  readonly sectionDropped = output<{ heading: string; after: boolean }>();
  /** The grip asked to move this section one place up (-1) or down (1). */
  readonly nudged = output<-1 | 1>();

  private readonly folds = inject(FoldStateService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly open = computed(() => this.folds.isOpen(this.heading()));
  /** Where a section dragged over this one would land, for the drop marker. */
  protected readonly dropAt = signal<'before' | 'after' | null>(null);

  protected onToggle(event: Event): void {
    this.folds.setOpen(this.heading(), (event.target as HTMLDetailsElement).open);
  }

  protected onDragStart(event: DragEvent): void {
    if (!this.reorderable() || !event.dataTransfer) {
      return;
    }
    event.dataTransfer.setData(SECTION_TYPE, this.heading());
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setDragImage?.(this.host.nativeElement, 16, 12);
  }

  protected onDragOver(event: DragEvent): void {
    if (!this.reorderable() || !event.dataTransfer?.types.includes(SECTION_TYPE)) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    this.dropAt.set(this.isLowerHalf(event) ? 'after' : 'before');
  }

  protected onDragLeave(event: DragEvent): void {
    if (!this.host.nativeElement.contains(event.relatedTarget as Node | null)) {
      this.dropAt.set(null);
    }
  }

  protected onDrop(event: DragEvent): void {
    this.dropAt.set(null);
    const heading = this.reorderable() ? event.dataTransfer?.getData(SECTION_TYPE) : '';
    if (!heading) {
      return;
    }
    event.preventDefault();
    if (heading !== this.heading()) {
      this.sectionDropped.emit({ heading, after: this.isLowerHalf(event) });
    }
  }

  protected nudge(event: Event, delta: -1 | 1): void {
    event.preventDefault();
    this.nudged.emit(delta);
  }

  private isLowerHalf(event: DragEvent): boolean {
    const rect = this.host.nativeElement.getBoundingClientRect();
    return event.clientY > rect.top + rect.height / 2;
  }
}
