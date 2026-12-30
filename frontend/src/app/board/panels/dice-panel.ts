import {
  afterNextRender,
  afterRenderEffect,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Roll, RolledPart, RolledTerm, RollResult } from '../../core/models';
import { holdsEmoji } from '../../core/emoji';
import { keyLabel, MAX_CUSTOM_DICE, SettingsService } from '../../core/settings.service';
import { BoardActions } from '../../pages/board/board-actions';
import { Icon } from '../../ui/icon';
import { NoticeService } from '../../ui/notices';
import { cardDrawn, continuedRolls, MAX_ROLLS, outcomeOf } from '../../core/rolls';
import { ClickOnce } from '../../ui/click-once';
import { logDividers, rolledWhen } from '../../core/log-times';
import { clockTime, VIEWER_CLOCK } from '../../core/session-times';
import { AdminMark } from '../admin-mark';
import { DescriptionTip } from '../description-tip';
import { TableRoller } from './table-roller';
import { isTyping } from '../typing';
import { checkedOf, valueOf } from '../../ui/dom-events';
import { LimitsService } from '../../core/limits';

/** The dice offered with one click. */
export const QUICK_DICE: readonly number[] = [4, 6, 8, 10, 12, 20, 100];

/**
 * The dice log and roller: everybody's rolls, oldest first, and a field for dice like "2d6+1" with buttons for the
 * common dice. A hidden roll is seen only by the game master and the roller. The GM also rolls their random tables
 * here (see {@link TableRoller}).
 */
