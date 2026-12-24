import { computed, effect, inject, Injectable, untracked } from '@angular/core';
import { BoardStore } from '../../core/board.store';
import { currentEntry } from '../../core/combat';
import { NoticeService } from '../../ui/notices';
import { BoardActions } from './board-actions';

/**
 * The board's side of the GM's pause of the players' moves (see PlayerRules): a player who presses their PC meanwhile
 * is told why it stays put, once a pause; and the GM, when a PC's turn comes in a fight while the moves are paused, is
 * reminded once a pause, with Let them move, as a pause for a break is easily left on. So is a GM who is back from
 * being away without having said so in their menu, which offers to let the players move: one who rolled, say, or was
 * disconnected.
 */
@Injectable()
export class BoardPausedMoves {
  private readonly store = inject(BoardStore);
  private readonly notices = inject(NoticeService);
  private readonly actions = inject(BoardActions);

  /** Whether the GM has paused the players' moves. */
  readonly paused = computed(() => !!this.store.board()?.settings.playersFrozen);

  /** Whose turn it is on the shown map, as map and entry; null out of a fight. */
  private readonly turn = computed(() => {
    const map = this.store.activeMap();
    const combat = map?.combat;
    return combat ? `${map.id}:${combat.current ?? ''}` : null;
  });

  /** Whether the viewer said they are away; null before the board has come. */
  private readonly selfAway = computed(() => {
    const board = this.store.board();
    const self = this.store.me()?.participantId;
    return board ? !!self && !!board.signals?.away.includes(self) : null;
  });
  private wasAway = false;

  private pressTold = false;
  private gmTold = false;
  /** The turn last seen; undefined before the first look, which reminds of nothing. */
  private lastTurn: string | null | undefined = undefined;

  constructor() {
    effect(() => {
      const paused = this.paused();
      const turn = this.turn();
      untracked(() => this.check(paused, turn));
    });
    effect(() => {
      const away = this.selfAway();
      if (away !== null) {
        untracked(() => this.awayChanged(away));
      }
    });
  }

  /** The viewer is away, or back: a GM who did not choose what becomes of the pause is told it is still on. */
  private awayChanged(away: boolean): void {
    const back = this.wasAway && !away;
    this.wasAway = away;
    if (!back || this.actions.takeBackKnowingly() || !this.paused() || !this.store.isGm()) {
      return;
    }
    this.remind("You're back. The players' moves are still paused.");
  }

  private remind(text: string): void {
    this.notices.show('warning', text, {
      label: 'Let them move',
      run: () => this.actions.updateSettings({ playersFrozen: false }),
    });
  }

  /** A player pressed one of their PCs while the moves are paused: told why it stays put, once a pause. */
  pressed(): void {
    if (!this.pressTold) {
      this.pressTold = true;
      this.notices.info("The GM has paused the players' moves: your PC stays where it is for now.");
    }
  }

  private check(paused: boolean, turn: string | null): void {
    const before = this.lastTurn;
    this.lastTurn = turn;
    if (!paused) {
      this.pressTold = false;
      this.gmTold = false;
      return;
    }
    if (before === undefined || turn === before || !turn || this.gmTold || !this.store.seesAsGm()) {
      return;
    }
    if (this.pcsTurn()) {
      this.gmTold = true;
      this.remind("It is a PC's turn, and the players' moves are paused.");
    }
  }

  /** Whether the turn on the shown map is one of PCs. */
  private pcsTurn(): boolean {
    const map = this.store.activeMap();
    const entry = currentEntry(map?.combat);
    return (
      !!entry && entry.tokenIds.some((id) => map?.tokens.find((t) => t.id === id)?.type === 'PC')
    );
  }
}
