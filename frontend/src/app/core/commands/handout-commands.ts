import { inject, Injectable } from '@angular/core';
import { BoardStore } from '../board.store';
import { AddHandoutCommand, Handout, UpdateHandoutCommand } from '../models';

/** A handout being typed in is sent at most this often, but always with the last text, as a note is. */
const HANDOUT_THROTTLE_MS = 400;

/**
 * GM: the campaign's handouts, shown here at once and sent as the GM types. Only the GM sends these; the server
 * refuses them from players.
 */
@Injectable({ providedIn: 'root' })
export class HandoutCommands {
  private readonly store = inject(BoardStore);

  /** Makes a new handout, hidden and for every player, shown at once so its editor can open. */
  add(command: AddHandoutCommand): void {
    const handout: Handout = {
      id: command.id,
      title: command.title,
      playerText: '',
      gmText: '',
      imageId: null,
      revealed: false,
      toAll: true,
      players: [],
      shownAt: null,
      ...(command.recapOf ? { recapOf: command.recapOf, discordPost: !!command.discordPost } : {}),
    };
    this.updateHandouts((all) => [...all.filter((h) => h.id !== handout.id), handout]);
    this.store.send('handout/add', command);
  }

  /**
   * Changes a handout's title, picture, texts, whether it is revealed and whom it is for. Shown here at once; sent at
   * most every {@link HANDOUT_THROTTLE_MS} while the GM types, always ending with the last change.
   */
  update(command: UpdateHandoutCommand): void {
    this.updateHandouts((all) =>
      all.map((h) =>
        h.id === command.handoutId
          ? {
              ...h,
              title: command.title,
              playerText: command.playerText,
              gmText: command.gmText,
              imageId: command.imageId,
              revealed: command.revealed,
              toAll: command.toAll,
              players: command.players,
              ...(command.discordPost === undefined ? {} : { discordPost: command.discordPost }),
            }
          : h,
      ),
    );
    this.store.sendThrottledToCampaign('handout/update', command, {
      item: command.handoutId,
      ms: HANDOUT_THROTTLE_MS,
    });
  }

  /** Sends the last change of a handout at once if it is still waiting, e.g. when its window closes. */
  flush(handoutId: string): void {
    this.store.flushThrottled((key) => key === `handout/update/${handoutId}`);
  }

  /** Opens a handout on the screens of the players it is for, revealing it first if it is hidden. */
  open(handoutId: string): void {
    this.flush(handoutId); // what they see is what was typed last
    this.updateHandouts((all) =>
      all.map((h) => (h.id === handoutId ? { ...h, revealed: true } : h)),
    );
    this.store.send('handout/open', { handoutId });
  }

  /** Deletes a handout; with an {@code undoId} the GM can put it back (see {@code UndoHistory}). */
  remove(handoutId: string, undoId: string | null = null): void {
    this.flush(handoutId); // so it is not sent after the handout is gone, and comes back with it on undo
    this.updateHandouts((all) => all.filter((h) => h.id !== handoutId));
    this.store.send('handout/remove', { handoutId, undoId });
  }

  private updateHandouts(change: (handouts: Handout[]) => Handout[]): void {
    this.store.updateBoard((board) => ({ ...board, handouts: change(board.handouts ?? []) }));
  }
}
