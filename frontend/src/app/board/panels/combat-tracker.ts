import {
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import {
  cardName,
  controls,
  deckCards,
  entryName,
  nextEntry,
  roundText,
  shownEntries,
  turnNumbers,
  waiting,
} from '../../core/combat';
import { CombatCommands } from '../../core/commands/combat-commands';
import { Combat, CombatEntry, CombatLogLine, InitiativeRules, Token } from '../../core/models';
import { BoardActions } from '../../pages/board/board-actions';
import { ClickOnce } from '../../ui/click-once';
import { ConfirmService } from '../../ui/confirm';
import { checkedOf, valueOf } from '../../ui/dom-events';
import { Icon } from '../../ui/icon';
import { SteadyDoubleClick } from '../../ui/steady-double-click';

/** An entry as the tracker shows it, with its name and what the viewer may do with it. */
interface Row {
  entry: CombatEntry;
  name: string;
  current: boolean;
  next: boolean;
  /** The viewer controls it: their own PCs, or the GM any. */
  mine: boolean;
  /** Its tokens, for selecting the first. */
  tokens: Token[];
  /** Every player of its tokens said they are away for a moment (false for the GM's own). */
  away: boolean;
}

/**
 * The fight on the shown map, at the top of the PC/NPC list: the round, whose turn it is and the order. While the values
 * are gathered it says whom it waits for; a player rolls, or types, their own PCs' values, and the GM rolls for the
 * rest or starts the round. While it runs, Next (the GM, or the player whose turn it is: End turn) passes the turn on,
 * and the GM goes back with Previous and starts the next round once this one is over. The entry whose turn it is is
 * ringed, the next one marked; those that acted are dimmed, those passed over (in a state that keeps them from acting)
 * crossed out. Whose turn it is may hold its action; held entries wait under the order until they act, interrupting
 * the turn under way or after it. The GM drags entries into another order (or moves them with their menu), types
 * values, groups an entry with the next, splits a group and takes entries out, adds PCs/NPCs or free entries, and ends
 * the fight.
 * <p>
 * When the values are drawn from cards, each shows its card; the GM deals the rest, sees the cards left, and chooses an
 * entry's card in its menu. Whose turn it is may wait, when the rules let it: it swaps with one still to act after it,
 * which then has the turn. An entry may keep its card for the next round, when the rules let it. A PC/NPC with more
 * than one turn a round has an entry for each, numbered.
 */
@Component({
  selector: 'app-combat-tracker',
  imports: [SteadyDoubleClick, ClickOnce, Icon],
  host: { '[class.cards]': 'cards()' },
  template: `
    <div class="head" role="group" aria-label="Fight">
      <span class="round" aria-live="polite">{{ heading() }}</span>
      @if (isGm()) {
        <span class="controls">
          @if (combat().stage === 'GATHERING') {
            @if (round() > 1) {
              <button
                type="button"
                class="icon step"
                aria-label="Previous turn"
                title="Back to the last turn of the round before (Shift+N)"
                (click)="commands.previous()"
              >
                <app-icon name="back" [size]="14" />
              </button>
            }
            @if (rules()?.value !== 'TYPED') {
              <button
                type="button"
                class="small"
                appClickOnce
                [title]="
                  cards()
                    ? 'Deal a card to every PC and NPC that has none yet'
                    : 'Roll for every PC and NPC that has no value yet'
                "
                [disabled]="!toRoll()"
                (click)="commands.rollTheRest()"
              >
                {{ cards() ? 'Deal the rest' : 'Roll the rest' }}
              </button>
            }
            <button
              type="button"
              class="small"
              title="Start the round now: those without a value go last"
              (click)="commands.begin()"
            >
              Start round
            </button>
          } @else {
            <button
              type="button"
              class="icon step"
              aria-label="Previous turn"
              title="Back to the previous turn, putting back what it counted down (Shift+N)"
              (click)="commands.previous()"
            >
              <app-icon name="back" [size]="14" />
            </button>
            @if (combat().stage === 'ROUND_OVER') {
              <button
                type="button"
                class="small primary"
                title="Start the next round: the states count down, and nobody has acted yet"
                (click)="commands.newRound()"
              >
                New round
              </button>
            } @else {
              <button
                type="button"
                class="small primary"
                title="End this turn and pass it on (N)"
                (click)="endTurn()"
              >
                Next
              </button>
            }
          }
          <button
            type="button"
            class="icon"
            aria-label="End fight"
            title="End the fight: the map keeps its turns"
            (click)="endFight()"
          >
            <app-icon name="close" [size]="14" />
          </button>
        </span>
      } @else if (myTurn()) {
        <button
          type="button"
          class="small primary end-turn"
          title="End your turn and pass it on (N)"
          (click)="endTurn()"
        >
          End turn
        </button>
      }
    </div>

    @if (gmTurn()) {
      <p class="hint">The GM's turn.</p>
    }
    @if (isGm() && waitingFor().length) {
      <p class="hint waiting">Waiting for: {{ waitingFor().join(', ') }}</p>
    }
    @if (isGm() && combat().cardsLeft !== null) {
      <p class="hint cards-left">
        {{ combat().cardsLeft === 1 ? '1 card' : combat().cardsLeft + ' cards' }} left in the deck
      </p>
    }

    <ol
      class="plain-list entries"
      aria-label="Turn order"
      (dragover)="allowDrop($event)"
      (drop)="dropAt($event, null)"
    >
      @for (row of order(); track row.entry.id) {
        <li
          class="entry"
          [class.current]="row.current"
          [class.next]="row.next"
          [class.acted]="row.entry.acted && !row.entry.passed"
          [class.passed]="row.entry.passed"
          [class.dragged]="dragged() === row.entry.id"
          [attr.aria-current]="row.current ? 'step' : null"
          [attr.draggable]="isGm() ? 'true' : null"
          (dragstart)="dragStart($event, row.entry.id)"
          (dragend)="dragged.set(null)"
          (dragover)="allowDrop($event)"
          (drop)="dropAt($event, row.entry.id)"
        >
          @if (isGm()) {
            <span class="grip" aria-hidden="true"><app-icon name="grip" [size]="12" /></span>
          }
          @if (editing() === row.entry.id) {
            <input
              class="value-field"
              type="number"
              step="1"
              [attr.aria-label]="'Value of ' + row.name"
              [value]="row.entry.value ?? ''"
              (keydown.enter)="typed(row.entry, $event)"
              (keydown.escape)="editing.set(null)"
              (blur)="typed(row.entry, $event)"
            />
          } @else if (isGm() || typesOwn(row)) {
            <button
              type="button"
              class="value"
              [attr.aria-label]="'Value of ' + row.name + ': ' + valueText(row.entry)"
              [title]="isGm() ? 'Type the value' : 'Type what your dice showed'"
              (click)="editing.set(row.entry.id)"
            >
              {{ valueText(row.entry) }}
            </button>
          } @else {
            <span class="value" [title]="row.entry.valueHidden ? 'The GM keeps this value' : ''">{{
              valueText(row.entry)
            }}</span>
          }
          <button
            type="button"
            class="pick ellipsis"
            [title]="rowTitle(row)"
            (click)="select(row)"
            (appSteadyDoubleClick)="center(row)"
          >
            @if (row.entry.label !== null) {
              <app-icon name="clock" [size]="12" />
            }
            {{ row.name }}
            @if (row.entry.hidden) {
              <app-icon name="eye-off" [size]="12" />
            }
            @if (row.away) {
              <app-icon class="away" name="moon" [size]="12" />
              <span class="sr-only">(away)</span>
            }
          </button>
          @if (isGm() && row.entry.problem) {
            <span
              class="problem"
              role="img"
              [attr.aria-label]="row.entry.problem"
              [title]="row.entry.problem"
              >!</span
            >
          }
          @if (rollsOwn(row)) {
            <button
              type="button"
              class="small roll"
              appClickOnce
              [attr.aria-label]="(cards() ? 'Draw a card for ' : 'Roll initiative for ') + row.name"
              [title]="
                cards()
                  ? 'Draw your card'
                  : 'Roll your initiative, or click the value to type what your own dice showed'
              "
              (click)="commands.roll([row.entry.id])"
            >
              <app-icon name="dice" [size]="14" />
            </button>
          }
          @if (keeps(row)) {
            <label class="keep" title="Keep this card for the next round rather than draw one">
              <input
                type="checkbox"
                [checked]="row.entry.keepCard"
                (change)="commands.keepCard(row.entry.id, checkedOf($event))"
              />
              Keep
            </label>
          }
          @if (row.current && row.mine) {
            @if (rules()?.swap) {
              <button
                type="button"
                class="small wait"
                title="Wait: swap with one still to act after you, who then acts"
                [attr.aria-expanded]="swapping() === row.entry.id"
                [disabled]="!swapTargets().length"
                (click)="swapping.set(swapping() === row.entry.id ? null : row.entry.id)"
              >
                Wait
              </button>
            }
            <button
              type="button"
              class="small hold"
              title="Hold your action: act later this round, when you choose (H)"
              (click)="commands.hold(row.entry.id)"
            >
              Hold
            </button>
          }
          @if (isGm()) {
            <button
              type="button"
              class="icon more"
              [attr.aria-label]="'More for ' + row.name"
              [attr.aria-expanded]="menuOf() === row.entry.id"
              title="Move, act now, split or take out of the fight"
              (click)="menuOf.set(menuOf() === row.entry.id ? null : row.entry.id)"
            >
              <app-icon name="chevron-down" [size]="12" />
            </button>
          }
        </li>
        @if (row.current && swapping() === row.entry.id) {
          <li class="menu swap" role="group" aria-label="Swap with">
            <span class="hint">Swap with:</span>
            @for (target of swapTargets(); track target.entry.id) {
              <button type="button" class="small" (click)="swap(row, target)">
                {{ target.name }}
              </button>
            }
          </li>
        }
        @if (menuOf() === row.entry.id) {
          <li class="menu" role="group" [attr.aria-label]="'For ' + row.name">
            <button type="button" class="small" [disabled]="$first" (click)="moveUp(row)">
              Up
            </button>
            <button type="button" class="small" [disabled]="$last" (click)="moveDown(row)">
              Down
            </button>
            @if (!row.current && combat().stage !== 'GATHERING') {
              <button
                type="button"
                class="small"
                title="Act now, interrupting the turn under way"
                (click)="actNow(row.entry, false)"
              >
                Act now
              </button>
            }
            @if (groupable(row); as below) {
              <button
                type="button"
                class="small"
                [title]="'Share this value and turn with ' + below.name"
                (click)="group(row, below)"
              >
                Group with next
              </button>
            }
            @if (row.entry.tokenIds.length > 1 && !row.entry.extraOf) {
              <button
                type="button"
                class="small"
                title="Give the last of the group a place of its own, with the same value"
                (click)="split(row)"
              >
                Split
              </button>
            }
            @if (deck(); as deck) {
              <select
                class="small choose-card"
                [attr.aria-label]="'Card of ' + row.name"
                title="Give it this card: who holds it gets this one's in exchange"
                (change)="chooseCard(row, $event)"
              >
                <option value="" selected>Card…</option>
                @for (card of deckCards(deck); track card) {
                  <option [value]="card">{{ cardName(deck, card) }}</option>
                }
              </select>
            }
            <button type="button" class="small" (click)="remove(row.entry)">Take out</button>
          </li>
        }
      }
    </ol>

    @if (held().length) {
      <div class="held" role="group" aria-label="Held">
        <span class="held-title">Held</span>
        @for (row of held(); track row.entry.id) {
          <div class="held-row">
            <button type="button" class="pick ellipsis" (click)="select(row)">
              {{ row.name }}
            </button>
            @if (row.mine) {
              <button
                type="button"
                class="small"
                title="Act now, interrupting the turn under way"
                (click)="actNow(row.entry, false)"
              >
                Now
              </button>
              <button
                type="button"
                class="small"
                title="Act once the turn under way is over"
                (click)="actNow(row.entry, true)"
              >
                After this turn
              </button>
            }
          </div>
        }
      </div>
    }

    <div class="foot">
      @if (isGm()) {
        <button type="button" class="small add" (click)="addRequested.emit()">
          + Add to fight
        </button>
      }
      @if (log().length) {
        <button
          type="button"
          class="small log-toggle"
          [attr.aria-expanded]="logShown()"
          title="What happened in the fight: rounds, turns, holds, waits and states that ran out. Kept in Past sessions after the fight."
          (click)="logShown.set(!logShown())"
        >
          Log
        </button>
      }
    </div>
    @if (logShown() && log().length) {
      <ol #logList class="plain-list log" aria-label="Fight log">
        @for (line of logLines(); track $index) {
          <!-- The round said once, on its first line; a line between the rounds -->
          <li [class.new-round]="line.startsRound && !$first">
            <span class="log-round">{{ line.startsRound ? 'R' + line.round : '' }}</span>
            {{ line.text }}
          </li>
        }
      </ol>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      font-size: var(--text-sm);
    }
    .head {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
    }
    .round {
      font-weight: 600;
    }
    .controls,
    .end-turn {
      margin-left: auto;
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
    }
    .hint {
      margin: 0;
      color: var(--muted);
      font-size: var(--text-xs);
    }
    .entries {
      display: flex;
      flex-direction: column;
      max-height: 16rem;
      overflow-y: auto;
    }
    .entry {
      display: flex;
      align-items: center;
      gap: var(--space-2xs);
      padding: 1px var(--space-xs);
      border: 1px solid transparent;
      border-radius: var(--radius-sm);
    }
    .entry:hover {
      background: var(--tint-hover);
    }
    /* The ring of the board's token whose turn it is, in the same gold. */
    .entry.current {
      border-color: #ffc83d;
      background: color-mix(in srgb, #ffc83d 15%, transparent);
    }
    .entry.next {
      border-color: color-mix(in srgb, #ffc83d 40%, transparent);
    }
    .entry.acted .pick,
    .entry.acted .value {
      opacity: 0.5;
    }
    .entry.passed .pick {
      opacity: 0.5;
      text-decoration: line-through;
    }
    .entry.dragged {
      opacity: 0.4;
    }
    .grip {
      display: inline-flex;
      color: var(--muted);
      cursor: grab;
    }
    .value,
    .value-field {
      flex: none;
      width: 2.6rem;
      text-align: center;
      font-variant-numeric: tabular-nums;
      font-weight: 600;
    }
    /* Cards are written "10♥" or "Joker": wider than most numbers. */
    :host(.cards) .value,
    :host(.cards) .value-field {
      width: 3.2rem;
    }
    .keep {
      flex: none;
      display: inline-flex;
      align-items: center;
      gap: var(--space-2xs);
      color: var(--muted);
      font-size: var(--text-xs);
    }
    .choose-card {
      max-width: 6rem;
    }
    button.value {
      padding: 0;
      background: none;
      border-color: transparent;
    }
    button.value:hover {
      border-color: var(--border-strong);
    }
    .value-field {
      padding: 0 var(--space-2xs);
    }
    .pick {
      flex: 1 1 auto;
      min-width: 0;
      display: inline-flex;
      align-items: center;
      gap: var(--space-2xs);
      padding: var(--space-2xs) var(--space-xs);
      background: none;
      border: none;
      color: inherit;
      text-align: left;
    }
    /* Its players said they are away: quiet, as in the People box. */
    .pick .away {
      flex: none;
      color: var(--muted);
    }
    .problem {
      flex: none;
      color: var(--error-strong);
      font-weight: 700;
      padding: 0 var(--space-2xs);
    }
    .more {
      flex: none;
      color: var(--muted);
    }
    .menu {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-xs);
      padding: var(--space-2xs) var(--space-xs) var(--space-xs) 1.6rem;
    }
    .held {
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs);
      padding-top: var(--space-xs);
      border-top: 1px solid var(--border);
    }
    .held-title {
      color: var(--muted);
      font-size: var(--text-xs);
    }
    .held-row {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
    }
    .foot {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
    }
    .log-toggle {
      margin-left: auto;
    }
    .log {
      padding: var(--space-xs);
      max-height: 10rem;
      overflow-y: auto;
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      color: var(--muted);
      font-size: var(--text-xs);
    }
    .log li.new-round {
      margin-top: var(--space-2xs);
      padding-top: var(--space-2xs);
      border-top: 1px solid var(--border);
    }
    .log-round {
      display: inline-block;
      min-width: 2rem;
      font-variant-numeric: tabular-nums;
    }
  `,
})
export class CombatTracker {
  /** The fight on the shown map. */
  readonly combat = input.required<Combat>();
  /** The round: the map's turn. */
  readonly round = input(1);
  /** The tokens on the map the viewer has. */
  readonly tokens = input.required<readonly Token[]>();
  readonly selfId = input<string | null>(null);
  readonly isGm = input(false);
  /** The campaign's initiative rules; null once the campaign no longer uses initiative. */
  readonly rules = input<InitiativeRules | null>(null);
  /** The fight's log, oldest first. */
  readonly log = input<readonly CombatLogLine[]>([]);
  /** The log's lines, each saying whether it is the first of its round. */
  protected readonly logLines = computed(() =>
    this.log().map((line, i, all) => ({
      ...line,
      startsRound: i === 0 || all[i - 1].round !== line.round,
    })),
  );
  /** The GM's + Add to fight. */
  readonly addRequested = output();

  protected readonly commands = inject(CombatCommands);
  private readonly actions = inject(BoardActions);
  private readonly confirm = inject(ConfirmService);

  /** Whether the fight's log is open, its newest line in sight. */
  protected readonly logShown = signal(false);
  private readonly logList = viewChild<ElementRef<HTMLElement>>('logList');

  /** The entry whose value field is open. */
  protected readonly editing = signal<string | null>(null);
  /** The entry whose menu is open (GM). */
  protected readonly menuOf = signal<string | null>(null);
  /** The entry being dragged (GM). */
  protected readonly dragged = signal<string | null>(null);
  /** The entry whose turn it is while it chooses whom to swap with (Wait); null else. */
  protected readonly swapping = signal<string | null>(null);

  /** Whether the values are drawn from cards. */
  protected readonly cards = computed(() => this.rules()?.value === 'CARDS');
  /** The deck the cards are drawn from, for the GM's choice of a card; null without cards. */
  protected readonly deck = computed(() =>
    this.cards() && this.isGm() ? (this.rules()?.deck ?? null) : null,
  );
  protected readonly deckCards = deckCards;
  protected readonly cardName = cardName;
  protected readonly checkedOf = checkedOf;

  protected readonly heading = computed(() => roundText(this.combat(), this.round()));

  constructor() {
    // The newest line in sight, as it comes, while the log is open.
    afterRenderEffect(() => {
      this.log();
      const list = this.logList()?.nativeElement;
      if (list) {
        list.scrollTop = list.scrollHeight;
      }
    });
  }

  private readonly rows = computed<Row[]>(() => {
    const combat = this.combat();
    const tokens = this.tokens();
    const byId = new Map(tokens.map((t) => [t.id, t]));
    const current = combat.current;
    const next = nextEntry(combat)?.id ?? null;
    const shown = shownEntries(combat, tokens);
    const turns = turnNumbers(shown);
    const away = this.actions.away();
    return shown.map((entry) => {
      const entryTokens = entry.tokenIds.map((id) => byId.get(id)).filter((t): t is Token => !!t);
      const players = new Set(
        entryTokens.map((t) => t.ownerParticipantId).filter((o): o is string => !!o),
      );
      return {
        entry,
        name: turns.has(entry.id)
          ? `${entryName(entry, tokens)} (turn ${turns.get(entry.id)})`
          : entryName(entry, tokens),
        current: entry.id === current,
        next: entry.id === next,
        mine: this.isGm() || controls(entry, tokens, this.selfId()),
        tokens: entryTokens,
        away: players.size > 0 && [...players].every((id) => away.has(id)),
      };
    });
  });

  /**
   * Whether it is a turn the viewer may not know of: a player's while an NPC they have not got (hidden, or out of
   * sight) has its turn, or a free entry hidden from them.
   */
  protected readonly gmTurn = computed(
    () => this.combat().stage === 'RUNNING' && !this.rows().some((r) => r.current),
  );

  /** The order, without the held entries, which wait under it. */
  protected readonly order = computed(() => this.rows().filter((r) => !r.entry.held));
  protected readonly held = computed(() => this.rows().filter((r) => r.entry.held));

  /** Whether it is the viewer's own turn (a player's). */
  protected readonly myTurn = computed(() =>
    this.rows().some((r) => r.current && !this.isGm() && r.mine),
  );

  /** The entries of PCs/NPCs still without a value, while the values are gathered. */
  private readonly unvalued = computed(() =>
    this.combat().stage === 'GATHERING'
      ? this.rows().filter((r) => r.entry.tokenIds.length && r.entry.value === null)
      : [],
  );
  protected readonly toRoll = computed(() => this.unvalued().length > 0);

  /** GM: whose values the round waits for, by the players who control them, or the entries' names. */
  protected readonly waitingFor = computed(() =>
    this.unvalued().map((r) => {
      const owners = new Set(r.tokens.map((t) => t.ownerParticipantId).filter((o) => !!o));
      return owners.size ? r.name : `${r.name} (GM)`;
    }),
  );

  /**
   * The entries whose turn it is may swap with, when it waits: those still to act after it that have not waited
   * this round and have a value.
   */
  protected readonly swapTargets = computed(() => {
    const order = this.order();
    const at = order.findIndex((r) => r.current);
    return at < 0
      ? []
      : order
          .slice(at + 1)
          .filter((r) => waiting(r.entry) && !r.entry.waited && r.entry.value !== null);
  });

  /** Whether a player's own PC is still to get its value while gathering: rolled, drawn or (not cards) typed. */
  private ownToGet(row: Row): boolean {
    return (
      !this.isGm() &&
      row.mine &&
      this.combat().stage === 'GATHERING' &&
      row.entry.value === null &&
      this.rules()?.playersRoll !== false
    );
  }

  /** Whether a player may type their own PC's value: while gathering, when it has none yet; cards are drawn. */
  protected typesOwn(row: Row): boolean {
    return this.ownToGet(row) && !this.cards();
  }

  /** Whether a player may roll their own PC's value, or draw its card. */
  protected rollsOwn(row: Row): boolean {
    return this.ownToGet(row) && this.rules()?.value !== 'TYPED';
  }

  /** Whether the viewer may tick that an entry keeps its card for the next round. */
  protected keeps(row: Row): boolean {
    const rules = this.rules();
    return (
      !!rules &&
      rules.value === 'CARDS' &&
      rules.keepCard &&
      rules.when === 'EVERY_ROUND' &&
      row.mine &&
      row.entry.card !== null &&
      this.combat().stage !== 'GATHERING'
    );
  }

  protected valueText(entry: CombatEntry): string {
    const deck = this.rules()?.deck;
    if (entry.card !== null && deck && this.cards()) {
      return cardName(deck, entry.card);
    }
    if (entry.value !== null) {
      return String(entry.value);
    }
    return entry.valueHidden ? '?' : '–';
  }

  /** Whose turn it is waits: it swaps with the target, who then has the turn. */
  protected swap(row: Row, target: Row): void {
    this.swapping.set(null);
    this.commands.swap(row.entry.id, target.entry.id);
  }

  /** GM: gives the entry the card chosen in its menu. */
  protected chooseCard(row: Row, event: Event): void {
    const card = Number(valueOf(event));
    if (Number.isInteger(card) && card > 0) {
      this.menuOf.set(null);
      this.commands.chooseCard(row.entry.id, card);
    }
  }

  protected rowTitle(row: Row): string {
    const parts = [row.name];
    if (row.entry.passed) {
      parts.push('passed over: it may not act');
    } else if (row.entry.acted) {
      parts.push('has acted');
    }
    if (row.entry.surprised) {
      parts.push('surprised');
    }
    if (row.away) {
      parts.push('player away for a moment');
    }
    return parts.join(', ');
  }

  /** Ends the turn under way: the GM's Next, a player's End turn. */
  protected endTurn(): void {
    this.commands.next(this.combat().current);
  }

  protected async endFight(): Promise<void> {
    const end = await this.confirm.ask({
      heading: 'End the fight?',
      message: 'The order and whose turn it is are gone. The map keeps its turns.',
      confirmLabel: 'End fight',
    });
    if (end) {
      this.commands.end();
    }
  }

  protected typed(entry: CombatEntry, event: Event): void {
    if (this.editing() !== entry.id) {
      return;
    }
    this.editing.set(null);
    const text = valueOf(event).trim();
    if (text === '' && !this.isGm()) {
      return;
    }
    const value = text === '' ? null : Math.trunc(Number(text));
    if (value !== null && !Number.isFinite(value)) {
      return;
    }
    if (value !== entry.value) {
      this.commands.setValue(entry.id, value);
    }
  }

  protected select(row: Row): void {
    const token = row.tokens[0];
    if (token) {
      this.actions.pickToken(token);
    }
  }

  protected center(row: Row): void {
    const token = row.tokens[0];
    if (token) {
      this.actions.centerToken(token);
    }
  }

  protected actNow(entry: CombatEntry, after: boolean): void {
    this.menuOf.set(null);
    this.commands.actNow(entry.id, after);
  }

  /**
   * The entry under a GM's entry of PCs/NPCs that it can be grouped with: one of PCs/NPCs too; an extra turn goes with
   * its PC/NPC's own entry, so neither may be one.
   */
  protected groupable(row: Row): Row | null {
    const order = this.order();
    const below = order[order.indexOf(row) + 1];
    return row.entry.tokenIds.length &&
      !row.entry.extraOf &&
      below?.entry.tokenIds.length &&
      !below.entry.extraOf
      ? below
      : null;
  }

  /** Puts the PCs/NPCs of the entry below in this one, with its value. */
  protected group(row: Row, below: Row): void {
    this.menuOf.set(null);
    this.commands.group([row.entry.id, below.entry.id]);
  }

  protected split(row: Row): void {
    this.menuOf.set(null);
    this.commands.split(row.entry.id, [row.entry.tokenIds[row.entry.tokenIds.length - 1]]);
  }

  protected remove(entry: CombatEntry): void {
    this.menuOf.set(null);
    this.commands.remove(entry.id);
  }

  protected moveUp(row: Row): void {
    const order = this.order();
    const index = order.indexOf(row);
    if (index > 0) {
      this.commands.move(row.entry.id, order[index - 1].entry.id);
    }
  }

  protected moveDown(row: Row): void {
    const order = this.order();
    const index = order.indexOf(row);
    if (index >= 0 && index < order.length - 1) {
      this.commands.move(row.entry.id, order[index + 2]?.entry.id ?? null);
    }
  }

  protected dragStart(event: DragEvent, entryId: string): void {
    if (!this.isGm()) {
      return;
    }
    this.dragged.set(entryId);
    event.dataTransfer?.setData('text/plain', entryId);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
    }
  }

  protected allowDrop(event: DragEvent): void {
    if (this.dragged()) {
      event.preventDefault();
    }
  }

  /** Drops the dragged entry before the entry {@code before}, or at the end. */
  protected dropAt(event: DragEvent, before: string | null): void {
    const dragged = this.dragged();
    if (!dragged) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.dragged.set(null);
    if (dragged !== before) {
      this.commands.move(dragged, before);
    }
  }
}
