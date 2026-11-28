import { Component, computed, inject } from '@angular/core';
import { BoardStore } from '../core/board.store';
import { CampaignCommands } from '../core/commands/campaign-commands';
import {
  countFormula,
  DEFAULT_INITIATIVE,
  INITIATIVE_PRESETS,
  presetOf,
} from '../core/initiative-presets';
import {
  InitiativeDeck,
  InitiativeLastTie,
  InitiativeNpcsAlike,
  InitiativeOrder,
  InitiativeRules,
  InitiativeShuffle,
  InitiativeSurprise,
  InitiativeValueFrom,
  InitiativeWhen,
} from '../core/models';
import {
  MAX_INITIATIVE_CARDS_DRAWN,
  MAX_INITIATIVE_FORMULA,
  MAX_INITIATIVE_TIES,
  MAX_INITIATIVE_TURNS,
} from '../core/rules-limits';
import { SaveBar } from '../ui/save-bar';
import { checkedOf, valueOf } from '../ui/dom-events';
import { CampaignDraft } from './campaign-draft';
import { SaveRun } from './save-run';

/** What is edited: whether the campaign uses initiative, and its rules, with a field for each tie-breaker. */
interface InitiativeDraft {
  enabled: boolean;
  rules: InitiativeRules;
}

/** A choice of a select: its value and what it says. */
interface Choice<T extends string> {
  value: T;
  label: string;
}

const VALUE_FROM: readonly Choice<InitiativeValueFrom>[] = [
  { value: 'ROLL', label: 'Rolled by the formula' },
  { value: 'TYPED', label: 'Typed' },
  { value: 'CARDS', label: 'Drawn from a deck of cards' },
];
const DECK: readonly Choice<InitiativeDeck>[] = [
  { value: 'ONE_TO_TEN', label: '1 to 10' },
  { value: 'PLAYING_CARDS', label: '52 cards and two Jokers' },
];
const SHUFFLE: readonly Choice<InitiativeShuffle>[] = [
  { value: 'EVERY_ROUND', label: 'Every round' },
  { value: 'AFTER_JOKER', label: 'After a round with a Joker' },
  { value: 'WHEN_OUT', label: 'Only when the deck runs out' },
];
const WHEN: readonly Choice<InitiativeWhen>[] = [
  { value: 'ONCE', label: 'Once per fight' },
  { value: 'EVERY_ROUND', label: 'Every round' },
];
const ORDER: readonly Choice<InitiativeOrder>[] = [
  { value: 'HIGHEST_FIRST', label: 'Highest first' },
  { value: 'LOWEST_FIRST', label: 'Lowest first' },
];
const LAST_TIE: readonly Choice<InitiativeLastTie>[] = [
  { value: 'AS_PLACED', label: 'As placed (the GM drags them)' },
  { value: 'PCS_FIRST', label: 'PCs first' },
  { value: 'NPCS_FIRST', label: 'NPCs first' },
  { value: 'ROLL_AGAIN', label: 'Roll again' },
];
const NPCS_ALIKE: readonly Choice<InitiativeNpcsAlike>[] = [
  { value: 'BY_NAME', label: 'One per name (Orc 1–5 share one)' },
  { value: 'EACH', label: 'One each' },
];
const SURPRISE: readonly Choice<InitiativeSurprise>[] = [
  { value: 'NOTHING', label: 'Nothing' },
  { value: 'SKIP_FIRST_TURN', label: 'No turn in the first round' },
  { value: 'OTHER_FORMULA', label: 'Another formula in the first round' },
];

/** The rules with a field for every tie-breaker the server takes, those without one empty. */
function withTieFields(rules: InitiativeRules): InitiativeRules {
  const ties = rules.ties.slice(0, MAX_INITIATIVE_TIES);
  return {
    ...rules,
    ties: [...ties, ...Array<string>(MAX_INITIATIVE_TIES - ties.length).fill('')],
    surprisedFormula: rules.surprisedFormula ?? '',
  };
}

