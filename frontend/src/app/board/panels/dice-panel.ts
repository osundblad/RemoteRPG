import {
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { Roll, RolledTerm } from '../../core/models';
import { Icon } from '../../ui/icon';
import { DescriptionTip } from '../description-tip';

/** The dice offered with one click. */
export const QUICK_DICE: readonly number[] = [4, 6, 8, 10, 12, 20, 100];

/** What the panel asks to roll. */
export interface RollRequest {
  notation: string;
  hidden: boolean;
}

/**
 * The dice log and roller: everybody's rolls, oldest first, and a field for dice like "2d6+1" with buttons for the
 * common dice. A hidden roll is seen only by the game master and the roller.
 */
@Component({
  selector: 'app-dice-panel',
  imports: [Icon, DescriptionTip],
  template: `
    <ol #log class="log" aria-label="Rolls" aria-live="polite">
      @for (roll of rolls(); track roll.id) {
        <li class="roll" [class.mine]="roll.participantId === selfId()">
          <div class="who">
            <span class="name">{{ roll.participantId === selfId() ? 'You' : roll.name }}</span>
            <span class="notation">{{ roll.notation }}</span>
            <span #clock class="time" role="img" [attr.aria-label]="'Rolled at ' + timeOf(roll)">
              <app-icon name="clock" [size]="12" />
              <app-description-tip compact [anchor]="clock" [description]="timeOf(roll)" />
            </span>
            @if (roll.hidden) {
              <app-icon
                name="eye-off"
                class="hidden-mark"
                [attr.title]="hiddenTitle()"
                [attr.aria-label]="hiddenTitle()"
              />
            }
          </div>
          <div class="result">
            <span class="dice">{{ describe(roll) }}</span>
            <strong class="total" [attr.aria-label]="'Total ' + roll.total">{{
              roll.total
            }}</strong>
          </div>
        </li>
      } @empty {
        <li class="empty">No rolls yet.</li>
      }
    </ol>
    <form class="roller" (submit)="$event.preventDefault(); rollTyped()">
      <input
        class="notation-field"
        aria-label="Dice"
        placeholder="2d6+1"
        maxlength="200"
        autocomplete="off"
        spellcheck="false"
        [value]="notation()"
        (input)="notation.set(valueOf($event))"
      />
      <button type="submit" [disabled]="!notation().trim()">Roll</button>
    </form>
    <div class="quick" role="group" aria-label="Roll one die">
      @for (sides of quickDice; track sides) {
        <button type="button" (click)="roll('d' + sides)">d{{ sides }}</button>
      }
    </div>
    <label class="field check">
      <input type="checkbox" [checked]="hidden()" (change)="hidden.set(checkedOf($event))" />
      {{ hiddenLabel() }}
    </label>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 0.6rem;
      min-height: 0;
      flex: 1;
    }
    .log {
      flex: 1;
      min-height: 8rem;
      margin: 0;
      padding: 0;
      list-style: none;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
    }
    .roll {
      padding: 0.35rem 0.5rem;
      border-radius: 6px;
      background: #ffffff0d;
    }
    .roll.mine {
      background: #ffffff1a;
    }
    .who {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      font-size: 0.8rem;
      opacity: 0.85;
    }
    .notation {
      font-family: ui-monospace, monospace;
    }
    .time {
      display: inline-flex;
      opacity: 0.7;
      cursor: default;
    }
    .hidden-mark {
      margin-left: auto;
    }
    .result {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 0.5rem;
    }
    .dice {
      font-family: ui-monospace, monospace;
      font-size: 0.8rem;
      overflow-wrap: anywhere;
    }
    .total {
      font-size: 1.2rem;
    }
    .empty {
      opacity: 0.7;
      font-size: 0.85rem;
    }
    .roller {
      display: flex;
      gap: 0.4rem;
    }
    .notation-field {
      flex: 1;
      min-width: 0;
      font-family: ui-monospace, monospace;
    }
    .quick {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 0.3rem;
    }
  `,
})
export class DicePanel {
  /** The rolls the viewer may see, oldest first. */
  readonly rolls = input.required<readonly Roll[]>();
  /** The viewer's participant id, so their own rolls read "You". */
  readonly selfId = input<string | null>(null);
  readonly isGm = input(false);

  readonly rolled = output<RollRequest>();

  protected readonly quickDice = QUICK_DICE;
  protected readonly notation = signal('');
  protected readonly hidden = signal(false);
  protected readonly hiddenLabel = computed(() =>
    this.isGm() ? 'Hidden from players' : 'Only to the GM',
  );
  protected readonly hiddenTitle = computed(() =>
    this.isGm() ? 'Hidden from players' : 'Seen only by the GM and the roller',
  );

  private readonly log = viewChild.required<ElementRef<HTMLElement>>('log');
  /** The number of rolls last shown, to tell new rolls from other changes. */
  private shownRolls = 0;

  constructor() {
    // New rolls scroll into view, unless the user scrolled up to read older ones.
    afterRenderEffect(() => {
      const count = this.rolls().length;
      const log = this.log().nativeElement;
      const wasAtEnd = log.scrollHeight - log.clientHeight - log.scrollTop < 80;
      if (count !== this.shownRolls && (this.shownRolls === 0 || wasAtEnd)) {
        log.scrollTop = log.scrollHeight;
      }
      this.shownRolls = count;
    });
  }

  protected rollTyped(): void {
    const notation = this.notation().trim();
    if (notation) {
      this.roll(notation);
    }
  }

  protected roll(notation: string): void {
    this.rolled.emit({ notation, hidden: this.hidden() });
  }

  protected describe(roll: Roll): string {
    return describeRoll(roll);
  }

  protected timeOf(roll: Roll): string {
    return rollTime(roll.at);
  }

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected checkedOf(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }
}

/** When a roll was made, as hh:mm on a 24-hour clock in the viewer's time zone. */
export function rollTime(at: string): string {
  const time = new Date(at);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(time.getHours())}:${pad(time.getMinutes())}`;
}

/**
 * What came up, term by term: dice in brackets, numbers as they are, each part after its name. For example
 * "[2, 5] + 1 sb: [3]" for "2T6+1 sb: +T4".
 */
export function describeRoll(roll: Roll): string {
  return roll.parts
    .map((part) => {
      const terms = part.terms.map((term, i) => describeTerm(term, i === 0)).join(' ');
      return part.label ? `${part.label}: ${terms}` : terms;
    })
    .join(' ');
}

function describeTerm(term: RolledTerm, first: boolean): string {
  const shown = term.sides > 0 ? `[${term.dice.join(', ')}]` : String(Math.abs(term.value));
  if (term.sign < 0) {
    return `- ${shown}`;
  }
  return first ? shown : `+ ${shown}`;
}
