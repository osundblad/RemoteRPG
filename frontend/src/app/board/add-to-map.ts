import { inject, Injectable } from '@angular/core';
import { BoardStore } from '../core/board.store';
import { ObjectCommands } from '../core/commands/object-commands';
import { broughtParts, CreatureBodies, NOTHING_BROUGHT } from '../core/creature-bodies';
import { TokenCommands } from '../core/commands/token-commands';
import { displayTableName, MadeKind } from '../core/generator';
import { AddObjectCommand, AddTokenCommand, MapState, TokenType } from '../core/models';
import { objectFromYaml } from '../core/object-yaml';
import { numberNames } from '../core/number-names';
import { expandRange, isRange } from '../core/range-names';
import { SettingsService } from '../core/settings.service';
import { sheetFromYaml } from '../core/sheet-yaml';
import { Spot } from './free-spots';
import { objectRect } from './object-footprint';
import { RecordAdding } from './undo-history';
import { Arrival, arrivals, Standing } from './pc-arrival';
import { areaSpots, placementAreas } from './placement-areas';
import { LimitsService } from '../core/limits';

/** A filled-in form to add: what it makes, its text, and what it is called when the text gives no name. */
export interface MadeText {
  kind: MadeKind;
  text: string;
  fallbackName: string;
}

/** What was added, to say so. */
export interface AddedToMap {
  mapName: string;
  /** The names of all that was added. */
  names: string[];
  counts: Record<MadeKind, number>;
  /** Where they went: the PCs, the NPCs (each in their area, or a PC beside the party) and the objects. */
  placed: (
    | { kind: 'token'; type: TokenType; names: string[]; spots: Arrival[] }
    | { kind: 'object'; names: string[]; spots: Spot[] }
  )[];
  /** What was left out: per text (counted from 0), why it was not added or the entries of it that were not used. */
  problems: AddProblem[];
  /**
   * What {@link addedText} says of the hit location tables the NPCs and PCs named that were copied into the campaign
   * first, or found no room (see {@link broughtParts}).
   */
  tables?: string[];
}

/** What was left out of one of the texts: all of it (not {@code added}), or entries of it. */
export interface AddProblem {
  index: number;
  added: boolean;
  details: string[];
}

/**
 * What adding returns: what was added (null while no map is loaded), at once, or once the hit location tables the NPCs
 * name have been copied into the campaign.
 */
export type Adding = AddedToMap | null | Promise<AddedToMap | null>;

/** What is to be placed: every token or object, before it has a place. */
type Placeless<T> = Omit<T, 'x' | 'y'>;

/** What was made, to be placed; {@code asGiven}: its name is kept, also when another has it. */
type Made<T> = Placeless<T> & { asGiven: boolean };

/** How long what was added counts as on the map without the server having told of it. */
const LATELY_MS = 10_000;

/**
 * Adds PCs, NPCs and objects made by a table project's form to the shown map of the campaign this tab is in, as
 * pressing Add to board in the forms for new ones would, without opening them. They go to free squares of the map's
 * placement areas, in the first color of their palette; a PC is controlled by nobody yet.
 */
@Injectable({ providedIn: 'root' })
export class AddToMap {
  private readonly limits = inject(LimitsService).limits;
  private readonly store = inject(BoardStore);
  private readonly tokenCommands = inject(TokenCommands);
  private readonly objectCommands = inject(ObjectCommands);
  private readonly settings = inject(SettingsService);
  private readonly bodies = inject(CreatureBodies);
  /** What was added lately, which the map may not show yet: the server has still to tell of it. */
  private lately: { mapId: string; token: boolean; name: string; at: number }[] = [];

  /**
   * Adds them all as {@link add} does, after copying into the campaign the hit location tables their sheets name that
   * it lacks and a table project of the campaign has (see {@link CreatureBodies.bring}), so that they get them: with
   * {@code projectId}, the project they were rolled from, also when the campaign does not link it. At once when there
   * is nothing to copy; null while no map is loaded, without copying anything, and when the campaign was left meanwhile.
   */
  addBringing(texts: readonly MadeText[], projectId?: string, record?: RecordAdding): Adding {
    const map = this.store.activeMap();
    if (!map || map.travel) {
      return this.add(texts); // nothing to copy tables for
    }
    const names = texts.flatMap(({ kind, text }) => {
      const read = kind === 'OBJECT' ? null : sheetFromYaml(text);
      return read?.ok && read.sheet.hp.table ? [read.sheet.hp.table] : [];
    });
    return this.bodies.needs(names)
      ? this.addBrought(texts, names, projectId, record)
      : this.add(texts, record);
  }

