import { Component, input, output } from '@angular/core';
import { Gear, GearLook } from '../../../core/models';
import { GEAR_LIST_STYLES } from './sheet-styles';
import { checkedOf } from '../../../ui/dom-events';

/**
 * The sheet's gear (armor, items, effects), each turned on and off with its checkbox unless read only: a line each with
 * what it does, or as its part's {@link look} says, only the names or side by side as chips (what each does then shows
 * on hover). A chip's checkbox is hidden; the chip shows whether it is on.
 */
@Component({
  selector: 'app-sheet-gear-list',
  template: `
    <ul class="plain-list gear-list" [class.chips]="look() === 'chips'">
      @for (g of gear(); track g.id) {
        <li [class.off]="!g.active">
          <label [title]="titleOf(g)">
            <input
              type="checkbox"
              [class.sr-only]="look() === 'chips'"
              [checked]="g.active"
              [disabled]="readOnly()"
              (change)="activeChange.emit({ id: g.id!, active: checkedOf($event) })"
            />
            {{ shown()(g.name) }}
          </label>
          @if (!look()) {
            <span class="effects">{{ describe()(g) }}</span>
          }
        </li>
      }
    </ul>
  `,
  styles: [
    GEAR_LIST_STYLES,
    `
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-xs);
      }
      .chips label {
        padding: 0.1rem var(--space-sm);
        border: 1px solid var(--accent);
        border-radius: 999px;
        background: var(--tint);
      }
      .chips .off label {
        border-color: var(--border);
        background: none;
        text-decoration: line-through;
      }
      .chips label:focus-within {
        outline: 2px solid var(--accent);
        outline-offset: 1px;
      }
    `,
  ],
})
export class SheetGearList {
  readonly gear = input.required<readonly Gear[]>();
  /** How the gear looks; null for a line each with what it does. */
  readonly look = input<GearLook | null>(null);
  readonly readOnly = input(false);
  /** What a piece does, e.g. "AP 6, CHA -4". */
  readonly describe = input.required<(gear: Gear) => string>();
  /** Text as shown, with the sheet's derived values filled in for their {@code {name}} references. */
  readonly shown = input<(text: string | null | undefined) => string>((text) => text ?? '');
  readonly activeChange = output<{ id: string; active: boolean }>();

  protected readonly checkedOf = checkedOf;

  /** Whether the piece's changes apply, and what it does when the look leaves that out of the line. */
  protected titleOf(gear: Gear): string {
    const state = gear.active ? 'On: its changes apply' : 'Off: its changes do not apply';
    const does = this.look() ? this.describe()(gear) : '';
    return does ? `${does}. ${state}` : state;
  }
}
