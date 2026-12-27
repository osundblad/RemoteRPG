import { Component, computed, inject, output, signal } from '@angular/core';
import { HexShape } from '../core/hexes';
import { LimitsService } from '../core/limits';
import { NewTravelMap } from '../core/models';
import { valueOf } from '../ui/dom-events';
import { Modal, ModalActions } from '../ui/modal';
import { SegmentedControl, SegmentOption } from '../ui/segmented-control';

/** How few hexes a travel map may be across and down, as the server has it. */
const MIN_SIDE = 5;

/** Asks for the name and size of a new travel map, and how its hexes lie: those are not changed afterwards. */
@Component({
  selector: 'app-new-travel-map-dialog',
  imports: [Modal, ModalActions, SegmentedControl],
  template: `
    <app-modal heading="New travel map" (canceled)="canceled.emit()">
      <p class="hint">
        A land of hexes that the whole party travels over as one. You paint it; the players see the
        hexes they have explored.
      </p>
      <label class="field"
        >Name
        <input
          type="text"
          name="travelMapName"
          [attr.maxlength]="limits().mapNameLength"
          placeholder="The northern lands"
          [value]="name()"
          (input)="name.set(valueOf($event))"
        />
      </label>
      <div class="sides">
        <label class="field"
          >Hexes across
          <input
            type="number"
            name="columns"
            [min]="min"
            [max]="limits().travelMapHexes"
            [value]="columns()"
            (input)="columns.set(+valueOf($event))"
          />
        </label>
        <label class="field"
          >Hexes down
          <input
            type="number"
            name="rows"
            [min]="min"
            [max]="limits().travelMapHexes"
            [value]="rows()"
            (input)="rows.set(+valueOf($event))"
          />
        </label>
      </div>
      <p class="hint" [class.error]="!sized()">
        {{ min }} to {{ limits().travelMapHexes }} each way. The size cannot be changed later.
      </p>
      <div class="field">
        <span>Hexes</span>
        <app-segmented-control
          label="Hexes"
          [options]="shapes"
          [value]="shape()"
          (picked)="shape.set($event)"
        />
      </div>
      <div class="field">
        <span>Starts as</span>
        <app-segmented-control
          label="Starts as"
          [options]="terrains"
          [value]="terrain()"
          (picked)="terrain.set($event)"
        />
      </div>
      <app-modal-actions>
        <button type="button" (click)="canceled.emit()">Cancel</button>
        <button type="button" class="primary" [disabled]="!sized()" (click)="confirm()">
          Make map
        </button>
      </app-modal-actions>
    </app-modal>
  `,
  styles: `
    .hint {
      margin: 0 0 var(--space-sm);
    }
    .hint.error {
      color: var(--danger-text);
    }
    .field {
      margin-bottom: var(--space-sm);
    }
    .sides {
      display: flex;
      gap: var(--space-md);
    }
    .sides .field {
      flex: 1;
    }
  `,
})
export class NewTravelMapDialog {
  readonly confirmed = output<{ name: string; travel: NewTravelMap }>();
  readonly canceled = output<void>();

  protected readonly min = MIN_SIDE;
  protected readonly limits = inject(LimitsService).limits;
  protected readonly valueOf = valueOf;
  protected readonly name = signal('');
  protected readonly columns = signal(Math.min(30, this.limits().travelMapHexes));
  protected readonly rows = signal(Math.min(20, this.limits().travelMapHexes));
  protected readonly shape = signal<HexShape>('HEX_FLAT');
  protected readonly terrain = signal<NewTravelMap['terrain']>('PLAIN');
  protected readonly sized = computed(() =>
    [this.columns(), this.rows()].every(
      (side) => Number.isInteger(side) && side >= MIN_SIDE && side <= this.limits().travelMapHexes,
    ),
  );

  protected readonly shapes: readonly SegmentOption<HexShape>[] = [
    {
      value: 'HEX_FLAT',
      label: 'Flat top',
      text: 'Flat top',
      icon: 'hex-flat',
      title: 'A flat side at the top: straight ways go up and down',
    },
    {
      value: 'HEX_POINTY',
      label: 'Pointy top',
      text: 'Pointy top',
      icon: 'hex-pointy',
      title: 'A corner at the top: straight ways go left and right',
    },
  ];
  protected readonly terrains: readonly SegmentOption<NewTravelMap['terrain']>[] = [
    { value: 'SEA', label: 'Sea', text: 'Sea', title: 'All sea: paint the lands into it' },
    { value: 'PLAIN', label: 'Plain', text: 'Plain', title: 'All plain: paint the rest over it' },
  ];

  protected confirm(): void {
    if (this.sized()) {
      this.confirmed.emit({
        name: this.name().trim(),
        travel: {
          columns: this.columns(),
          rows: this.rows(),
          shape: this.shape(),
          terrain: this.terrain(),
        },
      });
    }
  }
}
