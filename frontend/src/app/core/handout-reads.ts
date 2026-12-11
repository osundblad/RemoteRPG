import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { BoardStore } from './board.store';
import { Handout } from './models';
import { isRecord } from './plain-values';
import { readJson, writeJson } from './storage';

/** Which handouts were read, by id: the time each was last shown when it was read. */
type Reads = Record<string, unknown>;

/**
 * A player's handouts not read yet: those revealed or opened for them since they last opened them (an edit while it
 * is revealed does not count again). Kept in this browser, per campaign and participant; the GM has none.
 */
@Injectable({ providedIn: 'root' })
export class HandoutReads {
  private readonly store = inject(BoardStore);

  private readonly key = computed(() => {
    const me = this.store.me();
    return me ? `rrpg.handoutsRead.${me.sessionId}.${me.participantId}` : null;
  });
  private readonly reads = signal<Reads>({});

  /** The ids of the player's handouts not read yet. */
  readonly unread = computed<ReadonlySet<string>>(() => {
    if (this.store.isGm()) {
      return new Set();
    }
    const reads = this.reads();
    return new Set(
      (this.store.board()?.handouts ?? [])
        .filter((h) => h.revealed && h.shownAt !== null && reads[h.id] !== h.shownAt)
        .map((h) => h.id),
    );
  });

  constructor() {
    effect(() => {
      const key = this.key();
      untracked(() => this.reads.set(key ? readJson<Reads>(key, isRecord, {}) : {}));
    });
  }

  /** The player opened the handout (or it was opened for them): read as it was last shown. */
  read(handout: Handout): void {
    const key = this.key();
    if (!key || handout.shownAt === null || this.reads()[handout.id] === handout.shownAt) {
      return;
    }
    // Only the handouts the player still has are kept, so the list does not grow for good.
    const have = new Set((this.store.board()?.handouts ?? []).map((h) => h.id));
    const kept = Object.fromEntries(Object.entries(this.reads()).filter(([id]) => have.has(id)));
    const reads = { ...kept, [handout.id]: handout.shownAt };
    this.reads.set(reads);
    writeJson(key, reads);
  }
}
