import { Component, computed, input, output, signal } from '@angular/core';
import { ImportableToken } from '../../core/models';
import { LIST_FILTER_FROM } from './entity-row-styles';
import { checkedOf, valueOf } from '../../ui/dom-events';

/** Those of one map, or of the parties. */
interface Place {
  readonly name: string;
  readonly people: readonly ImportableToken[];
  /** Those of them that can be added. */
  readonly free: readonly string[];
}

/**
 * The PCs and NPCs of other maps to tick and have here too, under the name of the map each is on: a checkbox takes a
 * whole map, and a search field finds them where there are many. Who is here already is shown, but not to be ticked.
 */
@Component({
  selector: 'app-from-map-form',
  template: `
    <fieldset class="import">
      <legend class="title ellipsis">{{ heading() }}</legend>
      @if (hint(); as text) {
        <p class="hint">{{ text }}</p>
      }
      @if (people().length > filterFrom) {
        <input
          type="search"
          aria-label="Find by name"
          placeholder="Find by name"
          [value]="filter()"
          (input)="filter.set(valueOf($event))"
        />
      }
      @for (place of places(); track place.name) {
        <div class="place" role="group" [attr.aria-label]="place.name">
          <label class="field check whole">
            <input
              type="checkbox"
              [attr.aria-label]="'Everybody on ' + place.name"
              [disabled]="!place.free.length"
              [checked]="allOf(place)"
              [indeterminate]="!allOf(place) && someOf(place)"
              (change)="toggle(place.free, checkedOf($event))"
            />
            <span class="ellipsis">{{ place.name }}</span>
          </label>
          @for (t of place.people; track t.id) {
            <label class="field check" [class.here]="t.here">
              <input
                type="checkbox"
                [disabled]="t.here"
                [checked]="chosen().has(t.id)"
                (change)="toggle([t.id], checkedOf($event))"
              />
              <span
                >{{ t.label }} ({{ t.type }})
                @if (t.note) {
                  <span class="note">{{ t.note }}</span>
                }
              </span>
            </label>
          }
        </div>
      } @empty {
        <p class="hint">
          {{
            people().length ? 'Nobody matches that.' : 'There are no tokens on other maps to copy.'
          }}
        </p>
      }
      <button type="button" [disabled]="!count()" (click)="add()">
        {{ action() }}{{ counts() && count() ? ' ' + count() : '' }}
      </button>
    </fieldset>
  `,
  styles: `
    legend.title {
      max-width: 100%;
      font-weight: 600;
    }
    .place {
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs);
    }
    .place label:not(.whole) {
      padding-left: var(--space-md);
    }
    .whole {
      font-weight: 600;
    }
    .here,
    .note {
      color: var(--muted);
    }
    .note::before {
      content: '· ';
    }
    .hint {
      margin: 0;
    }
  `,
})
export class FromMapForm {
  readonly people = input.required<readonly ImportableToken[]>();
  readonly heading = input('Copy from other maps');
  /** What to know before picking; none by default. */
  readonly hint = input('');
  /** The button's text, and whether it says how many are ticked. */
  readonly action = input('Copy to this map');
  readonly counts = input(false);
  /** The button was pressed with these ticked. */
  readonly picked = output<string[]>();

  protected readonly filterFrom = LIST_FILTER_FROM;
  protected readonly filter = signal('');
  protected readonly valueOf = valueOf;
  protected readonly checkedOf = checkedOf;
  private readonly ticked = signal<ReadonlySet<string>>(new Set());

  /** Those ticked that can still be added: others may have come here, or gone, meanwhile. */
  protected readonly chosen = computed<ReadonlySet<string>>(
    () =>
      new Set(
        this.people()
          .filter((t) => !t.here && this.ticked().has(t.id))
          .map((t) => t.id),
      ),
  );
  protected readonly count = computed(() => this.chosen().size);

  protected readonly places = computed<Place[]>(() => {
    const typed = this.filter().trim().toLocaleLowerCase();
    const places = new Map<string, ImportableToken[]>();
    for (const token of this.people()) {
      if (token.label.toLocaleLowerCase().includes(typed)) {
        places.set(token.mapName, [...(places.get(token.mapName) ?? []), token]);
      }
    }
    return [...places].map(([name, people]) => ({
      name,
      people,
      free: people.filter((t) => !t.here).map((t) => t.id),
    }));
  });

  protected allOf({ free }: Place): boolean {
    return free.length > 0 && free.every((id) => this.chosen().has(id));
  }

  protected someOf({ free }: Place): boolean {
    return free.some((id) => this.chosen().has(id));
  }

  protected toggle(ids: readonly string[], on: boolean): void {
    this.ticked.update((before) => {
      const after = new Set(before);
      ids.forEach((id) => (on ? after.add(id) : after.delete(id)));
      return after;
    });
  }

  protected add(): void {
    this.picked.emit([...this.chosen()]);
    this.ticked.set(new Set());
  }
}
