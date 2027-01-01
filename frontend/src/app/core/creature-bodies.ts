import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { errorText } from './api-error';
import { BoardStore } from './board.store';
import { CampaignCommands } from './commands/campaign-commands';
import { CreatureLibrary } from './creature-library';
import { GeneratorApiService } from './generator-api.service';
import { tableNamed } from './hit-tables';
import {
  bodiesFor,
  BodiesToBring,
  broughtText,
  campaignCopy,
  LibraryBody,
  libraryBodies,
} from './library-bodies';
import { HitLocationTable, HitPoints } from './models';
import { MAX_TABLES } from './rules-limits';

/**
 * What copying the hit location tables that NPCs name did (see {@link CreatureBodies.bring}): the tables copied into
 * the campaign, those a table project has that found no room, and those that could not be copied, and why.
 */
export interface Brought {
  added: LibraryBody[];
  full: string[];
  failed: { names: string[]; reason: string } | null;
}

/** Nothing was to be copied. */
export const NOTHING_BROUGHT: Brought = { added: [], full: [], failed: null };

/**
 * The hit location tables that creatures and NPCs bring along, one rule for every way they arrive: a creature or NPC
 * naming a table the campaign lacks ({@code hp: table: Kentaurer}) gets the campaign a copy of the table a table
 * project of the campaign has of that name (see {@link CreatureLibrary.bodies}), which the campaign keeps as its own.
 * The Creatures page sends the copies with the creatures it saves; the board copies them before it adds the NPCs, so
 * the server finds the table by its name.
 */
@Injectable({ providedIn: 'root' })
export class CreatureBodies {
  private readonly store = inject(BoardStore);
  private readonly library = inject(CreatureLibrary);
  private readonly commands = inject(CampaignCommands);
  private readonly generatorApi = inject(GeneratorApiService);

  /**
   * What creatures naming these tables bring now (see {@link bodiesFor}): against the campaign's tables, from the
   * bodies of the creature library as last read, then {@code more}.
   */
  plan(names: readonly string[], more: readonly LibraryBody[] = []): BodiesToBring {
    const hitPoints = this.store.board()?.hitPoints;
    return hitPoints
      ? bodiesFor(names, hitPoints, [...this.library.bodies(), ...more])
      : { bring: [], none: [], full: [] };
  }

  /** The tables of the bodies as the campaign gets them (see {@link campaignCopy}). */
  copies(bodies: readonly LibraryBody[]): HitLocationTable[] {
    const hitPoints = this.store.board()?.hitPoints;
    return hitPoints ? bodies.map((b) => campaignCopy(b.table, hitPoints)) : [];
  }

  /**
   * Whether {@link bring} may copy tables for NPCs naming these: the GM adds them, and the campaign lacks a table
   * named. Asks the store nothing when no table is named.
   */
  needs(names: readonly string[]): boolean {
    if (!names.some((n) => n.trim())) {
      return false;
    }
    const hitPoints = this.store.board()?.hitPoints;
    return (
      !!hitPoints && names.some((n) => n.trim() && !tableNamed(hitPoints, n)) && this.store.isGm()
    );
  }

  /**
   * Copies into the campaign at once the tables NPCs naming these need (GM): those the campaign lacks that a table
   * project of the campaign has, read first when they have not been; with {@code projectId}, a project the campaign
   * does not link, its tables after theirs. Asks nothing when the campaign has every table named. Never rejects: what
   * failed is told in what it resolves to, and the NPCs then use the campaign's first table.
   */
  async bring(names: readonly string[], projectId?: string): Promise<Brought> {
    if (!this.needs(names)) {
      return NOTHING_BROUGHT;
    }
    const campaign = this.store.me()?.sessionId;
    if (!this.library.projectsLoaded()) {
      await this.library.loadProjects().catch(() => undefined);
    }
    let plan = this.plan(names);
    if (plan.none.length && projectId) {
      plan = this.plan(names, await this.projectBodies(projectId));
    }
    if (this.store.me()?.sessionId !== campaign) {
      return NOTHING_BROUGHT; // left while they were read
    }
    if (!plan.bring.length) {
      return { ...NOTHING_BROUGHT, full: plan.full };
    }
    return this.copy(plan.bring, plan.full);
  }

  /**
   * Copies these bodies into the campaign at once (GM), each unless it has a table of the name by then; {@code full}:
   * names already known to find no room.
   */
  async copy(bodies: readonly LibraryBody[], full: readonly string[] = []): Promise<Brought> {
    try {
      const done = await this.commands.addHitLocationTables(this.copies(bodies));
      const added = new Set(done.added.map((n) => n.trim().toLowerCase()));
      return {
        added: bodies.filter((b) => added.has(b.table.name.trim().toLowerCase())),
        full: [...full, ...done.full],
        failed: null,
      };
    } catch (e) {
      return {
        added: [],
        full: [...full],
        failed: {
          names: bodies.map((b) => b.table.name.trim()),
          reason: errorText(e, 'Could not reach the server.'),
        },
      };
    }
  }

  /**
   * The hit location tables of a table project the campaign does not link (none for one it links, whose are in the
   * library already, and none when it can't be read): the forms of the project NPCs are rolled from on the Tables page
   * or the board's Random tables.
   */
  private async projectBodies(projectId: string): Promise<LibraryBody[]> {
    if (this.store.board()?.tablesProjectIds?.includes(projectId)) {
      return [];
    }
    try {
      const [texts, project] = await Promise.all([
        firstValueFrom(this.generatorApi.texts(projectId)),
        firstValueFrom(this.generatorApi.project(projectId)),
      ]);
      return libraryBodies([
        {
          id: projectId,
          name: project.name,
          tables: [],
          forms: Object.entries(texts.forms).map(([name, content]) => ({ name, content })),
        },
      ]);
    } catch {
      return [];
    }
  }
}

/**
 * What a line about creatures or NPCs that arrived says of the hit location tables they brought, as parts to join:
 * "with the hit location table Kentaurer (from Drakar & Demoner)"; "no room for the hit location table Serpent (the
 * campaign has 12), so the first table, Humanoid, is used"; "without the hit location table Kentaurer (Not allowed)".
 * None when nothing was to be copied.
 */
export function broughtParts(brought: Brought, hitPoints: HitPoints | null | undefined): string[] {
  const parts: string[] = [];
  const with_ = broughtText(brought.added);
  if (with_) {
    parts.push(with_);
  }
  if (brought.full.length) {
    parts.push(noRoomText(brought.full, hitPoints));
  }
  if (brought.failed) {
    const reason = brought.failed.reason.replace(/\.$/, '');
    parts.push(`without ${tablesText(brought.failed.names)} (${reason})`);
  }
  return parts;
}

/**
 * Why NPCs naming these tables use the campaign's first: "no room for the hit location table Serpent (the campaign has
 * 12), so the first table, Humanoid, is used".
 */
export function noRoomText(
  names: readonly string[],
  hitPoints: HitPoints | null | undefined,
): string {
  const first = hitPoints?.tables[0]?.name.trim();
  const used = first ? `, so the first table, ${first}, is used` : '';
  return `no room for ${tablesText(names)} (the campaign has ${MAX_TABLES})${used}`;
}

/** "the hit location table Kentaurer", or "the hit location tables Kentaurer and Serpent". */
function tablesText(names: readonly string[]): string {
  const list =
    names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  return `the hit location table${names.length === 1 ? '' : 's'} ${list}`;
}

/** The text with its first letter in upper case, to start a sentence. */
export function sentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