@Component({
  selector: 'app-dice-panel',
  imports: [Icon, DescriptionTip, TableRoller, NgTemplateOutlet, AdminMark, ClickOnce],
  host: {
    '[class.compact]': 'compact()',
    '[class.folded]': 'folded()',
    '[class.empty]': '!rolls().length',
    '(document:keydown)': 'onKeydown($event)',
    '(document:keyup)': 'onKeyup($event)',
    '(window:blur)': 'onBlur()',
  },
  template: `
    <!--
      What came up: a die dropped is struck out, a die that succeeded stands out, and many dice added up are their
      sum, which a click opens. The key tells the result from every other in the log.
    -->
    <ng-template #pieces let-pieces let-key="key">
      @for (piece of pieces; track $index) {
        @if (piece.dice) {
          @let open = opened().has(key + '/' + $index);
          <button
            type="button"
            class="many"
            [attr.aria-expanded]="open"
            [title]="open ? 'Hide the dice' : 'Show each die'"
            (click)="toggleDice(key + '/' + $index, $event)"
          >
            {{ piece.text }}
          </button>
          @if (open) {
            <span class="each">{{ ' ' + piece.dice }}</span>
          }
        } @else {
          <span [class]="piece.mark ?? ''" [attr.title]="markTitle(piece)">{{ piece.text }}</span>
        }
      }
    </ng-template>
    <ol #log class="plain-list log" aria-label="Rolls" aria-live="polite" (scroll)="onLogScroll()">
      @if (rolls().length >= maxRolls) {
        <li class="older">
          <button
            type="button"
            class="link"
            title="Past sessions: their rolls, fights and recaps"
            (click)="pastSessions.emit()"
          >
            Older rolls are in Past sessions
          </button>
        </li>
      }
      @for (roll of rolls(); track roll.id) {
        @if (dividers().get(roll.id); as divider) {
          <li class="divider" role="separator" [attr.aria-label]="divider">
            <span>{{ divider }}</span>
          </li>
        }
        <li
          class="roll"
          [class.mine]="roll.participantId === selfId()"
          [class.fresh]="fresh().has(roll.id)"
          [class.continued]="continued().has(roll.id)"
          (animationend)="landed($event, roll.id)"
        >
          <!-- Under the heading of the roll before it, its own is read out all the same. -->
          <div class="who" [class.sr-only]="continued().has(roll.id)">
            @if (roll.note) {
              <span
                class="note"
                [class.undone]="roll.undone"
                [attr.aria-label]="roll.undone ? 'Taken back: ' + roll.note : null"
                >{{ roll.note }}</span
              >
              <span class="by">{{ roll.participantId === selfId() ? 'you' : roll.name }}</span>
              @if (roll.admin) {
                <app-admin-mark />
              }
            } @else {
              <span class="name">{{
                roll.participantId === selfId() && !roll.tokenId ? 'You' : roll.name
              }}</span>
              @if (roll.admin) {
                <app-admin-mark />
              }
              @if (roll.label) {
                <span class="label">{{ roll.label }}:</span>
              }
              <span class="notation">{{ roll.notation }}</span>
            }
            <time
              #clock
              class="time"
              [attr.datetime]="roll.at"
              [attr.aria-label]="'Rolled at ' + fullTimeOf(roll)"
              >{{ timeOf(roll) }}
              <app-description-tip compact [anchor]="clock" [description]="fullTimeOf(roll)" />
            </time>
            @if (roll.preview) {
              <span
                class="hidden-mark preview-mark"
                title="Rolled in the player view: only game masters see it"
                >Player view</span
              >
            } @else if (roll.hidden && isGm()) {
              <button
                type="button"
                class="icon hidden-mark reveal"
                title="Hidden from players: click to show it to them"
                aria-label="Show to players"
                (click)="actions.revealRoll(roll.id)"
              >
                <app-icon name="eye-off" [size]="14" />
              </button>
            } @else if (roll.hidden) {
              <app-icon
                name="eye-off"
                class="hidden-mark"
                [attr.title]="hiddenTitle()"
                [attr.aria-label]="hiddenTitle()"
              />
            }
          </div>
          @if (roll.note) {
            <!-- A line that is no roll has no results; a rest's names its PCs in its text. -->
          } @else if (roll.pcs?.length) {
            <ul
              class="plain-list lines pc-grid"
              aria-label="One roll per PC"
              [style.--results]="roll.pcs![0].results.length"
            >
              @for (pc of roll.pcs; track pc.tokenId) {
                <li class="pc-line">
                  <span class="pc ellipsis" [title]="pc.name">{{ pc.name }}</span>
                  @for (result of pc.results; track $index; let first = $first) {
                    <span class="dice" [class.later]="!first"
                      ><ng-container
                        *ngTemplateOutlet="
                          pieces;
                          context: {
                            $implicit: describe(result),
                            key: roll.id + '/' + pc.tokenId + '/' + $index,
                          }
                        "
                    /></span>
                    <strong
                      class="total"
                      [class.success]="result.success === true"
                      [class.failure]="result.success === false"
                      [attr.aria-label]="pc.name + ' total ' + totalOf(result)"
                      >{{ totalOf(result) }}</strong
                    >
                  }
                </li>
              }
            </ul>
          } @else if (roll.results.length > 1) {
            <ul class="plain-list lines" aria-label="Separate rolls">
              @for (result of roll.results; track $index) {
                <li class="result">
                  <span class="dice"
                    ><ng-container
                      *ngTemplateOutlet="
                        pieces;
                        context: { $implicit: describe(result), key: roll.id + '/' + $index }
                      "
                  /></span>
                  <strong
                    class="total"
                    [class.success]="result.success === true"
                    [class.failure]="result.success === false"
                    [attr.aria-label]="'Total ' + totalOf(result)"
                    >{{ totalOf(result) }}</strong
                  >
                </li>
              }
            </ul>
          } @else {
            @for (result of roll.results; track $index) {
              <div #line class="result">
                @if (continued().has(roll.id)) {
                  <app-description-tip compact [anchor]="line" [description]="fullTimeOf(roll)" />
                }
                <span class="dice"
                  ><ng-container
                    *ngTemplateOutlet="
                      pieces;
                      context: { $implicit: describe(result), key: roll.id + '/' + $index }
                    "
                /></span>
                <strong
                  class="total"
                  [class.success]="result.success === true"
                  [class.failure]="result.success === false"
                  [attr.aria-label]="'Total ' + totalOf(result)"
                  >{{ totalOf(result) }}</strong
                >
              </div>
            }
          }
        </li>
      } @empty {
        <li class="empty">No rolls yet.</li>
      }
    </ol>
    <form class="roller" appClickOnce (submit)="$event.preventDefault(); rollTyped()">
      <input
        #notationField
        class="notation-field"
        aria-label="Dice"
        placeholder="2d6+1"
        title="Dice such as 2d6+1, 4d6kh3 (keep the highest 3), d6! (exploding), 5d6cs>=6 (count the sixes) or d20+5 >= 15 (a test). See the help page for more."
        [attr.maxlength]="limits().diceLength"
        autocomplete="off"
        spellcheck="false"
        [value]="notation()"
        (input)="notation.set(valueOf($event))"
      />
      <button type="submit" [disabled]="!notation().trim()">Roll</button>
      @if (isGm()) {
        <button
          type="button"
          class="icon add"
          aria-label="Add as a dice button"
          title="Add these dice as a button below"
          [disabled]="!canAdd()"
          (click)="addTyped()"
        >
          <app-icon name="plus" [size]="16" />
        </button>
      }
    </form>
    <div
      class="quick"
      appClickOnce
      role="group"
      aria-label="Quick dice"
      [class.removing]="removing()"
    >
      @for (sides of quickDice; track sides) {
        <button type="button" (click)="roll('d' + sides)">d{{ sides }}</button>
      }
      @for (dice of customDice(); track dice) {
        <button
          type="button"
          class="custom ellipsis"
          [title]="customTitle(dice)"
          [attr.aria-label]="customTitle(dice)"
          (click)="onCustom(dice, $event)"
        >
          {{ dice }}
        </button>
      }
    </div>
    <div class="options">
      <label class="field check">
        <input type="checkbox" [checked]="hidden()" (change)="hidden.set(checkedOf($event))" />
        {{ hiddenLabel() }}
      </label>
      @if (isGm()) {
        <label class="field check" [title]="forPcsTitle()">
          <input type="checkbox" [checked]="forPcs()" (change)="forPcs.set(checkedOf($event))" />
          Roll for all PCs
        </label>
      }
    </div>
    @if (isGm()) {
      <app-table-roller />
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      min-height: 0;
      flex: 1;
    }
    /*
     * Room on the right for the scrollbar: an overlay scrollbar (macOS) floats over the content and would cover the
     * totals, which sit at the right. Always there, so the rolls do not shift when the log starts to scroll.
     */
    .log {
      flex: 1;
      min-height: 8rem;
      padding: 0 var(--space-md) 0 0;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
    }
    /*
     * Folded under a form: only the dice field and buttons, so the form above gets the room; the log, the options and
     * the random tables come back when it closes.
     */
    :host(.folded) {
      flex: 0 0 auto;
    }
    :host(.folded) .log,
    :host(.folded) .options,
    :host(.folded) app-table-roller {
      display: none;
    }
    /*
     * Pinned under another section, the log gives up room before the controls do; while there are no rolls it is as
     * tall as the line that says so, no more (the pinned Dice is as tall as what it shows) and no less (on a short
     * screen the dock scrolls rather than squeeze the line away).
     */
    :host(.compact) .log {
      min-height: 3rem;
    }
    :host(.compact.empty) .log {
      flex: none;
      min-height: 0;
    }
    .roll {
      padding: var(--space-xs) var(--space-sm);
      border-radius: var(--radius);
      background: var(--tint-hover);
    }
    .roll.mine {
      background: var(--tint-strong);
    }
    /* Joined to the one before it: one block, its heading at the top. */
    .roll:has(+ .continued) {
      padding-bottom: 0;
      border-bottom-left-radius: 0;
      border-bottom-right-radius: 0;
    }
    .roll.continued {
      position: relative;
      margin-top: calc(-1 * var(--space-xs));
      padding-top: 0;
      border-top-left-radius: 0;
      border-top-right-radius: 0;
    }
    /*
     * A roll just made lights up and fades to its usual background, and its total lands like a thrown die, so a new
     * roll is seen also when it came up as the one before (the keyframes are global: the hit location roll shows its
     * result the same way). Without motion when the viewer asks for less.
     */
    .roll.fresh {
      animation: roll-lit 1.6s ease-out;
    }
    .roll.fresh .total {
      display: inline-block;
      animation: roll-land 0.45s cubic-bezier(0.3, 1.4, 0.6, 1);
    }
    @media (prefers-reduced-motion: reduce) {
      .roll.fresh .total {
        animation: none;
      }
    }
    .who {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      font-size: var(--text-sm);
      opacity: 0.85;
    }
    .notation {
      font-family: var(--font-mono);
    }
    /* A line that is no roll: a change to a resource everyone sees, or a rest; struck through once taken back. */
    .note.undone {
      color: var(--muted);
      text-decoration: line-through;
    }
    .by {
      color: var(--muted);
    }
    .label {
      color: var(--muted);
    }
    .time {
      font-size: var(--text-xs);
      font-variant-numeric: tabular-nums;
      color: var(--muted);
      cursor: default;
    }
    /* Where one session ends and the next starts: the day and time, between two rules. */
    .divider {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      font-size: var(--text-xs);
      color: var(--muted);
    }
    .divider::before,
    .divider::after {
      content: '';
      flex: 1;
      border-top: 1px solid var(--border);
    }
    .older {
      text-align: center;
      font-size: var(--text-xs);
    }
    .preview-mark {
      font-size: var(--text-xs);
      color: var(--warning);
    }
    .hidden-mark {
      margin-left: auto;
    }
    .reveal {
      padding: 0 var(--space-2xs);
      opacity: 0.7;
    }
    .reveal:hover {
      opacity: 1;
    }
    .result {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: var(--space-sm);
    }
    .lines {
      margin: var(--space-2xs) 0 0;
    }
    .lines .total {
      font-size: var(--text-md);
    }
    /*
     * One row per PC and a column for the dice and the total of each separate roll, so the PCs' first rolls line up,
     * then their second, and so on. Every PC has as many results (--results) as the others.
     */
    .pc-grid {
      display: grid;
      grid-template-columns: minmax(0, 1fr) repeat(var(--results, 1), auto auto);
      align-items: baseline;
      gap: var(--space-2xs) var(--space-sm);
    }
    .pc-line {
      display: contents;
    }
    .pc {
      font-size: var(--text-sm);
    }
    .pc-grid .total {
      text-align: right;
    }
    /* A thin line before each roll after the first. */
    .pc-grid .dice.later {
      padding-left: var(--space-sm);
      border-left: 1px solid var(--border-strong);
    }
    .options {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-xs) var(--space-lg);
    }
    .dice {
      font-family: var(--font-mono);
      font-size: var(--text-sm);
      overflow-wrap: anywhere;
    }
    /* Many dice added up: reads as text, never parted from its chevron. */
    .many {
      padding: 0;
      border: none;
      border-radius: 0;
      background: none;
      color: inherit;
      font: inherit;
      white-space: nowrap;
      cursor: pointer;
    }
    .many:hover,
    .many:focus-visible {
      background: none;
      color: var(--accent-text);
      text-decoration: underline dotted;
    }
    /* Its chevron, drawn here: an icon for each makes a log full of them slow. */
    .many::before {
      content: '';
      display: inline-block;
      width: 5px;
      height: 5px;
      margin-right: var(--space-xs);
      border: solid currentColor;
      border-width: 0 1.5px 1.5px 0;
      vertical-align: middle;
      transform: rotate(-45deg);
    }
    .many[aria-expanded='true']::before {
      transform: rotate(45deg);
    }
    .total {
      font-size: var(--text-xl);
    }
    .total.success {
      color: var(--success);
    }
    .total.failure {
      color: var(--error);
    }
    .dropped {
      color: var(--muted);
      text-decoration: line-through;
    }
    .success {
      color: var(--accent-text);
      font-weight: bold;
    }
    .empty {
      opacity: 0.7;
      font-size: var(--text-sm);
    }
    .roller {
      display: flex;
      gap: var(--space-sm);
    }
    .notation-field {
      flex: 1;
      min-width: 0;
      font-family: var(--font-mono);
    }
    .custom {
      font-family: var(--font-mono);
    }
    /* While the erase key is held, the GM's own dice buttons are taken away with a click. */
    .removing .custom {
      border-color: var(--error-strong);
      text-decoration: line-through;
      cursor: not-allowed;
    }
    .quick {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: var(--space-xs);
    }
  `,
})
export class DicePanel {
  protected readonly limits = inject(LimitsService).limits;
  /** The rolls the viewer may see, oldest first. */
  readonly rolls = input.required<readonly Roll[]>();
  /**
   * The ids of the rolls that arrived as they were made, newest last (the store's {@code liveRolls}): those added after
   * the panel is shown are animated, not the ones in the log before.
   */
  readonly liveRolls = input<readonly string[]>([]);
  /** Pinned in a share of the column: the log may shrink to a few lines, so the controls keep their room. */
  readonly compact = input(false);
  /** Pinned under a form being filled in: only the dice field and buttons, the rest hidden until it closes. */
  readonly folded = input(false);
  /** The viewer's participant id, so their own rolls read "You". */
  readonly selfId = input<string | null>(null);
  readonly isGm = input(false);
  /** Whether a travel map is shown, on which the PCs are those the players have, wherever they stand. */
  readonly travelMap = input(false);
  /** Asks for Past sessions, from the link above a full log. */
  readonly pastSessions = output<void>();

