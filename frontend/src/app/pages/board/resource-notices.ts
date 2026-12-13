import { DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BoardStore } from '../../core/board.store';
import { Roll } from '../../core/models';
import { NoticeService } from '../../ui/notices';

/**
 * Tells a player in a notice when someone else changed a resource everyone sees of a PC they control (the GM gave
 * their PC a Benny), or gave their PCs a rest: the Dice log's line, with who did it. Their own changes have a notice of
 * their own, with Undo. Made by the board page, in its injection context, and stopped with it.
 */
export class ResourceNotices {
  private readonly store = inject(BoardStore);
  private readonly notices = inject(NoticeService);

  constructor() {
    this.store.incomingNote
      .pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe((roll) => this.noted(roll));
  }

  private noted(roll: Roll): void {
    const me = this.store.me()?.participantId;
    if (!me || roll.participantId === me) {
      return;
    }
    const mine = new Set(
      (this.store.activeMap()?.tokens ?? [])
        .filter((t) => t.type === 'PC' && t.ownerParticipantId === me)
        .map((t) => t.id),
    );
    const about = roll.tokenId ? [roll.tokenId] : (roll.pcs ?? []).map((pc) => pc.tokenId);
    if (about.some((id) => mine.has(id))) {
      this.notices.info(`${roll.note} (${roll.name})`);
    }
  }
}
