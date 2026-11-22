import { Component, computed, input, output } from '@angular/core';
import { Icon } from './icon';

/**
 * A small padlock button beside a setting: locked, Randomize leaves the setting as it is; open, Randomize may change
 * it. A first version, to be improved.
 *
 * Usage: {@code <app-lock-toggle [locked]="isLocked" label="Colour" (toggled)="flip()" />}.
 */
@Component({
  selector: 'app-lock-toggle',
  imports: [Icon],
  template: `
    <button
      type="button"
      class="lock"
      [class.locked]="locked()"
      [attr.aria-pressed]="locked()"
      [attr.aria-label]="'Lock ' + label()"
      [title]="title()"
      (click)="toggled.emit()"
    >
      <app-icon [name]="locked() ? 'lock' : 'lock-open'" [size]="14" />
    </button>
  `,
  styles: `
    :host {
      display: inline-flex;
    }
    .lock {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.3rem;
      border: 1px solid transparent;
      background: none;
      color: var(--muted);
      cursor: pointer;
    }
    .lock:hover,
    .lock:focus-visible {
      color: inherit;
      border-color: var(--border);
    }
    .lock.locked {
      color: inherit;
      border-color: var(--border);
      background: var(--panel-strong);
    }
  `,
})
export class LockToggle {
  /** Whether the setting is locked: kept as it is by Randomize. */
  readonly locked = input(false);
  /** The setting's name, for screen readers and the tooltip. */
  readonly label = input.required<string>();
  /** The button was pressed: the setting is to be locked, or opened. */
  readonly toggled = output<void>();

  protected readonly title = computed(() =>
    this.locked()
      ? `${this.label()} is locked: Randomize keeps it. Click to let Randomize change it.`
      : `Click to lock ${this.label()}, so Randomize keeps it.`,
  );
}