  /** Rolls the dice asked for; with forPcs (GM only) once for each PC on the shown map. */
  protected readonly actions = inject(BoardActions);
  private readonly settings = inject(SettingsService);
  private readonly notices = inject(NoticeService);
  private readonly clock = inject(VIEWER_CLOCK);
  private readonly injector = inject(Injector);

  protected readonly maxRolls = MAX_ROLLS;
  /** Where a session starts in the log: after four hours with no rolls, or a first roll made before today. */
  protected readonly dividers = computed(() =>
    logDividers(this.rolls(), new Date(), this.clock.zone),
  );

  /** The rolls under the heading of the one before them, as quick clicks on a die are. */
  protected readonly continued = computed(() => continuedRolls(this.rolls()));

  protected readonly quickDice = QUICK_DICE;
  /** The GM's own dice buttons, kept in their browser. */
  protected readonly customDice = computed(() => (this.isGm() ? this.settings.customDice() : []));
  protected readonly canAdd = computed(() => {
    const dice = this.notation().trim();
    return (
      !!dice &&
      !this.settings.customDice().includes(dice) &&
      this.settings.customDice().length < MAX_CUSTOM_DICE
    );
  });
  /** Whether the erase key (the end line or wall / hold to erase shortcut) is held down. */
  protected readonly removing = signal(false);
  private readonly eraseKey = computed(() => this.settings.shortcuts().endWall);
  protected readonly notation = signal('');
  protected readonly hidden = signal(false);
  protected readonly forPcs = signal(false);
  protected readonly forPcsTitle = computed(() =>
    this.travelMap()
      ? 'Rolls the dice once for each PC a player has'
      : 'Rolls the dice once for each PC on the shown map',
  );
  protected readonly hiddenLabel = computed(() =>
    this.isGm() ? 'Hidden from players' : 'Only to the GM',
  );
  protected readonly hiddenTitle = computed(() =>
    this.isGm() ? 'Hidden from players' : 'Seen only by the GM and the roller',
  );