  private async addBrought(
    texts: readonly MadeText[],
    names: readonly string[],
    projectId: string | undefined,
    record: RecordAdding | undefined,
  ): Promise<AddedToMap | null> {
    const campaign = this.store.me()?.sessionId;
    const brought = await this.bodies.bring(names, projectId);
    if (this.store.me()?.sessionId !== campaign) {
      return null; // they were for the campaign left since
    }
    const added = this.add(texts, record);
    return !added || brought === NOTHING_BROUGHT
      ? added
      : { ...added, tables: broughtParts(brought, this.store.board()?.hitPoints) };
  }

  /**
   * Adds them all, or null while no map is loaded. What cannot be read is left out, and said. With {@code record}
   * (on the board), adding them is a step that Ctrl+Z undoes.
   */
  add(texts: readonly MadeText[], record?: RecordAdding): AddedToMap | null {
    const map = this.store.activeMap();
    if (!map) {
      return null;
    }
    const tokens: Made<AddTokenCommand>[] = [];
    const objects: Made<AddObjectCommand>[] = [];
    const added: AddedToMap = {
      mapName: map.name,
      names: [],
      counts: { PC: 0, NPC: 0, OBJECT: 0 },
      placed: [],
      problems: [],
    };
    if (map.travel) {
      const details = ['Travel maps hold no PCs, NPCs or objects: show another map first.'];
      added.problems = texts.map((_, index) => ({ index, added: false, details }));
      return added;
    }
    texts.forEach(({ kind, text, fallbackName }, index) => {
      const left =
        kind === 'OBJECT'
          ? this.readObject(text, fallbackName, objects)
          : this.readToken(kind, text, fallbackName, tokens);
      if (left.details.length) {
        added.problems.push({ index, ...left });
      }
    });

    this.nameAll(map, tokens, objects);
    const next = tokens.length || objects.length ? record?.(map.id) : undefined;
    const standing: Standing[] = [...map.tokens];
    for (const type of ['PC', 'NPC'] as const) {
      const ofType = tokens.filter((t) => t.type === type);
      const spots = arrivals(map, type, ofType, standing);
      // the areas may overlap
      standing.push(...spots.map(({ x, y }, i) => ({ x, y, size: ofType[i].size ?? 1 })));
      ofType.forEach(({ asGiven: _, ...token }, i) =>
        this.tokenCommands.addToken(
          { ...token, x: spots[i].x, y: spots[i].y },
          map.id,
          next?.('token'),
        ),
      );
      added.counts[type] = ofType.length;
      const names = ofType.map((t) => t.label);
      added.names.push(...names);
      added.placed.push({ kind: 'token', type, names, spots });
    }
    const spots = areaSpots(placementAreas(map).object, map, objects, map.objects.map(objectRect));
    objects.forEach(({ asGiven: _, ...object }, i) =>
      this.objectCommands.addObject({ ...object, ...spots[i] }, map.id, next?.('object')),
    );
    added.counts.OBJECT = objects.length;
    const names = objects.map((o) => o.name);
    added.names.push(...names);
    added.placed.push({ kind: 'object', names, spots });
    return added;
  }

