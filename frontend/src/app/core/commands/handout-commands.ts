import { inject, Injectable } from '@angular/core';
import { BoardStore } from '../board.store';
import { AddHandoutCommand, Handout, UpdateHandoutCommand } from '../models';

/** A handout is sent at most this often, but always with the last change, as a note is. */
const HANDOUT_THROTTLE_MS = 400;

/** What of a handout is typed. */
export type HandoutTexts = Partial<Pick<UpdateHandoutCommand, 'title' | 'playerText' | 'gmText'>>;

/**
 * GM: the campaign's handouts. What is typed in them is saved once the GM pauses or leaves the field. Only the GM sends these; the server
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

  /** The GM types in a handout: saved after a pause, or by {@link leave} and {@link flush}. See {@link BoardStore.holdTyped}. */
  type(handoutId: string, texts: HandoutTexts): void {
    this.store.holdTyped(`handout/update/${handoutId}`, texts, (typed) =>
      this.update({ handoutId, ...typed }),
    );
  }

  /**
   * Changes a handout's title, picture, texts, whether it is revealed or whom it is for, the rest of it as it is, with
   * what was typed in it. Shown here at once; sent at most every {@link HANDOUT_THROTTLE_MS}, always ending with the
   * last change.
   */
  update(change: Pick<UpdateHandoutCommand, 'handoutId'> & Partial<UpdateHandoutCommand>): void {
    this.store.saveTyped(`handout/update/${change.handoutId}`);
    const handout = this.store.board()?.handouts?.find((h) => h.id === change.handoutId);
    if (!handout) {
      return;
    }
    const command: UpdateHandoutCommand = {
      title: handout.title,
      playerText: handout.playerText,
      gmText: handout.gmText ?? '',
      imageId: handout.imageId,
      revealed: handout.revealed,
      toAll: handout.toAll,
      players: handout.players ?? [],
      ...(handout.recapOf ? { discordPost: !!handout.discordPost } : {}),
      ...change,
    };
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

  /**
   * Saves what was typed in a handout as its field is left. The pause between sends goes on, so that the click that
   * left the field (on Revealed, say) is not undone for a moment by the text coming back without it.
   */
  leave(handoutId: string): void {
    this.store.saveTyped(`handout/update/${handoutId}`);
  }

  /** Saves what was typed in a handout, and sends its last change, at once if they still wait, e.g. when its window closes. */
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