  private readonly log = viewChild.required<ElementRef<HTMLElement>>('log');
  private readonly notationField =
    viewChild.required<ElementRef<HTMLInputElement>>('notationField');

  /** Puts the cursor in the dice field, e.g. when the pinned Dice section's icon is clicked. */
  focusField(): void {
    this.notationField().nativeElement.focus();
  }
  /**
   * The newest roll shown, to tell a new roll from other changes. The count would not do: once the log is full, a new
   * roll pushes out the oldest.
   */
  private newestShown: string | null = null;
  /** Whether the log was scrolled to its end, measured when scrolled, before a new roll makes it longer. */
  private atEnd = true;
  /** Whether the log was folded away at the last rendering. */
  private wasFolded = false;
  /** The rolls being animated as just made, until their animation ends. */
  protected readonly fresh = signal<ReadonlySet<string>>(new Set());
  /** The groups of many dice whose dice the viewer has opened, by the key of their result and their place in it. */
  protected readonly opened = signal<ReadonlySet<string>>(new Set());
  /** The live rolls known at the last change; null until the panel first sees them. */
  private knownLive: ReadonlySet<string> | null = null;

  constructor() {
    // Rolls made while the panel is shown light up; those it finds when it opens (or the board loads) do not.
    effect(() => {
      const live = this.liveRolls();
      untracked(() => {
        const known = this.knownLive;
        this.knownLive = new Set(live);
        const added = known ? live.filter((id) => !known.has(id)) : [];
        if (added.length) {
          this.fresh.update((ids) => new Set([...ids, ...added]));
        }
      });
    });
    // A hidden log loses its scroll position: unfolded, it shows the newest rolls, made while folded too.
    afterRenderEffect(() => {
      const folded = this.folded();
      untracked(() => {
        if (!folded && this.wasFolded) {
          this.scrollToEnd();
        }
        this.wasFolded = folded;
      });
    });
    // A new roll scrolls into view: always the viewer's own, others' unless the viewer scrolled up to read older ones.
    afterRenderEffect(() => {
      const rolls = this.rolls();
      const newest = rolls.at(-1) ?? null;
      if (!newest || newest.id === this.newestShown) {
        return;
      }
      const first = this.newestShown === null;
      this.newestShown = newest.id;
      if (first || this.atEnd || newest.participantId === this.selfId()) {
        this.scrollToEnd();
      }
    });
  }

