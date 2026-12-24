import {
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { hasTool } from '../core/board-tools';
import { SessionSettings } from '../core/models';
import {
  addSentence,
  drawSentence,
  movesSentence,
  PcMoves,
  pcMovesChange,
  pcMovesOf,
  PlayerRules as Rules,
  playerRulesOf,
  playersMayAdd,
  rulesChangeText,
  rulesUndo,
} from '../core/player-rules';
import { BoardActions } from '../pages/board/board-actions';
import { Icon } from '../ui/icon';
import { NoticeService } from '../ui/notices';
import { SegmentedControl, SegmentOption } from '../ui/segmented-control';
import { checkedOf } from '../ui/dom-events';

/** How long the rules must stay as they are before everybody is told what changed, so a few clicks make one notice. */
export const RULES_NOTICE_DELAY_MS = 1500;

const MOVE_CHOICES: readonly SegmentOption<PcMoves>[] = [
  { value: 'NONE', label: 'No PCs', text: 'No PCs', title: movesSentence('NONE') },
  { value: 'OWN', label: 'Own PCs', text: 'Own PCs', title: movesSentence('OWN') },
  { value: 'ALL', label: 'All PCs', text: 'All PCs', title: movesSentence('ALL') },
];

/**
 * What the players may do, in the top bar for everybody: which PCs they move (none while the GM has paused their
 * moves, their own, or all), whether they add PCs and whether they draw, as three small pictures, one struck through
 * while it is off. Pressing it shows the rules in words; the GM changes them there, for the whole campaign. When they
 * change, everybody is told once they have stayed as they are for a moment, in one notice of what changed, with Undo
 * for the GM.
 */
@Component({
  selector: 'app-player-rules',
  imports: [Icon, SegmentedControl],
  host: {
    '(document:pointerdown)': 'onDocumentPointerDown($event)',
    '(keydown.escape)': 'close(true)',
  },
  template: `
    <button
      #pill
      type="button"
      class="small pill"
      [class.info]="!canChange()"
      aria-label="What players may do"
      aria-haspopup="dialog"
      [attr.aria-expanded]="open()"
      [title]="summary()"
      (click)="open.set(!open())"
    >
      <span class="glyph" [class.off]="moves() === 'NONE'" [class.paused]="moves() === 'NONE'">
        <app-icon [name]="moves() === 'ALL' ? 'pcs-move' : 'pc-move'" [size]="16" />
      </span>
      <span class="glyph" [class.off]="!mayAdd()">
        <app-icon name="pc-add" [size]="16" />
      </span>
      @if (hasDraw()) {
        <span class="glyph" [class.off]="!rules().playersDraw">
          <app-icon name="draw" [size]="16" />
        </span>
      }
    </button>
    @if (open()) {
      <div class="rules-box floating" role="dialog" aria-label="What players may do">
        <h3>What players may do</h3>
        <p class="hint">For the whole campaign, on every map.</p>
        <section class="rule" aria-label="Moving PCs">
          <p class="sentence">
            <span class="glyph" [class.off]="moves() === 'NONE'">
              <app-icon [name]="moves() === 'ALL' ? 'pcs-move' : 'pc-move'" [size]="16" />
            </span>
            {{ movesText() }}
          </p>
          @if (canChange()) {
            <app-segmented-control
              label="Which PCs players move"
              [options]="moveChoices"
              [value]="moves()"
              (picked)="change(pcMovesChange($event))"
            />
            <p class="hint">
              No PCs pauses the table, for a break or between sessions. Sheets still work.
            </p>
          }
        </section>
        <section class="rule" aria-label="Adding PCs">
          <p class="sentence">
            <span class="glyph" [class.off]="!mayAdd()"
              ><app-icon name="pc-add" [size]="16"
            /></span>
            {{ addText() }}
          </p>
          @if (canChange()) {
            <label class="field check">
              <input
                type="checkbox"
                [checked]="rules().playersAddTokens"
                (change)="change({ playersAddTokens: checked($event) })"
              />
              Players can add PCs
            </label>
          }
        </section>
        @if (hasDraw()) {
          <section class="rule" aria-label="Drawing">
            <p class="sentence">
              <span class="glyph" [class.off]="!rules().playersDraw"
                ><app-icon name="draw" [size]="16"
              /></span>
              {{ drawText() }}
            </p>
            @if (canChange()) {
              <label class="field check">
                <input
                  type="checkbox"
                  [checked]="rules().playersDraw"
                  (change)="change({ playersDraw: checked($event) })"
                />
                Players can draw
              </label>
            }
          </section>
        }
      </div>
    }
  `,
  styles: `
    :host {
      position: relative;
    }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 0.15rem;
      padding-inline: 0.35rem;
    }
    /* For the players it only tells: flat, and the pointer asks rather than acts. */
    .pill.info {
      background: none;
      border-color: transparent;
      cursor: help;
    }
    .glyph {
      position: relative;
      display: inline-flex;
    }
    /* Off: dimmed and struck through, so it does not hang on the color alone. */
    .glyph.off {
      color: var(--muted);
      opacity: 0.75;
    }
    .glyph.off::after {
      content: '';
      position: absolute;
      left: -1px;
      right: -1px;
      top: 50%;
      border-top: 2px solid currentColor;
      transform: rotate(-45deg);
    }
    /* The moves paused: easy to see, so the GM does not forget to let the players move again. */
    .glyph.paused {
      color: var(--warning);
      opacity: 1;
    }
    .rules-box {
      position: absolute;
      top: calc(100% + var(--space-xs));
      left: 0;
      z-index: var(--z-header);
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      width: 21rem;
      padding: var(--space-md);
    }
    h3 {
      margin: 0;
      font-size: var(--text-base);
    }
    .rule {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      padding-top: var(--space-sm);
      border-top: 1px solid var(--border);
    }
    .sentence {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      margin: 0;
    }
  `,
})
export class PlayerRules {
  /** The campaign's settings, of which the player rules are shown. */
  readonly settings = input.required<SessionSettings>();
  /** The GM, and not in the player view: the rules can be changed here. */
  readonly canChange = input(false);
  /** The GM, even in the player view: the notice of a change has Undo, and says "You" when it was made here. */
  readonly isGm = input(false);
  /** Every GM on the board said they are away: the players are told so with a pause of their moves. */
  readonly gmAway = input(false);

  private readonly actions = inject(BoardActions);
  private readonly notices = inject(NoticeService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly moveChoices = MOVE_CHOICES;
  protected readonly pcMovesChange = pcMovesChange;

  /** Whether the words are shown. */
  protected readonly open = signal(false);

  protected readonly rules = computed(() => playerRulesOf(this.settings()), {
    equal: sameRules,
  });
  protected readonly moves = computed(() => pcMovesOf(this.rules()));
  protected readonly mayAdd = computed(() => playersMayAdd(this.rules()));
  protected readonly movesText = computed(() => movesSentence(this.moves()));
  protected readonly addText = computed(() => addSentence(this.rules()));
  protected readonly drawText = computed(() => drawSentence(this.rules()));
  /** Whether the campaign has drawing (the Draw tool); without it, drawing is not among the rules shown. */
  protected readonly hasDraw = computed(() => hasTool(this.settings(), 'DRAW'));
  protected readonly summary = computed(
    () =>
      `What players may do: ${this.movesText()}. ${this.addText()}.` +
      (this.hasDraw() ? ` ${this.drawText()}.` : '') +
      (this.canChange() ? ' Click to change.' : ''),
  );

  /** The rules everybody was last told about (or found on arriving), against which the next change is told. */
  private told: Rules | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    effect(() => {
      const rules = this.rules();
      untracked(() => this.changed(rules));
    });
    inject(DestroyRef).onDestroy(() => {
      if (this.timer) {
        clearTimeout(this.timer);
      }
    });
  }

  protected change(change: Partial<SessionSettings>): void {
    this.actions.updateSettings(change);
  }

  protected readonly checked = checkedOf;

  /** Closes the words; with {@code focus}, the focus goes back to the pill (Escape). */
  close(focus = false): void {
    if (!this.open()) {
      return;
    }
    this.open.set(false);
    if (focus) {
      this.host.nativeElement.querySelector<HTMLButtonElement>('.pill')?.focus();
    }
  }

  protected onDocumentPointerDown(event: PointerEvent): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) {
      this.open.set(false);
    }
  }

  /** The rules came in changed: told once they have stayed so for a moment (the first ones are only kept). */
  private changed(rules: Rules): void {
    if (!this.told) {
      this.told = rules;
      return;
    }
    if (this.timer) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => this.tell(), RULES_NOTICE_DELAY_MS);
  }

  private tell(): void {
    this.timer = null;
    const before = this.told;
    const after = this.rules();
    this.told = after;
    const here = this.actions.takeChangedRules();
    const text = before && rulesChangeText(before, after);
    if (!before || !text) {
      return;
    }
    if (this.isGm()) {
      const back = rulesUndo(before, after);
      this.notices.info(`${here ? 'You' : 'A GM'} ${text}.`, {
        label: 'Undo',
        run: () => this.change(back),
      });
    } else {
      const paused = pcMovesOf(before) !== 'NONE' && pcMovesOf(after) === 'NONE';
      const away = paused && this.gmAway() ? 'is away for a moment and ' : '';
      this.notices.info(`The GM ${away}${text}.`);
    }
  }
}

function sameRules(a: Rules, b: Rules): boolean {
  return (
    a.playersMoveAnyPc === b.playersMoveAnyPc &&
    a.playersAddTokens === b.playersAddTokens &&
    a.playersDraw === b.playersDraw &&
    !!a.playersFrozen === !!b.playersFrozen
  );
}
