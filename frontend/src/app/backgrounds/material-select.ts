import { Component, input, output } from '@angular/core';
import { valueOf } from '../ui/dom-events';
import { MATERIAL_GROUPS, MATERIALS } from './materials';

/**
 * A choice of a background material, grouped as the materials are (ground, floors, liquids); with {@code none}, also
 * none at all (emitted as null).
 */
@Component({
  selector: 'app-material-select',
  template: `
    <select [attr.aria-label]="label()" (change)="chosen.emit(valueOf($event) || null)">
      @if (none(); as noneLabel) {
        <option value="" [selected]="!value()">{{ noneLabel }}</option>
      }
      @for (group of groups; track group.group) {
        <optgroup [label]="group.label">
          @for (m of materialsIn(group.group); track m.id) {
            <option [value]="m.id" [selected]="m.id === value()">{{ m.label }}</option>
          }
        </optgroup>
      }
    </select>
  `,
  styles: `
    select {
      width: 100%;
    }
  `,
})
export class MaterialSelect {
  /** What the choice is of, for screen readers. */
  readonly label = input.required<string>();
  /** The chosen material's id; null for none. */
  readonly value = input<string | null>(null);
  /** The name of the choice of none, when there is one. */
  readonly none = input<string | null>(null);
  readonly chosen = output<string | null>();

  protected readonly groups = MATERIAL_GROUPS;
  protected readonly valueOf = valueOf;

  protected materialsIn(group: string) {
    return MATERIALS.filter((m) => m.group === group);
  }
}
