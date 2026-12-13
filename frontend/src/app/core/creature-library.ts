import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { BoardStore } from './board.store';
import { CampaignApiService } from './campaign-api.service';
import { hasDice } from './creature-form';
import {
  creatureFrom,
  CreatureSpread,
  failedSpread,
  npcForms,
  SPREAD_ROLLS,
  SpreadContext,
  spreadOf,
} from './creatures';
import {
  CampaignTableProject,
  Creature,
  CreatureChanges,
  CreatureRoll,
  HitPoints,
  TableForm,
} from './models';

/** How many creatures the add form remembers as used lately, per campaign and browser. */
const RECENT = 12;

/** How many forms one request rolls for their spread: 25 × {@link SPREAD_ROLLS} rolls. */
export const MEASURE_BATCH = 25;

const NO_HIT_POINTS: HitPoints = {
  enabled: false,
  totalHpUsed: false,
  hitLocationsUsed: false,
  armorEnabled: false,
  tables: [],
  locationsReduceTotal: false,
};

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
  private readonly readProjects = signal<{ key: string; projects: CampaignTableProject[] } | null>(
    null,
  );

  /** The campaign's creatures, by name, as last read or saved; none before they are read. */
  readonly creatures = computed(() => {
    const read = this.read();
    return read && read.sessionId === this.store.me()?.sessionId ? read.creatures : [];
  });

  /** Whether the campaign's creatures have been read (or saved) since it was opened. */
  readonly loaded = computed(() => this.read()?.sessionId === this.store.me()?.sessionId);

  /** The ids of the creatures used lately to add NPCs, the last used first. */
  readonly recent = computed(() => {
    const sessionId = this.store.me()?.sessionId;
    if (!sessionId) {
      return [];
    }
    const kept = this.recentIds();
    return kept && kept.sessionId === sessionId ? kept.ids : readRecent(sessionId);
  });

  /**
   * The table projects linked to the campaign, with their tables and forms, as last read; none before they are read
   * or once the campaign links others.
   */
  readonly projects = computed(() => {
    const read = this.readProjects();
    return read && read.key === this.projectsKey() ? read.projects : [];
  });

  /** The NPC forms of the campaign's table projects, which the add form offers as rolled each time. */
  readonly forms = computed(() => npcForms(this.projects()));

  /** The campaign and its linked projects, in order: what the projects read are for. */
  private readonly projectsKey = computed(
    () => `${this.store.me()?.sessionId}:${(this.store.board()?.tablesProjectIds ?? []).join(',')}`,
  );

  /** What the creatures' forms with dice gave when rolled, by text, for the campaign and projects they were rolled on. */
  private readonly measured = signal<{
    key: string;
    spreads: ReadonlyMap<string, CreatureSpread>;
  } | null>(null);
  /** The forms being rolled for their spread. */
  private readonly measuring = new Set<string>();
  /** The spreads of forms without dice, worked out once for the campaign's lists. */
  private readonly fixed = new Map<string, CreatureSpread>();
  private fixedFor: SpreadContext | null = null;

  /** The campaign's lists its creatures' NPCs are made against. */
  private readonly context = computed<SpreadContext>(() => {
    const board = this.store.board();
    return {
      stats: board?.stats ?? [],
      hitPoints: board?.hitPoints ?? NO_HIT_POINTS,
      fields: board?.fields ?? [],
    };
  });

  /**
   * What a creature's form gives (see {@link CreatureSpread}): worked out from its text when it has no dice, else from
   * its rolls once {@link measure} has them (undefined until then).
   */
  spread(form: string): CreatureSpread | undefined {
    const context = this.context();
    if (!hasDice(form)) {
      if (this.fixedFor !== context) {
        this.fixed.clear();
        this.fixedFor = context;
      }
      let spread = this.fixed.get(form);
      if (!spread) {
        spread = spreadOf([form], context);
        this.fixed.set(form, spread);
      }
      return spread;
    }
    const measured = this.measured();
    return measured?.key === this.projectsKey() ? measured.spreads.get(form) : undefined;
  }

  /**
   * Rolls the forms with dice whose spread is not known yet, {@link SPREAD_ROLLS} times each (GM), {@link MEASURE_BATCH}
   * forms a request, so one request stays within the server's limits. A request that fails leaves its forms unknown,
   * to be rolled next time.
   */
  async measure(forms: readonly string[]): Promise<void> {
    const key = this.projectsKey();
    const known = this.measured()?.key === key ? this.measured()!.spreads : new Map();
    const wanted = [...new Set(forms)].filter(
      (f) => hasDice(f) && !known.has(f) && !this.measuring.has(f),
    );
    for (let from = 0; from < wanted.length; from += MEASURE_BATCH) {
      await this.measureBatch(key, wanted.slice(from, from + MEASURE_BATCH));
    }
  }

  private async measureBatch(key: string, forms: string[]): Promise<void> {
    forms.forEach((f) => this.measuring.add(f));
    try {
      const rolls = await this.rollForms(forms, SPREAD_ROLLS);
      const context = this.context();
      const before = this.measured();
      const spreads = new Map(before?.key === key ? before.spreads : []);
      forms.forEach((form, i) => {
        const roll = rolls[i];
        spreads.set(
          form,
          roll?.problem ? failedSpread(roll.problem) : spreadOf(roll?.rolls ?? [], context),
        );
      });
      this.measured.set({ key, spreads });
    } catch {
      // The lists say "rolled each time" until the next try.
    } finally {
      forms.forEach((f) => this.measuring.delete(f));
    }
  }

  /**
   * Rolls creatures' forms {@code times} times each on the tables of the campaign's table projects (GM): for each,
   * the texts it made or why it could not be rolled; rejects with the server's error.
   */
  rollForms(forms: string[], times: number): Promise<CreatureRoll[]> {
    return firstValueFrom(this.api.rollCreatures(this.store.requireSessionId(), forms, times));
  }

  /** Reads the campaign's table projects again (GM). */
  async loadProjects(): Promise<CampaignTableProject[]> {
    const key = this.projectsKey();
    const projects = await firstValueFrom(this.api.tableProjects(this.store.requireSessionId()));
    this.readProjects.set({ key, projects });
    return projects;
  }

  /**
   * Rolls a form of a table project linked to the campaign {@code times} times (GM): the texts it made, or rejects
   * with the server's error.
   */
  rollTable(form: TableForm, times: number): Promise<string[]> {
    return firstValueFrom(this.api.rollTableForm(this.store.requireSessionId(), form, times));
  }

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
