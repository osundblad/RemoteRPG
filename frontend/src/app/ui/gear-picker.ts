import { Component, computed, input, output, signal } from '@angular/core';
import { gearMatches } from '../core/gear-files';
import { Gear } from '../core/models';
import { valueOf } from './dom-events';

/** At most this many matches are listed. */
const MAX_SHOWN = 20;

let nextId = 0;

/**
 * A search box to pick a piece of gear from a list, e.g. the campaign's library: typing lists the pieces whose name,
 * damage or skill has the text in it; a click, or Enter on the one marked with the arrow keys, picks it and clears the
 * box. Escape closes the list.
 */
@Component({
  selector: 'app-gear-picker',
  template: `
    <span class="picker">
      <input
        type="search"
        role="combobox"
        autocomplete="off"
        aria-autocomplete="list"
        [attr.aria-label]="label()"
        [attr.aria-expanded]="open()"
        [attr.aria-controls]="listId"
        [attr.aria-activedescendant]="open() && matches().length ? listId + '-' + active() : null"
        [placeholder]="placeholder()"
        [disabled]="disabled()"
        [value]="query()"
        (input)="search($event)"
        (focus)="open.set(true)"
        (blur)="open.set(false)"
        (keydown)="key($event)"
      />
      @if (open() && query().trim()) {
        <ul
          class="plain-list matches floating"
          role="listbox"
          [id]="listId"
          [attr.aria-label]="label()"
        >
          @for (g of matches(); track $index; let i = $index) {
            <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -- the options are picked from the keyboard in the search field (arrows and Enter) -->
            <li
              role="option"
              [id]="listId + '-' + i"
              [class.active]="i === active()"
              [attr.aria-selected]="i === active()"
              (mousedown)="$event.preventDefault()"
              (click)="pick(g)"
            >
              <span class="name">{{ g.name }}</span>
              @if (describe()(g); as more) {
                <span class="more">{{ more }}</span>
              }
            </li>
          } @empty {
            <li class="none">No matches.</li>
          }
        </ul>
      }
    </span>
  `,
  styles: `
    /* As wide as the search box, which narrows when the row it is in has less room. */
    :host {
      display: inline-block;
      min-width: 0;
    }
    .picker {
      position: relative;
      display: block;
    }
    input {
      width: 12rem;
      max-width: 100%;
    }
    /* A dropdown under the search box (a global .floating card, with smaller corners). */
    .matches {
      position: absolute;
      z-index: var(--z-dropdown);
      top: 100%;
      left: 0;
      min-width: 100%;
      max-height: 16rem;
      overflow-y: auto;
      margin: var(--space-2xs) 0 0;
      padding: var(--space-xs) 0;
      border-radius: var(--radius-sm);
    }
    li {
      display: flex;
      justify-content: space-between;
      gap: var(--space-md);
      padding: var(--space-xs) var(--space-sm);
      white-space: nowrap;
      cursor: pointer;
    }
    li.active {
      background: var(--accent-fill);
    }
    li.none {
      color: var(--muted);
      cursor: default;
    }
    .more {
      color: var(--muted);
      font-size: var(--text-sm);
    }
  `,
})
export class GearPicker {
  /** The pieces to pick from. */
  readonly options = input.required<readonly Gear[]>();
  readonly label = input.required<string>();
  readonly placeholder = input('Search...');
  readonly disabled = input(false);
  /** What is shown after a piece's name, e.g. its damage; empty: nothing. */
  readonly describe = input<(gear: Gear) => string>(() => '');
  readonly picked = output<Gear>();

  protected readonly listId = `gear-picker-${nextId++}`;
  protected readonly query = signal('');
  protected readonly open = signal(false);
  protected readonly active = signal(0);
  protected readonly matches = computed(() =>
    this.options()
      .filter((g) => gearMatches(g, this.query()))
      .slice(0, MAX_SHOWN),
  );

  protected search(event: Event): void {
    this.query.set(valueOf(event));
    this.active.set(0);
    this.open.set(true);
  }

  protected key(event: KeyboardEvent): void {
    const count = this.matches().length;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      this.open.set(true);
      if (count) {
        const step = event.key === 'ArrowDown' ? 1 : count - 1;
        this.active.update((i) => (i + step) % count);
      }
    } else if (event.key === 'Enter') {
      const g = this.matches()[this.active()];
      if (this.open() && this.query().trim() && g) {
        event.preventDefault();
        this.pick(g);
      }
    } else if (event.key === 'Escape' && this.open()) {
      event.preventDefault();
      this.open.set(false);
    }
  }

  protected pick(g: Gear): void {
    this.picked.emit(g);
    this.query.set('');
    this.active.set(0);
  }
}
