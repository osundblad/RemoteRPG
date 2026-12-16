import { Component, computed, inject, input } from '@angular/core';
import { MapInfo } from '../../core/models';
import { BoardActions } from '../../pages/board/board-actions';
import { checkedOf } from '../../ui/dom-events';
import { InfoTip } from '../../ui/info-tip';
import { MAP_FOLDS_KEY, SheetSection } from './sheet-section';

/**
 * GM: whether the shown map counts turns and shows the PCs' and NPCs' states (stunned, prone, ...), in the Map section,
 * folded under one line that says which it does. Set once a map, so after what a GM changes during play.
 */
@Component({
  selector: 'app-map-turns-panel',
  imports: [InfoTip, SheetSection],
  template: `
    @let m = map();
    <app-sheet-section
      role="group"
      aria-label="Turns and states"
      heading="Turns and states"
      [summary]="summary()"
      rememberAs="turns"
      [rememberIn]="foldsKey"
      startFolded
    >
      <label class="field check">
        <input
          type="checkbox"
          aria-label="Track turns"
          aria-describedby="turns-info"
          [checked]="m.turnsEnabled"
          (change)="actions.setTurnsEnabled(checkedOf($event))"
        />
        <span
          >Track turns
          <app-info-tip
            tipId="turns-info"
            label="About turns"
            text="Counts the turns on this map and marks the PCs and NPCs that have acted. New turn clears the marks. Turning it on starts at Turn 1."
            (click)="$event.preventDefault()"
        /></span>
      </label>
      <label class="field check">
        <input
          type="checkbox"
          aria-label="Track states"
          aria-describedby="states-rule-info"
          [checked]="m.statesEnabled"
          (change)="actions.setStatesEnabled(checkedOf($event))"
        />
        <span
          >Track states
          <app-info-tip
            tipId="states-rule-info"
            label="About states"
            text="Shows the PCs' and NPCs' states (stunned, prone, ...) on this map. Shift+click a PC or NPC to set them. The list of states is edited on the Campaign page."
            (click)="$event.preventDefault()"
        /></span>
      </label>
      <label class="field check">
        <input
          type="checkbox"
          aria-label="Turns left for the GM only"
          aria-describedby="state-turns-info"
          [checked]="m.stateTurnsGmOnly"
          [disabled]="!m.statesEnabled"
          (change)="actions.setStateTurnsGmOnly(checkedOf($event))"
        />
        <span
          >Turns left for the GM only
          <app-info-tip
            tipId="state-turns-info"
            label="About turns left"
            text="The players see which states their PCs and NPCs are in, but not how many turns they have left."
            (click)="$event.preventDefault()"
        /></span>
      </label>
    </app-sheet-section>
  `,
  styles: `
    app-sheet-section {
      --section-gap: var(--space-sm);
    }
  `,
})
export class MapTurnsPanel {
  /** The map being shown, whose options these are. */
  readonly map = input.required<MapInfo>();
  /** Turns the counting of turns and the states on and off. */
  protected readonly actions = inject(BoardActions);
  /** Where the Map section remembers its folded parts. */
  protected readonly foldsKey = MAP_FOLDS_KEY;
  protected readonly checkedOf = checkedOf;

  /** What the map tracks, folded: "turn 3, states", "turn 1", "states" or "off". */
  protected readonly summary = computed(() => {
    const map = this.map();
    const parts = [
      ...(map.turnsEnabled ? [`turn ${map.turn}`] : []),
      ...(map.statesEnabled ? ['states'] : []),
    ];
    return parts.length ? parts.join(', ') : 'off';
  });
}
