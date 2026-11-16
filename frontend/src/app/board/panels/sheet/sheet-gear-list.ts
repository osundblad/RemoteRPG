import { Component, input, output } from '@angular/core';
import { Gear } from '../../../core/models';
import { GEAR_LIST_STYLES } from './sheet-styles';

/** The sheet's gear (armor, items, effects), each turned on and off with its checkbox unless read only. */
@Component({
  selector: 'app-sheet-gear-list',
  template: `
    <ul class="gear-list">
      @for (g of gear(); track g.id) {
        <li [class.off]="!g.active">
          <label [title]="g.active ? 'On: its changes apply' : 'Off: its changes do not apply'">
            <input
              type="checkbox"
              [checked]="g.active"
              [disabled]="readOnly()"
              (change)="activeChange.emit({ id: g.id!, active: checked($event) })"
            />
            {{ shown()(g.name) }}
          </label>
          <span class="effects">{{ describe()(g) }}</span>
        </li>
      }
    </ul>
  `,
  styles: [GEAR_LIST_STYLES],
})
export class SheetGearList {
  readonly gear = input.required<readonly Gear[]>();
  readonly readOnly = input(false);
  /** What a piece does, e.g. "AP 6, CHA -4". */
  readonly describe = input.required<(gear: Gear) => string>();
  /** Text as shown, with the sheet's derived values filled in for their {@code {name}} references. */
  readonly shown = input<(text: string | null | undefined) => string>((text) => text ?? '');
  readonly activeChange = output<{ id: string; active: boolean }>();

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }
}
