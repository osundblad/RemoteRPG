import { Component, ElementRef, inject, input, output, signal } from '@angular/core';
import { Icon } from '../../ui/icon';
import { IconName } from '../../ui/icons';

export interface StripSection<T extends string = string> {
  id: T;
  label: string;
  icon: IconName;
  /** How many new things the section has that the viewer has not seen, shown on its icon; none or 0 shows nothing. */
  badge?: number;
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
        [class.active]="s.id === active() || s.id === pinned()"
        [class.drop-before]="dropAt()?.id === s.id && !dropAt()!.after"
        [class.drop-after]="dropAt()?.id === s.id && dropAt()!.after"
        [attr.aria-pressed]="s.id === active() || s.id === pinned()"
        [attr.aria-label]="s.label + ' section'"
        [attr.aria-description]="s.id === pinned() ? 'pinned' : s.badge ? s.badge + ' new' : null"
        [title]="
          s.id === pinned()
            ? s.label + ' (pinned ' + pinnedPlace() + ' the other sections)'
            : s.badge
              ? s.label + ' (' + s.badge + ' new)'
              : s.label
        "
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
        @if (s.badge) {
          <span class="badge" aria-hidden="true">{{ s.badge > 9 ? '9+' : s.badge }}</span>
        }
      </button>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      flex-shrink: 0;
      padding: var(--space-sm) var(--space-xs);
      /* A shade darker than the panel, so the strip reads as the panel's edge. */
      background: var(--panel-sunken);
    }
    :host(.left) {
      border-right: 1px solid var(--tint);
    }
    :host(.right) {
      border-left: 1px solid var(--tint);
    }
    button {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: var(--space-sm);
      border-color: transparent;
      background: none;
      color: var(--muted);
    }
    button:hover:not(.active) {
      color: var(--text);
    }
    /* Quieter than the accent of other pressed buttons: a strip of icons where one is always shown. */
    button.active {
      background: var(--tint-strong);
      color: var(--text);
    }
    .badge {
      position: absolute;
      top: 0;
      right: 0;
      min-width: 1rem;
      padding: 0 3px;
      border-radius: 999px;
      background: var(--accent-fill);
      color: #fff;
      font-size: 0.65rem;
      font-weight: 700;
      line-height: 1rem;
      text-align: center;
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
  /** A section kept in view below the shown one, marked as shown too; null when there is none. */
  readonly pinned = input<string | null>(null);
  /** Where the pinned section shows: below the others (Dice, on the right) or above them (Play, on the left). */
  readonly pinnedPlace = input<'above' | 'below'>('below');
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

/** The section order remembered under {@code key}, keeping only the {@code names} known. */
export function loadSectionOrder<T extends string>(key: string, names: readonly T[]): readonly T[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(saved) ? saved.filter((name): name is T => names.includes(name)) : [];
  } catch {
    return [];
  }
}

/**
 * Remembers the order of the sections shown under {@code key}; sections the viewer does not have (the GM's, for a
 * player) keep their place after them. Returns the whole order.
 */
export function saveSectionOrder<T extends string>(
  key: string,
  shown: readonly T[],
  saved: readonly T[],
): readonly T[] {
  const order = [...shown, ...saved.filter((name) => !shown.includes(name))];
  try {
    localStorage.setItem(key, JSON.stringify(order));
  } catch {
    // Remembering the layout is a convenience only.
  }
  return order;
}

/** The sections the viewer has, in the order saved; ones not saved yet follow in their own order. */
export function inSavedOrder<T extends string>(shown: readonly T[], saved: readonly T[]): T[] {
  const rank = (name: T) => {
    const index = saved.indexOf(name);
    return index < 0 ? saved.length + shown.indexOf(name) : index;
  };
  return [...shown].sort((a, b) => rank(a) - rank(b));
}

/** {@code order} with {@code id} put before or after {@code target}; null when {@code id} is not in it. */
export function withSectionMoved<T extends string>(
  order: readonly T[],
  id: string,
  target: string,
  after: boolean,
): T[] | null {
  const rest = order.filter((name) => name !== id);
  if (rest.length === order.length) {
    return null;
  }
  rest.splice(rest.indexOf(target as T) + (after ? 1 : 0), 0, id as T);
  return rest;
}

/** {@code order} with {@code id} swapped with its neighbour; null when there is none that way. */
export function withSectionNudged<T extends string>(
  order: readonly T[],
  id: string,
  delta: -1 | 1,
): T[] | null {
  const next = [...order];
  const from = next.indexOf(id as T);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= next.length) {
    return null;
  }
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}
