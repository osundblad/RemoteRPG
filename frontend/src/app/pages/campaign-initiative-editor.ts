import { Component, computed, inject } from '@angular/core';
import { BoardStore } from '../core/board.store';
import { CampaignCommands } from '../core/commands/campaign-commands';
import { DEFAULT_INITIATIVE, INITIATIVE_PRESETS, presetOf } from '../core/initiative-presets';
import {
  InitiativeLastTie,
  InitiativeNpcsAlike,
  InitiativeOrder,
  InitiativeRules,
  InitiativeSurprise,
  InitiativeValueFrom,
  InitiativeWhen,
} from '../core/models';
import { MAX_INITIATIVE_FORMULA, MAX_INITIATIVE_TIES } from '../core/rules-limits';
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

/** What a saved draft sends: the formulas trimmed, the empty tie-breakers left out. */
function cleaned(rules: InitiativeRules): InitiativeRules {
  const surprised = rules.surprisedFormula?.trim();
  return {
    ...rules,
    formula: rules.formula.trim(),
    withoutSheet: rules.withoutSheet.trim(),
    ties: rules.ties.map((t) => t.trim()).filter(Boolean),
    surprisedFormula: rules.surprise === 'OTHER_FORMULA' && surprised ? surprised : null,
  };
}

/**
 * GM: whether the campaign uses initiative, and how its fights decide who acts when: a preset of a game fills in
 * every setting, each of which can then be changed. Edited as a draft and saved for the whole campaign; the server
 * checks the formulas against the campaign's stats, attributes and derived values.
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

        <label for="initiative-surprise">Surprised</label>
        <select
          id="initiative-surprise"
          title="What being surprised at the start of a fight does"
          (change)="update({ surprise: choiceOf(surprise, $event) })"
        >
          @for (c of surprise; track c.value) {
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
        title="Each player rolls, or types what their own dice showed, for their PCs; when not, the server rolls every PC too"
      >
        <input
          type="checkbox"
          [checked]="rules.playersRoll"
          (change)="update({ playersRoll: checkedOf($event) })"
        />
        Players roll their own PCs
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

  protected update(change: Partial<InitiativeRules>): void {
    this.draft.update((d) => ({ ...d, rules: { ...d.rules, ...change } }));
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