/** What a saved draft sends: the formulas trimmed (an empty count is 1), the empty tie-breakers left out. */
function cleaned(rules: InitiativeRules): InitiativeRules {
  const surprised = rules.surprisedFormula?.trim();
  return {
    ...rules,
    formula: rules.formula.trim(),
    withoutSheet: rules.withoutSheet.trim(),
    ties: rules.ties.map((t) => t.trim()).filter(Boolean),
    surprisedFormula: rules.surprise === 'OTHER_FORMULA' && surprised ? surprised : null,
    cardsDrawn: countFormula(rules.cardsDrawn),
    turns: countFormula(rules.turns),
  };
}

/**
 * GM: whether the campaign uses initiative, and how its fights decide who acts when: a preset of a game fills in
 * every setting, each of which can then be changed. The values are rolled by a formula, typed, or drawn from a deck
 * of cards (its deck, when it is shuffled, and how many cards a PC/NPC draws); a PC/NPC may have several turns a round,
 * may wait by swapping its value, and with cards dealt every round may keep its card. Edited as a draft and saved for
 * the whole campaign; the server checks the formulas against the campaign's stats, attributes and derived values.
 */
@Component({
  selector: 'app-campaign-initiative-editor',
  imports: [SaveBar],
  template: `
    <label
      class="track"
      title="Fights on the maps follow an order: each PC/NPC has its turn, by its initiative"
    >
      <input
        type="checkbox"
        [checked]="draft().enabled"
        (change)="draft.update((d) => ({ ...d, enabled: checkedOf($event) }))"
      />
      Use initiative
    </label>

    @if (draft().enabled) {
      @let rules = draft().rules;
      <p class="hint">
        The GM starts a fight on a map from its PC/NPC panel. A formula reads the sheet as derived
        values do: stats as <code>$DEX</code>, attributes by key, and derived values that are
        numbers by name (spaces as <code>_</code>). It may roll dice: <code>d20</code>,
        <code>1T10</code>, <code>2d6</code>, <code>ndl(1, 2, 20)</code>.
        @if (rules.value === 'CARDS') {
          The server draws the cards, so nobody picks their own; the GM can choose an entry's card
          in the fight.
        }
      </p>
      <div class="fields">
        <label for="initiative-preset">Preset</label>
        <div class="field">
          <select
            id="initiative-preset"
            title="Fills in every setting below as the game has it"
            (change)="applyPreset(valueOf($event))"
          >
            <option value="" [selected]="!preset()">Custom</option>
            @for (p of presets; track p.id) {
              <option [value]="p.id" [selected]="preset()?.id === p.id">{{ p.name }}</option>
            }
          </select>
          @if (preset()?.note; as note) {
            <span class="aside">{{ note }}</span>
          }
        </div>

        <label for="initiative-value">Values</label>
        <select
          id="initiative-value"
          title="Rolled by the formula (the players roll their own PCs', or the server), or typed by the GM and the players"
          (change)="update({ value: choiceOf(valueFrom, $event) })"
        >
          @for (c of valueFrom; track c.value) {
            <option [value]="c.value" [selected]="c.value === rules.value">{{ c.label }}</option>
          }
        </select>

        @if (rules.value === 'CARDS') {
          <label for="initiative-deck">Deck</label>
          <select
            id="initiative-deck"
            title="The cards drawn: 1 to 10 (lowest first, say), or 52 playing cards and two Jokers by rank, the ace highest, then spades, hearts, diamonds, clubs; a Joker beats them all"
            (change)="update({ deck: choiceOf(deck, $event) })"
          >
            @for (c of deck; track c.value) {
              <option [value]="c.value" [selected]="c.value === rules.deck">{{ c.label }}</option>
            }
          </select>
          <label for="initiative-shuffle">Shuffled</label>
          <select
            id="initiative-shuffle"
            title="When the cards dealt go back into the deck to be drawn again; a deck that runs out is always shuffled"
            (change)="update({ shuffle: choiceOf(shuffle, $event) })"
          >
            @for (c of shuffle; track c.value) {
              <option [value]="c.value" [selected]="c.value === rules.shuffle">
                {{ c.label }}
              </option>
            }
          </select>
          <label for="initiative-cards-drawn">Cards drawn</label>
          <input
            id="initiative-cards-drawn"
            type="text"
            class="formula"
            placeholder="1"
            [title]="
              'How many cards a PC/NPC draws, by its sheet; it keeps the best (at most ' +
              maxCardsDrawn +
              ')'
            "
            [maxLength]="maxFormula"
            [value]="rules.cardsDrawn"
            (input)="update({ cardsDrawn: valueOf($event) })"
          />
        }

        @if (rules.value === 'ROLL') {
          <label for="initiative-formula">Formula</label>
          <input
            id="initiative-formula"
            type="text"
            class="formula"
            placeholder="d20 + floor(($DEX - 10) / 2)"
            title="The value of a PC/NPC with a sheet"
            [maxLength]="maxFormula"
            [value]="rules.formula"
            (input)="update({ formula: valueOf($event) })"
          />
          <label for="initiative-without-sheet">Without a sheet</label>
          <input
            id="initiative-without-sheet"
            type="text"
            class="formula"
            placeholder="Typed"
            title="The value of a PC/NPC without a sheet, or whose sheet lacks what the formula reads; empty: its value is typed"
            [maxLength]="maxFormula"
            [value]="rules.withoutSheet"
            (input)="update({ withoutSheet: valueOf($event) })"
          />
        }

        <label for="initiative-when">Decided</label>
        <select
          id="initiative-when"
          title="Once at the start of the fight, or anew at the start of every round"
          (change)="update({ when: choiceOf(when, $event) })"
        >
          @for (c of when; track c.value) {
            <option [value]="c.value" [selected]="c.value === rules.when">{{ c.label }}</option>
          }
        </select>

        <label for="initiative-order">Order</label>
        <select
          id="initiative-order"
          title="Whether the highest value or the lowest (strike ranks) acts first"
          (change)="update({ order: choiceOf(order, $event) })"
        >
          @for (c of order; track c.value) {
            <option [value]="c.value" [selected]="c.value === rules.order">{{ c.label }}</option>
          }
        </select>

        <span class="label" id="initiative-ties">Ties</span>
        <div class="ties" role="group" aria-labelledby="initiative-ties">
          @for (tie of rules.ties; track $index; let i = $index) {
            <input
              type="text"
              class="formula"
              [attr.aria-label]="'Tie-breaker ' + (i + 1)"
              [placeholder]="i === 0 ? '$DEX' : ''"
              title="Worked out with the value; between equal values, the higher result goes first"
              [maxLength]="maxFormula"
              [value]="tie"
              (input)="setTie(i, valueOf($event))"
            />
          }
        </div>

        <label for="initiative-last-tie">Still tied</label>
        <select
          id="initiative-last-tie"
          title="Who goes first when the values and the tie-breakers are equal. A free entry, such as lair actions, loses a tie."
          (change)="update({ lastTie: choiceOf(lastTie, $event) })"
        >
          @for (c of lastTie; track c.value) {
            <option [value]="c.value" [selected]="c.value === rules.lastTie">{{ c.label }}</option>
          }
        </select>

        <label for="initiative-npcs-alike">Alike NPCs</label>
        <select
          id="initiative-npcs-alike"
          title="Whether NPCs called the same but for their number start a fight sharing one value and their turn; the GM can split them"
          (change)="update({ npcsAlike: choiceOf(npcsAlike, $event) })"
        >
          @for (c of npcsAlike; track c.value) {
            <option [value]="c.value" [selected]="c.value === rules.npcsAlike">
              {{ c.label }}
            </option>
          }
        </select>

        <label for="initiative-turns">Turns per round</label>
        <input
          id="initiative-turns"
          type="text"
          class="formula"
          placeholder="1"
          [title]="
            'How many turns a PC/NPC has a round, by its sheet, each with a value of its own (at most ' +
            maxTurns +
            ')'
          "
          [maxLength]="maxFormula"
          [value]="rules.turns"
          (input)="update({ turns: valueOf($event) })"
        />

        <label for="initiative-surprise">Surprised</label>
        <select
          id="initiative-surprise"
          title="What being surprised at the start of a fight does"
          (change)="update({ surprise: choiceOf(surprise, $event) })"
        >
          @for (c of surpriseChoices(); track c.value) {
            <option [value]="c.value" [selected]="c.value === rules.surprise">{{ c.label }}</option>
          }
        </select>

        @if (rules.surprise === 'OTHER_FORMULA') {
          <label for="initiative-surprised-formula">When surprised</label>
          <input
            id="initiative-surprised-formula"
            type="text"
            class="formula"
            placeholder="ndl(1, 2, 20) + floor(($DEX - 10) / 2)"
            title="The value of a surprised PC/NPC in the first round"
            [maxLength]="maxFormula"
            [value]="rules.surprisedFormula ?? ''"
            (input)="update({ surprisedFormula: valueOf($event) })"
          />
        }
      </div>

      <label
        class="option"
        [title]="
          rules.value === 'CARDS'
            ? 'Each player draws the cards of their PCs; when not, the server deals every PC too'
            : 'Each player rolls, or types what their own dice showed, for their PCs; when not, the server rolls every PC too'
        "
      >
        <input
          type="checkbox"
          [checked]="rules.playersRoll"
          (change)="update({ playersRoll: checkedOf($event) })"
        />
        {{
          rules.value === 'CARDS' ? 'Players draw for their own PCs' : 'Players roll their own PCs'
        }}
      </label>
      <label
        class="option"
        title="The players see the NPCs' places in the order, not their values; their rolls are hidden in the Dice log"
      >
        <input
          type="checkbox"
          [checked]="rules.npcValuesGmOnly"
          (change)="update({ npcValuesGmOnly: checkedOf($event) })"
        />
        NPC values for the GM only
      </label>
      <label
        class="option"
        title="After the last turn of a round, the next round starts at once; when not, the GM presses New round"
      >
        <input
          type="checkbox"
          [checked]="rules.roundStartsItself"
          (change)="update({ roundStartsItself: checkedOf($event) })"
        />
        The next round starts by itself
      </label>
      <label
        class="option"
        title="Rather than act, the PC/NPC whose turn it is swaps its value (or card) with one still to act after it, which then has the turn"
      >
        <input
          type="checkbox"
          [checked]="rules.swap"
          (change)="update({ swap: checkedOf($event) })"
        />
        Wait: on its turn an entry may swap its value with one still to act
      </label>
      @if (rules.value === 'CARDS' && rules.when === 'EVERY_ROUND') {
        <label
          class="option"
          title="Ticked during a round, a PC/NPC keeps its card for the next rather than drawing a new one (Dragonbane's Veteran)"
        >
          <input
            type="checkbox"
            [checked]="rules.keepCard"
            (change)="update({ keepCard: checkedOf($event) })"
          />
          A PC/NPC may keep its card for the next round
        </label>
      }
    }

    <app-save-bar
      [dirty]="dirty()"
      [saving]="saveRun.saving()"
      [saved]="saveRun.saved()"
      [problem]="problem()"
      [error]="saveRun.error()"
      (revert)="revert()"
      (save)="save()"
    ></app-save-bar>
  `,
  styles: `
    .track,
    .option {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      margin-bottom: 0.6rem;
      cursor: pointer;
    }
    .hint {
      margin: 0 0 var(--space-sm);
    }
    .fields {
      display: grid;
      grid-template-columns: max-content minmax(0, 1fr);
      align-items: center;
      gap: var(--space-sm) var(--space-md);
      margin-bottom: var(--space-md);
    }
    .fields > select {
      justify-self: start;
      max-width: 100%;
    }
    .label {
      color: inherit;
    }
    .field {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-xs) var(--space-sm);
    }
    .ties {
      display: flex;
      gap: var(--space-sm);
    }
    .ties .formula {
      flex: 1;
    }
    .formula {
      min-width: 0;
      font-family: var(--font-mono);
    }
    .aside {
      color: var(--muted);
      font-size: var(--text-sm);
    }
  `,
})
export class CampaignInitiativeEditor {
  private readonly board = inject(BoardStore);
  private readonly campaignCommands = inject(CampaignCommands);

