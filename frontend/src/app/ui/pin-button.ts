import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { Icon } from './icon';

/**
 * The pin beside the title of a section that can stay in view while another section is shown: Play above the tools
 * panel's sections, Dice below the side panel's. Both panels show the same pin, at the right end of the section's
 * head; its styles are its own, so a panel's styles for its other buttons (the tools panel's stretch to fill a row)
 * never reach it. Pressing it asks its owner to pin the section or take it back among the others.
 *
 * Usage: {@code <app-pin-button section="Dice" place="below" [pinned]="dock.pinned()"
 * (pinnedChange)="dock.setPinned($event)" />}.
 */
@Component({
  selector: 'app-pin-button',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      class="icon pin"
      [attr.aria-pressed]="pinned()"
      [attr.aria-label]="'Keep ' + section() + ' in view'"
      [title]="title()"
      (click)="pinnedChange.emit(!pinned())"
    >
      <app-icon name="pin" [size]="16" />
    </button>
  `,
  styles: `
    :host {
      display: inline-flex;
      flex: 0 0 auto;
    }
    /*
     * A quiet icon, so a setting left on all session does not outshine the panel's own actions. Not pinned it leans,
     * outlined and muted, ready to be stuck in; pinned it stands upright, filled in the accent color. The lean tells
     * the two apart without color, and turns on a click (at once when the viewer asks for less motion).
     */
    .pin {
      border-color: transparent;
      background: none;
      color: var(--muted);
    }
    .pin app-icon {
      transform: rotate(45deg);
      transition: transform 0.15s ease-out;
    }
    .pin[aria-pressed='true'] app-icon {
      transform: none;
    }
    @media (prefers-reduced-motion: reduce) {
      .pin app-icon {
        transition: none;
      }
    }
    .pin:hover:not(:disabled) {
      background: var(--tint-hover);
      color: var(--text);
    }
    .pin[aria-pressed='true'] {
      color: var(--accent-text);
    }
    /* The pin's head filled in: its path is drawn by app-icon, in a view of its own. */
    .pin[aria-pressed='true'] ::ng-deep path {
      fill: currentColor;
    }
  `,
})
export class PinButton {
  /** The section the pin keeps in view, as its title shows it: "Play", "Dice". */
  readonly section = input.required<string>();
  /** Where the pinned section stays: above the section shown (Play) or below it (Dice). */
  readonly place = input.required<'above' | 'below'>();
  /** Whether the section is pinned now. */
  readonly pinned = input(false);
  /** The pin was pressed: whether the section is to be pinned. The state stays with the owner. */
  readonly pinnedChange = output<boolean>();

  protected readonly title = computed(() =>
    this.pinned()
      ? `Unpin: ${this.section()} becomes a section like the others again`
      : `Pin: keep ${this.section()} in view ${this.place()} whichever section is shown`,
  );
}