  /**
   * A roll's own animation (not its total's) has ended: it is no longer new. Folded away, it has not run yet, and
   * plays when the log is shown again.
   */
  protected landed(event: AnimationEvent, id: string): void {
    if (event.target === event.currentTarget) {
      this.fresh.update((ids) => {
        const rest = new Set(ids);
        rest.delete(id);
        return rest;
      });
    }
  }

  protected onLogScroll(): void {
    const log = this.log().nativeElement;
    this.atEnd = log.scrollHeight - log.clientHeight - log.scrollTop < 24;
  }

  /** Shows the newest roll, scrolling the log and, should the panel around it scroll instead, that too. */
  private scrollToEnd(): void {
    const log = this.log().nativeElement;
    log.scrollTop = log.scrollHeight;
    log.lastElementChild?.scrollIntoView?.({ block: 'nearest' });
    this.atEnd = true;
  }

  protected rollTyped(): void {
    const notation = this.notation().trim();
    if (notation) {
      this.roll(notation);
    }
  }

  /** Adds the typed dice as a button; dice with emoji are refused, saying why, as the server would not roll them. */
  protected addTyped(): void {
    if (holdsEmoji(this.notation())) {
      this.notices.error("Dice buttons can't have emoji.");
      return;
    }
    this.settings.addCustomDie(this.notation());
  }