  protected readonly presets = INITIATIVE_PRESETS;
  protected readonly maxFormula = MAX_INITIATIVE_FORMULA;
  protected readonly valueFrom = VALUE_FROM;
  protected readonly deck = DECK;
  protected readonly shuffle = SHUFFLE;
  protected readonly maxTurns = MAX_INITIATIVE_TURNS;
  protected readonly maxCardsDrawn = MAX_INITIATIVE_CARDS_DRAWN;
  protected readonly when = WHEN;
  protected readonly order = ORDER;
  protected readonly lastTie = LAST_TIE;
  protected readonly npcsAlike = NPCS_ALIKE;
  protected readonly surprise = SURPRISE;

  /** The rules as saved (null: initiative not used) and as edited. */
  private readonly initiative = new CampaignDraft<InitiativeDraft>(
    () => ({
      enabled: !!this.board.board()?.settings.initiative,
      rules: this.board.board()?.settings.initiative ?? DEFAULT_INITIATIVE,
    }),
    (stored) => ({ enabled: stored.enabled, rules: withTieFields(stored.rules) }),
  );
  /** What is being edited; starts again from the saved rules whenever those change. */
  protected readonly draft = this.initiative.draft;
  protected readonly dirty = this.initiative.dirty;
  protected readonly saveRun = new SaveRun();

