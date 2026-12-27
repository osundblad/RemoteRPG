import { Component, inject } from '@angular/core';
import { ImageSelector } from '../board/image-selector';
import { MAP_FOLDS_KEY, SheetSection } from '../board/panels/sheet-section';
import { LimitsService } from '../core/limits';
import { BoardActions } from '../pages/board/board-actions';
import { BoardTravel } from '../pages/board/board-travel';
import { valueOf } from '../ui/dom-events';
import { SegmentedControl, SegmentOption } from '../ui/segmented-control';

/** GM: the party of the travel map shown, in the Map section: its name, its picture and how far around it is explored. */
@Component({
  selector: 'app-party-panel',
  imports: [ImageSelector, SegmentedControl, SheetSection],
  template: `
    @if (travel.travel(); as map) {
      <app-sheet-section
        role="group"
        aria-label="The party"
        heading="The party"
        rememberAs="party"
        [rememberIn]="foldsKey"
      >
        <div class="field">
          <span>Hexes explored around the party</span>
          <app-segmented-control
            label="Hexes explored around the party"
            [options]="distances"
            [value]="map.rules?.exploredAround ?? 1"
            (picked)="travel.setExploredAround($event)"
          />
        </div>
        <label class="field">
          <span>Name (players see it)</span>
          <input
            type="text"
            [attr.maxlength]="limits().partyNameLength"
            [value]="map.party.name"
            (change)="travel.setPartyLook({ name: valueOf($event) })"
          />
        </label>
        <app-image-selector
          imageType="TOKEN"
          title="Picture"
          [loadImages]="actions.loadTokenImages"
          [imageUrl]="actions.imageUrl"
          [currentImageId]="map.party.imageId"
          [clearable]="!!map.party.imageId"
          (fileChosen)="travel.setPartyPicture($event)"
          (imageChosen)="travel.setPartyLook({ imageId: $event.id })"
          (cleared)="travel.setPartyLook({ imageId: null })"
        />
      </app-sheet-section>
    }
  `,
  styles: `
    app-sheet-section {
      --section-gap: var(--space-sm);
    }
  `,
})
export class PartyPanel {
  protected readonly travel = inject(BoardTravel);
  protected readonly actions = inject(BoardActions);
  protected readonly limits = inject(LimitsService).limits;
  protected readonly foldsKey = MAP_FOLDS_KEY;
  protected readonly valueOf = valueOf;
  protected readonly distances: readonly SegmentOption<number>[] = [0, 1, 2, 3, 4, 5].map(
    (hexes) => ({
      value: hexes,
      label: hexes === 1 ? '1 hex' : `${hexes} hexes`,
      text: `${hexes}`,
      title: hexes ? `The party sees ${hexes} away` : 'Only the hex the party comes to',
    }),
  );
}
