import { Component, computed, inject, input, linkedSignal } from '@angular/core';
import { namesText } from '../board/pc-arrival';
import { BoardJourney, Departure } from '../pages/board/board-journey';
import { checkedOf } from '../ui/dom-events';
import type { GoingAlong } from './going-along';

/** The most of a party told by name; of more it is told how many. */
const MOST_NAMES = 5;

/**
 * GM: who is added to a map as everyone is taken there, a checkbox for each party: the party's own people, ticked to
 * start with, and those of each party of NPCs in the same hex, not ticked. Shows nothing when nobody can be added.
 * What is ticked is read from {@link tokenIds} by the button beside it.
 */
@Component({
  selector: 'app-who-comes',
  template: `
    @for (one of along(); track one.party.id) {
      <label [title]="titleOf(one)">
        <input type="checkbox" [checked]="isTicked(one)" (change)="tick(one, checkedOf($event))" />
        <span>{{ textOf(one) }}</span>
      </label>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex: 1 0 100%;
      flex-direction: column;
      gap: var(--space-xs);
      min-width: 0;
      font-size: var(--text-sm);
    }
    :host(:empty) {
      display: none;
    }
    label {
      display: flex;
      align-items: baseline;
      gap: var(--space-sm);
      overflow-wrap: anywhere;
    }
    input {
      flex: none;
    }
  `,
})
export class WhoComes {
  private readonly journey = inject(BoardJourney);

  /** The map they go to. */
  readonly mapId = input.required<string>();
  /** What takes them there. */
  readonly departure = input<Departure>('SITE');

  protected readonly checkedOf = checkedOf;
  protected readonly along = computed(() =>
    this.journey.goingAlong(this.mapId(), this.departure()),
  );
  /** What the GM ticked or not, by party: kept as who can come changes, but not for another map. */
  private readonly chosen = linkedSignal<string, ReadonlyMap<string, boolean>>({
    source: this.mapId,
    computation: () => new Map(),
  });

  /** The tokens of those ticked. */
  readonly tokenIds = computed(() =>
    this.along()
      .filter((one) => this.isTicked(one))
      .flatMap(({ people }) => people.map(({ id }) => id)),
  );

  protected isTicked({ party }: GoingAlong): boolean {
    return this.chosen().get(party.id) ?? party.kind === 'PLAYERS';
  }

  protected tick({ party }: GoingAlong, ticked: boolean): void {
    this.chosen.update((chosen) => new Map(chosen).set(party.id, ticked));
  }

  /** "Add Ari, Bo and Tor to the map", or "Add Orc patrol (4 of 6), hidden". */
  protected textOf({ party, people, of }: GoingAlong): string {
    const count = people.length < of ? `${people.length} of ${of}` : `${of}`;
    if (party.kind === 'NPC') {
      return `Add ${party.name} (${count}), hidden`;
    }
    return people.length > MOST_NAMES
      ? `Add ${party.name} (${count}) to the map`
      : `Add ${namesText(people.map(({ label }) => label))} to the map`;
  }

  /** How they arrive, and why not all of them. */
  protected titleOf({ party, people, of }: GoingAlong): string {
    return [
      ...(people.some(({ type }) => type === 'NPC')
        ? ['NPCs arrive hidden from the players, where NPCs arrive on that map.']
        : []),
      ...(people.length < of
        ? [`Not the others of ${party.name}: they are there already, or NPCs at 0 hit points.`]
        : []),
    ].join(' ');
  }
}