  /** What surprise may do: another formula only when the values are rolled by one, not drawn. */
  protected readonly surpriseChoices = computed(() =>
    this.draft().rules.value === 'CARDS'
      ? this.surprise.filter((c) => c.value !== 'OTHER_FORMULA')
      : this.surprise,
  );

  /** The preset the rules being edited are, or null (Custom). */
  protected readonly preset = computed(() => presetOf(cleaned(this.draft().rules)));

  /** Why the draft cannot be saved, or null. */
  protected readonly problem = computed(() => {
    const { enabled, rules } = this.draft();
    if (!enabled) {
      return null;
    }
    if (rules.value === 'ROLL' && !rules.formula.trim()) {
      return 'Give the formula the values are rolled with.';
    }
    if (rules.surprise === 'OTHER_FORMULA' && !rules.surprisedFormula?.trim()) {
      return 'Give the formula of the surprised, or choose what else surprise does.';
    }
    return null;
  });

  /** Changes the rules; drawn values have no surprised formula, so surprise then does nothing. */
  protected update(change: Partial<InitiativeRules>): void {
    this.draft.update((d) => {
      const rules = { ...d.rules, ...change };
      if (rules.value === 'CARDS' && rules.surprise === 'OTHER_FORMULA') {
        rules.surprise = 'NOTHING';
      }
      return { ...d, rules };
    });
    this.saveRun.error.set(null);
  }

  protected setTie(index: number, text: string): void {
    this.update({ ties: this.draft().rules.ties.map((t, i) => (i === index ? text : t)) });
  }

  /** Fills in every setting as the preset has them; Custom (empty) leaves them as they are. */
  protected applyPreset(id: string): void {
    const preset = INITIATIVE_PRESETS.find((p) => p.id === id);
    if (preset) {
      this.draft.update((d) => ({ ...d, rules: withTieFields(preset.rules) }));
      this.saveRun.error.set(null);
    }
  }

  /** The choice a select was set to, among those it offers. */
  protected choiceOf<T extends string>(choices: readonly Choice<T>[], event: Event): T {
    const value = valueOf(event);
    return (choices.find((c) => c.value === value) ?? choices[0]).value;
  }

  protected revert(): void {
    this.initiative.revert();
    this.saveRun.error.set(null);
  }

  protected async save(): Promise<void> {
    const { enabled, rules } = this.draft();
    await this.saveRun.run(
      () => this.campaignCommands.saveInitiative(enabled ? cleaned(rules) : null),
      'Could not save the initiative.',
    );
  }

  protected readonly checkedOf = checkedOf;
  protected readonly valueOf = valueOf;
}
