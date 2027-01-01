import { inject, Injectable } from '@angular/core';
import { BoardState } from '../board-state';
import { unnamedHandout } from '../sent-texts';
import { BoardStore, EditOf, handoutKey, UnsavedWhy } from '../board.store';
import { AddHandoutCommand, Handout, UpdateHandoutCommand } from '../models';

/** A handout is sent at most this often, but always with the last change, as a note is. */
const HANDOUT_THROTTLE_MS = 400;

/** What of a handout is typed. */
export type HandoutTexts = Partial<Pick<UpdateHandoutCommand, 'title' | 'playerText' | 'gmText'>>;

/** What of a handout a change may have. */
type HandoutChange = Partial<Omit<UpdateHandoutCommand, 'handoutId'>>;

/**
 * GM: the campaign's handouts. What is typed in them is saved once the GM pauses or leaves the field. Only the GM
 * sends these; the server refuses them from players.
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
    this.store.holdTyped(this.keyOf(handoutId), texts, this.editOf(handoutId));
  }

  /**
   * Changes a handout's title, picture, texts, whether it is revealed or whom it is for, the rest of it as it is, with
   * what was typed in it. Shown here at once; sent at most every {@link HANDOUT_THROTTLE_MS}, always ending with the
   * last change.
   */
  update(change: Pick<UpdateHandoutCommand, 'handoutId'> & HandoutChange): void {
    const { handoutId, ...edit } = change;
    this.store.saveEdit(this.keyOf(handoutId), edit, this.editOf(handoutId));
  }

  /** What the GM typed in a handout and could not be saved, as the board was away; they save or discard it themselves. */
  unsavedOf(handoutId: string): HandoutTexts | null {
    return this.store.unsavedOf(this.keyOf(handoutId));
  }

  /** What was typed in it that is not saved yet (see {@link BoardStore.heldOf}). */
  heldOf(handoutId: string): HandoutTexts | null {
    return this.store.heldOf(this.keyOf(handoutId));
  }

  unsavedWhy(handoutId: string): UnsavedWhy {
    return this.store.unsavedWhy(this.keyOf(handoutId));
  }

  /** Whether it may be shown to the players from a list: not while they would get another text than was typed. */
  allSaved(handoutId: string): boolean {
    return this.store.allSaved(this.keyOf(handoutId));
  }

  settleUnsaved(handoutId: string, settled: 'save' | 'discard'): void {
    if (settled === 'save') {
      this.store.saveUnsaved(this.keyOf(handoutId));
    } else {
      this.store.discardUnsaved(this.keyOf(handoutId));
    }
  }

  private keyOf(handoutId: string): string {
    return handoutKey(handoutId);
  }

  private editOf(handoutId: string): EditOf<HandoutChange> {
    const on = (board: BoardState) => board.handouts?.find((h) => h.id === handoutId);
    return {
      what: { kind: 'handout', id: handoutId, mapId: null },
      name: (handout) => (handout as Handout).title.trim() || 'Handout',
      unnamed: (handout) => unnamedHandout((handout as Handout).title),
      on,
      save: (edit) => {
        const board = this.store.board();
        this.save(board ? on(board) : undefined, edit);
      },
    };
  }

  private save(handout: Handout | undefined, edit: HandoutChange): void {
    if (!handout) {
      return;
    }
    const changed = {
      title: handout.title,
      playerText: handout.playerText,
      gmText: handout.gmText ?? '',
      imageId: handout.imageId,
      revealed: handout.revealed,
      toAll: handout.toAll,
      players: handout.players ?? [],
      ...(handout.recapOf ? { discordPost: !!handout.discordPost } : {}),
      ...edit,
    };
    this.updateHandouts((all) => all.map((h) => (h.id === handout.id ? { ...h, ...changed } : h)));
    const command: UpdateHandoutCommand = { handoutId: handout.id, ...changed };
    this.store.sendThrottledToCampaign('handout/update', command, {
      item: handout.id,
      ms: HANDOUT_THROTTLE_MS,
    });
  }

  /**
   * Saves what was typed in a handout as its field is left. The pause between sends goes on, so that the click that
   * left the field (on Revealed, say) is not undone for a moment by the text coming back without it.
   */
  leave(handoutId: string): void {
    this.store.saveTyped(this.keyOf(handoutId));
  }

  /** Saves what was typed in a handout, and sends its last change, at once if they still wait, e.g. when its window closes. */
  flush(handoutId: string): void {
    this.store.flushThrottled((key) => key === this.keyOf(handoutId));
  }

  /**
   * Opens a handout on the screens of the players it is for, revealing it first if it is hidden. Not while the
   * board is away or what was typed in it is not saved, as they would see another text than is here; whether it did.
   */
  open(handoutId: string): boolean {
    this.flush(handoutId); // what they see is what was typed last
    if (!this.store.mayShow(this.keyOf(handoutId))) {
      return false;
    }
    this.updateHandouts((all) =>
      all.map((h) => (h.id === handoutId ? { ...h, revealed: true } : h)),
    );
    this.store.send('handout/open', { handoutId });
    return true;
  }

  /** Deletes a handout; with an {@code undoId} the GM can put it back (see {@code UndoHistory}). */
  remove(handoutId: string, undoId: string | null = null): void {
    this.flush(handoutId); // so it is not sent after the handout is gone, and comes back with it on undo
    this.store.dropTyped(this.keyOf(handoutId));
    this.updateHandouts((all) => all.filter((h) => h.id !== handoutId));
    this.store.send('handout/remove', { handoutId, undoId });
  }

  private updateHandouts(change: (handouts: Handout[]) => Handout[]): void {
    this.store.updateBoard((board) => ({ ...board, handouts: change(board.handouts ?? []) }));
  }
}