  /**
   * A click on one of the GM's dice buttons rolls it, or removes it while the erase key is held. Only a pointer click
   * removes: pressing the erase key (Space) on a focused button also clicks it, and that must not take it away.
   */
  protected onCustom(dice: string, event: MouseEvent): void {
    if (this.removing() && event.detail > 0) {
      this.settings.removeCustomDie(dice);
    } else {
      this.roll(dice);
    }
  }

  protected customTitle(dice: string): string {
    return this.removing()
      ? `Remove ${dice}`
      : `Roll ${dice}; hold ${keyLabel(this.eraseKey())} and click to remove`;
  }

  /** Holding the erase key (outside a field) turns the custom dice buttons into remove buttons. */
  protected onKeydown(event: KeyboardEvent): void {
    if (this.isEraseKey(event) && !isTyping(event.target)) {
      this.removing.set(true);
    }
  }

  protected onKeyup(event: KeyboardEvent): void {
    if (this.isEraseKey(event)) {
      this.removing.set(false);
    }
  }

  /** A key released while the window had no focus never arrives; forget it was held. */
  protected onBlur(): void {
    this.removing.set(false);
  }

  private isEraseKey(event: KeyboardEvent): boolean {
    const key = this.eraseKey();
    return !!key && event.key.toLowerCase() === key;
  }

