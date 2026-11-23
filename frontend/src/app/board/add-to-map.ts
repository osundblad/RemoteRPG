import { inject, Injectable } from '@angular/core';
import { BoardStore } from '../core/board.store';
import { ObjectCommands } from '../core/commands/object-commands';
import { TokenCommands } from '../core/commands/token-commands';
import { displayTableName, MadeKind } from '../core/generator';
import { AddObjectCommand, AddTokenCommand } from '../core/models';
import { objectFromYaml } from '../core/object-yaml';
import { expandRange } from '../core/range-names';
import { SettingsService } from '../core/settings.service';
import { sheetFromYaml } from '../core/sheet-yaml';
import { Spot } from './free-spots';
import {
  areaSpots,
  objectRect,
  PlacementKind,
  placementAreas,
  tokenKind,
  tokenRect,
} from './placement-areas';

/** The longest name of a PC, NPC or object. */
const MAX_NAME = 50;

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
  /** Where they went, by placement area. */
  placed: { kind: PlacementKind; names: string[]; spots: Spot[] }[];
  /** What was left out: per text (counted from 0), why it was not added or the entries of it that were not used. */
  problems: AddProblem[];
}

/** What was left out of one of the texts: all of it (not {@code added}), or entries of it. */
export interface AddProblem {
  index: number;
  added: boolean;
  details: string[];
}

/** What is to be placed: every token or object, before it has a place. */
type Placeless<T> = Omit<T, 'x' | 'y'>;

/**
 * Adds PCs, NPCs and objects made by a table project's form to the shown map of the campaign this tab is in, as
 * pressing Add to board in the forms for new ones would, without opening them. They go to free squares of the map's
 * placement areas, in the first color of their palette; a PC is controlled by nobody yet.
 */
@Injectable({ providedIn: 'root' })
export class AddToMap {
  private readonly store = inject(BoardStore);
  private readonly tokenCommands = inject(TokenCommands);
  private readonly objectCommands = inject(ObjectCommands);
  private readonly settings = inject(SettingsService);

  /** Adds them all, or null while no map is loaded. What cannot be read is left out, and said. */
  add(texts: readonly MadeText[]): AddedToMap | null {
    const map = this.store.activeMap();
    if (!map) {
      return null;
    }
    const tokens: Placeless<AddTokenCommand>[] = [];
    const objects: Placeless<AddObjectCommand>[] = [];
    const added: AddedToMap = {
      mapName: map.name,
      names: [],
      counts: { PC: 0, NPC: 0, OBJECT: 0 },
      placed: [],
      problems: [],
    };
    texts.forEach(({ kind, text, fallbackName }, index) => {
      const left =
        kind === 'OBJECT'
          ? this.readObject(text, fallbackName, objects)
          : this.readToken(kind, text, fallbackName, tokens);
      if (left.details.length) {
        added.problems.push({ index, ...left });
      }
    });

    const areas = placementAreas(map);
    const occupied = map.tokens.map(tokenRect);
    for (const type of ['PC', 'NPC'] as const) {
      const ofType = tokens.filter((t) => t.type === type);
      const spots = areaSpots(
        areas[tokenKind(type)],
        map,
        ofType.map(() => ({ width: 1, height: 1 })),
        occupied,
      );
      occupied.push(...spots.map(tokenRect)); // the areas may overlap
      ofType.forEach((token, i) => this.tokenCommands.addToken({ ...token, ...spots[i] }, map.id));
      added.counts[type] = ofType.length;
      const names = ofType.map((t) => t.label);
      added.names.push(...names);
      added.placed.push({ kind: tokenKind(type), names, spots });
    }
    const spots = areaSpots(areas.object, map, objects, map.objects.map(objectRect));
    objects.forEach((object, i) =>
      this.objectCommands.addObject({ ...object, ...spots[i] }, map.id),
    );
    added.counts.OBJECT = objects.length;
    const names = objects.map((o) => o.name);
    added.names.push(...names);
    added.placed.push({ kind: 'object', names, spots });
    return added;
  }

  /** Reads a sheet into tokens: one, or of an NPC named like "Orc [2-5]" one per number. */
  private readToken(
    kind: 'PC' | 'NPC',
    text: string,
    fallbackName: string,
    tokens: Placeless<AddTokenCommand>[],
  ): { added: boolean; details: string[] } {
    const read = sheetFromYaml(text);
    if (!read.ok) {
      return { added: false, details: read.problems };
    }
    const type = read.type ?? kind;
    const name = read.name ?? fallbackName;
    for (const label of type === 'NPC' ? expandRange(name) : [name]) {
      tokens.push({
        type,
        label: label.slice(0, MAX_NAME),
        description: read.sheet.description || null,
        color: this.settings.tokenPaletteColors()[0],
        ownerParticipantId: null,
        imageId: null,
        sheet: read.sheet,
      });
    }
    return { added: true, details: read.ignored };
  }

  /** Reads an object, or one per number of a range in its name. */
  private readObject(
    text: string,
    fallbackName: string,
    objects: Placeless<AddObjectCommand>[],
  ): { added: boolean; details: string[] } {
    const read = objectFromYaml(text);
    if (!read.ok) {
      return { added: false, details: read.problems };
    }
    const { name, description, width, height, round, color } = read.object;
    for (const one of expandRange(name ?? fallbackName)) {
      objects.push({
        name: one.slice(0, MAX_NAME),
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

/** What was added, in words: by name for one thing, else how many of each kind. */
export function addedText({ mapName, names, counts }: AddedToMap): string {
  if (names.length === 0) {
    return `Nothing was added to ${mapName}.`;
  }
  if (names.length === 1) {
    return `Added ${names[0]} to ${mapName}.`;
  }
  const words = { PC: ['PC', 'PCs'], NPC: ['NPC', 'NPCs'], OBJECT: ['object', 'objects'] } as const;
  const parts = (['PC', 'NPC', 'OBJECT'] as const)
    .filter((kind) => counts[kind] > 0)
    .map((kind) => `${counts[kind]} ${words[kind][counts[kind] === 1 ? 0 : 1]}`);
  const list =
    parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
  return `Added ${list} to ${mapName}.`;
}
