import { Component, computed, inject, input, linkedSignal } from '@angular/core';
import { namesText } from '../board/pc-arrival';
import { BoardJourney, Departure } from '../pages/board/board-journey';
import { checkedOf } from '../ui/dom-events';
import type { GoingAlong } from './going-along';

/** The most of a party all told by name; of more, the NPCs are counted. */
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
  /** The hex of the site whose own map it is, as several sites may have the same one. */
  readonly hex = input<number | null>(null);

  protected readonly checkedOf = checkedOf;
  protected readonly along = computed(() =>
    this.journey.goingAlong(this.mapId(), this.departure(), this.hex()),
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

  /**
   * "Add Ari, Bo and Tor to the map", or "Add Orc patrol (4 of 6), hidden". The PCs are always named, as the players
   * see them arrive: one the GM has kept from them is not to come along unnoticed.
   */
  protected textOf({ party, people, of, lights }: GoingAlong): string {
    const shines = lights ? `, but ${lights} with a light the players may see` : '';
    if (party.kind === 'NPC') {
      const count = people.length < of ? `${people.length} of ${of}` : `${of}`;
      return `Add ${party.name} (${count}), hidden${shines}`;
    }
    const named = people.length > MOST_NAMES ? people.filter(({ type }) => type === 'PC') : people;
    const npcs = people.length - named.length;
    const names = [
      ...named.map(({ label }) => label),
      ...(npcs ? [`${npcs} NPC${npcs > 1 ? 's' : ''}`] : []),
    ];
    return `Add ${namesText(names)} to the map${shines}`;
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
