import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { BoardStore } from './board.store';
import { CampaignApiService } from './campaign-api.service';
import { creatureFrom } from './creatures';
import { Creature, CreatureChanges } from './models';

/** How many creatures the add form remembers as used lately, per campaign and browser. */
const RECENT = 12;

/**
 * The campaign's creature library, which only the GM reads: as last read or saved, for the board's add form and the
 * Campaign page. It is not in the board snapshot, so the pages read it when they need it. The creatures used lately
 * are remembered in the browser, to offer them first.
 */
@Injectable({ providedIn: 'root' })
export class CreatureLibrary {
  private readonly store = inject(BoardStore);
  private readonly api = inject(CampaignApiService);
  private readonly read = signal<{ sessionId: string; creatures: Creature[] } | null>(null);
  private readonly recentIds = signal<{ sessionId: string; ids: string[] } | null>(null);

  /** The campaign's creatures, by name, as last read or saved; none before they are read. */
  readonly creatures = computed(() => {
    const read = this.read();
    return read && read.sessionId === this.store.me()?.sessionId ? read.creatures : [];
  });

  /** The ids of the creatures used lately to add NPCs, the last used first. */
  readonly recent = computed(() => {
    const sessionId = this.store.me()?.sessionId;
    if (!sessionId) {
      return [];
    }
    const kept = this.recentIds();
    return kept && kept.sessionId === sessionId ? kept.ids : readRecent(sessionId);
  });

  /** Reads the library again (GM). */
  async load(): Promise<Creature[]> {
    const sessionId = this.store.requireSessionId();
    const creatures = (await firstValueFrom(this.api.creatures(sessionId))).map(creatureFrom);
    this.read.set({ sessionId, creatures });
    return creatures;
  }

  /** Saves changes to the library (GM); rejects with the server's error when they are not accepted. */
  async save(changes: CreatureChanges): Promise<Creature[]> {
    const sessionId = this.store.requireSessionId();
    const creatures = (await firstValueFrom(this.api.saveCreatures(sessionId, changes))).map(
      creatureFrom,
    );
    this.read.set({ sessionId, creatures });
    return creatures;
  }

  /** Remembers that a creature was used to add NPCs, to offer it first next time. */
  used(id: string): void {
    const sessionId = this.store.me()?.sessionId;
    if (!sessionId) {
      return;
    }
    const ids = [id, ...this.recent().filter((r) => r !== id)].slice(0, RECENT);
    this.recentIds.set({ sessionId, ids });
    try {
      localStorage.setItem(recentKey(sessionId), JSON.stringify(ids));
    } catch {
      // Storage full or off: the order is kept until the page is left.
    }
  }
}

function recentKey(sessionId: string): string {
  return `rrpg.creaturesUsed.${sessionId}`;
}

function readRecent(sessionId: string): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(recentKey(sessionId)) ?? '[]');
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}