  /**
   * Numbers the NPCs and objects that would have the same name as another, going on from those of the map
   * (see {@link numberNames}).
   */
  private nameAll(
    map: MapState,
    tokens: Made<AddTokenCommand>[],
    objects: Made<AddObjectCommand>[],
  ): void {
    const now = Date.now();
    this.lately = this.lately.filter((l) => now - l.at < LATELY_MS);
    const lately = (token: boolean) =>
      this.lately.filter((l) => l.mapId === map.id && l.token === token).map((l) => l.name);
    const tokenNames = numberNames(
      tokens.map((t) => ({ name: t.label, asGiven: t.asGiven })),
      [...map.tokens.flatMap((t) => t.label ?? []), ...lately(true)],
      this.limits().tokenNameLength,
    );
    tokens.forEach((t, i) => (t.label = tokenNames[i]));
    const objectNames = numberNames(
      objects.map((o) => ({ name: o.name, asGiven: o.asGiven })),
      [...map.objects.flatMap((o) => o.name ?? []), ...lately(false)],
      this.limits().objectNameLength,
    );
    objects.forEach((o, i) => (o.name = objectNames[i]));
    const add = (token: boolean) => (name: string) =>
      this.lately.push({ mapId: map.id, token, name, at: now });
    tokenNames.forEach(add(true));
    objectNames.forEach(add(false));
  }

  /** Reads a sheet into tokens: one, or of an NPC named like "Orc [2-5]" one per number. */
  private readToken(
    kind: 'PC' | 'NPC',
    text: string,
    fallbackName: string,
    tokens: Made<AddTokenCommand>[],
  ): { added: boolean; details: string[] } {
    const read = sheetFromYaml(text);
    if (!read.ok) {
      return { added: false, details: read.problems };
    }
    const type = read.type ?? kind;
    const name = read.name ?? fallbackName;
    const labels = type === 'NPC' ? expandRange(name) : [name];
    const asGiven = type === 'PC' || isRange(labels, name);
    for (const label of labels) {
      tokens.push({
        asGiven,
        type,
        label,
        description: read.sheet.description || null,
        color: read.look.color ?? this.settings.tokenPaletteColors()[0],
        ownerParticipantId: null,
        imageId: null,
        sheet: read.sheet,
        size: read.look.size ?? null,
      });
    }
    // A picture is named as a file beside the sheet in a ZIP archive, which a form's text has not.
    const picture = read.look.picture ? [`picture ${read.look.picture}`] : [];
    return { added: true, details: [...read.ignored, ...picture] };
  }

  /** Reads an object, or one per number of a range in its name. */
  private readObject(
    text: string,
    fallbackName: string,
    objects: Made<AddObjectCommand>[],
  ): { added: boolean; details: string[] } {
    const read = objectFromYaml(text);
    if (!read.ok) {
      return { added: false, details: read.problems };
    }
    const { name, description, width, height, round, color } = read.object;
    const names = expandRange(name ?? fallbackName);
    const asGiven = isRange(names, name ?? fallbackName);
    for (const one of names) {
      objects.push({
        asGiven,
        name: one,
        imageId: null,
        width,
        height,
        round,
        color: color ?? this.settings.objectPaletteColors()[0],
        description,
      });
    }
    return { added: true, details: read.ignored };
  }
}

/** What something made by a form is called when it has no name: the form's name, without its ending. */
export function nameFromForm(form: string): string {
  return displayTableName(form.replace(/\.[^.]+$/, ''));
}

/** Why a text was not added, or what of it was left out, in words. */
export function addProblemText({ added, details }: AddProblem): string {
  return added ? `Left out ${details.join(', ')}.` : `Not added. ${details.join(' ')}`;
}

/**
 * What was added, in words: by name for one thing, else how many of each kind; and the hit location tables copied
 * for them: "Added Kentaur to Town, with the hit location table Kentaurer (from Drakar & Demoner)."
 */
export function addedText({ mapName, names, counts, tables = [] }: AddedToMap): string {
  if (names.length === 0) {
    return `Nothing was added to ${mapName}.`;
  }
  const along = tables.length ? `, ${tables.join('; ')}` : '';
  if (names.length === 1) {
    return `Added ${names[0]} to ${mapName}${along}.`;
  }
  const words = { PC: ['PC', 'PCs'], NPC: ['NPC', 'NPCs'], OBJECT: ['object', 'objects'] } as const;
  const parts = (['PC', 'NPC', 'OBJECT'] as const)
    .filter((kind) => counts[kind] > 0)
    .map((kind) => `${counts[kind]} ${words[kind][counts[kind] === 1 ? 0 : 1]}`);
  const list =
    parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
  return `Added ${list} to ${mapName}${along}.`;
}
