import { Component, ElementRef, inject, input, output, signal } from '@angular/core';
import { Icon } from '../../ui/icon';
import { IconName } from '../../ui/icons';

export interface StripSection<T extends string = string> {
  id: T;
  label: string;
  icon: IconName;
}

/** The drag data type of a strip button, so only sections can be dropped on sections. */
const SECTION_TYPE = 'application/x-rrpg-section';

/**
 * The column of section icons on the outer edge of a board panel, as in an IDE: clicking an icon shows that section,
 * clicking the shown one hides the panel. The parent keeps which section is shown and, when {@code reorderable}, the
 * order: icons can be dragged onto each other or moved with Alt and the arrow keys. The arrow keys alone move the focus.
 */
@Component({
  selector: 'app-section-strip',
  imports: [Icon],
  template: `
    @for (s of sections(); track s.id) {
      <button
        type="button"
        [class.active]="s.id === active()"
        [class.drop-before]="dropAt()?.id === s.id && !dropAt()!.after"
        [class.drop-after]="dropAt()?.id === s.id && dropAt()!.after"
        [attr.aria-pressed]="s.id === active()"
        [attr.aria-label]="s.label + ' section'"
        [title]="s.label"
        [attr.draggable]="reorderable() ? 'true' : null"
        (click)="picked.emit(s.id)"
        (keydown)="onKey($event, s.id)"
        (dragstart)="onDragStart($event, s.id)"
        (dragover)="onDragOver($event, s.id)"
        (dragleave)="dropAt.set(null)"
        (dragend)="dropAt.set(null)"
        (drop)="onDrop($event, s.id)"
      >
        <app-icon [name]="s.icon" [size]="20" />
      </button>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 0.3rem;
      flex-shrink: 0;
      padding: 0.4rem 0.3rem;
      background: #1c1d24;
    }
    :host(.left) {
      border-right: 1px solid #ffffff14;
    }
    :host(.right) {
      border-left: 1px solid #ffffff14;
    }
    button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.4rem;
      border-color: transparent;
      background: none;
      color: var(--muted);
    }
    button:hover:not(.active) {
      color: var(--text);
    }
    button.active {
      background: #ffffff1f;
      color: var(--text);
    }
    button.drop-before {
      box-shadow: 0 -2px 0 var(--accent);
    }
    button.drop-after {
      box-shadow: 0 2px 0 var(--accent);
    }
  `,
  host: {
    role: 'toolbar',
    'aria-orientation': 'vertical',
    '[attr.aria-label]': 'label()',
    '[class.left]': 'side() === "left"',
    '[class.right]': 'side() === "right"',
  },
})
export class SectionStrip {
  readonly sections = input.required<readonly StripSection[]>();
  /** The section shown, or null when the panel is hidden. */
  readonly active = input.required<string | null>();
  /** Which edge of the board the panel is on, for the border towards its content. */
  readonly side = input.required<'left' | 'right'>();
  readonly label = input('Sections');
  readonly reorderable = input(false);
  /** An icon was clicked; the parent shows its section, or hides the panel when it was the shown one. */
  readonly picked = output<string>();
  /** A section was dropped on another one: it goes before or after that one. */
  readonly moved = output<{ id: string; target: string; after: boolean }>();
  /** Alt and an arrow key asked to move a section one place up (-1) or down (1). */
  readonly nudged = output<{ id: string; delta: -1 | 1 }>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly dropAt = signal<{ id: string; after: boolean } | null>(null);

  protected onKey(event: KeyboardEvent, id: string): void {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') {
      return;
    }
    event.preventDefault();
    const delta = event.key === 'ArrowUp' ? -1 : 1;
    const ids = this.sections().map((s) => s.id);
    if (event.altKey) {
      if (this.reorderable()) {
        this.nudged.emit({ id, delta });
      }
      return;
    }
    const next = ids.indexOf(id) + delta;
    if (next >= 0 && next < ids.length) {
      this.host.nativeElement.querySelectorAll('button')[next]?.focus();
    }
  }

  protected onDragStart(event: DragEvent, id: string): void {
    if (!this.reorderable() || !event.dataTransfer) {
      return;
    }
    event.dataTransfer.setData(SECTION_TYPE, id);
    event.dataTransfer.effectAllowed = 'move';
  }

  protected onDragOver(event: DragEvent, id: string): void {
    if (!this.reorderable() || !event.dataTransfer?.types.includes(SECTION_TYPE)) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    this.dropAt.set({ id, after: this.isLowerHalf(event) });
  }

  protected onDrop(event: DragEvent, target: string): void {
    this.dropAt.set(null);
    const id = this.reorderable() ? event.dataTransfer?.getData(SECTION_TYPE) : '';
    if (!id) {
      return;
    }
    event.preventDefault();
    if (id !== target) {
      this.moved.emit({ id, target, after: this.isLowerHalf(event) });
    }
  }

  private isLowerHalf(event: DragEvent): boolean {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    return event.clientY > rect.top + rect.height / 2;
  }
}

/** The section remembered under {@code key}: null when the panel was hidden, {@code fallback} when nothing is kept. */
export function loadSection<T extends string>(key: string, fallback: T): T | null {
  try {
    const saved = localStorage.getItem(key);
    return saved === null ? fallback : saved === '' ? null : (saved as T);
  } catch {
    return fallback;
  }
}

export function saveSection(key: string, section: string | null): void {
  try {
    localStorage.setItem(key, section ?? '');
  } catch {
    // Remembering the layout is a convenience only.
  }
}