  protected roll(notation: string): void {
    // Only the GM may roll for all PCs.
    this.actions.roll(notation, this.hidden(), this.isGm() && this.forPcs());
  }

  /** What came up of each result shown, worked out once: a result does not change. */
  private readonly described = new WeakMap<RollResult, RollPiece[]>();

  /** What came up; nothing for a card drawn, which shows as its total. */
  protected describe(result: RollResult): RollPiece[] {
    let pieces = this.described.get(result);
    if (!pieces) {
      pieces = cardDrawn(result) === null ? describeParts(result.parts) : [];
      this.described.set(result, pieces);
    }
    return pieces;
  }

  /** Shows each die of a group of many, or hides them again; shown, they are scrolled into view. */
  protected toggleDice(key: string, event: Event): void {
    const shown = !this.opened().has(key);
    this.opened.update((keys) => {
      const next = new Set(keys);
      if (shown) {
        next.add(key);
      } else {
        next.delete(key);
      }
      return next;
    });
    if (shown) {
      const line = (event.currentTarget as HTMLElement).closest('.dice');
      afterNextRender(() => line?.scrollIntoView?.({ block: 'nearest' }), {
        injector: this.injector,
      });
    }
  }

  /** What a marked die means, as its tooltip. */
  protected markTitle(piece: RollPiece): string | null {
    return piece.mark ? MARK_TITLES[piece.mark] : null;
  }

  /** The total, the card drawn ("K♠"), whether a test succeeded, or a formula's text. */
  protected totalOf(result: RollResult): string {
    return outcomeOf(result);
  }

  protected timeOf(roll: Roll): string {
    return rollTime(roll.at, this.clock.zone);
  }

  /** The roll's time to the second, with its day when that was not today. */
  protected fullTimeOf(roll: Roll): string {
    return rolledWhen(new Date(roll.at), new Date(), this.clock.zone);
  }

  protected readonly checkedOf = checkedOf;
  protected readonly valueOf = valueOf;
}

/** When a roll was made, as hh:mm on a 24-hour clock in the viewer's time zone. */
export function rollTime(at: string, zone: string): string {
  return clockTime(new Date(at), zone);
}

/** The most dice of a group shown one by one; more that are only added up show as their sum until opened. */
export const MOST_DICE_SHOWN = 10;

/**
 * A piece of what came up: text, one die that was dropped or that succeeded, which shows so, or a group of many dice
 * as its sum ("40d6: 143"), with its dice ("[3, 5, ...]") for whoever opens it.
 */
export interface RollPiece {
  text: string;
  mark?: 'dropped' | 'success';
  dice?: string;
}

