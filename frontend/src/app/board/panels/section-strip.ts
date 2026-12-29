import { Component, ElementRef, inject, input, output } from '@angular/core';
import { isArray, readJson, readString, write, writeJson } from '../../core/storage';
import { Icon } from '../../ui/icon';
import { IconName } from '../../ui/icons';
import { ReorderRow, RowReorder } from '../../ui/row-reorder';

export interface StripSection<T extends string = string> {
  id: T;
  label: string;
  icon: IconName;
  /** How many new things the section has that the viewer has not seen, shown on its icon; none or 0 shows nothing. */
  badge?: number;
}

/** Numbers the strips, so a section is only dropped on the strip it was dragged from. */
let nextStripId = 0;

/**
 * The column of section icons on the outer edge of a board panel, as in an IDE: clicking an icon shows that section,
 * clicking the shown one hides the panel. The parent keeps which section is shown and, when {@code reorderable}, the
 * order: icons can be dragged onto each other or moved with Alt and the arrow keys. The arrow keys alone move the focus.
 */
@Component({
  selector: 'app-section-strip',
  imports: [Icon, ReorderRow],
  template: `
    @for (s of sections(); track s.id; let i = $index) {
      <button
        #button
        type="button"
        data-reorder-handle
        [appReorderRow]="reorder"
        [reorderIndex]="i"
        [reorderCount]="sections().length"
        [class.active]="s.id === active() || s.id === pinned()"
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
        (keydown)="onKey($event, i)"
        (dragstart)="reorderable() && reorder.start($event, i, button)"
        (dragend)="reorder.end()"
      >
        <app-icon [name]="s.icon" [size]="20" />
        @if (s.badge) {
          <span class="badge" aria-hidden="true">{{ s.badge > 9 ? '9+' : s.badge }}</span>
        }
      </button>
    }
    <ng-content />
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
  /** A section was dragged onto another one, or moved past it with Alt+Up/Down: it goes before or after that one. */
  readonly moved = output<{ id: string; target: string; after: boolean }>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly reorder = new RowReorder(
    `application/x-rrpg-section-${nextStripId++}`,
    (from, to) => {
      const ids = this.sections().map((s) => s.id);
      this.moved.emit({ id: ids[from], target: ids[to], after: to > from });
    },
  );

  /** Alt+Up/Down moves the section, when the strip is reorderable; Up and Down alone move the focus. */
  protected onKey(event: KeyboardEvent, index: number): void {
    if (event.altKey) {
      if (this.reorderable()) {
        this.reorder.key(event, index, this.sections().length);
      }
      return;
    }
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') {
      return;
    }
    event.preventDefault();
    const next = index + (event.key === 'ArrowUp' ? -1 : 1);
    if (next >= 0 && next < this.sections().length) {
      this.host.nativeElement.querySelectorAll('button')[next]?.focus();
    }
  }
}

/** The section remembered under {@code key}: null when the panel was hidden, {@code fallback} when nothing is kept. */
export function loadSection<T extends string>(key: string, fallback: T): T | null {
  const saved = readString(key);
  return saved === null ? fallback : saved === '' ? null : (saved as T);
}

export function saveSection(key: string, section: string | null): void {
  write(key, section ?? '');
}

/** The section order remembered under {@code key}, keeping only the {@code names} known. */
export function loadSectionOrder<T extends string>(key: string, names: readonly T[]): readonly T[] {
  return readJson(key, isArray, []).filter((name): name is T => names.includes(name as T));
}

/**
 * Remembers the order of the sections shown under {@code key}; sections the viewer does not have (the GM's, for a
 * player; those of another kind of map) stay after the one they followed. Returns the whole order.
 */
export function saveSectionOrder<T extends string>(
  key: string,
  shown: readonly T[],
  saved: readonly T[],
): readonly T[] {
  const order = [...shown];
  saved.forEach((name, i) => {
    if (!order.includes(name)) {
      insertAfter(order, saved[i - 1], name);
    }
  });
  writeJson(key, order);
  return order;
}

/** Puts {@code name} after {@code before}, or first where that is not there. */
function insertAfter<T>(order: T[], before: T | undefined, name: T): void {
  order.splice(before === undefined ? 0 : order.indexOf(before) + 1, 0, name);
}

/** The sections the viewer has, in the order saved; one not saved yet follows the one it does in their own order. */
export function inSavedOrder<T extends string>(shown: readonly T[], saved: readonly T[]): T[] {
  const order = saved.filter((name) => shown.includes(name));
  shown.forEach((name, i) => {
    if (!order.includes(name)) {
      insertAfter(order, shown[i - 1], name);
    }
  });
  return order;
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