/** What a marked die means. */
const MARK_TITLES: Readonly<Record<NonNullable<RollPiece['mark']>, string>> = {
  dropped: 'Dropped: does not count',
  success: 'A success',
};

/** How the operators of tests are shown. */
const OPERATORS: Readonly<Record<string, string>> = { '<=': '≤', '>=': '≥', '!=': '≠', '==': '=' };

/**
 * What came up, term by term: dice in brackets, numbers as they are, each part after its name (sent with its colon
 * when it was written with one), a die that exploded with a "!". A sum's terms have their signs ("[2, 5] + 1 sb: [3]"
 * for "2T6+1 sb: +T4"); a formula shows the dice it rolled ("[3, 4]" for "2d6*2"), with its value when the roll has
 * other parts; a test of a sum what it was compared with ("[12] + 5 (17) ≥ 15"). More than
 * {@link MOST_DICE_SHOWN} dice that are only added up are a piece of their own.
 */
export function describeParts(parts: readonly RolledPart[]): RollPiece[] {
  const pieces: RollPiece[] = [];
  const add = (text: string, mark?: RollPiece['mark']) => {
    const last = pieces.at(-1);
    if (!mark && last && !last.mark && !last.dice) {
      last.text += text;
    } else {
      pieces.push(mark ? { text, mark } : { text });
    }
  };
  const addMany = (term: RolledTerm) =>
    pieces.push({
      text: `${term.dice.length}d${term.sides}: ${Math.abs(term.value)}`,
      dice: `[${term.dice.join(', ')}]`,
    });
  parts.forEach((part, p) => {
    if (p > 0) {
      add(' ');
    }
    if (part.label) {
      add(part.terms.length ? `${part.label} ` : part.label);
    }
    describeTerms(part.terms, !!part.formula, add, addMany);
    if (part.formula && parts.length > 1) {
      add(part.terms.length ? ` (${part.total})` : ` ${part.total}`);
    }
    const compared = part.compared;
    if (compared) {
      if (part.terms.length > 1) {
        add(` (${part.total})`);
      }
      add(` ${OPERATORS[compared.operator] ?? compared.operator} `);
      describeTerms(compared.terms, false, add, addMany);
      if (compared.terms.length > 1) {
        add(` (${compared.total})`);
      }
    }
  });
  return pieces;
}

/** Terms one after the other: a sum's with their signs, a formula's dice side by side. */
function describeTerms(
  terms: readonly RolledTerm[],
  formula: boolean,
  add: (text: string, mark?: RollPiece['mark']) => void,
  addMany: (term: RolledTerm) => void,
): void {
  terms.forEach((term, i) => {
    if (formula) {
      add(i === 0 ? '' : ' ');
    } else if (term.sign < 0) {
      add(i === 0 ? '- ' : ' - ');
    } else if (i > 0) {
      add(' + ');
    }
    if (term.sides <= 0) {
      add(String(Math.abs(term.value)));
      return;
    }
    if (onlyAddedUp(term) && term.dice.length > MOST_DICE_SHOWN) {
      addMany(term);
      return;
    }
    const dropped = new Set(term.dropped ?? []);
    const exploded = new Set(term.exploded ?? []);
    const successes = new Set(term.successes ?? []);
    add('[');
    term.dice.forEach((face, d) => {
      if (d > 0) {
        add(', ');
      }
      const text = exploded.has(d) ? `${face}!` : String(face);
      add(text, dropped.has(d) ? 'dropped' : successes.has(d) ? 'success' : undefined);
    });
    add(']');
  });
}

/**
 * Whether the dice were added up and nothing else, so that their sum says it all. Dice counted of which none succeeded
 * have no successes to tell them by, but do not add up to their value.
 */
function onlyAddedUp(term: RolledTerm): boolean {
  return (
    !term.dropped?.length &&
    !term.exploded?.length &&
    !term.successes?.length &&
    term.dice.reduce((sum, face) => sum + face, 0) === Math.abs(term.value)
  );
}
